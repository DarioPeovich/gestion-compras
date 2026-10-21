import { construirConceptosPieFactura } from './pieFacturaDocumentoCompras.js'

// Decisiones de interpretación que Review materializa al confirmar un documento V2:
//   interpretacionColumnasDetalleConfirmada  snapshot de TODAS las columnas identificables del detalle;
//   interpretacionPieObservadoConfirmada     decisión sobre cada aparición material del pie observado.
// Lógica pura y compartida: la confirmación rechaza un contrato presente que no es vigente y el
// aprendizaje no aprende de él. Ninguna de las dos completa decisiones desde la semántica OCR.
//
// Estados: VIGENTE (presente y coherente, o innecesario), AUSENTE (documento histórico que no lo
// tiene y lo necesitaría) y NO_VIGENTE (presente pero parcial, duplicado, inventado o mal formado).

export const ESTADOS_DECISION_CONFIRMADA = Object.freeze({
  VIGENTE: 'VIGENTE',
  AUSENTE: 'AUSENTE',
  NO_VIGENTE: 'NO_VIGENTE',
})

export const SEMANTICAS_COLUMNA_DETALLE_CONFIRMADAS = Object.freeze([
  'CODIGO', 'CANTIDAD', 'DESCRIPCION', 'UNIDAD', 'UNIDADES_POR_PRESENTACION',
  'PRECIO_UNITARIO_LISTA', 'DESCUENTO_PORCENTAJE', 'DESCUENTO_IMPORTE',
  'PRECIO_UNITARIO_FINAL', 'NETO_LINEA', 'IMPORTE_TOTAL_LINEA', 'IVA_ALICUOTA',
  'IVA_IMPORTE', 'TRIBUTO_LINEA', 'NO_APLICA',
])

export const CLASIFICACIONES_PIE_OBSERVADO = Object.freeze([
  'ESTRUCTURAL', 'TRIBUTO', 'INFORMACION_ADICIONAL',
])

const { VIGENTE, AUSENTE, NO_VIGENTE } = ESTADOS_DECISION_CONFIRMADA
// Un contrato no vigente no aporta ninguna decisión.
const noVigente = (motivo, detalle = null) => ({ estado: NO_VIGENTE, motivo, detalle, columnas: [], conceptos: [] })
const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const texto = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)

// ── Columnas del detalle ──
// Una columna es identificable si tiene orden válido y encabezado observado. Una columna anónima
// nunca se materializa: no puede identificarse fuera de la posición que ocupa en este documento.
export const columnasDetalleIdentificables = (datos) => (
  Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : []
).filter((columna) => enteroPositivo(columna?.ordenColumna) && texto(columna?.encabezadoObservado) !== null)

// Evidencia vs. decisión. `estructuraColumnasDetalle` es EVIDENCIA: identifica las columnas (orden y
// encabezado observados) y conserva la semántica que propuso el OCR, que puede ser nula o distinta; en el
// camino del pie v2 viaja y se exige exactamente como se persistió. El snapshot es la DECISIÓN aceptada
// (del operador o de un perfil local compatible) y es la autoridad sobre la interpretación: que difiera
// de la semántica OCR es precisamente lo que una decisión puede hacer, no una obsolescencia. Por eso el
// snapshot se valida contra la IDENTIDAD de las columnas (existencia, unicidad y cobertura completa de
// las identificables) y contra el catálogo de semánticas, nunca contra la semántica OCR.
export const evaluarSnapshotColumnasConfirmado = (datos) => {
  const identificables = columnasDetalleIdentificables(datos)
  if (!Object.hasOwn(datos ?? {}, 'interpretacionColumnasDetalleConfirmada')) {
    return { estado: identificables.length === 0 ? VIGENTE : AUSENTE, columnas: [] }
  }
  const interpretacion = datos.interpretacionColumnasDetalleConfirmada
  if (!objetoPlano(interpretacion) || !Array.isArray(interpretacion.columnas)) return noVigente('FORMA_INVALIDA')
  const porOrden = new Map(identificables.map((columna) => [columna.ordenColumna, columna]))
  if (porOrden.size !== identificables.length) return noVigente('ORDEN_ESTRUCTURA_DUPLICADO')
  const vistas = new Set()
  for (const decision of interpretacion.columnas) {
    if (!objetoPlano(decision) || !enteroPositivo(decision.ordenColumna)) return noVigente('FORMA_INVALIDA')
    if (vistas.has(decision.ordenColumna)) return noVigente('ORDEN_DUPLICADO', decision.ordenColumna)
    vistas.add(decision.ordenColumna)
    const columna = porOrden.get(decision.ordenColumna)
    if (!columna) return noVigente('COLUMNA_INEXISTENTE', decision.ordenColumna)
    if (!SEMANTICAS_COLUMNA_DETALLE_CONFIRMADAS.includes(decision.semantica)) {
      return noVigente('SEMANTICA_INVALIDA', decision.ordenColumna)
    }
  }
  const sinDecision = identificables.find((columna) => !vistas.has(columna.ordenColumna))
  if (sinDecision) return noVigente('COLUMNA_SIN_DECISION', sinDecision.ordenColumna)
  return {
    estado: VIGENTE,
    columnas: interpretacion.columnas.map(({ ordenColumna, semantica }) => ({ ordenColumna, semantica })),
  }
}

