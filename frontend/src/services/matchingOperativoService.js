import apiClient from './apiClient.js'
import { DocumentosComprasServiceError } from './documentosComprasService.js'

// Cliente del matching operativo con persistencia anticipada y del procesamiento de la factura (nuevo circuito de Preparación). El servidor
// coordina HFSQL → aprendizaje PostgreSQL → confirmación por factura; la reserva viaja en cabeceras (apiClient). No decide nada por su cuenta.

export class MatchingOperativoError extends DocumentosComprasServiceError {
  constructor(mensaje, status, codigo = null, extra = {}) {
    super(mensaje, status, codigo)
    this.name = 'MatchingOperativoError'
    this.pendientes = Array.isArray(extra.pendientes) ? extra.pendientes : []
  }
}

const ruta = (documentoId, resto) => `/matching-operativo/documentos/${encodeURIComponent(documentoId)}/${resto}`

const llamar = async (path, opciones, mensaje) => {
  const response = await apiClient(path, opciones)
  let data = null
  try { data = await response.json() } catch { /* sin JSON: mensaje seguro */ }
  if (!response.ok || data?.ok !== true) {
    throw new MatchingOperativoError(typeof data?.error === 'string' && data.error.trim() ? data.error : mensaje, response.status, data?.code ?? null, data ?? {})
  }
  return data
}
const envio = (cuerpo) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}) })

// Matching confirmado del documento (sólo lectura, PostgreSQL del circuito operativo). Misma forma de respuesta que tenía la lectura compartida del laboratorio.
export const obtenerPresentacionesOperativas = async (documentoId) => {
  const data = await llamar(ruta(documentoId, 'presentaciones'), undefined, 'No se pudieron cargar las presentaciones confirmadas.')
  if (!Array.isArray(data.renglones)) throw new DocumentosComprasServiceError('La respuesta del servidor no es válida.')
  return { documento: data.documento ?? null, renglones: data.renglones, invalidadas: Array.isArray(data.invalidadas) ? data.invalidadas : [] }
}

// Sólo lectura: contrasta aprendizaje PostgreSQL y HFSQL de un renglón (matriz de decisiones aprobada).
export const reconciliarRenglonOperativo = async (documentoId, numeroLinea) => (
  (await llamar(ruta(documentoId, `renglones/${encodeURIComponent(numeroLinea)}/reconciliacion`), undefined, 'No se pudo verificar el artículo del renglón.')).renglon
)

// Confirma un renglón: { articuloId, reasignacion?: { autorizada: true, articuloAnteriorId } }. El resultado trae `estado`
// (GUARDADO | PENDIENTE), el motivo y, si corresponde, el conflicto de código que el operador debe resolver.
export const confirmarRenglonOperativo = async (documentoId, numeroLinea, decision) => (
  (await llamar(ruta(documentoId, `renglones/${encodeURIComponent(numeroLinea)}/confirmacion`), envio(decision), 'No se pudo guardar el artículo del renglón.')).renglon
)

// Incorpora el código de barras faltante de un artículo SES. El resultado trae `estado` (INCORPORADO | CONFLICTO | RECHAZADO | INCIERTO),
// el mensaje y, ante un duplicado, el artículo propietario.
export const incorporarCodigoBarrasOperativo = async (documentoId, { articuloId, codigoBarras }) => (
  (await llamar(ruta(documentoId, 'codigo-barras'), envio({ articuloId, codigoBarras }), 'No se pudo guardar el código de barras.')).resultado
)

// Revisión de factura: la ejecución económica vigente del circuito con las correcciones pedidas (sin pedirlas, las ya confirmadas). Sólo lectura.
export const obtenerRevisionOperativa = async (documentoId, correcciones) => (
  await llamar(ruta(documentoId, 'revision'), envio(correcciones === undefined ? {} : { correcciones }), 'No se pudo cargar la revisión de la factura.')
)

// Confirmación del Review operativo: liga las decisiones del operador a la ejecución vigente (PostgreSQL). Misma forma de cuerpo y de respuesta que antes;
// el servidor rechaza (409) si esa ejecución ya no es la vigente o si cambió el matching. No consulta a la IA.
export const confirmarRevisionOperativa = async (documentoId, ejecucionId, { decisiones, proveedorId = null, correcciones }) => (
  await llamar(
    ruta(documentoId, `ejecuciones/${encodeURIComponent(ejecucionId)}/confirmacion-review`),
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decisiones, proveedorId, ...(correcciones === undefined ? {} : { correcciones }) }) },
    'No se pudo confirmar la interpretación.',
  )
).confirmacionReview

// Gate del servidor + consulta económica habitual. Con vinculaciones pendientes o no verificadas responde 409 MATCHING_INCOMPLETO (con `pendientes`)
// y NO consulta a la IA.
export const procesarFacturaOperativa = async (documentoId) => (
  await llamar(ruta(documentoId, 'procesar'), envio({}), 'La factura no se pudo procesar.')
)
