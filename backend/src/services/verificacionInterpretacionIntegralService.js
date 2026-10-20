import { createHash } from 'node:crypto'

import {
  diagnosticarRespuestaIntegral,
  proyectarInterpretacionIntegral,
  respuestaIntegralValida,
  tributosLogicosClasificadosComoTributo,
  VERSION_CONTRATO_RESPUESTA_INTEGRAL,
} from '../domain/interpretacionFactura/propuestaIntegral.js'
import { conceptosPieDocumento } from '../domain/interpretacionFactura/documento.js'
import { SEMANTICAS_PIE } from '../schemas/comprasDocumentoV2.schema.js'
import { tiposLineaDocumentales } from '../utils/clasificacionRenglonesConfirmada.js'
import { decimalDesde } from '../utils/decimalCompras.js'
import {
  conceptoRequiereResolucionEconomicaV2,
  conciliarEconomiaDocumentoCompras,
  materializarPropuestaEconomicaInequivoca,
  prepararResolucionesEconomicasConMaestros,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'

// Verificación determinística de la interpretación integral propuesta por la IA. Todo lo que hace
// es local y de sólo lectura: proyecta la propuesta sobre una copia del documento, ejecuta los
// evaluadores SES existentes, concilia contra el pie y decide el estado. Nunca persiste nada, nunca
// confirma nada y nunca devuelve la respuesta cruda de la IA ni números aportados por ella.

export const ESTADOS_INTERPRETACION_INTEGRAL = Object.freeze({
  APLICABLE_INTEGRAL: 'APLICABLE_INTEGRAL',
  PARCIAL: 'PARCIAL',
  NO_APLICABLE: 'NO_APLICABLE',
})

export class InterpretacionIntegralPayloadError extends Error {
  constructor() {
    super('La solicitud de interpretación integral no es válida')
    this.name = 'InterpretacionIntegralPayloadError'
    this.status = 400
  }
}

const DECIMAL_POSITIVO_6 = /^(?:0|[1-9]\d{0,7})\.\d{6}$/
// Cota del ajuste de precisión: redondeo del precio unitario SES a seis decimales por cada unidad
// SES más el redondeo del neto impreso a centavos.
const PRECISION_UNITARIA = decimalDesde('0.000001')
const REDONDEO_NETO = decimalDesde('0.01')
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const decimalPositivo6 = (valor) => typeof valor === 'string' && DECIMAL_POSITIVO_6.test(valor) && /[1-9]/.test(valor)
const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const claves = (valor) => (objetoPlano(valor) ? Object.keys(valor).sort().join(',') : '')

// Contexto LOCAL que aporta Review (nunca se envía a la IA): el proveedor y, por artículo asociado,
// los datos del maestro SES que el cálculo de Cantidad SES necesita. No contiene interpretaciones.
//   { proveedorId, articulos: [ { numeroLinea, articuloId, esCombustible: boolean | null,
//                                 packVenta: decimal6 > 0, unidadesPorPresentacion: decimal6 > 0 | null } ] }
export const validarPayloadInterpretacionIntegral = (payload) => {
  if (claves(payload) !== 'articulos,proveedorId'
    || !enteroPositivo(payload.proveedorId)
    || !Array.isArray(payload.articulos)) throw new InterpretacionIntegralPayloadError()
  const vistos = new Set()
  const articulos = new Map()
  for (const item of payload.articulos) {
    if (claves(item) !== 'articuloId,esCombustible,numeroLinea,packVenta,unidadesPorPresentacion'
      || !enteroPositivo(item.numeroLinea) || vistos.has(item.numeroLinea)
      || !enteroPositivo(item.articuloId)
      || ![true, false, null].includes(item.esCombustible)
      || !decimalPositivo6(item.packVenta)
      || !(item.unidadesPorPresentacion === null || decimalPositivo6(item.unidadesPorPresentacion))) {
      throw new InterpretacionIntegralPayloadError()
    }
    vistos.add(item.numeroLinea)
    articulos.set(item.numeroLinea, { ...item })
  }
  return { proveedorId: payload.proveedorId, articulos }
}

// Documento base: el documento V2 sin decisiones humanas previas (resoluciones, reglas,
// interpretaciones y agrupaciones confirmadas). Es lo único que ve la IA y lo que SES proyecta.
const DECISIONES_DOCUMENTO = [
  'resolucionesPieFactura', 'interpretacionDescuentosConfirmada', 'interpretacionEconomicaConfirmada',
  'interpretacionColumnasDetalleConfirmada', 'interpretacionPieObservadoConfirmada', 'resolucionCantidadDocumento',
  'clasificacionRenglonesConfirmada',
]
const DECISIONES_LINEA = ['resolucionCantidad', 'resolucionPresentacion', 'resolucionEconomica', 'actualizacionArticuloProveedor']

// Un dato local puede referir a cualquier renglón existente: si la propuesta no lo clasifica como
// ARTICULO, la proyección lo ignora (con advertencia). El tipo OCR no decide aquí.
// Si el documento ya tiene una clasificación confirmada de renglones, cada renglón vuelve a su
// tipo documental: la reclasificación previa también es una decisión humana.
export const documentoBaseInterpretacionIntegral = (datos, articulos) => {
  const base = structuredClone(datos)
  const documentales = tiposLineaDocumentales(datos)
  for (const clave of DECISIONES_DOCUMENTO) delete base[clave]
  const renglones = new Set()
  for (const linea of base.lineas) {
    for (const clave of DECISIONES_LINEA) delete linea[clave]
    renglones.add(linea.numeroLinea)
    linea.tipoLinea = documentales.get(linea.numeroLinea) ?? linea.tipoLinea
    linea.resolucionArticulo = linea.tipoLinea === 'ARTICULO'
      ? { ...linea.resolucionArticulo, estado: 'PENDIENTE', articuloId: null }
      : {
          estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
        }
  }
  if ([...articulos.keys()].some((numero) => !renglones.has(numero))) throw new InterpretacionIntegralPayloadError()
  return base
}

// Correspondencia LOCAL tributoLogico → IDs SES de la empresa (compras_tributos_mapeo_proveedor),
// con el mismo criterio que la proyección de perfiles: sólo filas activas del proveedor con ambos
// IDs válidos. Sólo lectura.
export const leerTributosLocalesIntegral = async ({ db, proveedorId, tributosLogicos }) => {
  const resultado = new Map()
  for (const tributoLogico of tributosLogicos) {
    const fila = await db.compras_tributos_mapeo_proveedor.findFirst({
      where: { proveedor_id: proveedorId, tributo_logico: tributoLogico, activo: true },
    })
    if (fila && enteroPositivo(fila.tributos_subtabla_id) && enteroPositivo(fila.tributos_roles_id)) {
      resultado.set(tributoLogico, { tributoSesId: fila.tributos_subtabla_id, tributosRolesID: fila.tributos_roles_id })
    }
  }
  return resultado
}

const diagnostico = (codigo, mensaje, renglones = []) => ({ codigo, mensaje, renglones })
const metadatosPublicos = (metadatos) => ({
  modelo: typeof metadatos?.modelo === 'string' ? metadatos.modelo : null,
  razonamiento: typeof metadatos?.razonamiento === 'string' ? metadatos.razonamiento : null,
  contratoVersion: Number.isSafeInteger(metadatos?.contratoVersion)
    ? metadatos.contratoVersion
    : VERSION_CONTRATO_RESPUESTA_INTEGRAL,
  duracionMs: Number.isFinite(metadatos?.duracionMs) ? metadatos.duracionMs : null,
})

export const respuestaIntegralNoAplicable = (bloqueos, metadatos = null) => ({
  estado: ESTADOS_INTERPRETACION_INTEGRAL.NO_APLICABLE,
  aplicable: false,
  requiereOperador: true,
  propuesta: null,
  clasificacionRenglones: [],
  interpretacionPieObservado: null,
  propuestasEconomicas: [],
  conciliacionEconomica: null,
  obligacionesPendientes: [],
  bloqueos,
  advertencias: [],
  metadatos: metadatos === null ? null : metadatosPublicos(metadatos),
})

// Pasos 1-3: forma estricta, referencias/cobertura/partición y proyección. Nunca lanza por el
// contenido de la respuesta: cualquier forma inesperada es NO_APLICABLE.
// La consulta del mapping tributario local ocurre DESPUÉS de validar la respuesta y sólo para lo
// que la IA clasificó como TRIBUTO (`leerTributosLocales(claves)` -> Map). Un error de base se
// propaga; el contenido de la respuesta nunca provoca una excepción.
export const proyectarRespuestaIntegral = async ({ datos, respuesta, articulos, leerTributosLocales }) => {
  const problemasContrato = diagnosticarRespuestaIntegral(respuesta)
  if (problemasContrato.length > 0) {
    const detalle = problemasContrato.slice(0, 3).map(({ ruta, regla }) => `${ruta}: ${regla}`).join(' · ')
    return { noAplicable: [diagnostico('RESPUESTA_IA_INVALIDA', `La respuesta de la IA no cumple el contrato esperado. ${detalle}`)] }
  }
  if (respuesta.estado === 'NO_SE_PUEDE_INFERIR') {
    return { noAplicable: [diagnostico('IA_NO_PUDO_INFERIR', 'La IA informó que no puede inferir la interpretación')] }
  }
  let claves
  try {
    claves = tributosLogicosClasificadosComoTributo({ datos, respuesta })
  } catch {
    return { noAplicable: [diagnostico('VERIFICACION_NO_DISPONIBLE', 'SES no pudo verificar la respuesta de la IA')] }
  }
  const tributosLocales = claves.length === 0 ? new Map() : await leerTributosLocales(claves)
  let proyeccion
  try {
    proyeccion = proyectarInterpretacionIntegral({ datos, respuesta, articulos, tributosLocales })
  } catch {
    return { noAplicable: [diagnostico('VERIFICACION_NO_DISPONIBLE', 'SES no pudo verificar la respuesta de la IA')] }
  }
  if (proyeccion.incoherencias.length > 0) return { noAplicable: proyeccion.incoherencias }
  return { proyeccion }
}

export const proyeccionRequiereCatalogoIva = (proyeccion) => {
  const absorbidos = new Set((proyeccion.agrupaciones?.grupos ?? [])
    .flatMap((grupo) => grupo.renglonesAbsorbidos.map((renglon) => renglon.numeroLinea)))
  return proyeccion.datosProyectados.lineas.some((linea) => conceptoRequiereResolucionEconomicaV2(linea, absorbidos))
}

// Tributos del pie resueltos frente a lo que el total documental deja para ellos. SES no decide qué
// es cada concepto: suma, una vez por concepto y con su signo, los importes que la IA o el operador
// resolvieron como TRIBUTO_SES (con tributo y rol locales), y los compara con el residuo del total.
// El pie puede listar sólo los tributos ajenos al detalle o también repetir los tributos de línea;
// por eso se aceptan exactamente esas dos identidades:
//   residuo sin tributos de línea = total − neto − IVA − tributos de línea documentales
//   residuo con tributos de línea = total − neto − IVA
// Tolerancia: la documental de un centavo por importe impreso sumado (mínimo un centavo).
const TOLERANCIA_IMPORTE_PIE = '0.010000'
export const controlarTributosPieIntegral = ({ datos, conciliacion }) => {
  const resoluciones = new Map((datos.resolucionesPieFactura ?? []).map((resolucion) => [resolucion.claveConcepto, resolucion]))
  const resueltos = conceptosPieDocumento(datos).filter((concepto) => {
    if (concepto.conceptoEstructural !== null || !concepto.material) return false
    const resolucion = resoluciones.get(concepto.claveConcepto)
    return resolucion?.tipoResolucion === 'TRIBUTO_SES'
      && enteroPositivo(resolucion.tributoSesId) && enteroPositivo(resolucion.tributosRolesID)
  })
  const suma = resueltos.reduce((total, concepto) => total.plus(decimalDesde(concepto.importe)), decimalDesde(0))
  const sinTributosLinea = decimalDesde(conciliacion.tributosGlobalesNoDistribuidos)
  const conTributosLinea = sinTributosLinea.plus(decimalDesde(conciliacion.tributosLineaDocumentales))
  const tolerancia = decimalDesde(TOLERANCIA_IMPORTE_PIE).times(Math.max(1, resueltos.length))
  const diferenciaSin = suma.minus(sinTributosLinea)
  const diferenciaCon = suma.minus(conTributosLinea)
  const diferencia = diferenciaSin.abs().lessThanOrEqualTo(diferenciaCon.abs()) ? diferenciaSin : diferenciaCon
  return {
    conceptos: resueltos.map((concepto) => concepto.claveConcepto),
    tributosPieResueltos: suma.toFixed(6),
    residuoSinTributosLinea: sinTributosLinea.toFixed(6),
    residuoConTributosLinea: conTributosLinea.toFixed(6),
    diferencia: diferencia.toFixed(6),
    tolerancia: tolerancia.toFixed(6),
    concilia: diferencia.abs().lessThanOrEqualTo(tolerancia),
  }
}

// Pasos 4-7: evaluadores SES, conciliación y estado. Sólo cálculos de SES llegan a la respuesta.
export const evaluarProyeccionIntegral = ({
  proyeccion, maestrosPorId, tiposIva = [], metadatos = null, reglasVigentes = {},
}) => {
  const pendientes = [...proyeccion.pendientes]
  const pendiente = (ambito, codigo, mensaje, renglones = []) => pendientes.push({ ambito, codigo, mensaje, renglones })
  // Al confirmar, las reglas propuestas se aplican sobre las vigentes (proveedor y capas
  // documentales). Un destino que la propuesta deja al maestro SES pero que una regla vigente
  // gobierna se calcularía distinto de lo verificado: queda como obligación del operador.
  const tiposArticulo = proyeccion.datosProyectados.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea) => linea.resolucionArticulo?.esCombustible ?? null)
  const destinoRelevante = {
    IMP_INTERNO: tiposArticulo.some((tipo) => tipo !== true),
    ICL: tiposArticulo.some((tipo) => tipo !== false),
    IDC: tiposArticulo.some((tipo) => tipo !== false),
  }
  for (const destino of ['IMP_INTERNO', 'ICL', 'IDC']) {
    if (reglasVigentes?.[destino] != null && proyeccion.reglasEconomicas[destino] == null && destinoRelevante[destino]) {
      pendiente('REGLAS', 'REGLA_VIGENTE_NO_CONTEMPLADA',
        `Hay una regla vigente de ${destino} que la interpretación propuesta no contempla`)
    }
  }
  let propuestasEconomicas = []
  let conciliacionEconomica = null
  try {
    const datos = {
      ...proyeccion.datosProyectados,
      // Sólo en memoria, para que las tolerancias documentales usen la misma regla que se propone.
      interpretacionEconomicaConfirmada: { version: 2, reglas: proyeccion.reglasEconomicas },
    }
    propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
      datos, reglasEconomicas: proyeccion.reglasEconomicas, maestrosPorId, tiposIva,
    })
    const lineasPorNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
    for (const propuesta of propuestasEconomicas) {
      if (propuesta.estado !== 'PROPUESTA') {
        pendiente('ECONOMIA', 'EVALUACION_SES_NO_RESUELTA',
          `SES no pudo calcular la economía del renglón ${propuesta.numeroLinea} (${propuesta.motivo})`, [propuesta.numeroLinea])
        continue
      }
      // El ajuste de precisión sólo puede cubrir redondeos: si es mayor, el precio propuesto no
      // explica el neto del renglón (por ejemplo, una fórmula o una magnitud equivocadas).
      const linea = lineasPorNumero.get(propuesta.numeroLinea)
      if (linea?.tipoLinea !== 'ARTICULO') continue
      const ajuste = decimalDesde(propuesta.resolucionEconomica.ajustePrecisionNeto.valorPropuesto)
      const cota = decimalDesde(linea.resolucionCantidad.cantidadSesConfirmada).times(PRECISION_UNITARIA).plus(REDONDEO_NETO)
      if (ajuste.abs().greaterThan(cota)) {
        pendiente('ECONOMIA', 'AJUSTE_PRECISION_NO_EXPLICADO',
          `El precio calculado no explica el neto del renglón ${propuesta.numeroLinea}`, [propuesta.numeroLinea])
      }
    }
    const lineasPendientes = pendientes.some((item) => ['COLUMNAS', 'CANTIDAD', 'LINEAS', 'AGRUPACIONES', 'REGLAS', 'ECONOMIA']
      .includes(item.ambito))
    if (!lineasPendientes) {
      // Conciliación con netos, IVA y total documental sobre resoluciones materializadas en memoria.
      const porLinea = new Map(propuestasEconomicas.map((propuesta) => [propuesta.numeroLinea, propuesta]))
      const conciliable = {
        ...datos,
        lineas: datos.lineas.map((linea) => {
          if (linea.tipoLinea !== 'ARTICULO') return linea
          const resolucionEconomica = materializarPropuestaEconomicaInequivoca(porLinea.get(linea.numeroLinea))
          return resolucionEconomica === null ? linea : { ...linea, resolucionEconomica }
        }),
      }
      conciliacionEconomica = conciliarEconomiaDocumentoCompras({ datos: conciliable, maestrosPorId })
      if (conciliacionEconomica?.estado !== 'CONCILIADA') {
        pendiente('ECONOMIA', 'CONCILIACION_NO_CIERRA',
          'Los importes calculados por SES no concilian con los netos, el IVA o el total del documento')
      } else if (decimalDesde(conciliacionEconomica.tributosGlobalesNoDistribuidos)
        .lessThan(decimalDesde(conciliacionEconomica.toleranciaTotal).negated())) {
        // El total no deja lugar a los tributos de línea calculados: su magnitud no es la impresa.
        pendiente('ECONOMIA', 'TRIBUTOS_LINEA_EXCEDEN_TOTAL',
          'Los tributos de línea calculados por SES exceden lo que el total del documento permite')
      } else if (!pendientes.some((item) => item.ambito === 'PIE')) {
        // Con el pie completamente resuelto, sus tributos deben explicar el residuo del total.
        const tributosPie = controlarTributosPieIntegral({ datos: proyeccion.datosProyectados, conciliacion: conciliacionEconomica })
        conciliacionEconomica = { ...conciliacionEconomica, tributosPie }
        if (!tributosPie.concilia) {
          pendiente('ECONOMIA', 'TRIBUTOS_PIE_NO_CONCILIAN',
            'Los tributos del pie resueltos no concilian con lo que el total del documento deja para ellos')
        }
      }
    }
  } catch {
    return respuestaIntegralNoAplicable(
      [diagnostico('VERIFICACION_NO_DISPONIBLE', 'SES no pudo verificar la respuesta de la IA')], metadatos,
    )
  }

  const integral = pendientes.length === 0
  return {
    estado: integral ? ESTADOS_INTERPRETACION_INTEGRAL.APLICABLE_INTEGRAL : ESTADOS_INTERPRETACION_INTEGRAL.PARCIAL,
    aplicable: integral,
    requiereOperador: !integral,
    propuesta: proyeccion.propuesta,
    clasificacionRenglones: proyeccion.clasificacionRenglones,
    interpretacionPieObservado: proyeccion.interpretacionPieObservado,
    propuestasEconomicas,
    conciliacionEconomica,
    obligacionesPendientes: pendientes,
    bloqueos: pendientes.map(({ codigo, mensaje, renglones }) => diagnostico(codigo, mensaje, renglones)),
    advertencias: [...proyeccion.advertencias],
    metadatos: metadatos === null ? null : metadatosPublicos(metadatos),
  }
}

