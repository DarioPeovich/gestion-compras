import { apiClient } from './apiClient.js'

export class ComprobantesServiceError extends Error {
  constructor(message, status = null) {
    super(message)
    this.name = 'ComprobantesServiceError'
    this.status = status
  }
}

const leerJson = async (response, mensajePredeterminado) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new ComprobantesServiceError(mensajePredeterminado, response.status)
  }
  if (!response.ok || data?.ok !== true) {
    // Sólo el rechazo de los criterios (400) trae un mensaje pensado para el operador.
    const mensaje = response.status === 400 && data?.error ? data.error : mensajePredeterminado
    throw new ComprobantesServiceError(mensaje, response.status)
  }
  return data
}

export const listarComprobantes = async (parametros, { signal } = {}) => {
  const response = await apiClient(`/comprobantes?${new URLSearchParams(parametros)}`, { signal })
  const data = await leerJson(response, 'No se pudieron consultar los comprobantes.')
  if (!Array.isArray(data.data) || !Array.isArray(data.pendientes) || !data.paginacion) {
    throw new ComprobantesServiceError('No se pudieron consultar los comprobantes.', response.status)
  }
  return data
}

export const obtenerComprobante = async (id, { signal } = {}) => {
  const response = await apiClient(`/comprobantes/${encodeURIComponent(id)}`, { signal })
  const data = await leerJson(response, 'No se pudo consultar el comprobante.')
  if (!data.data?.proveedor || !data.data.importes || !Array.isArray(data.data.items)) {
    throw new ComprobantesServiceError('No se pudo consultar el comprobante.', response.status)
  }
  return data.data
}

export const obtenerPago = async (id, { signal } = {}) => {
  const response = await apiClient(`/comprobantes/pagos/${encodeURIComponent(id)}`, { signal })
  const data = await leerJson(response, 'No se pudo consultar el pago.')
  if (!data.data?.proveedor || !Array.isArray(data.data.medios) || !Array.isArray(data.data.aplicaciones) || !Array.isArray(data.data.movimientos)) {
    throw new ComprobantesServiceError('No se pudo consultar el pago.', response.status)
  }
  return data.data
}

export const obtenerAplicaciones = async (id, { signal } = {}) => {
  const response = await apiClient(`/comprobantes/${encodeURIComponent(id)}/aplicaciones`, { signal })
  const data = await leerJson(response, 'No se pudieron consultar las aplicaciones.')
  if (!Array.isArray(data.data)) throw new ComprobantesServiceError('No se pudieron consultar las aplicaciones.', response.status)
  return data.data
}

export const obtenerActo = async (id, { signal } = {}) => {
  const response = await apiClient(`/comprobantes/actos/${encodeURIComponent(id)}`, { signal })
  const data = await leerJson(response, 'No se pudo consultar el acto.')
  if (!data.data?.proveedor || !Array.isArray(data.data.aplicaciones)) {
    throw new ComprobantesServiceError('No se pudo consultar el acto.', response.status)
  }
  return data.data
}

export const obtenerPdfComprobante = async (id, { signal } = {}) => {
  const response = await apiClient(`/comprobantes/${encodeURIComponent(id)}/pdf`, { signal })
  if (!response.ok) throw new ComprobantesServiceError('No se pudo abrir el documento original.', response.status)
  return response.blob()
}

export const listarTiposComprobante = async () => {
  const response = await apiClient('/comprobantes/tipos')
  const data = await leerJson(response, 'No se pudieron cargar los tipos de comprobante.')
  return Array.isArray(data.data) ? data.data : []
}
