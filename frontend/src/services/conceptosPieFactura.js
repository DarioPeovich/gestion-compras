import { normalizarDecimalDocumental } from '../utils/decimalDocumentos.js'

export const CONCEPTOS_ESTRUCTURALES_PIE = Object.freeze([
  'NETO_GRAVADO',
  'NETO_NO_GRAVADO',
  'EXENTO',
  'IVA_TOTAL',
  'TOTAL_COMPROBANTE',
])

const CAMPOS_ESTRUCTURALES_PIE = Object.freeze([
  ['netoGravado', 'NETO_GRAVADO', 'Neto gravado'],
  ['netoNoGravado', 'NETO_NO_GRAVADO', 'Neto no gravado'],
  ['exento', 'EXENTO', 'Exento'],
  ['iva', 'IVA_TOTAL', 'IVA'],
  ['total', 'TOTAL_COMPROBANTE', 'Total comprobante'],
])
const IDENTIDADES_ESTRUCTURALES = new Set(
  CAMPOS_ESTRUCTURALES_PIE.map(([, semantica]) => semantica),
)

const textoObservado = (valor) => typeof valor === 'string' && valor.trim() ? valor.trim() : null

const decimalComparablePie = (valor) => {
  const coincidencia = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  if (!coincidencia) return String(valor ?? '')
  const entero = coincidencia[2].replace(/^0+/, '') || '0'
  const fraccion = (coincidencia[3] ?? '').replace(/0+$/, '')
  return `${coincidencia[1]}${entero}${fraccion ? `.${fraccion}` : ''}`
}

const sumarImportesIva = (ivaExtraido) => {
  let suma = 0n
  let encontrado = false
  for (const item of Array.isArray(ivaExtraido) ? ivaExtraido : []) {
    if (item?.importe == null) continue
    const coincidencia = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(String(item.importe).trim())
    if (!coincidencia) return null
    const unidades = BigInt(coincidencia[2]) * 1000000n
      + BigInt((coincidencia[3] ?? '').padEnd(6, '0'))
    suma += coincidencia[1] === '-' ? -unidades : unidades
    encontrado = true
  }
  if (!encontrado) return null
  const signo = suma < 0n ? '-' : ''
  const absoluto = suma < 0n ? -suma : suma
  return `${signo}${absoluto / 1000000n}.${String(absoluto % 1000000n).padStart(6, '0')}`
}

const evidenciasEstructurales = (datos, semantica) => (
  (Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : [])
    .filter((concepto) => concepto?.semantica === semantica)
)

const evidenciaTieneImporte = (evidencia) => (
  normalizarDecimalDocumental(evidencia?.valorDecimal) != null
  || textoObservado(evidencia?.valorObservado) != null
)

const importeEstructuralObservado = (evidencias) => {
  if (evidencias.length === 0) return null
  const importes = evidencias.map((evidencia) => (
    normalizarDecimalDocumental(evidencia?.valorDecimal)
      ?? normalizarDecimalDocumental(evidencia?.valorObservado)
  ))
  if (importes.some((importe) => importe == null)) return null
  const comparables = new Set(importes.map(decimalComparablePie))
  return comparables.size === 1 ? importes[0] : null
}

const claveTributoObservado = (tributo) => [
  textoObservado(tributo?.codigoObservado)?.toUpperCase() ?? '',
  textoObservado(tributo?.descripcionObservada)?.toUpperCase() ?? '',
  decimalComparablePie(tributo?.importe),
].join('|')

export const resolucionesPiePorClave = (datos) => new Map(
  (Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : [])
    .map((resolucion) => [resolucion.claveConcepto, structuredClone(resolucion)]),
)

const identidadEstructuralExplicita = (concepto) => {
  const canonica = concepto.claveConcepto.startsWith('ESTRUCTURAL:')
    ? concepto.claveConcepto.slice('ESTRUCTURAL:'.length)
    : null
  if (IDENTIDADES_ESTRUCTURALES.has(canonica)) return canonica
  const resuelta = concepto.resolucion?.tipoResolucion === 'ESTRUCTURAL'
    ? concepto.resolucion.conceptoEstructural
    : null
  return IDENTIDADES_ESTRUCTURALES.has(resuelta) ? resuelta : null
}

