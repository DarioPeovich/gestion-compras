// Configuración de la interpretación económica contextual con IA (Review V2). Es independiente de la
// extracción documental (openaiDocumentosConfig.js): modelo, razonamiento, tokens y timeout son fijos.
// Variables de entorno: la credencial (OPENAI_API_KEY) y, para la operación (Etapa 5B), la lista de
// empresas habilitadas y el máximo de análisis simultáneos (entero entre 1 y 10).
export const OPENAI_CONTEXTUAL_MODEL = 'gpt-6-astra'
export const OPENAI_CONTEXTUAL_REASONING_EFFORT = 'high'
export const OPENAI_CONTEXTUAL_MAX_OUTPUT_TOKENS = 16000
export const OPENAI_CONTEXTUAL_TIMEOUT_MS = 300_000

export const obtenerOpenAIContextualConfig = () => ({
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: OPENAI_CONTEXTUAL_MODEL,
  reasoningEffort: OPENAI_CONTEXTUAL_REASONING_EFFORT,
  maxOutputTokens: OPENAI_CONTEXTUAL_MAX_OUTPUT_TOKENS,
  timeoutMs: OPENAI_CONTEXTUAL_TIMEOUT_MS,
})

// ── Habilitación operativa (Etapa 5B) ──
// Allowlist de UUID de SesEmpresa separados por coma. Ausente, vacía o con cualquier elemento
// inválido => deshabilitada para todas las empresas (falla cerrado). La identidad es sólo el UUID.
export const ENV_EMPRESAS_HABILITADAS = 'SES_IA_CONTEXTUAL_EMPRESAS_HABILITADAS'
export const ENV_MAX_SIMULTANEAS = 'SES_IA_CONTEXTUAL_MAX_SIMULTANEAS'
export const OPENAI_CONTEXTUAL_MAX_SIMULTANEAS_DEFECTO = 1
export const OPENAI_CONTEXTUAL_MAX_SIMULTANEAS_LIMITE = 10

const UUID_EMPRESA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const parsearEmpresasHabilitadas = (valor) => {
  if (typeof valor !== 'string' || valor.trim() === '') return new Set()
  const elementos = valor.split(',').map((item) => item.trim())
  if (elementos.some((item) => !UUID_EMPRESA.test(item))) return new Set()
  return new Set(elementos.map((item) => item.toLowerCase()))
}

export const parsearMaxSimultaneas = (valor) => {
  const texto = typeof valor === 'string' ? valor.trim() : ''
  if (!/^[1-9]\d?$/.test(texto)) return OPENAI_CONTEXTUAL_MAX_SIMULTANEAS_DEFECTO
  const valorNumerico = Number(texto)
  return valorNumerico <= OPENAI_CONTEXTUAL_MAX_SIMULTANEAS_LIMITE
    ? valorNumerico
    : OPENAI_CONTEXTUAL_MAX_SIMULTANEAS_DEFECTO
}

export const obtenerHabilitacionContextual = (env = process.env) => ({
  empresasHabilitadas: parsearEmpresasHabilitadas(env[ENV_EMPRESAS_HABILITADAS]),
  maxSimultaneas: parsearMaxSimultaneas(env[ENV_MAX_SIMULTANEAS]),
})

export const empresaHabilitadaParaIAContextual = (empresaId, env = process.env) => {
  if (typeof empresaId !== 'string' || !UUID_EMPRESA.test(empresaId)) return false
  return obtenerHabilitacionContextual(env).empresasHabilitadas.has(empresaId.toLowerCase())
}
