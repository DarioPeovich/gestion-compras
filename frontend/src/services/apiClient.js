export const API_URL = (
  import.meta.env?.VITE_API_URL || 'http://localhost:3001/api'
).replace(/\/+$/, '')

const listenersSesionInvalida = new Set()

export const suscribirSesionInvalida = (listener) => {
  if (typeof listener !== 'function') {
    throw new TypeError('El listener de sesión inválida debe ser una función')
  }

  listenersSesionInvalida.add(listener)
  return () => listenersSesionInvalida.delete(listener)
}

const notificarSesionInvalida = () => {
  for (const listener of listenersSesionInvalida) {
    try {
      listener()
    } catch {
      // Un listener no debe alterar el contrato ni la Response HTTP.
    }
  }
}

export const apiClient = (path, options = {}) => {
  const {
    headers,
    notificarSesionInvalida: debeNotificarSesionInvalida = true,
    ...fetchOptions
  } = options
  const normalizedPath = String(path).replace(/^\/+/, '')

  return fetch(`${API_URL}/${normalizedPath}`, {
    ...fetchOptions,
    headers: new Headers(headers),
    credentials: 'include',
  }).then((response) => {
    if (debeNotificarSesionInvalida && response.status === 401) {
      notificarSesionInvalida()
    }
    return response
  })
}

export default apiClient
