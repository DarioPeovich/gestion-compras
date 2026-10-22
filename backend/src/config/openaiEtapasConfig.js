import { OPENAI_INTEGRAL_MODEL } from './openaiIntegralConfig.js'

// Configuración de la IA contextual POR ETAPAS de Review V2 (columnas, cantidad y presentación,
// economía del detalle). Cada etapa hace una única inferencia acotada a su pregunta, iniciada por el
// operador. Modelo único. Razonamiento ALTO en las tres etapas para la primera validación real;
// bajarlo en columnas y cantidad es una optimización posterior, cuando se sepa que la inferencia
// funciona. La habilitación por empresa es la de la IA contextual
// (SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS) y la credencial, OPENAI_API_KEY. Sin reintentos ni
// almacenamiento (store: false).
export const ETAPAS_IA_REVIEW = Object.freeze(['COLUMNAS', 'CANTIDAD', 'ECONOMIA', 'PIE'])

export const OPENAI_ETAPAS_MODEL = OPENAI_INTEGRAL_MODEL
export const OPENAI_ETAPAS_REASONING_EFFORT = Object.freeze({
  COLUMNAS: 'high',
  CANTIDAD: 'high',
  ECONOMIA: 'high',
  PIE: 'high',
})
export const OPENAI_ETAPAS_MAX_OUTPUT_TOKENS = 30_000
export const OPENAI_ETAPAS_TIMEOUT_MS = 600_000
export const OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS = 660_000

export const obtenerOpenAIEtapasConfig = (etapa) => ({
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: OPENAI_ETAPAS_MODEL,
  reasoningEffort: OPENAI_ETAPAS_REASONING_EFFORT[etapa],
  maxOutputTokens: OPENAI_ETAPAS_MAX_OUTPUT_TOKENS,
  timeoutMs: OPENAI_ETAPAS_TIMEOUT_MS,
  transporteTimeoutMs: OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS,
})

// Review V3 — ciclo acotado de autocorrección de ECONOMIA (hasta dos inferencias). El presupuesto
// total cubre ambas inferencias y sus verificaciones; la segunda sólo empieza si queda al menos el
// mínimo y su plazo se acota a lo que resta (nunca supera OPENAI_ETAPAS_TIMEOUT_MS). Ajustable con
// SES_REVIEW_V3_ECONOMIA_PRESUPUESTO_MS dentro de [mínimo, máximo]; fuera de rango o inválido se
// usa el valor por omisión.
export const REVIEW_V3_ECONOMIA_PRESUPUESTO_MS = 900_000
export const REVIEW_V3_ECONOMIA_PRESUPUESTO_MAXIMO_MS = 1_200_000
export const REVIEW_V3_ECONOMIA_MINIMO_SEGUNDO_INTENTO_MS = 120_000

export const obtenerCicloEconomiaV3Config = () => {
  const configurado = Number(process.env.SES_REVIEW_V3_ECONOMIA_PRESUPUESTO_MS)
  const valido = Number.isSafeInteger(configurado)
    && configurado >= REVIEW_V3_ECONOMIA_MINIMO_SEGUNDO_INTENTO_MS
    && configurado <= REVIEW_V3_ECONOMIA_PRESUPUESTO_MAXIMO_MS
  return {
    presupuestoMs: valido ? configurado : REVIEW_V3_ECONOMIA_PRESUPUESTO_MS,
    minimoSegundoIntentoMs: REVIEW_V3_ECONOMIA_MINIMO_SEGUNDO_INTENTO_MS,
  }
}

// Interruptor TEMPORAL de Review V3 para ECONOMIA (transición; se evaluará retirarlo una vez validado
// V3). Sólo el valor exacto 'true' activa el ciclo; ausente, 'false' o cualquier otro valor deja el
// comportamiento V2 (una única inferencia). Se lee de la configuración del proceso.
export const obtenerReviewV3EconomiaHabilitado = (env = process.env) => env.SES_REVIEW_V3_ECONOMIA_HABILITADO === 'true'
