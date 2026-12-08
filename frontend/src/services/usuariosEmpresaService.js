import apiClient from './apiClient.js'

export class UsuariosEmpresaServiceError extends Error {
  constructor(message, { status = null } = {}) {
    super(message)
    this.name = 'UsuariosEmpresaServiceError'
    this.status = status
  }
}

const leerRespuesta = async (response) => {
  let data
  try {
    data = await response.json()
  } catch {
    throw new UsuariosEmpresaServiceError('El servidor devolvió una respuesta inválida.', {
      status: response.status,
    })
  }

  if (!response.ok || data?.ok !== true) {
    const mensaje = typeof data?.error === 'string' && data.error.trim()
      ? data.error
      : 'No fue posible completar la operación.'
    throw new UsuariosEmpresaServiceError(mensaje, { status: response.status })
  }
  return data
}

const enviarJson = (path, method, body) => apiClient(path, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const listarUsuarios = async () => {
  const data = await leerRespuesta(await apiClient('/usuarios'))
  return data.usuarios
}

export const obtenerUsuario = async (id) => {
  const data = await leerRespuesta(await apiClient(`/usuarios/${id}`))
  return data.usuario
}

export const crearUsuario = async (datos) => {
  const data = await leerRespuesta(await enviarJson('/usuarios', 'POST', datos))
  // `aviso`: el usuario se creó inactivo porque el vínculo con WinDev no se completó.
  return data.aviso ? { ...data.usuario, aviso: data.aviso } : data.usuario
}

export const listarUsuariosWinDev = async () => {
  const data = await leerRespuesta(await apiClient(`/usuarios/windev`))
  return data.usuarios
}

export const vincularUsuario = async (id, windevUserId) => {
  const data = await leerRespuesta(await enviarJson(`/usuarios/${id}/vinculo`, 'PUT', { windevUserId }))
  return data.usuario
}

export const desvincularUsuario = async (id) => {
  const data = await leerRespuesta(await apiClient(`/usuarios/${id}/vinculo`, { method: 'DELETE' }))
  return data.usuario
}

export const actualizarUsuario = async (id, datos) => {
  const data = await leerRespuesta(await enviarJson(`/usuarios/${id}`, 'PUT', datos))
  return data.usuario
}

export const cambiarEstadoUsuario = async (id, activo) => {
  const data = await leerRespuesta(await enviarJson(
    `/usuarios/${id}/estado`,
    'PATCH',
    { activo },
  ))
  return data.usuario
}