// ═════════════ Borrador de una propuesta PARCIAL y reverificación sin IA ═════════════
// Una propuesta PARCIAL corregible vuelve a Review como un borrador transitorio: las decisiones
// estructuradas de la IA (sin texto libre, controles ni importes suyos), la huella de los insumos
// con que se verificó y las referencias exactas de lo que el operador puede corregir. La
// reverificación aplica las correcciones del operador sólo en memoria y repite la misma
// verificación determinística. Nunca consulta a la IA ni escribe en la base.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
const textoNoVacio = (valor) => typeof valor === 'string' && valor.trim() !== ''
const CLASIFICACIONES_CORREGIBLES = Object.freeze(['ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL'])

export class ReverificacionIntegralError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'ReverificacionIntegralError'
    this.status = status
  }
}

// Huella de los insumos con que se verificó: evidencia documental (la que construye la
// interpretación integral desde el documento base), versión del documento, proveedor local y
// artículos asociados. La calcula siempre el backend.
export const construirHuellaInsumosIntegral = ({ documentoId, actualizadoEn, evidencia, proveedorId, articulos }) => sha256(JSON.stringify({
  version: 1,
  documentoId,
  actualizadoEn: actualizadoEn instanceof Date ? actualizadoEn.toISOString() : String(actualizadoEn ?? ''),
  evidencia: sha256(JSON.stringify(evidencia)),
  proveedorId,
  articulos: [...articulos.values()]
    .map((item) => ({
      numeroLinea: item.numeroLinea,
      articuloId: item.articuloId,
      esCombustible: item.esCombustible,
      packVenta: item.packVenta,
      unidadesPorPresentacion: item.unidadesPorPresentacion,
    }))
    .sort((a, b) => a.numeroLinea - b.numeroLinea),
}))

