import { COMPRAS_DOCUMENTO_V2_ENUMS, SEMANTICAS_PIE } from '../../schemas/comprasDocumentoV2.schema.js'
import {
  normalizarReglasEconomicasParciales,
  ReglasEconomicasTransitoriasError,
} from '../../utils/reglasEconomicasGramatica.js'
import { interpretacionDescuentosEstructuraValida } from '../../utils/descuentosComercialesAbsorbidos.js'
import {
  CATEGORIA_FACTURA,
  DECIMAL_CANONICO_6,
  InterpretacionFacturaError,
  ORIGENES_INTERPRETACION,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  clavesExactas,
  congelarProfundo,
  objetoPlano,
} from './normalizacion.js'

// PropuestaInterpretacionFactura (versión 1): proyección CONCRETA de una interpretación para el
// documento actual. No confirma nada (`confirmada` es siempre false) y no contiene resultados
// inventados: sólo referencia órdenes de columna y números de renglón reales del documento y usa
// los contratos que ya consume Review. El origen es metadata de auditoría; no cambia su forma.
//
// {
//   version: 1, categoria: 'FACTURA', origen: 'DOCUMENTO'|'LOCAL'|'GLOBAL'|'IA', confirmada: false,
//   columnasDetalle: [ { ordenColumna, semantica } ],         // interpretacionColumnasDetalleConfirmada
//   resolucionCantidadDocumento: { version: 2, ... } | null,  // contrato actual
//   reglasEconomicas: { PRECIO_COSTO?, IMP_INTERNO?, ICL?, IDC? },  // encabezados REALES
//   lineas: [ { numeroLinea, cantidadSes: decimal6 | null,
//               presentacion: { unidadesPorPresentacion, packVenta, origen } | null } ],
//   agrupaciones: interpretacionDescuentosConfirmada | null,
//   resolucionesPie: [ resolución de pie actual ],
//   pieObservado: [ { orden, clasificacion: 'ESTRUCTURAL'|'INFORMACION_ADICIONAL'|'TRIBUTO',
//                     conceptoEstructural | null, tributoLogico | null } ],
//     interpretación de conceptos de conceptosPieObservados (por su `orden` real) que el OCR dejó
//     sin semántica; Review la aplica como vista derivada sin mutar el documento.
//   pendientes: [ 'LINEAS' | 'AGRUPACIONES' | 'PIE' ],        // partes aún no proyectadas
//   advertencias: [ { codigo, mensaje, renglones } ],
//   bloqueos: [ { codigo, mensaje, renglones } ],
// }

export const PARTES_PENDIENTES_PROPUESTA = Object.freeze(['LINEAS', 'AGRUPACIONES', 'PIE'])
const SEMANTICAS_COLUMNA = new Set([...COMPRAS_DOCUMENTO_V2_ENUMS.semanticasColumnaDetalle, 'NO_APLICA'])
const ORIGENES_PRESENTACION = ['COLUMNA_DOCUMENTO', 'MAESTRO_PROVEEDOR_ARTICULO', 'OPERADOR']

const rechazar = (codigo, motivos) => {
  throw new InterpretacionFacturaError(codigo, motivos)
}
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const distintoDeCero = (valor) => typeof valor === 'string' && /[1-9]/.test(valor)

const normalizarColumnasDetalle = (columnas) => {
  if (!Array.isArray(columnas)) rechazar('COLUMNAS_INVALIDAS', ['columnasDetalle'])
  const ordenes = new Set()
  return columnas.map((columna, indice) => {
    if (!clavesExactas(columna, ['ordenColumna', 'semantica'])
      || !enteroPositivo(columna.ordenColumna)
      || !SEMANTICAS_COLUMNA.has(columna.semantica)
      || ordenes.has(columna.ordenColumna)) rechazar('COLUMNAS_INVALIDAS', [`columnasDetalle[${indice}]`])
    ordenes.add(columna.ordenColumna)
    return { ordenColumna: columna.ordenColumna, semantica: columna.semantica }
  })
}

const normalizarResolucionCantidad = (resolucion) => {
  if (resolucion === null) return null
  const claves = objetoPlano(resolucion) ? Object.keys(resolucion).sort().join(',') : ''
  if (claves === 'semanticaCantidad'
    && ['UNIDADES', 'PACK'].includes(resolucion.semanticaCantidad)) {
    return { semanticaCantidad: resolucion.semanticaCantidad }
  }
  const orden = resolucion?.ordenColumnaUnidadesPorPresentacion
  if (claves === 'ordenColumnaUnidadesPorPresentacion,semanticaCantidad,version'
    && resolucion.version === 2
    && ['UNIDADES', 'PRESENTACION', 'OTRA'].includes(resolucion.semanticaCantidad)
    && (resolucion.semanticaCantidad === 'PRESENTACION' ? enteroPositivo(orden) : orden === null)) {
    return {
      version: 2,
      semanticaCantidad: resolucion.semanticaCantidad,
      ordenColumnaUnidadesPorPresentacion: orden,
    }
  }
  return rechazar('CANTIDAD_INVALIDA', ['resolucionCantidadDocumento'])
}

