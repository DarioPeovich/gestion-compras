import { parsearEmpresasHabilitadas } from './openaiContextualConfig.js'

// Configuración de la interpretación INTEGRAL de Factura con IA (Review V2). Es independiente de la
// interpretación contextual de descuentos (openaiContextualConfig.js), que conserva la suya.
//
// Valores tomados del experimento integral real que la validó: razonamiento xhigh, 60 000 tokens de
// salida y 900 s de espera del SDK. El transporte HTTP (undici) se configura explícitamente con un
// timeout de cabeceras y de cuerpo de 960 s, mayor que el del SDK, para que sea el SDK quien aborte
// primero y el error se traduzca al código público de tiempo agotado. Sin reintentos automáticos
// (maxRetries 0 en el cliente) y sin almacenamiento (store: false en la solicitud).
//
// Un proxy delante de Node debe tolerar al menos el timeout de transporte (960 s).
// La credencial es la misma (OPENAI_API_KEY); la habilitación por empresa y el cupo de análisis
// simultáneos son los de la IA contextual (openaiContextualConfig.js).
export const OPENAI_INTEGRAL_MODEL = 'gpt-6-astra'
export const OPENAI_INTEGRAL_REASONING_EFFORT = 'xhigh'
export const OPENAI_INTEGRAL_MAX_OUTPUT_TOKENS = 60_000
export const OPENAI_INTEGRAL_TIMEOUT_MS = 900_000
export const OPENAI_INTEGRAL_TRANSPORTE_TIMEOUT_MS = 960_000

export const obtenerOpenAIIntegralConfig = () => ({
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: OPENAI_INTEGRAL_MODEL,
  reasoningEffort: OPENAI_INTEGRAL_REASONING_EFFORT,
  maxOutputTokens: OPENAI_INTEGRAL_MAX_OUTPUT_TOKENS,
  timeoutMs: OPENAI_INTEGRAL_TIMEOUT_MS,
  transporteTimeoutMs: OPENAI_INTEGRAL_TRANSPORTE_TIMEOUT_MS,
})

// ── Habilitación por empresa, separada de la IA contextual de descuentos ──
// Allowlist propia de UUID de SesEmpresa separados por coma, con el mismo criterio de la Etapa 5B:
// ausente, vacía o con cualquier elemento inválido => deshabilitada para todas las empresas.
export const ENV_EMPRESAS_HABILITADAS_INTEGRAL = 'SES_IA_INTEGRAL_EMPRESAS_HABILITADAS'

export const empresaHabilitadaParaIAIntegral = (empresaId, env = process.env) => (
  typeof empresaId === 'string'
  && parsearEmpresasHabilitadas(env[ENV_EMPRESAS_HABILITADAS_INTEGRAL]).has(empresaId.toLowerCase())
)
