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

export const listarTiposComprobante = async () => {
  const response = await apiClient('/comprobantes/tipos')
  const data = await leerJson(response, 'No se pudieron cargar los tipos de comprobante.')
  return Array.isArray(data.data) ? data.data : []
}
