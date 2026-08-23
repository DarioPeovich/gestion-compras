const obtenerEnteroPositivo = (value, fallback) => {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

export const DOCUMENTO_MAX_BYTES_DEFAULT = 25 * 1024 * 1024
export const DOCUMENTO_MAX_PAGES_DEFAULT = 200

export const obtenerDocumentoMaxBytes = () =>
  obtenerEnteroPositivo(process.env.SES_DOCUMENT_MAX_BYTES, DOCUMENTO_MAX_BYTES_DEFAULT)

export const obtenerDocumentoMaxPages = () =>
  obtenerEnteroPositivo(process.env.SES_DOCUMENT_MAX_PAGES, DOCUMENTO_MAX_PAGES_DEFAULT)
