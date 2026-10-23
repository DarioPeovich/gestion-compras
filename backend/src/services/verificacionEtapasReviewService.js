import { ETAPAS_IA_REVIEW } from '../config/openaiEtapasConfig.js'
import {
  CLASIFICACIONES_PIE_INTEGRAL,
  ESTADOS_RESPUESTA_IA_INTEGRAL,
  SEMANTICAS_COLUMNA_INTEGRAL,
  proyectarAgrupaciones,
  proyectarColumnas,
  proyectarPie,
  proyectarReglas,
} from '../domain/interpretacionFactura/propuestaIntegral.js'
import { celdaDetalle, conceptosPieDocumento, decimalPositivoOpcional } from '../domain/interpretacionFactura/documento.js'
import { derivarTributoLogico } from '../domain/interpretacionFactura/normalizacion.js'
import { huellaEvidenciaRenglon, tiposLineaDocumentales } from '../utils/clasificacionRenglonesConfirmada.js'
import { decimalAString6, decimalDesde } from '../utils/decimalCompras.js'
import { columnasDetalleIdentificables } from '../utils/decisionesInterpretacionRevision.js'
import { evaluarCantidadDocumentoCompras } from '../utils/evaluadorCantidadDocumentoCompras.js'
import {
  conciliarEconomiaDocumentoCompras,
  materializarPropuestaEconomicaInequivoca,
  prepararResolucionesEconomicasConMaestros,
  totalesImpresosDependenDelPie,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'
import { documentoBaseInterpretacionIntegral } from './verificacionInterpretacionIntegralService.js'

// Verificación SES de la IA POR ETAPAS de Review V2. Determinística y de sólo lectura: arma el
// documento base con las decisiones que el operador ya confirmó (enviadas por Review y validadas
// aquí), proyecta la propuesta de la etapa sobre una COPIA con los proyectores y evaluadores
// existentes y devuelve un resultado que Review muestra y el operador confirma o corrige. Nunca
// persiste nada, nunca confirma nada y nunca usa importes de la IA.

export const DESTINOS_TRIBUTO_COLUMNA = Object.freeze(['IMP_INTERNO', 'ICL', 'IDC', 'OTRO'])
// En la etapa de columnas sólo se proponen magnitudes documentales; la que depende de la unidad SES
// o de la presentación queda pendiente para la etapa económica.
export const MAGNITUDES_TRIBUTO_COLUMNA = Object.freeze(['UNITARIO_DOCUMENTAL', 'TOTAL_LINEA', 'PENDIENTE_CONVERSION', 'NO_DETERMINABLE'])

export const ESTADOS_ETAPA_IA = Object.freeze({
  VERIFICADA: 'VERIFICADA',
  CON_PENDIENTES: 'CON_PENDIENTES',
  NO_APLICABLE: 'NO_APLICABLE',
})

export class EtapaIAPayloadError extends Error {
  constructor(message = 'La solicitud de interpretación por etapa no es válida') {
    super(message)
    this.name = 'EtapaIAPayloadError'
    this.status = 400
  }
}

const DECIMAL_POSITIVO_6 = /^(?:0|[1-9]\d{0,7})\.\d{6}$/
const PRECISION_UNITARIA = decimalDesde('0.000001')
const REDONDEO_NETO = decimalDesde('0.01')
const MAX_EXPLICACION = 600
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const decimalPositivo6 = (valor) => typeof valor === 'string' && DECIMAL_POSITIVO_6.test(valor) && /[1-9]/.test(valor)
const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const claves = (valor) => (objetoPlano(valor) ? Object.keys(valor).sort().join(',') : '')
const rechazar = (mensaje) => { throw new EtapaIAPayloadError(mensaje) }
const textoBreve = (valor) => (typeof valor === 'string' ? valor.trim().slice(0, MAX_EXPLICACION) : '')

const DESTINOS_TRIBUTO_REVIEW = ['IMP_INTERNO', 'ICL', 'IDC']
const MAGNITUDES_TRIBUTO_REVIEW = ['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA']

// ═════════════ Payload: contexto local y decisiones confirmadas por el operador ═════════════
//   { etapa, proveedorId,
//     articulos: [{ numeroLinea, articuloId, esCombustible, packVenta, unidadesPorPresentacion }],
//     clasificacionRenglones: [{ numeroLinea, tipoLinea, huellaEvidencia }]  (reclasificados por el operador)
//     columnas: [{ ordenColumna, semantica, tributo: { destino, magnitud } | null }] | null,
//     cantidad: { semanticaCantidad, ordenColumnaUnidadesPorPresentacion,
//                 lineas: [{ numeroLinea, cantidadSes }] } | null }
const CLAVES_PAYLOAD = 'articulos,cantidad,clasificacionRenglones,columnas,etapa,proveedorId'

const validarArticulos = (lista) => {
  if (!Array.isArray(lista)) rechazar()
  const articulos = new Map()
  for (const item of lista) {
    if (claves(item) !== 'articuloId,esCombustible,numeroLinea,packVenta,unidadesPorPresentacion'
      || !enteroPositivo(item.numeroLinea) || articulos.has(item.numeroLinea)
      || !enteroPositivo(item.articuloId)
      || ![true, false, null].includes(item.esCombustible)
      || !decimalPositivo6(item.packVenta)
      || !(item.unidadesPorPresentacion === null || decimalPositivo6(item.unidadesPorPresentacion))) rechazar()
    articulos.set(item.numeroLinea, { ...item })
  }
  return articulos
}

const validarColumnas = (lista) => {
  if (lista === null) return null
  if (!Array.isArray(lista)) rechazar()
  const columnas = new Map()
  for (const item of lista) {
    if (claves(item) !== 'ordenColumna,semantica,tributo' || !enteroPositivo(item.ordenColumna)
      || columnas.has(item.ordenColumna) || !SEMANTICAS_COLUMNA_INTEGRAL.includes(item.semantica)) rechazar()
    if (item.tributo !== null && (claves(item.tributo) !== 'destino,magnitud'
      || !DESTINOS_TRIBUTO_REVIEW.includes(item.tributo.destino)
      || !MAGNITUDES_TRIBUTO_REVIEW.includes(item.tributo.magnitud))) rechazar()
    if (item.tributo !== null && item.semantica !== 'TRIBUTO_LINEA') rechazar()
    columnas.set(item.ordenColumna, { semantica: item.semantica, tributo: item.tributo === null ? null : { ...item.tributo } })
  }
  return columnas
}

const validarCantidad = (valor) => {
  if (valor === null) return null
  if (claves(valor) !== 'lineas,ordenColumnaUnidadesPorPresentacion,semanticaCantidad'
    || !['UNIDADES', 'PRESENTACION', 'OTRA'].includes(valor.semanticaCantidad)
    || !(valor.ordenColumnaUnidadesPorPresentacion === null || enteroPositivo(valor.ordenColumnaUnidadesPorPresentacion))
    || !Array.isArray(valor.lineas)) rechazar()
  const lineas = new Map()
  for (const linea of valor.lineas) {
    if (claves(linea) !== 'cantidadSes,numeroLinea' || !enteroPositivo(linea.numeroLinea)
      || lineas.has(linea.numeroLinea) || !decimalPositivo6(linea.cantidadSes)) rechazar()
    lineas.set(linea.numeroLinea, linea.cantidadSes)
  }
  return {
    semanticaCantidad: valor.semanticaCantidad,
    ordenColumnaUnidadesPorPresentacion: valor.ordenColumnaUnidadesPorPresentacion,
    lineas,
  }
}

export const validarPayloadEtapa = (payload) => {
  if (claves(payload) !== CLAVES_PAYLOAD || !ETAPAS_IA_REVIEW.includes(payload.etapa)
    || !enteroPositivo(payload.proveedorId) || !Array.isArray(payload.clasificacionRenglones)) rechazar()
  const clasificacion = new Map()
  for (const item of payload.clasificacionRenglones) {
    if (claves(item) !== 'huellaEvidencia,numeroLinea,tipoLinea' || !enteroPositivo(item.numeroLinea)
      || clasificacion.has(item.numeroLinea) || !['ARTICULO', 'CONCEPTO'].includes(item.tipoLinea)
      || typeof item.huellaEvidencia !== 'string' || !/^[0-9a-f]{64}$/.test(item.huellaEvidencia)) rechazar()
    clasificacion.set(item.numeroLinea, { tipoLinea: item.tipoLinea, huellaEvidencia: item.huellaEvidencia })
  }
  const entrada = {
    etapa: payload.etapa,
    proveedorId: payload.proveedorId,
    articulos: validarArticulos(payload.articulos),
    clasificacionRenglones: clasificacion,
    columnas: validarColumnas(payload.columnas),
    cantidad: validarCantidad(payload.cantidad),
  }
  if (entrada.etapa !== 'COLUMNAS' && entrada.columnas === null) {
    rechazar('Confirmá la interpretación de columnas antes de esta etapa')
  }
  if (['ECONOMIA', 'PIE'].includes(entrada.etapa) && entrada.cantidad === null) {
    rechazar('Confirmá la cantidad y presentación antes de esta etapa')
  }
  return entrada
}

// ═════════════ Documento base de la etapa ═════════════

// Documento base (sin decisiones previas) con la clasificación de renglones del operador aplicada en
// ambos sentidos (artículo ↔ concepto), con la huella de la evidencia vigente. Todo artículo debe estar asociado (matching completo) y ningún
// dato local puede referir a un concepto.
export const prepararDocumentoEtapa = (datosPersistidos, entrada) => {
  let base
  try {
    base = documentoBaseInterpretacionIntegral(datosPersistidos, entrada.articulos)
  } catch {
    rechazar()
  }
  const documentales = tiposLineaDocumentales(datosPersistidos)
  const porNumero = new Map(base.lineas.map((linea) => [linea.numeroLinea, linea]))
  for (const [numeroLinea, { tipoLinea, huellaEvidencia }] of entrada.clasificacionRenglones) {
    const linea = porNumero.get(numeroLinea)
    if (linea === undefined || documentales.get(numeroLinea) === tipoLinea) rechazar()
    if (huellaEvidenciaRenglon(linea) !== huellaEvidencia) {
      rechazar('La evidencia de un renglón reclasificado cambió. Revisá la correspondencia de artículos.')
    }
    linea.tipoLinea = tipoLinea
    linea.resolucionArticulo = {
      estado: tipoLinea === 'ARTICULO' ? 'PENDIENTE' : 'NO_APLICA',
      articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
    }
  }
  for (const linea of base.lineas) {
    const local = entrada.articulos.get(linea.numeroLinea)
    if (linea.tipoLinea === 'ARTICULO' && local === undefined) {
      rechazar('Asociá todos los artículos antes de interpretar con IA')
    }
    if (linea.tipoLinea !== 'ARTICULO' && local !== undefined) rechazar()
  }
  return base
}

// Datos maestros que ve la IA (sin IDs internos): por artículo asociado, si es combustible y sus
// presentaciones. Los IDs locales nunca se envían.
export const maestrosEtapa = (base, articulos) => base.lineas
  .filter((linea) => linea.tipoLinea === 'ARTICULO')
  .map((linea) => {
    const local = articulos.get(linea.numeroLinea)
    return {
      numeroLinea: linea.numeroLinea,
      esCombustible: local.esCombustible,
      packVentaUnidadesSesPorUnidadVenta: local.packVenta,
      unidadesPorPresentacionDelProveedor: local.unidadesPorPresentacion,
    }
  })

// Decisiones del operador que recibe la IA en cada etapa (las anteriores a la pregunta).
export const decisionesOperadorEtapa = (base, entrada) => {
  const renglones = base.lineas.map((linea) => ({
    numeroLinea: linea.numeroLinea,
    asociadoAArticuloSes: linea.tipoLinea === 'ARTICULO',
    reclasificadoPorOperador: entrada.clasificacionRenglones.has(linea.numeroLinea),
  }))
  const decisiones = { renglones }
  if (entrada.columnas !== null) {
    decisiones.columnas = [...entrada.columnas].map(([ordenColumna, columna]) => ({ ordenColumna, ...columna }))
  }
  if (['ECONOMIA', 'PIE'].includes(entrada.etapa)) {
    decisiones.cantidad = {
      semanticaCantidad: entrada.cantidad.semanticaCantidad,
      ordenColumnaUnidadesPorPresentacion: entrada.cantidad.ordenColumnaUnidadesPorPresentacion,
      cantidadSesPorRenglon: [...entrada.cantidad.lineas].map(([numeroLinea, cantidadSes]) => ({ numeroLinea, cantidadSes })),
    }
  }
  return decisiones
}

// ═════════════ Forma de la respuesta de la IA ═════════════

const enteroONulo = (valor) => valor === null || enteroPositivo(valor)
const listaDe = (valor, valido) => Array.isArray(valor) && valor.every(valido)
const encabezadoValido = (respuesta) => ESTADOS_RESPUESTA_IA_INTEGRAL.includes(respuesta?.estado)
  && typeof respuesta.requiereOperador === 'boolean'

const tributoReglaValido = (tributo) => objetoPlano(tributo)
  && ((tributo.estado === 'COLUMNA' && enteroPositivo(tributo.ordenColumna) && typeof tributo.magnitud === 'string')
    || (['MAESTRO_SES', 'NO_DETERMINABLE'].includes(tributo.estado) && tributo.ordenColumna === null && tributo.magnitud === null))

export const respuestaEtapaValida = (etapa, respuesta) => {
  if (!objetoPlano(respuesta) || !encabezadoValido(respuesta)) return false
  if (etapa === 'COLUMNAS') {
    return listaDe(respuesta.columnas, (columna) => enteroPositivo(columna?.ordenColumna)
      && SEMANTICAS_COLUMNA_INTEGRAL.includes(columna.semantica)
      && typeof columna.explicacion === 'string'
      && (columna.tributo === null || (objetoPlano(columna.tributo)
        && DESTINOS_TRIBUTO_COLUMNA.includes(columna.tributo.destino)
        && MAGNITUDES_TRIBUTO_COLUMNA.includes(columna.tributo.magnitud))))
      && listaDe(respuesta.ambiguedades, (item) => enteroONulo(item?.ordenColumna) && typeof item.descripcion === 'string')
  }
  if (etapa === 'CANTIDAD') {
    return ['UNIDADES', 'PRESENTACION', 'NO_DETERMINABLE'].includes(respuesta.semanticaCantidad)
      && enteroONulo(respuesta.ordenColumnaUnidadesPorPresentacion)
      && typeof respuesta.explicacion === 'string'
      && listaDe(respuesta.renglones, (item) => enteroPositivo(item?.numeroLinea) && typeof item.explicacion === 'string'
        && (item.datoFaltante === null || typeof item.datoFaltante === 'string'))
      && listaDe(respuesta.ambiguedades, (item) => enteroONulo(item?.numeroLinea) && typeof item.descripcion === 'string')
  }
  if (etapa === 'PIE') {
    return listaDe(respuesta.conceptos, (item) => typeof item?.claveConcepto === 'string'
      && CLASIFICACIONES_PIE_INTEGRAL.includes(item.clasificacion)
      && (item.conceptoEstructural === null || ['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL'].includes(item.conceptoEstructural))
      && typeof item.etiquetaSemantica === 'string'
      && ['COMPONE_TOTAL', 'SUMA_AL_TOTAL', 'INFORMATIVO', 'NO_DETERMINABLE'].includes(item.efecto)
      && typeof item.explicacion === 'string')
      && listaDe(respuesta.apariciones, (item) => enteroPositivo(item?.orden)
        && CLASIFICACIONES_PIE_INTEGRAL.includes(item.clasificacion)
        && (item.conceptoEstructural === null || ['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE'].includes(item.conceptoEstructural))
        && (item.claveConcepto === null || typeof item.claveConcepto === 'string')
        && typeof item.explicacion === 'string')
      && listaDe(respuesta.ambiguedades, (item) => enteroONulo(item?.orden) && typeof item.descripcion === 'string')
  }
  return objetoPlano(respuesta.precioCosto) && ['PROPUESTA', 'NO_DETERMINABLE'].includes(respuesta.precioCosto.estado)
    && Array.isArray(respuesta.precioCosto.tokens)
    && tributoReglaValido(respuesta.impInterno) && tributoReglaValido(respuesta.icl) && tributoReglaValido(respuesta.idc)
    && listaDe(respuesta.renglonesNoArticulo, (item) => enteroPositivo(item?.numeroLinea)
      && ['CONCEPTO', 'DESCUENTO_COMERCIAL'].includes(item.rol) && enteroONulo(item.articuloAsociado)
      && (item.alicuotaIva === null || (typeof item.alicuotaIva === 'string' && /^\d{1,3}(?:\.\d{1,6})?$/.test(item.alicuotaIva)))
      && typeof item.explicacion === 'string')
    && typeof respuesta.explicacion === 'string'
    && listaDe(respuesta.ambiguedades, (item) => enteroONulo(item?.numeroLinea) && typeof item.descripcion === 'string')
}

// ═════════════ Verificación por etapa ═════════════

const crearDiagnosticos = () => {
  const incoherencias = []
  const pendientes = []
  const contradicciones = []
  const nuevo = (codigo, mensaje, renglones = [], columnas = []) => ({
    codigo, mensaje,
    renglones: [...new Set(renglones)].filter(enteroPositivo).sort((a, b) => a - b),
    columnas: [...new Set(columnas)].filter(enteroPositivo).sort((a, b) => a - b),
  })
  return {
    incoherencias,
    pendientes,
    contradicciones,
    incoherencia: (codigo, mensaje, renglones) => incoherencias.push(nuevo(codigo, mensaje, renglones)),
    pendiente: (ambito, codigo, mensaje, renglones) => pendientes.push({ ambito, ...nuevo(codigo, mensaje, renglones) }),
    pendienteColumna: (codigo, mensaje, orden) => pendientes.push({ ambito: 'COLUMNAS', ...nuevo(codigo, mensaje, [], [orden]) }),
    contradiccion: (codigo, mensaje, { renglones = [], columnas = [] } = {}) => contradicciones.push(nuevo(codigo, mensaje, renglones, columnas)),
  }
}

const ambiguedadesPublicas = (lista, clave) => (Array.isArray(lista) ? lista : [])
  .map((item) => ({ referencia: item[clave] ?? null, descripcion: textoBreve(item.descripcion) }))
  .filter((item) => item.descripcion !== '')

const estadoResultado = ({ diagnosticos, respuesta, ambiguedades }) => {
  if (diagnosticos.incoherencias.length > 0) return ESTADOS_ETAPA_IA.NO_APLICABLE
  return diagnosticos.pendientes.length === 0 && diagnosticos.contradicciones.length === 0
    && ambiguedades.length === 0 && respuesta.estado === 'RESUELTO' && respuesta.requiereOperador === false
    ? ESTADOS_ETAPA_IA.VERIFICADA
    : ESTADOS_ETAPA_IA.CON_PENDIENTES
}

const resultadoEtapa = ({ etapa, diagnosticos, respuesta, ambiguedades, propuesta, explicaciones, calculos = null, metadatos }) => {
  const estado = estadoResultado({ diagnosticos, respuesta, ambiguedades })
  return {
    etapa,
    estado,
    estadoIA: respuesta.estado,
    requiereOperadorIA: respuesta.requiereOperador,
    propuesta: estado === ESTADOS_ETAPA_IA.NO_APLICABLE ? null : propuesta,
    calculos: estado === ESTADOS_ETAPA_IA.NO_APLICABLE ? null : calculos,
    explicaciones,
    ambiguedades,
    incoherencias: diagnosticos.incoherencias,
    pendientes: diagnosticos.pendientes,
    contradicciones: diagnosticos.contradicciones,
    metadatos,
  }
}

const articulosCombustibles = (articulos) => {
  const tipos = [...articulos.values()].map((articulo) => articulo.esCombustible)
  return { hayCombustible: tipos.some((tipo) => tipo !== false), hayNoCombustible: tipos.some((tipo) => tipo !== true) }
}

// ── 3. Columnas ──
const verificarColumnas = ({ base, entrada, respuesta, metadatos }) => {
  const diagnosticos = crearDiagnosticos()
  const copia = structuredClone(base)
  proyectarColumnas({
    datos: copia,
    respuesta: { columnas: respuesta.columnas.map(({ ordenColumna, semantica }) => ({ ordenColumna, semantica })) },
    incoherencia: diagnosticos.incoherencia,
    pendiente: diagnosticos.pendiente,
  })
  const { hayCombustible, hayNoCombustible } = articulosCombustibles(entrada.articulos)
  const destinos = new Map()
  const columnas = []
  for (const columna of respuesta.columnas) {
    const { ordenColumna, semantica, tributo } = columna
    if (semantica === 'TRIBUTO_LINEA' && tributo === null) {
      diagnosticos.incoherencia('TRIBUTO_SIN_IDENTIFICAR', `La columna ${ordenColumna} es un tributo de línea sin tributo identificado`)
      continue
    }
    if (semantica !== 'TRIBUTO_LINEA' && tributo !== null) {
      diagnosticos.incoherencia('TRIBUTO_EN_COLUMNA_NO_TRIBUTARIA', `La columna ${ordenColumna} no es un tributo, pero informa uno`)
      continue
    }
    let tributoPropuesto = null
    if (tributo !== null) {
      if (tributo.destino === 'OTRO') {
        diagnosticos.pendienteColumna('TRIBUTO_LINEA_NO_SOPORTADO', `La columna ${ordenColumna} es un tributo de línea que SES no registra por renglón`, ordenColumna)
      } else {
        if ((['ICL', 'IDC'].includes(tributo.destino) && !hayCombustible) || (tributo.destino === 'IMP_INTERNO' && !hayNoCombustible)) {
          diagnosticos.pendienteColumna('TRIBUTO_SIN_ARTICULOS_APLICABLES',
            `La columna ${ordenColumna} se identificó como ${tributo.destino}, pero ningún artículo asociado lo admite`, ordenColumna)
        }
        if (destinos.has(tributo.destino)) {
          diagnosticos.pendienteColumna('TRIBUTO_DUPLICADO', `Dos columnas se identificaron como ${tributo.destino}`, ordenColumna)
        }
        destinos.set(tributo.destino, ordenColumna)
        if (tributo.magnitud === 'PENDIENTE_CONVERSION') {
          diagnosticos.pendienteColumna('MAGNITUD_PENDIENTE_CONVERSION',
            `La magnitud del tributo de la columna ${ordenColumna} depende de la conversión de cantidad; se resuelve después`, ordenColumna)
        } else if (tributo.magnitud === 'NO_DETERMINABLE') {
          diagnosticos.pendienteColumna('MAGNITUD_NO_DETERMINADA', `La IA no determinó cómo está expresado el tributo de la columna ${ordenColumna}`, ordenColumna)
        }
        tributoPropuesto = { destino: tributo.destino, magnitud: ['UNITARIO_DOCUMENTAL', 'TOTAL_LINEA'].includes(tributo.magnitud) ? tributo.magnitud : null }
      }
    }
    columnas.push({ ordenColumna, semantica, tributo: tributoPropuesto })
    // Contradicción con una decisión que el operador ya confirmó: se señala, nunca se reemplaza.
    const confirmada = entrada.columnas?.get(ordenColumna)
    if (confirmada !== undefined && (confirmada.semantica !== semantica
      || (confirmada.tributo !== null && tributoPropuesto !== null
        && (confirmada.tributo.destino !== tributoPropuesto.destino
          || (tributoPropuesto.magnitud !== null && confirmada.tributo.magnitud !== tributoPropuesto.magnitud))))) {
      diagnosticos.contradiccion('CONTRADICE_COLUMNA_CONFIRMADA',
        `La propuesta para la columna ${ordenColumna} difiere de lo que confirmaste`, { columnas: [ordenColumna] })
    }
  }
  const ambiguedades = ambiguedadesPublicas(respuesta.ambiguedades, 'ordenColumna')
  return resultadoEtapa({
    etapa: 'COLUMNAS',
    diagnosticos,
    respuesta,
    ambiguedades,
    propuesta: { columnas },
    explicaciones: respuesta.columnas.map((columna) => ({ ordenColumna: columna.ordenColumna, texto: textoBreve(columna.explicacion) })),
    metadatos,
  })
}

// Columnas confirmadas por el operador sobre la copia: misma transformación que el Paso de columnas.
const aplicarColumnasConfirmadas = (datos, entrada, diagnosticos) => {
  proyectarColumnas({
    datos,
    respuesta: { columnas: [...entrada.columnas].map(([ordenColumna, columna]) => ({ ordenColumna, semantica: columna.semantica })) },
    incoherencia: (codigo, mensaje) => diagnosticos.contradiccion('COLUMNAS_CONFIRMADAS_INCOMPLETAS', mensaje || codigo),
    pendiente: (ambito, codigo, mensaje) => diagnosticos.contradiccion('COLUMNAS_CONFIRMADAS_AMBIGUAS', mensaje || codigo),
  })
  return new Map([...entrada.columnas].map(([orden, columna]) => [orden, { semantica: columna.semantica }]))
}

// ── 4. Cantidad y presentación ──
const verificarCantidad = ({ base, entrada, respuesta, metadatos }) => {
  const diagnosticos = crearDiagnosticos()
  const copia = structuredClone(base)
  const decisionesColumna = aplicarColumnasConfirmadas(copia, entrada, diagnosticos)
  const { semanticaCantidad: semantica, ordenColumnaUnidadesPorPresentacion: orden } = respuesta
  let resolucion = null
  if (semantica === 'NO_DETERMINABLE') {
    if (orden !== null) diagnosticos.incoherencia('CANTIDAD_INVALIDA', 'Una cantidad no determinable no puede referenciar una columna')
    else diagnosticos.pendiente('CANTIDAD', 'CANTIDAD_NO_DETERMINADA', 'La IA no determinó qué representa la cantidad impresa')
  } else if (semantica === 'UNIDADES' && orden !== null) {
    diagnosticos.incoherencia('CANTIDAD_INVALIDA', 'Una cantidad en unidades no referencia una columna de presentación')
  } else if (semantica === 'PRESENTACION' && orden !== null && decisionesColumna.get(orden)?.semantica !== 'UNIDADES_POR_PRESENTACION') {
    diagnosticos.contradiccion('CONTRADICE_COLUMNA_CONFIRMADA',
      `La columna ${orden} no fue confirmada como unidades por presentación`, { columnas: [orden] })
  } else {
    resolucion = { version: 2, semanticaCantidad: semantica, ordenColumnaUnidadesPorPresentacion: orden }
  }
  if (entrada.cantidad !== null && resolucion !== null
    && (entrada.cantidad.semanticaCantidad !== resolucion.semanticaCantidad
      || entrada.cantidad.ordenColumnaUnidadesPorPresentacion !== resolucion.ordenColumnaUnidadesPorPresentacion)) {
    diagnosticos.contradiccion('CONTRADICE_CANTIDAD_CONFIRMADA', 'La propuesta difiere de la cantidad que confirmaste')
  }
  const faltantes = new Map((respuesta.renglones ?? []).map((item) => [item.numeroLinea, item]))
  const lineas = []
  for (const linea of copia.lineas.filter((item) => item.tipoLinea === 'ARTICULO')) {
    const local = entrada.articulos.get(linea.numeroLinea)
    const cantidadImpresa = linea.extraido?.cantidad ?? null
    if (resolucion === null) continue
    let unidadesPorPresentacion = null
    let origenUnidades = null
    if (semantica === 'PRESENTACION') {
      const delDocumento = orden === null ? null : decimalPositivoOpcional(celdaDetalle(linea, orden)?.valorDecimal)
      const delProveedor = decimalPositivoOpcional(local.unidadesPorPresentacion)
      const unidades = delDocumento ?? delProveedor
      origenUnidades = delDocumento !== null ? 'COLUMNA_DOCUMENTO' : delProveedor !== null ? 'MAESTRO_PROVEEDOR_ARTICULO' : null
      if (unidades === null) {
        const dato = textoBreve(faltantes.get(linea.numeroLinea)?.datoFaltante)
        diagnosticos.pendiente('CANTIDAD', 'UNIDADES_POR_PRESENTACION_NO_DISPONIBLES',
          `Falta saber cuántas unidades SES trae cada presentación del renglón ${linea.numeroLinea}${dato ? ` (${dato})` : ''}`, [linea.numeroLinea])
        lineas.push({ numeroLinea: linea.numeroLinea, cantidadImpresa, unidadesPorPresentacion: null, origenUnidades: null, cantidadSes: null })
        continue
      }
      unidadesPorPresentacion = decimalAString6(unidades)
    }
    // SES calcula la Cantidad SES con el evaluador existente.
    const cantidad = evaluarCantidadDocumentoCompras({
      cantidadDocumental: cantidadImpresa,
      semanticaCantidad: semantica,
      packVenta: local.packVenta,
      packCompra: null,
      unidadesPorPresentacion,
      relacionProveedorDisponible: false,
    })
    if (cantidad.estado !== 'PROPUESTA') {
      diagnosticos.pendiente('CANTIDAD', 'CANTIDAD_SES_NO_CALCULABLE',
        `SES no pudo calcular la Cantidad SES del renglón ${linea.numeroLinea} (${cantidad.motivo})`, [linea.numeroLinea])
    }
    lineas.push({
      numeroLinea: linea.numeroLinea,
      cantidadImpresa,
      unidadesPorPresentacion,
      origenUnidades,
      cantidadSes: cantidad.estado === 'PROPUESTA' ? cantidad.cantidadSesPropuesta : null,
    })
  }
  const ambiguedades = ambiguedadesPublicas(respuesta.ambiguedades, 'numeroLinea')
  return resultadoEtapa({
    etapa: 'CANTIDAD',
    diagnosticos,
    respuesta,
    ambiguedades,
    propuesta: { resolucionCantidadDocumento: resolucion },
    calculos: { lineas },
    explicaciones: [
      { numeroLinea: null, texto: textoBreve(respuesta.explicacion) },
      ...respuesta.renglones.map((item) => ({ numeroLinea: item.numeroLinea, texto: textoBreve(item.explicacion) })),
    ].filter((item) => item.texto !== ''),
    metadatos,
  })
}

// Propuesta económica de un concepto aceptada tal cual (sólo para conciliar en memoria).
const materializarConceptoEnMemoria = (propuesta) => {
  if (propuesta?.estado !== 'PROPUESTA' || propuesta.resolucionEconomica?.iva == null) return null
  const { precioCosto, ajustePrecisionNeto, iva } = propuesta.resolucionEconomica
  return {
    precioCosto: { ...precioCosto, estado: 'CONFIRMADA', valorUnitarioSesConfirmado: precioCosto.valorUnitarioSesPropuesto },
    ajustePrecisionNeto: { ...ajustePrecisionNeto, estado: 'CONFIRMADA', valorConfirmado: ajustePrecisionNeto.valorPropuesto },
    iva: { ...iva, estado: 'CONFIRMADA', alicuotaConfirmada: iva.alicuotaPropuesta },
  }
}

// ── 5. Economía del detalle ──
const verificarEconomia = ({ base, entrada, respuesta, metadatos, maestrosPorId, tiposIva = [], reglasVigentes = {} }) => {
  const diagnosticos = crearDiagnosticos()
  const copia = structuredClone(base)
  const decisionesColumna = aplicarColumnasConfirmadas(copia, entrada, diagnosticos)
  // Artículos asociados y Cantidad SES confirmados por el operador.
  for (const linea of copia.lineas.filter((item) => item.tipoLinea === 'ARTICULO')) {
    const local = entrada.articulos.get(linea.numeroLinea)
    const cantidadSes = entrada.cantidad.lineas.get(linea.numeroLinea)
    linea.resolucionArticulo = { ...linea.resolucionArticulo, estado: 'RESUELTO', articuloId: local.articuloId, esCombustible: local.esCombustible }
    if (cantidadSes === undefined) {
      diagnosticos.contradiccion('CANTIDAD_NO_CONFIRMADA', `El renglón ${linea.numeroLinea} no tiene Cantidad SES confirmada`, { renglones: [linea.numeroLinea] })
      continue
    }
    linea.resolucionCantidad = { estado: 'CONFIRMADA', cantidadSesPropuesta: cantidadSes, cantidadSesConfirmada: cantidadSes, origen: 'OPERADOR', motivo: null }
  }

  // Roles: los artículos los fijó el operador; la IA decide sólo los renglones no artículo.
  const roles = new Map()
  for (const linea of copia.lineas) {
    if (linea.tipoLinea === 'ARTICULO') roles.set(linea.numeroLinea, { rol: 'ARTICULO', articuloAsociado: null })
  }
  const noArticulos = new Set(copia.lineas.filter((linea) => linea.tipoLinea !== 'ARTICULO').map((linea) => linea.numeroLinea))
  // Alícuotas de IVA de conceptos propuestas por la IA: SES las verifica con el evaluador de conceptos.
  const ivaConceptos = new Map()
  for (const item of respuesta.renglonesNoArticulo) {
    if (roles.has(item.numeroLinea)) {
      diagnosticos.contradiccion('CONTRADICE_ARTICULO_ASOCIADO',
        `La IA trató el renglón ${item.numeroLinea} como no artículo, pero lo asociaste a un artículo`, { renglones: [item.numeroLinea] })
      continue
    }
    if (!noArticulos.has(item.numeroLinea)) {
      diagnosticos.incoherencia('RENGLON_INEXISTENTE', `El renglón ${item.numeroLinea} no existe en el documento`, [item.numeroLinea])
      continue
    }
    roles.set(item.numeroLinea, { rol: item.rol, articuloAsociado: item.articuloAsociado })
    if (item.rol === 'CONCEPTO' && item.alicuotaIva !== null) {
      ivaConceptos.set(item.numeroLinea, decimalAString6(decimalDesde(item.alicuotaIva)))
    } else if (item.rol === 'DESCUENTO_COMERCIAL' && item.alicuotaIva !== null) {
      diagnosticos.incoherencia('ALICUOTA_EN_DESCUENTO', `El descuento del renglón ${item.numeroLinea} no lleva una alícuota propia`, [item.numeroLinea])
    }
  }
  for (const numero of noArticulos) {
    if (!roles.has(numero)) diagnosticos.incoherencia('RENGLON_SIN_DECISION', `El renglón ${numero} no tiene decisión`, [numero])
  }
  const { agrupaciones, hayDescuentos } = proyectarAgrupaciones({
    datos: copia, roles, incoherencia: diagnosticos.incoherencia, pendiente: diagnosticos.pendiente,
  })
  if (agrupaciones !== null) copia.interpretacionDescuentosConfirmada = agrupaciones

  const reglasEconomicas = proyectarReglas({
    datos: copia,
    respuesta: { reglas: { precioCosto: respuesta.precioCosto, impInterno: respuesta.impInterno, icl: respuesta.icl, idc: respuesta.idc } },
    decisionesColumna,
    articulos: entrada.articulos,
    hayDescuentos,
    incoherencia: diagnosticos.incoherencia,
    pendiente: diagnosticos.pendiente,
  })
  // Los tributos de columna que el operador confirmó son decisiones: la IA no los reemplaza.
  for (const [orden, columna] of entrada.columnas) {
    if (columna.tributo === null) continue
    const regla = reglasEconomicas[columna.tributo.destino]
    const encabezado = copia.estructuraColumnasEconomicas.find((item) => item.ordenColumna === orden)?.encabezadoObservado
    if (regla == null || regla.tipo !== 'COLUMNA' || regla.encabezado !== encabezado || regla.magnitud !== columna.tributo.magnitud) {
      diagnosticos.contradiccion('CONTRADICE_TRIBUTO_CONFIRMADO',
        `La propuesta para ${columna.tributo.destino} difiere de la columna ${orden} que confirmaste`, { columnas: [orden] })
    }
  }
  for (const destino of ['IMP_INTERNO', 'ICL', 'IDC']) {
    if (reglasVigentes?.[destino] != null && reglasEconomicas[destino] == null) {
      diagnosticos.pendiente('REGLAS', 'REGLA_VIGENTE_NO_CONTEMPLADA', `Hay una regla vigente de ${destino} que la propuesta no contempla`)
    }
  }

  let propuestasEconomicas = []
  let conciliacionEconomica = null
  if (diagnosticos.incoherencias.length === 0) {
    const datos = { ...copia, interpretacionEconomicaConfirmada: { version: 2, reglas: reglasEconomicas } }
    propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
      datos, reglasEconomicas, maestrosPorId, tiposIva, ivaConceptosDecididos: ivaConceptos,
    })
    const porNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
    for (const propuesta of propuestasEconomicas) {
      if (propuesta.estado !== 'PROPUESTA') {
        diagnosticos.pendiente('ECONOMIA', ivaConceptos.has(propuesta.numeroLinea) ? 'IVA_CONCEPTO_NO_VERIFICADO' : 'EVALUACION_SES_NO_RESUELTA',
          ivaConceptos.has(propuesta.numeroLinea)
            ? `SES no pudo verificar la alícuota de IVA ${ivaConceptos.get(propuesta.numeroLinea)} propuesta para el renglón ${propuesta.numeroLinea} (${propuesta.motivo})`
            : `SES no pudo calcular la economía del renglón ${propuesta.numeroLinea} (${propuesta.motivo})`,
          [propuesta.numeroLinea])
        continue
      }
      const linea = porNumero.get(propuesta.numeroLinea)
      if (linea?.tipoLinea !== 'ARTICULO') continue
      const ajuste = decimalDesde(propuesta.resolucionEconomica.ajustePrecisionNeto.valorPropuesto)
      const cota = decimalDesde(linea.resolucionCantidad.cantidadSesConfirmada).times(PRECISION_UNITARIA).plus(REDONDEO_NETO)
      if (ajuste.abs().greaterThan(cota)) {
        diagnosticos.pendiente('ECONOMIA', 'AJUSTE_PRECISION_NO_EXPLICADO',
          `El costo calculado no explica el neto del renglón ${propuesta.numeroLinea}`, [propuesta.numeroLinea])
      }
    }
    if (!diagnosticos.pendientes.some((item) => ['COLUMNAS', 'CANTIDAD', 'AGRUPACIONES', 'REGLAS', 'ECONOMIA'].includes(item.ambito))) {
      const porLinea = new Map(propuestasEconomicas.map((propuesta) => [propuesta.numeroLinea, propuesta]))
      const conciliable = {
        ...datos,
        lineas: datos.lineas.map((linea) => {
          const propuesta = porLinea.get(linea.numeroLinea)
          if (linea.tipoLinea === 'CONCEPTO') {
            // Sólo en memoria: el concepto evaluado por SES (con su IVA) participa de la conciliación.
            const resolucionEconomica = materializarConceptoEnMemoria(propuesta)
            return resolucionEconomica === null ? linea : { ...linea, resolucionEconomica }
          }
          if (linea.tipoLinea !== 'ARTICULO') return linea
          const resolucionEconomica = materializarPropuestaEconomicaInequivoca(propuesta)
          return resolucionEconomica === null ? linea : { ...linea, resolucionEconomica }
        }),
      }
      conciliacionEconomica = conciliarEconomiaDocumentoCompras({ datos: conciliable, maestrosPorId })
      // ECONOMIA se verifica antes del pie (sin resolucionesPieFactura): si sólo falla la suma de
      // los totales impresos y la explican conceptos globales todavía sin resolver, la comprobación
      // queda diferida al pie y no se atribuye a la propuesta económica.
      if (totalesImpresosDependenDelPie({ datos: conciliable, conciliacion: conciliacionEconomica })) {
        diagnosticos.pendiente('ECONOMIA', 'TOTALES_IMPRESOS_DEPENDEN_DEL_PIE',
          'La suma de los totales impresos de los renglones se podrá comprobar cuando se resuelvan los conceptos globales del pie')
      } else if (conciliacionEconomica?.estado !== 'CONCILIADA') {
        diagnosticos.pendiente('ECONOMIA', 'CONCILIACION_NO_CIERRA',
          'Los importes calculados por SES no concilian con los netos, el IVA o el total del documento')
      }
    }
  }
  const ambiguedades = ambiguedadesPublicas(respuesta.ambiguedades, 'numeroLinea')
  return resultadoEtapa({
    etapa: 'ECONOMIA',
    diagnosticos,
    respuesta,
    ambiguedades,
    propuesta: {
      reglasEconomicas,
      agrupaciones,
      roles: [...roles].filter(([, decision]) => decision.rol !== 'ARTICULO')
        .map(([numeroLinea, decision]) => ({ numeroLinea, ...decision })).sort((a, b) => a.numeroLinea - b.numeroLinea),
      // Sólo las alícuotas que SES verificó (el concepto quedó con una propuesta económica válida).
      ivaConceptos: [...ivaConceptos]
        .filter(([numeroLinea]) => propuestasEconomicas.some((p) => p.numeroLinea === numeroLinea && p.estado === 'PROPUESTA'))
        .map(([numeroLinea, alicuota]) => ({ numeroLinea, alicuota }))
        .sort((a, b) => a.numeroLinea - b.numeroLinea),
    },
    calculos: { propuestasEconomicas, conciliacionEconomica },
    explicaciones: [
      { numeroLinea: null, texto: textoBreve(respuesta.explicacion) },
      ...respuesta.renglonesNoArticulo.map((item) => ({ numeroLinea: item.numeroLinea, texto: textoBreve(item.explicacion) })),
    ].filter((item) => item.texto !== ''),
    metadatos,
  })
}