// Decisiones portables de la respuesta de la IA: sólo estructura. La descripción y las referencias
// de una ambigüedad (texto libre) y los controles (importes de la IA) no se conservan; el ámbito de
// cada ambigüedad sí, para que la reverificación mantenga los mismos pendientes no corregibles.
export const decisionesPortablesIntegral = (respuesta) => structuredClone({
  estado: respuesta.estado,
  requiereOperador: respuesta.requiereOperador,
  ambiguedades: respuesta.ambiguedades.map((ambiguedad) => ({ ambito: ambiguedad.ambito })),
  columnas: respuesta.columnas,
  cantidad: respuesta.cantidad,
  renglones: respuesta.renglones,
  reglas: respuesta.reglas,
  pie: respuesta.pie,
})

// Respuesta canónica reconstruida desde decisiones portables; se valida igual que la de la IA.
export const respuestaDesdeDecisionesIntegrales = (decisiones) => {
  if (claves(decisiones) !== 'ambiguedades,cantidad,columnas,estado,pie,reglas,renglones,requiereOperador'
    || !Array.isArray(decisiones.ambiguedades)
    || !decisiones.ambiguedades.every((item) => claves(item) === 'ambito')) {
    throw new ReverificacionIntegralError('Las decisiones de la interpretación integral no son válidas')
  }
  const respuesta = {
    ...structuredClone(decisiones),
    ambiguedades: decisiones.ambiguedades.map((item) => ({ ambito: item.ambito, descripcion: '', referencias: [] })),
    controles: [],
  }
  if (!respuestaIntegralValida(respuesta)) {
    throw new ReverificacionIntegralError('Las decisiones de la interpretación integral no son válidas')
  }
  return respuesta
}

