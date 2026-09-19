const CAMPOS_ESTRUCTURALES = [
  ['netoGravado', 'NETO_GRAVADO'],
  ['netoNoGravado', 'NETO_NO_GRAVADO'],
  ['exento', 'EXENTO'],
  ['iva', 'IVA_TOTAL'],
  ['total', 'TOTAL_COMPROBANTE'],
]
const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'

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

const firmaTributo = (tributo) => [
  texto(tributo?.codigoObservado)?.toUpperCase() ?? '',
  texto(tributo?.descripcionObservada)?.toUpperCase() ?? '',
  decimalComparable(tributo?.importe),
].join('|')

export const construirConceptosPieFactura = (datos) => {
  const resoluciones = new Map((Array.isArray(datos?.resolucionesPieFactura)
    ? datos.resolucionesPieFactura : []).map((resolucion) => [resolucion.claveConcepto, resolucion]))
  const conceptos = []
  const totales = datos?.totalesExtraidos ?? {}
  for (const [campo, semantica] of CAMPOS_ESTRUCTURALES) {
    let importe = totales[campo]
    if (campo === 'iva' && importe == null) importe = sumarIva(datos?.ivaExtraido)
    if (importe == null) continue
    const claveConcepto = `ESTRUCTURAL:${semantica}`
    conceptos.push({ claveConcepto, importe: String(importe), resolucion: resoluciones.get(claveConcepto) ?? null })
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
  return conceptos
}

const decimalRepresentable = (valor) => {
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
  if (!totalCanonico || !decimalRepresentable(totalCanonico.importe)) return false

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
  return resolucionesTotal.length === 1
    && resolucionesTotal[0].claveConcepto === CLAVE_TOTAL_COMPROBANTE
}
