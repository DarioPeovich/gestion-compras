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

const listenersMantenimiento = new Set()

export const suscribirMantenimiento = (listener) => {
  listenersMantenimiento.add(listener)
  return () => listenersMantenimiento.delete(listener)
}

// El servidor rechazó una petición porque la empresa está en mantenimiento: se avisa sin consumir la respuesta del llamador.
const notificarSiEnMantenimiento = (response) => {
  if (response.status !== 503 || listenersMantenimiento.size === 0 || typeof response.clone !== 'function') return
  response.clone().json().then((cuerpo) => {
    if (cuerpo?.code === 'EMPRESA_EN_MANTENIMIENTO') for (const listener of listenersMantenimiento) listener()
  }).catch(() => {})
}

// Con varias instancias, cada backend sólo atiende al frontend compilado con su misma versión (documento 10, sección 20.8). Una pestaña de otra
// versión recibe este rechazo y se recarga para tomar la pantalla que corresponde; una sola vez cada 30 segundos, para no recargar sin fin.
export const VERSION_FRONTEND = import.meta.env?.VITE_SES_VERSION
const CLAVE_RECARGA_POR_VERSION = 'ses.recargaPorVersion'
const ESPERA_RECARGA_MS = 30_000

export const recargarSiFrontendIncompatible = (response, { almacen = globalThis.sessionStorage, recargar = () => window.location.reload(), ahora = Date.now } = {}) => {
  if (response.status !== 409 || typeof response.clone !== 'function') return
  response.clone().json().then((cuerpo) => {
    if (cuerpo?.code !== 'FRONTEND_INCOMPATIBLE') return
    try {
      if (ahora() - Number(almacen?.getItem(CLAVE_RECARGA_POR_VERSION) ?? 0) < ESPERA_RECARGA_MS) return
      almacen?.setItem(CLAVE_RECARGA_POR_VERSION, String(ahora()))
    } catch {
      return
    }
    recargar()
  }).catch(() => {})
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
  if (VERSION_FRONTEND && !cabeceras.has('x-ses-version')) cabeceras.set('x-ses-version', VERSION_FRONTEND)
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
    notificarSiEnMantenimiento(response)
    recargarSiFrontendIncompatible(response)
    return response
  })
  return terminar == null ? peticion : peticion.finally(terminar)
}

export default apiClient