// Pendientes corregibles públicos: los tributos sin correspondencia local se agrupan por
// tributoLogico; cada referencia lleva las apariciones del pie vinculadas explícitamente por la
// decisión (claveConcepto), nunca buscadas por texto ni posición.
export const pendientesCorregiblesIntegrales = ({ corregibles, respuesta }) => {
  const aparicionesDe = (clavesConcepto) => respuesta.pie.apariciones
    .filter((aparicion) => aparicion.claveConcepto !== null && clavesConcepto.includes(aparicion.claveConcepto))
    .map((aparicion) => aparicion.orden)
    .sort((a, b) => a - b)
  const tributos = new Map()
  const otros = []
  for (const referencia of corregibles) {
    if (referencia.tipo === 'TRIBUTO_LOCAL') {
      const actual = tributos.get(referencia.tributoLogico) ?? []
      if (!actual.includes(referencia.claveConcepto)) actual.push(referencia.claveConcepto)
      tributos.set(referencia.tributoLogico, actual)
    } else if (referencia.tipo === 'PIE_CONCEPTO') {
      otros.push({
        tipo: 'PIE_CONCEPTO',
        claveConcepto: referencia.claveConcepto,
        codigo: referencia.codigo,
        decisionIA: {
          clasificacion: referencia.decision.clasificacion,
          conceptoEstructural: referencia.decision.conceptoEstructural,
        },
        aparicionesVinculadas: aparicionesDe([referencia.claveConcepto]),
      })
    } else if (referencia.tipo === 'PIE_APARICION') {
      otros.push({
        tipo: 'PIE_APARICION',
        orden: referencia.orden,
        codigo: referencia.codigo,
        decisionIA: {
          clasificacion: referencia.decision.clasificacion,
          conceptoEstructural: referencia.decision.conceptoEstructural,
          claveConcepto: referencia.decision.claveConcepto,
        },
      })
    }
  }
  return [
    ...[...tributos].map(([tributoLogico, clavesConcepto]) => ({
      tipo: 'TRIBUTO_LOCAL',
      tributoLogico,
      clavesConcepto: [...clavesConcepto].sort(),
      aparicionesVinculadas: aparicionesDe(clavesConcepto),
    })),
    ...otros,
  ]
}