const normalizarReglasConcretas = (reglas) => {
  try {
    // Misma validación que el evaluador actual; los encabezados son los reales del documento.
    return normalizarReglasEconomicasParciales(reglas)
  } catch (error) {
    if (error instanceof ReglasEconomicasTransitoriasError) rechazar('REGLAS_INVALIDAS', ['reglasEconomicas'])
    throw error
  }
}

const normalizarLineas = (lineas) => {
  if (!Array.isArray(lineas)) rechazar('LINEAS_INVALIDAS', ['lineas'])
  const numeros = new Set()
  return lineas.map((linea, indice) => {
    const ruta = `lineas[${indice}]`
    if (!clavesExactas(linea, ['cantidadSes', 'numeroLinea', 'presentacion'])
      || !enteroPositivo(linea.numeroLinea) || numeros.has(linea.numeroLinea)
      || !(linea.cantidadSes === null
        || (DECIMAL_CANONICO_6.test(linea.cantidadSes) && distintoDeCero(linea.cantidadSes)))) {
      rechazar('LINEAS_INVALIDAS', [ruta])
    }
    numeros.add(linea.numeroLinea)
    const presentacion = linea.presentacion
    if (presentacion !== null && !(clavesExactas(presentacion, ['origen', 'packVenta', 'unidadesPorPresentacion'])
      && ORIGENES_PRESENTACION.includes(presentacion.origen)
      && DECIMAL_CANONICO_6.test(presentacion.packVenta) && distintoDeCero(presentacion.packVenta)
      && DECIMAL_CANONICO_6.test(presentacion.unidadesPorPresentacion)
      && distintoDeCero(presentacion.unidadesPorPresentacion))) {
      rechazar('LINEAS_INVALIDAS', [`${ruta}.presentacion`])
    }
    return {
      numeroLinea: linea.numeroLinea,
      cantidadSes: linea.cantidadSes,
      presentacion: presentacion === null ? null : { ...presentacion },
    }
  })
}

// Espejo estructural de la validación de `resolucionesPieFactura` del documento (no se confirma
// nada aquí: sólo se exige que la forma sea la que Review ya persiste).
const normalizarResolucionesPie = (resoluciones) => {
  if (!Array.isArray(resoluciones)) rechazar('PIE_INVALIDO', ['resolucionesPie'])
  const claves = new Set()
  return resoluciones.map((resolucion, indice) => {
    const ruta = `resolucionesPie[${indice}]`
    const firma = objetoPlano(resolucion) ? Object.keys(resolucion).sort().join(',') : ''
    if (!['claveConcepto,conceptoEstructural,tipoResolucion,tributoSesId',
      'claveConcepto,conceptoEstructural,tipoResolucion,tributoSesId,tributosRolesID'].includes(firma)
      || typeof resolucion.claveConcepto !== 'string'
      || resolucion.claveConcepto.trim() !== resolucion.claveConcepto
      || resolucion.claveConcepto.length < 1 || resolucion.claveConcepto.length > 200
      || claves.has(resolucion.claveConcepto)) rechazar('PIE_INVALIDO', [ruta])
    claves.add(resolucion.claveConcepto)
    const rolNulo = !Object.hasOwn(resolucion, 'tributosRolesID') || resolucion.tributosRolesID === null
    const idOpcional = (valor) => valor === null || enteroPositivo(valor)
    const estructural = resolucion.tipoResolucion === 'ESTRUCTURAL'
      && SEMANTICAS_PIE.includes(resolucion.conceptoEstructural)
      && resolucion.tributoSesId === null && rolNulo
    const tributo = resolucion.tipoResolucion === 'TRIBUTO_SES'
      && resolucion.conceptoEstructural === null
      && idOpcional(resolucion.tributoSesId)
      && (rolNulo || enteroPositivo(resolucion.tributosRolesID))
    const informacion = resolucion.tipoResolucion === 'INFORMACION_ADICIONAL'
      && resolucion.conceptoEstructural === null && resolucion.tributoSesId === null
      && Object.hasOwn(resolucion, 'tributosRolesID') && resolucion.tributosRolesID === null
    if (!estructural && !tributo && !informacion) rechazar('PIE_INVALIDO', [ruta])
    return { ...resolucion }
  })
}

