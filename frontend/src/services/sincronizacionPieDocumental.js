// Verificación Documental establece la verdad documental del pie. Cuando el operador corrige el
// importe de un concepto observado (conceptosPieObservados), las proyecciones normalizadas que
// representan inequívocamente ese mismo dato se actualizan; si no se puede identificar una única
// proyección, la corrección se rechaza en lugar de dejar importes divergentes.
// Espejo exacto de backend/src/services/sincronizacionPieDocumentalService.js.

export class CorreccionPieNoProyectableError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CorreccionPieNoProyectableError'
  }
}

const CAMPO_TOTAL_POR_SEMANTICA = Object.freeze({
  NETO_GRAVADO: 'netoGravado',
  NETO_NO_GRAVADO: 'netoNoGravado',
  EXENTO: 'exento',
  IVA_TOTAL: 'iva',
  TOTAL_COMPROBANTE: 'total',
})

const texto = (valor) => typeof valor === 'string' && valor.trim() ? valor.trim() : null

const decimalComparable = (valor) => {
  if (valor == null || String(valor).trim() === '') return null
  const partes = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(valor).trim())
  if (!partes) return String(valor).trim()
  const entero = partes[2].replace(/^0+/, '') || '0'
  const fraccion = (partes[3] ?? '').replace(/0+$/, '')
  return `${partes[1]}${entero}${fraccion ? `.${fraccion}` : ''}`
}

const etiquetaTributo = (tributo) => (
  texto(tributo?.codigoObservado) ?? texto(tributo?.descripcionObservada)
)?.toUpperCase() ?? null

const rechazar = (concepto, motivo) => {
  throw new CorreccionPieNoProyectableError(
    `La corrección de "${concepto.etiquetaObservada ?? `concepto ${concepto.orden}`}" no puede aplicarse: ${motivo}`,
  )
}

const sincronizarEstructural = ({ datos, anterior, previo, nuevoValor }) => {
  const mismaSemantica = (datos.conceptosPieObservados ?? [])
    .filter((concepto) => concepto.semantica === anterior.semantica)
  if (mismaSemantica.length !== 1) {
    rechazar(anterior, 'el pie tiene más de un concepto con la misma interpretación')
  }
  const campo = CAMPO_TOTAL_POR_SEMANTICA[anterior.semantica]
  const totales = datos.totalesExtraidos ?? {}
  let resultado = datos
  if (totales[campo] != null) {
    if (decimalComparable(totales[campo]) !== previo) {
      rechazar(anterior, 'el importe normalizado del documento no coincide con el valor observado anterior')
    }
    resultado = { ...resultado, totalesExtraidos: { ...totales, [campo]: nuevoValor } }
  }
  if (anterior.semantica === 'IVA_TOTAL') {
    const filas = Array.isArray(datos.ivaExtraido) ? datos.ivaExtraido : []
    if (filas.length > 1) {
      rechazar(anterior, 'el IVA documental tiene más de una fila y no se puede determinar cuál corregir')
    }
    if (filas.length === 1) {
      if (decimalComparable(filas[0].importe) !== previo) {
        rechazar(anterior, 'el importe de la fila de IVA no coincide con el valor observado anterior')
      }
      resultado = { ...resultado, ivaExtraido: [{ ...filas[0], importe: nuevoValor }] }
    }
  }
  return resultado
}

const sincronizarTributos = ({ tributos, anterior, previo, nuevoValor }) => {
  if (!Array.isArray(tributos)) return tributos
  const etiqueta = texto(anterior.etiquetaObservada)?.toUpperCase() ?? null
  const mismaEtiqueta = tributos
    .map((tributo, indice) => ({ tributo, indice }))
    .filter(({ tributo }) => etiquetaTributo(tributo) === etiqueta)
  if (mismaEtiqueta.length === 0) {
    if (tributos.some((tributo) => decimalComparable(tributo?.importe) === previo)) {
      rechazar(anterior, 'no se puede identificar inequívocamente el tributo que representa este concepto')
    }
    return tributos
  }
  const coincidencias = mismaEtiqueta
    .filter(({ tributo }) => decimalComparable(tributo?.importe) === previo)
  if (coincidencias.length > 1) {
    rechazar(anterior, 'existe más de un tributo con la misma etiqueta e importe')
  }
  if (coincidencias.length === 0) {
    rechazar(anterior, 'el importe normalizado del tributo no coincide con el valor observado anterior')
  }
  const { indice } = coincidencias[0]
  return tributos.map((tributo, actual) => (
    actual === indice ? { ...tributo, importe: nuevoValor } : tributo
  ))
}

