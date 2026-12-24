import { apiClient } from './apiClient.js'

export class RemitosServiceError extends Error {
  constructor(message, status = null) {
    super(message)
    this.name = 'RemitosServiceError'
    this.status = status
  }
}

const leerJson = async (response, mensajePredeterminado) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new RemitosServiceError(mensajePredeterminado, response.status)
  }
  if (!response.ok || data?.ok !== true) {
    // Sólo el rechazo de los criterios (400) trae un mensaje pensado para el operador.
    const mensaje = response.status === 400 && data?.error ? data.error : mensajePredeterminado
    throw new RemitosServiceError(mensaje, response.status)
  }
  return data
}

export const listarRemitos = async (parametros, { signal } = {}) => {
  const response = await apiClient(`/remitos?${new URLSearchParams(parametros)}`, { signal })
  const data = await leerJson(response, 'No se pudieron consultar los remitos.')
  if (!Array.isArray(data.data) || !data.paginacion) {
    throw new RemitosServiceError('No se pudieron consultar los remitos.', response.status)
  }
  return data
}

export const obtenerRemito = async (id, { signal } = {}) => {
  const response = await apiClient(`/remitos/${encodeURIComponent(id)}`, { signal })
  const data = await leerJson(response, 'No se pudo consultar el remito.')
  if (!data.data?.proveedor || !Array.isArray(data.data.items)) {
    throw new RemitosServiceError('No se pudo consultar el remito.', response.status)
  }
  return data.data
}

export const obtenerPdfRemito = async (id, { signal } = {}) => {
  const response = await apiClient(`/remitos/${encodeURIComponent(id)}/pdf`, { signal })
  if (!response.ok) throw new RemitosServiceError('No se pudo abrir el documento original.', response.status)
  return response.blob()
}

// Nombre actual del depósito según Gestión Ventas; null si no se puede consultar o no hay una única coincidencia.
export const nombreDeposito = async (depositoId, { signal } = {}) => {
  const lista = async (ruta) => (await leerJson(await apiClient(ruta, { signal }), 'Sin datos de depósitos.')).data
  try {
    const sucursales = await lista('/sucursales')
    const depositos = await Promise.all(sucursales.map((sucursal) => lista(`/sucursales/depositos/${sucursal.sucursalesID}`)))
    const nombres = new Set(depositos.flat().filter((item) => Number(item.id) === depositoId).map((item) => item.nombre).filter(Boolean))
    return nombres.size === 1 ? [...nombres][0] : null
  } catch {
    return null
  }
}
