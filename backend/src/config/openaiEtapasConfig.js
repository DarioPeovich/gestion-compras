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
