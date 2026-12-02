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

// Integración opcional con la reserva exclusiva de trabajo por factura (reservaDocumentoActual.js la instala sólo en el circuito operativo).
// Sin integración instalada, o para peticiones que no pertenecen a una factura con reserva activa, apiClient se comporta exactamente como siempre.
let integracionReserva = null
export const instalarIntegracionReserva = (integracion) => {
  integracionReserva = integracion
  return () => { if (integracionReserva === integracion) integracionReserva = null }
}

export const apiClient = (path, options = {}) => {
  const {
    headers,
    notificarSesionInvalida: debeNotificarSesionInvalida = true,
    ...fetchOptions
  } = options
  const normalizedPath = String(path).replace(/^\/+/, '')

  const cabeceras = new Headers(headers)
  const reserva = integracionReserva?.cabeceras(normalizedPath, options)
  if (reserva != null) {
    for (const [nombre, valor] of Object.entries(reserva)) if (!cabeceras.has(nombre)) cabeceras.set(nombre, valor)
  }

  // Modificación en vuelo de una factura: la reserva no se suelta hasta que termine (con respuesta o con error).
  const terminar = integracionReserva?.alIniciar?.(normalizedPath, options)

  const peticion = fetch(`${API_URL}/${normalizedPath}`, {
    ...fetchOptions,
    headers: cabeceras,
    credentials: 'include',
  }).then((response) => {
    if (reserva != null) integracionReserva?.alResponder(normalizedPath, options, response)
    if (debeNotificarSesionInvalida && response.status === 401) {
      notificarSesionInvalida()
    }
    return response
  })
  return terminar == null ? peticion : peticion.finally(terminar)
}

export default apiClient
