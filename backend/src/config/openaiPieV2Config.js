import { OPENAI_CONTEXTUAL_MODEL, empresaHabilitadaParaIAContextual } from './openaiContextualConfig.js'
import {
  OPENAI_ETAPAS_MAX_OUTPUT_TOKENS,
  OPENAI_ETAPAS_TIMEOUT_MS,
  OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS,
} from './openaiEtapasConfig.js'

// Configuración de la IA del pie v2 (P7B-3): una única inferencia por preparación, sin reintentos ni
// almacenamiento (store: false), transmitida. Mismo modelo y credencial (OPENAI_API_KEY) que la IA
// contextual, razonamiento alto y los mismos límites de salida y plazos que la IA por etapas. No es
// una de las etapas de Review (ni la etapa PIE v1). La habilitación por empresa es la de la IA contextual
// (SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS): no agrega variables de entorno.

export const OPENAI_PIE_V2_MODEL = OPENAI_CONTEXTUAL_MODEL
export const OPENAI_PIE_V2_REASONING_EFFORT = 'high'
export const OPENAI_PIE_V2_MAX_OUTPUT_TOKENS = OPENAI_ETAPAS_MAX_OUTPUT_TOKENS
export const OPENAI_PIE_V2_TIMEOUT_MS = OPENAI_ETAPAS_TIMEOUT_MS
export const OPENAI_PIE_V2_TRANSPORTE_TIMEOUT_MS = OPENAI_ETAPAS_TRANSPORTE_TIMEOUT_MS
export const NOMBRE_ESQUEMA_PIE_V2 = 'review_pie_v2_1'

export const obtenerOpenAIPieV2Config = () => ({
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: OPENAI_PIE_V2_MODEL,
  reasoningEffort: OPENAI_PIE_V2_REASONING_EFFORT,
  maxOutputTokens: OPENAI_PIE_V2_MAX_OUTPUT_TOKENS,
  timeoutMs: OPENAI_PIE_V2_TIMEOUT_MS,
  transporteTimeoutMs: OPENAI_PIE_V2_TRANSPORTE_TIMEOUT_MS,
})

export const empresaHabilitadaParaIAPieV2 = (empresaId, env = process.env) => empresaHabilitadaParaIAContextual(empresaId, env)