// Identidades portables de los tributos que la IA clasificó en el pie. Se usan únicamente para
// consultar el mapping local después de validar el contrato; nunca se envían IDs SES al modelo.
export const tributosLogicosRespuestaPie = (base, respuesta) => {
  if (!respuestaEtapaValida('PIE', respuesta)) return []
  const porClave = new Map(conceptosPieDocumento(base).map((concepto) => [concepto.claveConcepto, concepto]))
  return [...new Set(respuesta.conceptos
    .filter((decision) => decision.clasificacion === 'TRIBUTO')
    .map((decision) => derivarTributoLogico(porClave.get(decision.claveConcepto)))
    .filter((clave) => clave != null))]
}

const verificarPie = ({ base, respuesta, metadatos, tributosLocales = new Map() }) => {
  const diagnosticos = crearDiagnosticos()
  const efectosEsperados = {
    ESTRUCTURAL: 'COMPONE_TOTAL',
    TRIBUTO: 'SUMA_AL_TOTAL',
    INFORMACION_ADICIONAL: 'INFORMATIVO',
    PENDIENTE: 'NO_DETERMINABLE',
  }
  for (const concepto of respuesta.conceptos) {
    if (concepto.efecto !== efectosEsperados[concepto.clasificacion]) {
      diagnosticos.pendiente('PIE', 'EFECTO_PIE_INCONSISTENTE',
        `La clasificación y el efecto propuesto para ${concepto.etiquetaSemantica || concepto.claveConcepto} no coinciden`)
    }
  }
  const pie = proyectarPie({
    datos: structuredClone(base),
    respuesta: {
      pie: {
        conceptos: respuesta.conceptos.map(({ claveConcepto, clasificacion, conceptoEstructural }) => ({
          claveConcepto, clasificacion, conceptoEstructural,
        })),
        apariciones: respuesta.apariciones.map(({ orden, clasificacion, conceptoEstructural, claveConcepto }) => ({
          orden, clasificacion, conceptoEstructural, claveConcepto,
        })),
      },
    },
    tributosLocales,
    incoherencia: diagnosticos.incoherencia,
    pendiente: diagnosticos.pendiente,
  })
  const porClave = new Map(respuesta.conceptos.map((concepto) => [concepto.claveConcepto, concepto]))
  const tarjetas = respuesta.apariciones.map((aparicion) => {
    const concepto = aparicion.claveConcepto == null ? null : porClave.get(aparicion.claveConcepto) ?? null
    return {
      orden: aparicion.orden,
      claveConcepto: aparicion.claveConcepto,
      clasificacion: aparicion.clasificacion,
      etiquetaSemantica: concepto?.etiquetaSemantica || (aparicion.conceptoEstructural ?? 'Concepto pendiente'),
      efecto: concepto?.efecto ?? (aparicion.clasificacion === 'ESTRUCTURAL' ? 'COMPONE_TOTAL' : 'NO_DETERMINABLE'),
      explicacion: textoBreve(aparicion.explicacion || concepto?.explicacion),
    }
  })
  return resultadoEtapa({
    etapa: 'PIE',
    diagnosticos,
    respuesta,
    ambiguedades: ambiguedadesPublicas(respuesta.ambiguedades, 'orden'),
    propuesta: {
      resolucionesPieFactura: pie.resolucionesPie,
      interpretacionPieObservadoConfirmada: pie.interpretacionPieObservado,
      tarjetas,
    },
    explicaciones: respuesta.conceptos.map((concepto) => ({
      claveConcepto: concepto.claveConcepto,
      texto: textoBreve(concepto.explicacion),
    })).filter((item) => item.texto !== ''),
    metadatos,
  })
}

