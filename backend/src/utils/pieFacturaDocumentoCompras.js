import { normalizarDecimalDocumental } from './decimalCompras.js'

// Conceptos y resoluciones del pie de Factura: lógica pura (sin base, red ni servicios). La
// reexporta services/resolucionPieFacturaDocumentoComprasService.js y la reutiliza el dominio.

const CAMPOS_ESTRUCTURALES = [
  ['netoGravado', 'NETO_GRAVADO'],
  ['netoNoGravado', 'NETO_NO_GRAVADO'],
  ['exento', 'EXENTO'],
  ['iva', 'IVA_TOTAL'],
  ['total', 'TOTAL_COMPROBANTE'],
]
const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'
const IDENTIDADES_ESTRUCTURALES = new Set(CAMPOS_ESTRUCTURALES.map(([, semantica]) => semantica))

const texto = (valor) => typeof valor === 'string' && valor.trim() ? valor.trim() : null

const decimalComparable = (valor) => {
  const partes = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  if (!partes) return String(valor ?? '')
  const entero = partes[2].replace(/^0+/, '') || '0'
  const fraccion = (partes[3] ?? '').replace(/0+$/, '')
  return `${partes[1]}${entero}${fraccion ? `.${fraccion}` : ''}`
}

const sumarIva = (ivaExtraido) => {
  let suma = 0n
  let encontrado = false
  for (const fila of Array.isArray(ivaExtraido) ? ivaExtraido : []) {
    if (fila?.importe == null) continue
    const partes = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(String(fila.importe).trim())
    if (!partes) return null
    const unidades = BigInt(partes[2]) * 1000000n + BigInt((partes[3] ?? '').padEnd(6, '0'))
    suma += partes[1] === '-' ? -unidades : unidades
    encontrado = true
  }
  if (!encontrado) return null
  const absoluto = suma < 0n ? -suma : suma
  return `${suma < 0n ? '-' : ''}${absoluto / 1000000n}.${String(absoluto % 1000000n).padStart(6, '0')}`
}

const evidenciasEstructurales = (datos, semantica) => (
  (Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : [])
    .filter((concepto) => concepto?.semantica === semantica)
)

const evidenciaTieneImporte = (evidencia) => (
  normalizarDecimalDocumental(evidencia?.valorDecimal) != null
  || texto(evidencia?.valorObservado) != null
)

const importeEstructuralObservado = (evidencias) => {
  if (evidencias.length === 0) return null
  const importes = evidencias.map((evidencia) => (
    normalizarDecimalDocumental(evidencia?.valorDecimal)
      ?? normalizarDecimalDocumental(evidencia?.valorObservado)
  ))
  if (importes.some((importe) => importe == null)) return null
  const comparables = new Set(importes.map(decimalComparable))
  return comparables.size === 1 ? importes[0] : null
}

const firmaTributo = (tributo) => [
  texto(tributo?.codigoObservado)?.toUpperCase() ?? '',
  texto(tributo?.descripcionObservada)?.toUpperCase() ?? '',
  decimalComparable(tributo?.importe),
].join('|')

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
  const resoluciones = new Map((Array.isArray(datos?.resolucionesPieFactura)
    ? datos.resolucionesPieFactura : []).map((resolucion) => [resolucion.claveConcepto, resolucion]))
  const conceptos = []
  const totales = datos?.totalesExtraidos ?? {}
  for (const [campo, semantica] of CAMPOS_ESTRUCTURALES) {
    let importe = totales[campo]
    if (campo === 'iva' && importe == null) importe = sumarIva(datos?.ivaExtraido)
    // La etiqueta observada conserva evidencia, pero por sí sola no constituye un hecho
    // económico. Sólo las apariciones que contienen algún importe visible participan de la
    // representación operativa; un cero explícito sí pasa este filtro.
    const evidencias = importe == null
      ? evidenciasEstructurales(datos, semantica).filter(evidenciaTieneImporte)
      : []
    if (importe == null && evidencias.length > 0) {
      importe = importeEstructuralObservado(evidencias)
    }
    if (importe == null && evidencias.length === 0) continue
    const claveConcepto = `ESTRUCTURAL:${semantica}`
    conceptos.push({
      claveConcepto,
      importe: importe == null ? null : String(importe),
      resolucion: resoluciones.get(claveConcepto) ?? null,
    })
  }
  const firmas = new Set()
  const agregar = (lista, prefijo, omitirDuplicados) => {
    for (const [indice, tributo] of (Array.isArray(lista) ? lista : []).entries()) {
      if (tributo?.importe == null) continue
      const firma = firmaTributo(tributo)
      if (omitirDuplicados && firmas.has(firma)) continue
      if (!omitirDuplicados) firmas.add(firma)
      const claveConcepto = `${prefijo}:${indice}`
      conceptos.push({ claveConcepto, importe: String(tributo.importe), resolucion: resoluciones.get(claveConcepto) ?? null })
    }
  }
  agregar(datos?.tributosGlobalesExtraidos, 'tributosGlobalesExtraidos', false)
  agregar(totales.tributosTotalesExtraidos, 'totalesExtraidos.tributosTotalesExtraidos', true)
  return consolidarIdentidadesEstructurales(conceptos)
}

export const importeDecimalPieRepresentable = (valor) => {
  const partes = /^-?(\d+)(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  if (!partes) return false
  const enteros = partes[1].replace(/^0+/, '').length || 1
  const decimalesSignificativos = (partes[2] ?? '').replace(/0+$/, '').length
  return enteros <= 8 && decimalesSignificativos <= 6
}

export const pieFacturaListoParaRegistrar = (datos) => {
  const conceptos = construirConceptosPieFactura(datos)
  const totalCanonico = conceptos.find(({ claveConcepto }) => (
    claveConcepto === CLAVE_TOTAL_COMPROBANTE
  ))
  if (!totalCanonico || !importeDecimalPieRepresentable(totalCanonico.importe)) return false

  const resolucion = totalCanonico.resolucion
  if (resolucion?.tipoResolucion !== 'ESTRUCTURAL'
    || resolucion.conceptoEstructural !== 'TOTAL_COMPROBANTE'
    || resolucion.tributoSesId !== null
    || (Object.hasOwn(resolucion, 'tributosRolesID') && resolucion.tributosRolesID !== null)) {
    return false
  }

  const resolucionesTotal = (Array.isArray(datos?.resolucionesPieFactura)
    ? datos.resolucionesPieFactura : []).filter((actual) => (
    actual?.conceptoEstructural === 'TOTAL_COMPROBANTE'
  ))
  if (resolucionesTotal.length !== 1
    || resolucionesTotal[0].claveConcepto !== CLAVE_TOTAL_COMPROBANTE) return false

  return conceptos.every((concepto) => {
    if (!/^[-+]?0*(?:\.0*)?$/.test(String(concepto.importe ?? '').trim())) {
      const actual = concepto.resolucion
      if (actual?.tipoResolucion === 'INFORMACION_ADICIONAL') return true
      if (actual?.tipoResolucion === 'TRIBUTO_SES') {
        return Number.isSafeInteger(actual.tributoSesId) && actual.tributoSesId > 0
          && Number.isSafeInteger(actual.tributosRolesID) && actual.tributosRolesID > 0
      }
      return actual?.tipoResolucion === 'ESTRUCTURAL'
    }
    return true
  })
}