export const CORRECCIONES_OPERADOR_VACIAS = Object.freeze({ tributosLocales: [], pieConceptos: [], pieApariciones: [] })

export const construirBorradorIntegral = ({
  documentoId, huellaInsumos, decisiones, corregibles, respuesta, correccionesOperador = CORRECCIONES_OPERADOR_VACIAS,
}) => ({
  version: 1,
  documentoId,
  huellaInsumos,
  decisiones: structuredClone(decisiones),
  correccionesOperador: structuredClone(correccionesOperador),
  pendientesCorregibles: pendientesCorregiblesIntegrales({ corregibles, respuesta }),
})

// ── Payload de reverificación ──
const decisionPieCorregidaValida = (decision) => CLASIFICACIONES_CORREGIBLES.includes(decision.clasificacion)
  && (decision.clasificacion === 'ESTRUCTURAL'
    ? SEMANTICAS_PIE.includes(decision.conceptoEstructural) && decision.conceptoEstructural !== 'TOTAL_COMPROBANTE'
    : decision.conceptoEstructural === null)

export const validarPayloadReverificacionIntegral = (payload) => {
  const invalido = () => new ReverificacionIntegralError('La solicitud de reverificación no es válida')
  if (claves(payload) !== 'articulos,correccionesOperador,decisiones,huellaInsumos,proveedorId'
    || !/^[0-9a-f]{64}$/.test(payload.huellaInsumos ?? '')) throw invalido()
  let entrada
  try {
    entrada = validarPayloadInterpretacionIntegral({ proveedorId: payload.proveedorId, articulos: payload.articulos })
  } catch {
    throw invalido()
  }
  const correcciones = payload.correccionesOperador
  if (claves(correcciones) !== 'pieApariciones,pieConceptos,tributosLocales'
    || ![correcciones.tributosLocales, correcciones.pieConceptos, correcciones.pieApariciones].every(Array.isArray)) {
    throw invalido()
  }
  const repetidos = (lista, clave) => new Set(lista.map(clave)).size !== lista.length
  const tributosLocales = correcciones.tributosLocales.map((item) => {
    if (claves(item) !== 'tributoLogico,tributoSesId,tributosRolesID' || !textoNoVacio(item.tributoLogico)
      || !enteroPositivo(item.tributoSesId) || !enteroPositivo(item.tributosRolesID)) throw invalido()
    return { tributoLogico: item.tributoLogico, tributoSesId: item.tributoSesId, tributosRolesID: item.tributosRolesID }
  })
  const pieConceptos = correcciones.pieConceptos.map((item) => {
    if (claves(item) !== 'clasificacion,claveConcepto,conceptoEstructural' || !textoNoVacio(item.claveConcepto)
      || !decisionPieCorregidaValida(item)) throw invalido()
    return { claveConcepto: item.claveConcepto, clasificacion: item.clasificacion, conceptoEstructural: item.conceptoEstructural }
  })
  const pieApariciones = correcciones.pieApariciones.map((item) => {
    if (claves(item) !== 'clasificacion,claveConcepto,conceptoEstructural,orden' || !enteroPositivo(item.orden)
      || !decisionPieCorregidaValida(item) || !(item.claveConcepto === null || textoNoVacio(item.claveConcepto))) {
      throw invalido()
    }
    return {
      orden: item.orden, clasificacion: item.clasificacion, conceptoEstructural: item.conceptoEstructural, claveConcepto: item.claveConcepto,
    }
  })
  if (repetidos(tributosLocales, (item) => item.tributoLogico) || repetidos(pieConceptos, (item) => item.claveConcepto)
    || repetidos(pieApariciones, (item) => item.orden)) {
    throw new ReverificacionIntegralError('Hay correcciones duplicadas para una misma referencia')
  }
  return {
    ...entrada,
    huellaInsumos: payload.huellaInsumos,
    decisiones: payload.decisiones,
    correcciones: { tributosLocales, pieConceptos, pieApariciones },
  }
}

