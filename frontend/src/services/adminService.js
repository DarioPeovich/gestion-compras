import apiClient from './apiClient.js'

export class AdminServiceError extends Error {
  constructor(message, { status = null } = {}) {
    super(message)
    this.name = 'AdminServiceError'
    this.status = status
  }
}

const leerRespuesta = async (response) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new AdminServiceError('El servidor devolvió una respuesta inválida.', {
      status: response.status,
    })
  }

  if (!response.ok || data?.ok !== true) {
    const mensaje = typeof data?.error === 'string' && data.error.trim()
      ? data.error
      : 'No fue posible completar la operación.'
    throw new AdminServiceError(mensaje, { status: response.status })
  }

  return data
}

const enviarJson = (path, method, body) => apiClient(path, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const listarEmpresas = async () => {
  const data = await leerRespuesta(await apiClient('/admin/empresas'))
  return data.empresas
}

export const obtenerEmpresa = async (id) => {
  const data = await leerRespuesta(await apiClient(`/admin/empresas/${id}`))
  return data.empresa
}

export const crearEmpresa = async (datos) => {
  const data = await leerRespuesta(await enviarJson('/admin/empresas', 'POST', datos))
  return data.empresa
}

export const actualizarEmpresa = async (id, datos) => {
  const data = await leerRespuesta(await enviarJson(`/admin/empresas/${id}`, 'PUT', datos))
  return data.empresa
}

export const cambiarEstadoEmpresa = async (id, activa) => {
  const data = await leerRespuesta(await enviarJson(
    `/admin/empresas/${id}/estado`,
    'PATCH',
    { activa },
  ))
  return data.empresa
}
