import { RESOLUCION_ECONOMICA_MOTIVOS } from './evaluadorEconomicoDocumentoComprasService.js'
import { ESTADOS_ETAPA_IA } from './verificacionEtapasReviewService.js'

// Review V3 — Paso 1. Clasifica el resultado de `verificarRespuestaEtapa` para la etapa ECONOMIA
// según lo que SES pudo verificar, para que un orquestador futuro decida si corresponde otra
// inferencia. Pura y de sólo lectura: no muta el resultado, no aplica ni confirma nada y no llama a
// la IA. Ignora deliberadamente `estadoIA`, `requiereOperadorIA` y las ambigüedades declaradas por
// el modelo: la clasificación expresa la capacidad de verificación de SES, no la confianza de la IA.

export const CLASIFICACIONES_VERIFICACION_ECONOMIA = Object.freeze({
  ACEPTADA_DETERMINISTICAMENTE: 'ACEPTADA_DETERMINISTICAMENTE',
  RECHAZADA_CORREGIBLE: 'RECHAZADA_CORREGIBLE',
  REQUIERE_DATOS_O_OPERADOR: 'REQUIERE_DATOS_O_OPERADOR',
  NO_EVALUABLE: 'NO_EVALUABLE',
})
const C = CLASIFICACIONES_VERIFICACION_ECONOMIA

// Categoría de cada diagnóstico individual.
export const CATEGORIAS_DIAGNOSTICO_ECONOMIA = Object.freeze({
  CORREGIBLE: 'CORREGIBLE',
  REQUIERE_DATOS_O_OPERADOR: 'REQUIERE_DATOS_O_OPERADOR',
  NO_EVALUABLE: 'NO_EVALUABLE',
  // Comprobación que depende de una etapa posterior (hoy, el pie): no es atribuible a la propuesta
  // económica ni la invalida; se informa y se completa cuando esa etapa esté resuelta.
  DIFERIDO: 'DIFERIDO',
})
const CORREGIBLE = CATEGORIAS_DIAGNOSTICO_ECONOMIA.CORREGIBLE
const REQUIERE = CATEGORIAS_DIAGNOSTICO_ECONOMIA.REQUIERE_DATOS_O_OPERADOR
const NO_EVALUABLE = CATEGORIAS_DIAGNOSTICO_ECONOMIA.NO_EVALUABLE
const DIFERIDO = CATEGORIAS_DIAGNOSTICO_ECONOMIA.DIFERIDO

// Lista CERRADA de los códigos que emite hoy la verificación económica (verificarEconomia y los
// proyectores que invoca). Un código ausente se trata como desconocido: NO_EVALUABLE.
// Corregible: la propuesta de la IA es la causa y otra inferencia sobre la misma evidencia podría
// cambiarla (incluye apartarse de una decisión que el operador YA confirmó).
// Requiere datos u operador: falta evidencia, un maestro o una decisión humana que una nueva
// inferencia no puede aportar legítimamente, o la propia IA declaró que no puede determinarla.
export const CATEGORIA_POR_CODIGO_ECONOMIA = Object.freeze({
  // Incoherencias (la propuesta no es representable en los contratos de SES).
  RENGLON_INEXISTENTE: CORREGIBLE,
  RENGLON_SIN_DECISION: CORREGIBLE,
  ALICUOTA_EN_DESCUENTO: CORREGIBLE,
  ASOCIACION_INVALIDA: CORREGIBLE,
  DESCUENTO_NO_NEGATIVO: CORREGIBLE,
  REGLA_COLUMNA_INEXISTENTE: CORREGIBLE,
  REGLA_COLUMNA_SIN_SEMANTICA: CORREGIBLE,
  REGLA_DESCUENTO_SIN_ASOCIACION: CORREGIBLE,
  REGLA_INVALIDA: CORREGIBLE,
  RESPUESTA_IA_INVALIDA: NO_EVALUABLE,
  // Pendientes.
  REGLA_COLUMNA_NO_ECONOMICA: CORREGIBLE,
  AGRUPACION_RECHAZADA: CORREGIBLE,
  AJUSTE_PRECISION_NO_EXPLICADO: CORREGIBLE,
  REGLA_ENCABEZADO_NO_UNICO: REQUIERE,
  PRECIO_COSTO_NO_DETERMINADO: REQUIERE,
  IMP_INTERNO_NO_DETERMINADO: REQUIERE,
  ICL_NO_DETERMINADO: REQUIERE,
  IDC_NO_DETERMINADO: REQUIERE,
  REGLA_VIGENTE_NO_CONTEMPLADA: REQUIERE,
  // Comprobación diferida: depende de conceptos del pie aún sin resolver, no de la propuesta.
  TOTALES_IMPRESOS_DEPENDEN_DEL_PIE: DIFERIDO,
  // Contradicciones.
  CONTRADICE_ARTICULO_ASOCIADO: CORREGIBLE,
  CONTRADICE_TRIBUTO_CONFIRMADO: CORREGIBLE,
  CANTIDAD_NO_CONFIRMADA: REQUIERE,
  COLUMNAS_CONFIRMADAS_INCOMPLETAS: REQUIERE,
  COLUMNAS_CONFIRMADAS_AMBIGUAS: REQUIERE,
})