export const sincronizarCorreccionPie = ({ datos, anterior, nuevoValor }) => {
  const previo = decimalComparable(anterior?.valorDecimal)
  if (previo === decimalComparable(nuevoValor)) return datos
  if (anterior.semantica != null) {
    return sincronizarEstructural({ datos, anterior, previo, nuevoValor })
  }
  const totales = datos.totalesExtraidos ?? {}
  const tributosGlobalesExtraidos = sincronizarTributos({
    tributos: datos.tributosGlobalesExtraidos, anterior, previo, nuevoValor,
  })
  const tributosTotalesExtraidos = sincronizarTributos({
    tributos: totales.tributosTotalesExtraidos, anterior, previo, nuevoValor,
  })
  return {
    ...datos,
    ...(datos.tributosGlobalesExtraidos === undefined ? {} : { tributosGlobalesExtraidos }),
    ...(datos.totalesExtraidos == null ? {} : {
      totalesExtraidos: {
        ...totales,
        ...(totales.tributosTotalesExtraidos === undefined ? {} : { tributosTotalesExtraidos }),
      },
    }),
  }
}

// Reconciliación al confirmar Verificación: conceptosPieObservados ya contiene la verdad que el
// operador confirma; las proyecciones con un valor histórico distinto se alinean cuando existe una
// única correspondencia por semántica (estructurales) o por etiqueta (tributos). Lo que ya está
// alineado no se toca, y una proyección vacía no se crea.
const multiconjunto = (valores) => valores.map(decimalComparable).sort().join('|')

const reconciliarEstructurales = (datos) => {
  const conceptos = (datos.conceptosPieObservados ?? [])
    .filter((concepto) => concepto.semantica != null && decimalComparable(concepto.valorDecimal) != null)
  let totales = datos.totalesExtraidos
  let ivaExtraido = datos.ivaExtraido
  for (const [semantica, campo] of Object.entries(CAMPO_TOTAL_POR_SEMANTICA)) {
    const candidatos = conceptos.filter((concepto) => concepto.semantica === semantica)
    if (candidatos.length === 0) continue
    const proyectado = totales?.[campo]
    if (proyectado != null && !candidatos.some(
      (concepto) => decimalComparable(concepto.valorDecimal) === decimalComparable(proyectado),
    )) {
      if (candidatos.length !== 1) {
        rechazar(candidatos[0], 'el pie tiene más de un concepto con la misma interpretación y ninguno coincide con el documento normalizado')
      }
      totales = { ...totales, [campo]: candidatos[0].valorDecimal }
    }
    if (semantica !== 'IVA_TOTAL' || !Array.isArray(ivaExtraido) || ivaExtraido.length === 0) continue
    const importes = ivaExtraido.map((fila) => fila.importe)
    const evidencia = candidatos.map((concepto) => concepto.valorDecimal)
    if (multiconjunto(importes) === multiconjunto(evidencia)) continue
    if (candidatos.length === 1 && ivaExtraido.length === 1) {
      ivaExtraido = [{ ...ivaExtraido[0], importe: candidatos[0].valorDecimal }]
      continue
    }
    rechazar(candidatos[0], 'el IVA documental no puede alinearse inequívocamente con sus filas')
  }
  return {
    ...datos,
    ...(datos.totalesExtraidos === undefined ? {} : { totalesExtraidos: totales }),
    ...(datos.ivaExtraido === undefined ? {} : { ivaExtraido }),
  }
}

const reconciliarTributos = ({ tributos, conceptos }) => {
  if (!Array.isArray(tributos)) return tributos
  let resultado = tributos
  for (const concepto of conceptos) {
    const etiqueta = texto(concepto.etiquetaObservada)?.toUpperCase() ?? null
    const valor = decimalComparable(concepto.valorDecimal)
    const mismaEtiqueta = resultado
      .map((tributo, indice) => ({ tributo, indice }))
      .filter(({ tributo }) => etiquetaTributo(tributo) === etiqueta)
    if (mismaEtiqueta.length === 0) continue
    if (mismaEtiqueta.some(({ tributo }) => decimalComparable(tributo?.importe) === valor)) continue
    if (mismaEtiqueta.length !== 1) {
      rechazar(concepto, 'existe más de un tributo con la misma etiqueta y ninguno coincide con el valor confirmado')
    }
    const { indice } = mismaEtiqueta[0]
    resultado = resultado.map((tributo, actual) => (
      actual === indice ? { ...tributo, importe: concepto.valorDecimal } : tributo
    ))
  }
  return resultado
}

export const reconciliarProyeccionesPie = (datos) => {
  if (!Array.isArray(datos?.conceptosPieObservados)) return datos
  const conEstructurales = reconciliarEstructurales(datos)
  const conceptosTributo = datos.conceptosPieObservados
    .filter((concepto) => concepto.semantica == null && decimalComparable(concepto.valorDecimal) != null)
  const totales = conEstructurales.totalesExtraidos
  const tributosGlobalesExtraidos = reconciliarTributos({
    tributos: conEstructurales.tributosGlobalesExtraidos, conceptos: conceptosTributo,
  })
  const tributosTotalesExtraidos = reconciliarTributos({
    tributos: totales?.tributosTotalesExtraidos, conceptos: conceptosTributo,
  })
  return {
    ...conEstructurales,
    ...(conEstructurales.tributosGlobalesExtraidos === undefined ? {} : { tributosGlobalesExtraidos }),
    ...(totales == null ? {} : {
      totalesExtraidos: {
        ...totales,
        ...(totales.tributosTotalesExtraidos === undefined ? {} : { tributosTotalesExtraidos }),
      },
    }),
  }
}
