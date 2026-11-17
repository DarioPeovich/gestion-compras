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

// OCR operativo (SES_OCR_MOTOR): LIVIANO_TERRA (OCR_LIVIANO_2 con gpt-6.1-terra, predeterminado) o ACTUAL (GPT-5.6 Sol). El valor se
// valida al extraer (extractorDocumentoComprasSegunMotor.js): uno desconocido es un error de configuración, no el predeterminado.
export const OCR_MOTOR_DEFAULT = 'LIVIANO_TERRA'
export const obtenerMotorOcr = () => process.env.SES_OCR_MOTOR?.trim() || OCR_MOTOR_DEFAULT

// Reintentos automáticos del SDK de OpenAI para el motor LIVIANO_TERRA (SES_OCR_LIVIANO_MAX_REINTENTOS: 0, 1 o 2). Sin definir o con
// un valor inválido rige el comportamiento habitual (2). No afecta al motor ACTUAL, que mantiene su propia configuración.
export const OCR_LIVIANO_REINTENTOS_DEFAULT = 2
export const obtenerReintentosOcrLiviano = () => {
  const valor = process.env.SES_OCR_LIVIANO_MAX_REINTENTOS?.trim()
  return ['0', '1', '2'].includes(valor) ? Number(valor) : OCR_LIVIANO_REINTENTOS_DEFAULT
}