// Pendientes por renglón que dependen del motivo del evaluador económico
// (`calculos.propuestasEconomicas[].motivo`).
const M = RESOLUCION_ECONOMICA_MOTIVOS
export const CATEGORIA_POR_MOTIVO_EVALUADOR = Object.freeze({
  EVALUACION_SES_NO_RESUELTA: Object.freeze({
    [M.EXPRESION_INVALIDA]: CORREGIBLE,
    [M.DIVISION_POR_CERO]: CORREGIBLE,
    [M.RESULTADO_NEGATIVO]: CORREGIBLE,
    [M.COLUMNA_NO_ENCONTRADA]: CORREGIBLE,
    // Consecuencia de una regla de precio incompleta: la causa (otro diagnóstico) define la clase.
    [M.REGLA_PRECIO_AUSENTE]: CORREGIBLE,
    [M.COLUMNA_DUPLICADA]: REQUIERE,
    [M.VALOR_DOCUMENTAL_NO_DISPONIBLE]: REQUIERE,
    [M.CANTIDAD_DOCUMENTAL_INVALIDA]: REQUIERE,
    [M.PACK_COMPRA_NO_DISPONIBLE]: REQUIERE,
    [M.CANTIDAD_SES_NO_CONFIRMADA]: REQUIERE,
    [M.TIPO_ARTICULO_NO_RESUELTO]: REQUIERE,
    [M.VALOR_MAESTRO_NO_DISPONIBLE]: REQUIERE,
    [M.EVIDENCIA_CONCEPTO_INSUFICIENTE]: REQUIERE,
    [M.EVIDENCIA_CONCEPTO_AMBIGUA]: REQUIERE,
    [M.TRIBUTO_CONCEPTO_NO_SOPORTADO]: REQUIERE,
    [M.IVA_CONCEPTO_NO_RESOLUBLE]: REQUIERE,
    [M.TOTAL_CONCEPTO_NO_CONCILIA]: REQUIERE,
  }),
  // Alícuota de un concepto propuesta por la IA que SES no pudo verificar.
  IVA_CONCEPTO_NO_VERIFICADO: Object.freeze({
    [M.IVA_CONCEPTO_NO_RESOLUBLE]: CORREGIBLE,
    [M.CANTIDAD_DOCUMENTAL_INVALIDA]: REQUIERE,
    [M.TRIBUTO_CONCEPTO_NO_SOPORTADO]: REQUIERE,
    [M.EVIDENCIA_CONCEPTO_INSUFICIENTE]: REQUIERE,
    [M.EVIDENCIA_CONCEPTO_AMBIGUA]: REQUIERE,
    [M.TOTAL_CONCEPTO_NO_CONCILIA]: REQUIERE,
  }),
})

// La conciliación global se clasifica por su motivo (conciliarEconomiaDocumentoCompras).
export const CATEGORIA_POR_MOTIVO_CONCILIACION = Object.freeze({
  DIFERENCIA_DOCUMENTAL: CORREGIBLE,
  DATOS_INSUFICIENTES: REQUIERE,
})

const DIAGNOSTICOS_CONCILIACION = new Set(['CONCILIACION_NO_CIERRA', 'TOTALES_IMPRESOS_DEPENDEN_DEL_PIE'])

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const codigoValido = (item) => objetoPlano(item) && typeof item.codigo === 'string' && item.codigo !== ''
const renglonesDe = (item) => (Array.isArray(item.renglones) ? [...item.renglones] : [])

const noEvaluable = (motivo, diagnosticos = [], conciliacion = null) => ({
  clasificacion: C.NO_EVALUABLE, motivo, diagnosticos, conciliacion,
})

const categoriaPorMotivo = (codigo, item, propuestas) => {
  const renglones = renglonesDe(item)
  const propuesta = renglones.length === 1 ? propuestas.find((p) => p?.numeroLinea === renglones[0]) : undefined
  const motivo = typeof propuesta?.motivo === 'string' ? propuesta.motivo : null
  return { motivoEvaluador: motivo, categoria: (motivo && CATEGORIA_POR_MOTIVO_EVALUADOR[codigo][motivo]) || NO_EVALUABLE }
}

const categoriaConciliacion = (conciliacion) => (
  CATEGORIA_POR_MOTIVO_CONCILIACION[conciliacion?.estado === 'NO_CONCILIADA' ? conciliacion.motivo : ''] ?? NO_EVALUABLE
)

