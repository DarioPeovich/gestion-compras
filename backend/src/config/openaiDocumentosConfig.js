export const OPENAI_DOCUMENT_MODEL_DEFAULT = 'gpt-5.6'
export const OPENAI_DOCUMENT_TIMEOUT_MS_DEFAULT = 120_000

const obtenerTimeout = (value) => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : OPENAI_DOCUMENT_TIMEOUT_MS_DEFAULT
}

export const obtenerOpenAIDocumentosConfig = () => ({
  apiKey: process.env.OPENAI_API_KEY?.trim() || null,
  model: process.env.OPENAI_DOCUMENT_MODEL?.trim() || OPENAI_DOCUMENT_MODEL_DEFAULT,
  timeoutMs: obtenerTimeout(process.env.OPENAI_DOCUMENT_TIMEOUT_MS),
})