// Las colecciones OCR son proyecciones paralelas de la misma evidencia. Sólo una identidad
// estructural explícita permite agrupar apariciones; texto e importe nunca crean identidad.
const consolidarIdentidadesEstructurales = (conceptos) => {
  const representante = new Map()
  for (const concepto of conceptos) {
    const identidad = identidadEstructuralExplicita(concepto)
    if (identidad == null) continue
    const anterior = representante.get(identidad)
    if (anterior == null || concepto.claveConcepto === `ESTRUCTURAL:${identidad}`) {
      representante.set(identidad, concepto)
    }
  }
  return conceptos.filter((concepto) => {
    const identidad = identidadEstructuralExplicita(concepto)
    return identidad == null || representante.get(identidad) === concepto
  })
}

export const construirConceptosPieFactura = (datos) => {
  const resoluciones = resolucionesPiePorClave(datos)
  const conceptos = []
  const totales = datos?.totalesExtraidos ?? {}

  for (const [campo, semanticaOcr, etiqueta] of CAMPOS_ESTRUCTURALES_PIE) {
    let importe = totales[campo]
    let origenDocumental = `totalesExtraidos.${campo}`
    if (campo === 'iva' && importe == null) {
      importe = sumarImportesIva(datos?.ivaExtraido)
      origenDocumental = 'ivaExtraido[].importe'
    }
    // Una etiqueta sin importe permanece en conceptosPieObservados como evidencia, pero no crea
    // una obligación económica. Los ceros documentales explícitos sí se conservan como concepto.
    const evidencias = importe == null
      ? evidenciasEstructurales(datos, semanticaOcr).filter(evidenciaTieneImporte)
      : []
    if (importe == null && evidencias.length > 0) {
      importe = importeEstructuralObservado(evidencias)
      origenDocumental = 'conceptosPieObservados'
    }
    if (importe == null && evidencias.length === 0) continue
    const evidenciaUnica = evidencias.length === 1 ? evidencias[0] : null
    const claveConcepto = `ESTRUCTURAL:${semanticaOcr}`
    conceptos.push({
      claveConcepto,
      codigoObservado: null,
      descripcionObservada: textoObservado(evidenciaUnica?.etiquetaObservada) ?? etiqueta,
      etiqueta: textoObservado(evidenciaUnica?.etiquetaObservada) ?? etiqueta,
      importe: importe == null ? null : String(importe),
      valorObservado: evidenciaUnica?.valorObservado ?? null,
      importePendiente: importe == null,
      origenDocumental,
      semanticaOcr,
      resolucion: resoluciones.get(claveConcepto) ?? null,
    })
  }

  const firmasDetalladas = new Set()
  const agregarTributos = (tributos, origenDocumental, omitirDuplicados) => {
    for (const [indice, tributo] of (Array.isArray(tributos) ? tributos : []).entries()) {
      if (tributo?.importe == null) continue
      const firma = claveTributoObservado(tributo)
      if (omitirDuplicados && firmasDetalladas.has(firma)) continue
      if (!omitirDuplicados) firmasDetalladas.add(firma)
      const codigoObservado = textoObservado(tributo.codigoObservado)
      const descripcionObservada = textoObservado(tributo.descripcionObservada)
      const claveConcepto = `${origenDocumental}:${indice}`
      conceptos.push({
        claveConcepto,
        codigoObservado,
        descripcionObservada,
        etiqueta: codigoObservado ?? descripcionObservada ?? `Tributo ${indice + 1}`,
        importe: String(tributo.importe),
        origenDocumental,
        semanticaOcr: null,
        resolucion: resoluciones.get(claveConcepto) ?? null,
      })
    }
  }

  agregarTributos(datos?.tributosGlobalesExtraidos, 'tributosGlobalesExtraidos', false)
  agregarTributos(totales.tributosTotalesExtraidos, 'totalesExtraidos.tributosTotalesExtraidos', true)
  return consolidarIdentidadesEstructurales(conceptos)
}

export const importeMaterialPie = (valor) => !/^[-+]?0*(?:\.0*)?$/.test(String(valor ?? '').trim())

export const importeDecimalPieRepresentable = (valor) => {
  const partes = /^-?(\d+)(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  if (!partes) return false
  const enteros = partes[1].replace(/^0+/, '').length || 1
  const decimalesSignificativos = (partes[2] ?? '').replace(/0+$/, '').length
  return enteros <= 8 && decimalesSignificativos <= 6
}

// Concepto del pie sin resolución cuyo importe es un decimal válido exactamente cero: no es material,
// no crea obligación económica y no requiere decisión del operador. Un importe ausente o inválido no
// se considera cero.
export const conceptoPieSinEfectoEconomico = (concepto) => concepto?.resolucion == null
  && importeDecimalPieRepresentable(concepto?.importe)
  && !importeMaterialPie(concepto.importe)
