import { construirConceptosPieFactura } from '../../utils/pieFacturaDocumentoCompras.js'
import { decimalDesde } from '../../utils/decimalCompras.js'
import { normalizarEncabezado } from './normalizacion.js'

// Lecturas puras del documento V2 que comparten compatibilidad, proyección y verificación.

export const columnasDetalleDocumento = (datos) => (Array.isArray(datos?.estructuraColumnasDetalle)
  ? datos.estructuraColumnasDetalle : [])
  .map((columna) => ({
    ordenColumna: columna?.ordenColumna,
    encabezadoObservado: columna?.encabezadoObservado,
    encabezado: normalizarEncabezado(columna?.encabezadoObservado),
  }))

export const lineasOrdenadas = (datos) => [...(Array.isArray(datos?.lineas) ? datos.lineas : [])]
  .sort((a, b) => a.numeroLinea - b.numeroLinea)

export const celdaDetalle = (linea, ordenColumna) => (
  Array.isArray(linea?.extraido?.valoresColumnasDetalleObservados)
    ? linea.extraido.valoresColumnasDetalleObservados.find((celda) => celda?.ordenColumna === ordenColumna) ?? null
    : null
)

// ¿La columna contiene algún dato en las líneas? null si el documento no conserva las celdas del
// detalle (documento histórico): en ese caso no puede demostrarse que esté vacía.
export const columnaTieneDatos = (datos, ordenColumna) => {
  const lineas = Array.isArray(datos?.lineas) ? datos.lineas : []
  if (lineas.length === 0 || !lineas.every((linea) => Array.isArray(linea?.extraido?.valoresColumnasDetalleObservados))) {
    return null
  }
  return lineas.some((linea) => {
    const celda = celdaDetalle(linea, ordenColumna)
    return (typeof celda?.valorObservado === 'string' && celda.valorObservado.trim() !== '')
      || celda?.valorDecimal != null
  })
}

export const decimalPositivoOpcional = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null
  try {
    const decimal = decimalDesde(valor)
    return decimal.greaterThan(0) ? decimal : null
  } catch {
    return null
  }
}

export const esConceptoNegativo = (linea) => {
  if (linea?.tipoLinea !== 'CONCEPTO') return false
  try {
    const neto = decimalDesde(linea.extraido?.netoLinea)
    return neto.isNegative() && !neto.isZero()
  } catch {
    return false
  }
}

// Mismo criterio que pieFacturaListoParaRegistrar: un importe vacío o cero no es material.
const importeCero = (importe) => /^[-+]?0*(?:\.0*)?$/.test(String(importe ?? '').trim())

const tributoDeClave = (datos, claveConcepto) => {
  const separador = claveConcepto.lastIndexOf(':')
  const prefijo = claveConcepto.slice(0, separador)
  const indice = Number(claveConcepto.slice(separador + 1))
  const lista = prefijo === 'tributosGlobalesExtraidos'
    ? datos?.tributosGlobalesExtraidos
    : prefijo === 'totalesExtraidos.tributosTotalesExtraidos'
      ? datos?.totalesExtraidos?.tributosTotalesExtraidos
      : null
  return Array.isArray(lista) ? lista[indice] ?? null : null
}

// Conceptos del pie tal como los construye el contrato actual (claves estructurales y posicionales),
// con su identidad portable: conceptoEstructural para los estructurales y etiqueta normalizada
// (descripción o, si falta, código observado) para los tributos posicionales.
export const conceptosPieDocumento = (datos) => construirConceptosPieFactura(datos).map((concepto) => {
  const conceptoEstructural = concepto.claveConcepto.startsWith('ESTRUCTURAL:')
    ? concepto.claveConcepto.slice('ESTRUCTURAL:'.length)
    : null
  const tributo = conceptoEstructural === null ? tributoDeClave(datos, concepto.claveConcepto) : null
  return {
    claveConcepto: concepto.claveConcepto,
    conceptoEstructural,
    etiqueta: tributo === null
      ? ''
      : normalizarEncabezado(tributo.descripcionObservada) || normalizarEncabezado(tributo.codigoObservado),
    importe: concepto.importe,
    material: !importeCero(concepto.importe),
    // Evidencia documental estable del tributo posicional (sin importe), para su identidad portable.
    codigoObservado: tributo?.codigoObservado ?? null,
    descripcionObservada: tributo?.descripcionObservada ?? null,
  }
})

// Vista derivada del pie, sólo en memoria: aplica a una COPIA la semántica estructural que la
// propuesta decidió para conceptos observados que el OCR dejó sin semántica. No muta `datos` y
// nunca reemplaza una semántica ya observada. Sobre esta vista se reutilizan sin cambios
// construirConceptosPieFactura y pieFacturaListoParaRegistrar.
export const aplicarVistaDerivadaPie = (datos, pieObservado = []) => {
  const estructurales = new Map(pieObservado
    .filter((concepto) => concepto.clasificacion === 'ESTRUCTURAL')
    .map((concepto) => [concepto.orden, concepto.conceptoEstructural]))
  if (estructurales.size === 0 || !Array.isArray(datos?.conceptosPieObservados)) return datos
  return {
    ...datos,
    conceptosPieObservados: datos.conceptosPieObservados.map((concepto) => (
      concepto?.semantica == null && estructurales.has(concepto?.orden)
        ? { ...concepto, semantica: estructurales.get(concepto.orden) }
        : concepto
    )),
  }
}

// Semántica estructural de DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO: cada CONCEPTO de neto negativo
// pertenece al ARTICULO inmediatamente anterior, con sólo otros negativos en medio. Devuelve los
// renglones absorbidos por artículo y los negativos sin un artículo así.
export const asociarSiguienteArticulo = (datos) => {
  const lineas = lineasOrdenadas(datos)
  const porArticulo = new Map()
  const sinArticulo = []
  lineas.forEach((linea, indice) => {
    if (!esConceptoNegativo(linea)) return
    let anterior = indice - 1
    while (anterior >= 0 && esConceptoNegativo(lineas[anterior])) anterior -= 1
    const articulo = anterior >= 0 ? lineas[anterior] : null
    if (articulo?.tipoLinea !== 'ARTICULO') {
      sinArticulo.push(linea.numeroLinea)
      return
    }
    porArticulo.set(articulo.numeroLinea, [...(porArticulo.get(articulo.numeroLinea) ?? []), linea.numeroLinea])
  })
  return { porArticulo, sinArticulo }
}
