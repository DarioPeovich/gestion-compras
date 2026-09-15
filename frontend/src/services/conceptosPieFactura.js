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

const claveTributoObservado = (tributo) => [
  textoObservado(tributo?.codigoObservado)?.toUpperCase() ?? '',
  textoObservado(tributo?.descripcionObservada)?.toUpperCase() ?? '',
  decimalComparablePie(tributo?.importe),
].join('|')

export const resolucionesPiePorClave = (datos) => new Map(
  (Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : [])
    .map((resolucion) => [resolucion.claveConcepto, structuredClone(resolucion)]),
)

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
    if (importe == null) continue
    const claveConcepto = `ESTRUCTURAL:${semanticaOcr}`
    conceptos.push({
      claveConcepto,
      codigoObservado: null,
      descripcionObservada: etiqueta,
      etiqueta,
      importe: String(importe),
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
  return conceptos
}

export const importeMaterialPie = (valor) => !/^[-+]?0*(?:\.0*)?$/.test(String(valor ?? '').trim())
