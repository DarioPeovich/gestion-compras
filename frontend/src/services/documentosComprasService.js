import { apiClient } from './apiClient.js'

export class DocumentosComprasServiceError extends Error {
  constructor(message, status = null) {
    super(message)
    this.name = 'DocumentosComprasServiceError'
    this.status = status
  }
}

const leerJson = async (response, mensajePredeterminado) => {
  let data

  try {
    data = await response.json()
  } catch {
    throw new DocumentosComprasServiceError(
      mensajePredeterminado,
      response.status,
    )
  }

  if (!response.ok || data?.ok !== true) {
    throw new DocumentosComprasServiceError(
      typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : mensajePredeterminado,
      response.status,
    )
  }

  return data
}

export const listarPendientes = async () => {
  const response = await apiClient('/documentos-compras')
  const data = await leerJson(response, 'No se pudieron cargar los documentos.')

  if (!Array.isArray(data.documentos)) {
    throw new DocumentosComprasServiceError(
      'La respuesta de documentos no es válida.',
      response.status,
    )
  }

  return data.documentos
}

export const obtenerDocumento = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}`)
  const data = await leerJson(response, 'No se pudo obtener el documento.')

  if (!data.documento || typeof data.documento !== 'object') {
    throw new DocumentosComprasServiceError(
      'La respuesta del documento no es válida.',
      response.status,
    )
  }

  return data.documento
}

export const subirPdf = async (archivo) => {
  const formData = new FormData()
  formData.append('archivo', archivo)

  const response = await apiClient('/documentos-compras', {
    method: 'POST',
    body: formData,
  })
  const data = await leerJson(response, 'No se pudo subir el documento.')

  if (!data.documento || typeof data.documento !== 'object') {
    throw new DocumentosComprasServiceError(
      'La respuesta del documento no es válida.',
      response.status,
    )
  }

  return data.documento
}

export const eliminarDocumento = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}`, {
    method: 'DELETE',
  })

  return leerJson(response, 'No se pudo eliminar el documento.')
}

export const obtenerPdf = async (documentoId) => {
  const response = await apiClient(`/documentos-compras/${documentoId}/pdf`)

  if (!response.ok) {
    let message = 'No se pudo obtener el PDF.'

    try {
      const data = await response.json()
      if (typeof data?.error === 'string' && data.error.trim()) {
        message = data.error
      }
    } catch {
      // Se conserva el mensaje seguro cuando el servidor no devuelve JSON.
    }

    throw new DocumentosComprasServiceError(message, response.status)
  }

  return response.blob()
}