const normalizarPieObservado = (conceptos) => {
  if (!Array.isArray(conceptos)) rechazar('PIE_INVALIDO', ['pieObservado'])
  const ordenes = new Set()
  return conceptos.map((concepto, indice) => {
    const ruta = `pieObservado[${indice}]`
    const forma = clavesExactas(concepto, ['clasificacion', 'conceptoEstructural', 'orden', 'tributoLogico'])
      && enteroPositivo(concepto.orden) && !ordenes.has(concepto.orden)
    const coherente = forma && (
      (concepto.clasificacion === 'ESTRUCTURAL' && SEMANTICAS_PIE.includes(concepto.conceptoEstructural)
        && concepto.tributoLogico === null)
      || (concepto.clasificacion === 'INFORMACION_ADICIONAL' && concepto.conceptoEstructural === null
        && concepto.tributoLogico === null)
      || (concepto.clasificacion === 'TRIBUTO' && concepto.conceptoEstructural === null
        && typeof concepto.tributoLogico === 'string' && /^[A-Z][A-Z0-9_]{0,59}$/.test(concepto.tributoLogico)))
    if (!coherente) rechazar('PIE_INVALIDO', [ruta])
    ordenes.add(concepto.orden)
    return { ...concepto }
  })
}

const normalizarDiagnosticos = (lista, nombre) => {
  if (!Array.isArray(lista)) rechazar('DIAGNOSTICO_INVALIDO', [nombre])
  return lista.map((item, indice) => {
    if (!clavesExactas(item, ['codigo', 'mensaje', 'renglones'])
      || typeof item.codigo !== 'string' || item.codigo === ''
      || typeof item.mensaje !== 'string' || item.mensaje === ''
      || !Array.isArray(item.renglones) || !item.renglones.every(enteroPositivo)) {
      rechazar('DIAGNOSTICO_INVALIDO', [`${nombre}[${indice}]`])
    }
    return { codigo: item.codigo, mensaje: item.mensaje, renglones: [...item.renglones] }
  })
}

export const validarYNormalizarPropuesta = (entrada) => {
  if (!clavesExactas(entrada, [
    'advertencias', 'agrupaciones', 'bloqueos', 'categoria', 'columnasDetalle', 'confirmada',
    'lineas', 'origen', 'pendientes', 'pieObservado', 'reglasEconomicas', 'resolucionCantidadDocumento',
    'resolucionesPie', 'version',
  ])) rechazar('ESTRUCTURA_INVALIDA', ['propuesta'])
  if (entrada.version !== VERSION_CONTRATO_INTERPRETACION_FACTURA) {
    rechazar('VERSION_NO_SOPORTADA', [String(entrada.version)])
  }
  if (entrada.categoria !== CATEGORIA_FACTURA) rechazar('CATEGORIA_NO_SOPORTADA', [String(entrada.categoria)])
  if (!ORIGENES_INTERPRETACION.includes(entrada.origen)) rechazar('ORIGEN_INVALIDO', [String(entrada.origen)])
  // Una propuesta nunca es una decisión confirmada.
  if (entrada.confirmada !== false) rechazar('PROPUESTA_NO_PUEDE_ESTAR_CONFIRMADA', ['confirmada'])
  if (!Array.isArray(entrada.pendientes)
    || !entrada.pendientes.every((parte) => PARTES_PENDIENTES_PROPUESTA.includes(parte))
    || new Set(entrada.pendientes).size !== entrada.pendientes.length) {
    rechazar('PENDIENTES_INVALIDOS', ['pendientes'])
  }
  if (entrada.agrupaciones !== null && !(
    interpretacionDescuentosEstructuraValida(entrada.agrupaciones)
  )) rechazar('AGRUPACIONES_INVALIDAS', ['agrupaciones'])

  return congelarProfundo({
    version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
    categoria: CATEGORIA_FACTURA,
    origen: entrada.origen,
    confirmada: false,
    columnasDetalle: normalizarColumnasDetalle(entrada.columnasDetalle),
    resolucionCantidadDocumento: normalizarResolucionCantidad(entrada.resolucionCantidadDocumento),
    reglasEconomicas: normalizarReglasConcretas(entrada.reglasEconomicas),
    lineas: normalizarLineas(entrada.lineas),
    agrupaciones: entrada.agrupaciones === null ? null : structuredClone(entrada.agrupaciones),
    resolucionesPie: normalizarResolucionesPie(entrada.resolucionesPie),
    pieObservado: normalizarPieObservado(entrada.pieObservado),
    pendientes: [...entrada.pendientes],
    advertencias: normalizarDiagnosticos(entrada.advertencias, 'advertencias'),
    bloqueos: normalizarDiagnosticos(entrada.bloqueos, 'bloqueos'),
  })
}