export const verificarRespuestaEtapa = ({ etapa, base, entrada, respuesta, metadatos = null, maestrosPorId = new Map(), tiposIva = [], reglasVigentes = {}, tributosLocales = new Map() }) => {
  if (!respuestaEtapaValida(etapa, respuesta)) {
    return {
      etapa,
      estado: ESTADOS_ETAPA_IA.NO_APLICABLE,
      estadoIA: null,
      requiereOperadorIA: null,
      propuesta: null,
      calculos: null,
      explicaciones: [],
      ambiguedades: [],
      incoherencias: [{ codigo: 'RESPUESTA_IA_INVALIDA', mensaje: 'La respuesta de la IA no cumple el contrato de la etapa', renglones: [], columnas: [] }],
      pendientes: [],
      contradicciones: [],
      metadatos,
    }
  }
  if (etapa === 'COLUMNAS') return verificarColumnas({ base, entrada, respuesta, metadatos })
  if (etapa === 'CANTIDAD') return verificarCantidad({ base, entrada, respuesta, metadatos })
  if (etapa === 'PIE') return verificarPie({ base, respuesta, metadatos, tributosLocales })
  return verificarEconomia({ base, entrada, respuesta, metadatos, maestrosPorId, tiposIva, reglasVigentes })
}

// Columnas identificables del documento (para que Review sepa si la propuesta las cubre todas).
export const columnasIdentificablesEtapa = (datos) => columnasDetalleIdentificables(datos).map((columna) => columna.ordenColumna)
