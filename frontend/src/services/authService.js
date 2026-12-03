import apiClient from './apiClient.js'

export const TIPOS_ERROR_AUTH = Object.freeze({
  HTTP: 'HTTP',
  RED: 'RED',
  RESPUESTA_INVALIDA: 'RESPUESTA_INVALIDA',
})

export class AuthServiceError extends Error {
  constructor(message, { tipo, status = null, cause } = {}) {
    super(message, { cause })
    this.name = 'AuthServiceError'
    this.tipo = tipo
    this.status = status
  }
}

const solicitar = async (path, options) => {
  let response

  try {
    response = await apiClient(path, options)
  } catch (cause) {
    throw new AuthServiceError('No se pudo conectar con el servidor', {
      tipo: TIPOS_ERROR_AUTH.RED,
      cause,
    })
  }

  let texto

  try {
    texto = await response.text()
  } catch (cause) {
    throw new AuthServiceError('No se pudo leer la respuesta del servidor', {
      tipo: TIPOS_ERROR_AUTH.RESPUESTA_INVALIDA,
      status: response.status,
      cause,
    })
  }

  let datos = null
  let jsonValido = false

  if (texto.trim()) {
    try {
      datos = JSON.parse(texto)
      jsonValido = true
    } catch {
      jsonValido = false
    }
  }

  if (!response.ok) {
    const mensaje = jsonValido && typeof datos?.error === 'string'
      ? datos.error
      : `La solicitud fue rechazada (${response.status})`

    throw new AuthServiceError(mensaje, {
      tipo: TIPOS_ERROR_AUTH.HTTP,
      status: response.status,
    })
  }

  if (!jsonValido || datos === null || typeof datos !== 'object') {
    throw new AuthServiceError('El servidor devolvió una respuesta inválida', {
      tipo: TIPOS_ERROR_AUTH.RESPUESTA_INVALIDA,
      status: response.status,
    })
  }

  return datos
}

const enviarJson = (path, body) => solicitar(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  notificarSesionInvalida: false,
})

export const identificarAcceso = (login) =>
  enviarJson('/auth/identificar', { login })

export const activarSupervisor = (datos) =>
  enviarJson('/auth/activar-supervisor', datos)

export const login = (loginUsuario, password) =>
  enviarJson('/auth/login', { login: loginUsuario, password })

export const logout = () =>
  solicitar('/auth/logout', {
    method: 'POST',
    notificarSesionInvalida: false,
  })

export const obtenerSesion = ({ notificarSesionInvalida = true } = {}) =>
  solicitar('/auth/me', { notificarSesionInvalida })

export const obtenerContextoEmpresa = async () => {
  const respuesta = await solicitar('/auth/contexto-empresa')
  const empresa = respuesta.empresa

  if (
    empresa === null ||
    typeof empresa !== 'object' ||
    empresa.id === undefined ||
    typeof empresa.razonSocial !== 'string' ||
    typeof empresa.cuit !== 'string'
  ) {
    throw new AuthServiceError('El servidor devolvió una empresa inválida', {
      tipo: TIPOS_ERROR_AUTH.RESPUESTA_INVALIDA,
    })
  }

  // Valores vigentes de la parametrización de la empresa ({ clave: valor }). Si el servidor no pudo leerlos (parametros: null) o la respuesta no es
  // un objeto, quedan en null = "no disponibles": los consumidores NO deben reemplazarlos por valores propios.
  const parametros = respuesta.parametros !== null && typeof respuesta.parametros === 'object' && !Array.isArray(respuesta.parametros)
    ? respuesta.parametros
    : null

  return {
    id: empresa.id,
    razonSocial: empresa.razonSocial,
    cuit: empresa.cuit,
    parametros,
  }
}