const clasificarDiagnostico = (origen, item, { propuestas, conciliacion }) => {
  const codigo = item.codigo
  let motivoEvaluador = null
  let categoria
  if (codigo === 'CONCILIACION_NO_CIERRA') {
    motivoEvaluador = typeof conciliacion?.motivo === 'string' ? conciliacion.motivo : null
    categoria = categoriaConciliacion(conciliacion)
  } else if (origen === 'PENDIENTE' && Object.hasOwn(CATEGORIA_POR_MOTIVO_EVALUADOR, codigo)) {
    ({ motivoEvaluador, categoria } = categoriaPorMotivo(codigo, item, propuestas))
  } else {
    categoria = Object.hasOwn(CATEGORIA_POR_CODIGO_ECONOMIA, codigo) ? CATEGORIA_POR_CODIGO_ECONOMIA[codigo] : NO_EVALUABLE
  }
  return { origen, codigo, motivoEvaluador, categoria, renglones: renglonesDe(item) }
}

export const clasificarVerificacionEconomia = (resultado) => {
  if (!objetoPlano(resultado) || resultado.etapa !== 'ECONOMIA') return noEvaluable('RESULTADO_NO_ECONOMICO')
  const { incoherencias, pendientes, contradicciones, calculos } = resultado
  if (![incoherencias, pendientes, contradicciones].every((lista) => Array.isArray(lista) && lista.every(codigoValido))
    || !Object.values(ESTADOS_ETAPA_IA).includes(resultado.estado)
    || (resultado.estado === ESTADOS_ETAPA_IA.NO_APLICABLE) !== (incoherencias.length > 0)) {
    return noEvaluable('RESULTADO_INCOMPLETO')
  }
  // Sin incoherencias SES evaluó la economía: los cálculos deben estar presentes.
  if (incoherencias.length === 0 && !(objetoPlano(calculos) && Array.isArray(calculos.propuestasEconomicas))) {
    return noEvaluable('RESULTADO_INCOMPLETO')
  }
  const propuestas = calculos?.propuestasEconomicas ?? []
  const conciliacionOriginal = objetoPlano(calculos?.conciliacionEconomica) ? calculos.conciliacionEconomica : null
  const conciliacion = conciliacionOriginal === null
    ? null
    : { estado: conciliacionOriginal.estado ?? null, motivo: conciliacionOriginal.motivo ?? null }

  const diagnosticos = [
    ...incoherencias.map((item) => clasificarDiagnostico('INCOHERENCIA', item, { propuestas, conciliacion })),
    ...pendientes.map((item) => clasificarDiagnostico('PENDIENTE', item, { propuestas, conciliacion })),
    ...contradicciones.map((item) => clasificarDiagnostico('CONTRADICCION', item, { propuestas, conciliacion })),
  ]

  if (diagnosticos.length === 0) {
    // Aceptada sólo si SES concilió los importes calculados con los totales del documento.
    if (conciliacion?.estado === 'CONCILIADA') {
      return { clasificacion: C.ACEPTADA_DETERMINISTICAMENTE, motivo: null, diagnosticos, conciliacion }
    }
    return noEvaluable(conciliacion === null ? 'CONCILIACION_AUSENTE' : 'CONCILIACION_INCONSISTENTE', diagnosticos, conciliacion)
  }
  // Una conciliación no satisfecha siempre debe estar diagnosticada (o diferida al pie).
  if (conciliacion !== null && conciliacion.estado !== 'CONCILIADA'
    && !diagnosticos.some((diagnostico) => DIAGNOSTICOS_CONCILIACION.has(diagnostico.codigo))) {
    return noEvaluable('CONCILIACION_INCONSISTENTE', diagnosticos, conciliacion)
  }

  // Lo diferido no decide la clasificación: se conserva en `diagnosticos` pero no oculta errores de la
  // propuesta ni los agrava. Si es lo único que queda, la propuesta no puede aceptarse todavía y otra
  // inferencia no lo resolvería: requiere la etapa posterior (motivo COMPROBACION_DIFERIDA).
  const atribuibles = diagnosticos.filter((diagnostico) => diagnostico.categoria !== DIFERIDO)
  if (atribuibles.length === 0) {
    return { clasificacion: C.REQUIERE_DATOS_O_OPERADOR, motivo: 'COMPROBACION_DIFERIDA', diagnosticos, conciliacion }
  }
  // Casos mixtos: lo no evaluable prevalece sobre lo que requiere datos u operador, y esto sobre lo
  // corregible. Un bloqueo no corregible impide saber si otra inferencia sería útil.
  const categorias = new Set(atribuibles.map((diagnostico) => diagnostico.categoria))
  if (categorias.has(NO_EVALUABLE)) return noEvaluable('DIAGNOSTICO_NO_CLASIFICABLE', diagnosticos, conciliacion)
  if (categorias.has(REQUIERE)) return { clasificacion: C.REQUIERE_DATOS_O_OPERADOR, motivo: null, diagnosticos, conciliacion }
  return { clasificacion: C.RECHAZADA_CORREGIBLE, motivo: null, diagnosticos, conciliacion }
}