// Correcciones del pie sólo en memoria. La decisión del operador sobre un concepto se aplica
// también, estructuralmente, a las apariciones que la decisión de la IA ya vinculaba a ese
// concepto (claveConcepto): misma clasificación y concepto estructural, sin elegir semántica nueva
// ni tocar apariciones no vinculadas. Una corrección explícita de esas apariciones contradiría la
// del concepto y se rechaza.
export const aplicarCorreccionesPieIntegral = ({ respuesta, pieConceptos, pieApariciones }) => {
  const corregida = structuredClone(respuesta)
  const porConcepto = new Map(pieConceptos.map((item) => [item.claveConcepto, item]))
  const porOrden = new Map(pieApariciones.map((item) => [item.orden, item]))
  corregida.pie.conceptos = corregida.pie.conceptos.map((decision) => {
    const correccion = porConcepto.get(decision.claveConcepto)
    return correccion
      ? { claveConcepto: decision.claveConcepto, clasificacion: correccion.clasificacion, conceptoEstructural: correccion.conceptoEstructural }
      : decision
  })
  corregida.pie.apariciones = corregida.pie.apariciones.map((aparicion) => {
    const delConcepto = aparicion.claveConcepto === null ? null : porConcepto.get(aparicion.claveConcepto)
    if (delConcepto && porOrden.has(aparicion.orden)) {
      throw new ReverificacionIntegralError(
        `La aparición ${aparicion.orden} sigue la corrección de su concepto y no puede corregirse por separado`,
      )
    }
    if (delConcepto) {
      return {
        orden: aparicion.orden,
        clasificacion: delConcepto.clasificacion,
        conceptoEstructural: delConcepto.conceptoEstructural,
        claveConcepto: delConcepto.clasificacion === 'ESTRUCTURAL' ? null : aparicion.claveConcepto,
      }
    }
    const correccion = porOrden.get(aparicion.orden)
    return correccion ? { ...correccion } : aparicion
  })
  return corregida
}