// Vista derivada para cálculos internos: la evidencia OCR de estructuraColumnasEconomicas debe
// conservarse intacta, pero una decisión confirmada es la autoridad semántica durante la evaluación.
// Por eso se proyecta sobre una copia y nunca se persiste en reemplazo de la evidencia documental.
export const proyectarColumnasConfirmadasParaEvaluacion = (datos) => {
  const snapshot = evaluarSnapshotColumnasConfirmado(datos)
  if (snapshot.estado !== VIGENTE || snapshot.columnas.length === 0
    || !Array.isArray(datos?.estructuraColumnasEconomicas)) return datos

  const semanticas = new Map(snapshot.columnas.map(
    ({ ordenColumna, semantica }) => [ordenColumna, semantica === 'NO_APLICA' ? null : semantica],
  ))
  return {
    ...datos,
    estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas.map((columna) => (
      semanticas.has(columna?.ordenColumna)
        ? { ...columna, semantica: semanticas.get(columna.ordenColumna) }
        : columna
    )),
  }
}

// ── Pie observado ──
// Sólo una aparición con importe decimal material crea la obligación de decidir; una etiqueta sin
// importe o con importe cero queda como evidencia.
export const conceptoPieObservadoMaterial = (concepto) => (
  typeof concepto?.valorDecimal === 'string' && /[1-9]/.test(concepto.valorDecimal)
)

const clasificacionDeResolucion = (resolucion) => {
  if (resolucion?.tipoResolucion === 'ESTRUCTURAL') {
    return { clasificacion: 'ESTRUCTURAL', conceptoEstructural: resolucion.conceptoEstructural ?? null }
  }
  if (resolucion?.tipoResolucion === 'TRIBUTO_SES'
    && enteroPositivo(resolucion.tributoSesId) && enteroPositivo(resolucion.tributosRolesID)) {
    return { clasificacion: 'TRIBUTO', conceptoEstructural: null }
  }
  if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') {
    return { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }
  }
  return null
}

export const evaluarPieObservadoConfirmado = (datos) => {
  const observados = Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : []
  const materiales = observados.filter(conceptoPieObservadoMaterial)
  if (!Object.hasOwn(datos ?? {}, 'interpretacionPieObservadoConfirmada')) {
    return { estado: materiales.length === 0 ? VIGENTE : AUSENTE, conceptos: [] }
  }
  const interpretacion = datos.interpretacionPieObservadoConfirmada
  if (!objetoPlano(interpretacion) || !Array.isArray(interpretacion.conceptos)) return noVigente('FORMA_INVALIDA')

  const apariciones = new Map()
  for (const observado of observados) {
    const repetido = apariciones.has(observado?.orden)
    apariciones.set(observado?.orden, repetido ? null : observado)
  }
  const resoluciones = new Map(
    construirConceptosPieFactura(datos).map((concepto) => [concepto.claveConcepto, concepto.resolucion]),
  )
  const vistas = new Set()
  for (const decision of interpretacion.conceptos) {
    if (!objetoPlano(decision) || !enteroPositivo(decision.orden)) return noVigente('FORMA_INVALIDA')
    if (vistas.has(decision.orden)) return noVigente('ORDEN_DUPLICADO', decision.orden)
    vistas.add(decision.orden)
    if (!apariciones.has(decision.orden)) return noVigente('APARICION_INEXISTENTE', decision.orden)
    const observado = apariciones.get(decision.orden)
    if (observado === null) return noVigente('APARICION_AMBIGUA', decision.orden)
    if (!conceptoPieObservadoMaterial(observado)) return noVigente('APARICION_NO_MATERIAL', decision.orden)
    if (texto(observado.etiquetaObservada) !== decision.etiquetaObservada) {
      return noVigente('ETIQUETA_OBSOLETA', decision.orden)
    }
    if (!CLASIFICACIONES_PIE_OBSERVADO.includes(decision.clasificacion)) {
      return noVigente('CLASIFICACION_INVALIDA', decision.orden)
    }
    if (decision.claveConcepto == null) {
      // Sin concepto de Review asociado sólo cabe declararla información adicional.
      if (decision.clasificacion !== 'INFORMACION_ADICIONAL' || decision.conceptoEstructural !== null) {
        return noVigente('CONCEPTO_REQUERIDO', decision.orden)
      }
      continue
    }
    if (!resoluciones.has(decision.claveConcepto)) return noVigente('CONCEPTO_INEXISTENTE', decision.orden)
    const esperada = clasificacionDeResolucion(resoluciones.get(decision.claveConcepto))
    if (esperada === null
      || esperada.clasificacion !== decision.clasificacion
      || esperada.conceptoEstructural !== decision.conceptoEstructural) {
      return noVigente('CONTRADICE_RESOLUCION', decision.orden)
    }
  }
  const sinDecision = materiales.find((observado) => !vistas.has(observado.orden))
  if (sinDecision) return noVigente('APARICION_SIN_DECISION', sinDecision.orden ?? null)
  return {
    estado: VIGENTE,
    conceptos: interpretacion.conceptos.map((decision) => ({
      orden: decision.orden,
      etiquetaObservada: decision.etiquetaObservada,
      clasificacion: decision.clasificacion,
      conceptoEstructural: decision.conceptoEstructural,
      claveConcepto: decision.claveConcepto,
    })),
  }
}
