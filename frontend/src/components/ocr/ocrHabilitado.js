// Habilitación del OCR por empresa (Etapa 3.2). Lógica pura (sin React) para decidir qué se ofrece. El bloqueo efectivo es del backend
// (403 OCR_DESHABILITADO / 503 OCR_NO_VERIFICABLE); acá sólo se evita ofrecer accesos que el servidor va a rechazar.
export const CLAVE_OCR_HABILITADO = 'ocr.habilitado'

// Fail-closed: sólo el valor exacto `true` habilita. Parámetros ausentes (`null`, fallo del contexto) o una clave sin valor se tratan
// como «no disponible» y no se ofrece el circuito; nunca se asume un valor predeterminado.
export const ocrHabilitado = (parametros) => parametros?.[CLAVE_OCR_HABILITADO] === true

// Entradas del menú que pertenecen al circuito OCR (se marcan con `requiereOcr`).
export const filtrarMenuPorOcr = (items, habilitado) => items.filter((item) => !item.requiereOcr || habilitado)

export const TITULO_OCR_NO_HABILITADO = 'OCR no habilitado'
export const MENSAJE_OCR_NO_HABILITADO = 'El procesamiento de documentos por OCR no está habilitado para esta empresa. El ingreso manual y la consulta de comprobantes siguen disponibles.'
