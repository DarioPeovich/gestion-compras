import apiClient from './apiClient.js'
import { DocumentosComprasServiceError } from './documentosComprasService.js'

// Laboratorio IA (experimental): sólo lecturas. El PDF se obtiene con obtenerPdf (documentos) y los
// datos maestros de artículos con articulosService.buscarPorId (WinDev, lectura).

const leer = async (ruta, mensaje) => {
  const response = await apiClient(ruta)
  let data = null
  try {
    data = await response.json()
  } catch {
    // Sin JSON: mensaje seguro.
  }
  if (!response.ok || data?.ok !== true) {
    const detalle = response.status === 404 && ruta === '/laboratorio-ia/documentos'
      ? 'El Laboratorio IA no está habilitado en el servidor.'
      : typeof data?.error === 'string' && data.error.trim() ? data.error : mensaje
    throw new DocumentosComprasServiceError(detalle, response.status)
  }
  return data
}

export const listarDocumentosLaboratorio = async () => {
  const data = await leer('/laboratorio-ia/documentos', 'No se pudieron cargar los documentos del laboratorio.')
  if (!Array.isArray(data.documentos)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data.documentos
}

export const obtenerContextoLaboratorio = async (documentoId) => {
  const data = await leer(
    `/laboratorio-ia/documentos/${encodeURIComponent(documentoId)}/contexto`,
    'No se pudo cargar el contexto del documento.',
  )
  if (data.documento == null || !Array.isArray(data.matching)) {
    throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  }
  return { documento: data.documento, evidencia: data.evidencia ?? null, ocrV2: data.ocrV2 === true, matching: data.matching }
}
