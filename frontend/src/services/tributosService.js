import apiClient from './apiClient.js'

export class TributosServiceError extends Error {
  constructor(message, status = null, { cause } = {}) {
    super(message, { cause })
    this.name = 'TributosServiceError'
    this.status = status
  }
}

const tributoValido = (tributo) => (
  tributo != null
  && typeof tributo === 'object'
  && !Array.isArray(tributo)
  && Number.isInteger(tributo.tributosSubTablaID)
  && Number.isInteger(tributo.tributosTablaID)
  && typeof tributo.tributoNombre === 'string'
  && typeof tributo.tributoNombreAbrev === 'string'
  && (tributo.tributoAfipId === null || Number.isInteger(tributo.tributoAfipId))
  && typeof tributo.tributoTablaDescripcion === 'string'
)

const rolTributarioValido = (rol) => (
  rol != null
  && typeof rol === 'object'
  && !Array.isArray(rol)
  && Number.isSafeInteger(rol.tributosRolesID)
  && rol.tributosRolesID > 0
  && typeof rol.nombre === 'string'
  && rol.nombre.trim().length > 0
)

const obtenerCatalogo = async ({ ruta, validar, mensajeInvalido, mensajeError }) => {
  const response = await apiClient(ruta)

  let respuesta
  try {
    respuesta = await response.json()
  } catch (cause) {
    throw new TributosServiceError(mensajeInvalido, response.status, { cause })
  }

  if (!response.ok) {
    const mensaje = typeof respuesta?.error === 'string' ? respuesta.error : mensajeError
    throw new TributosServiceError(mensaje, response.status)
  }

  if (respuesta?.ok !== true || !Array.isArray(respuesta.data)
    || !respuesta.data.every(validar)) {
    throw new TributosServiceError(mensajeInvalido, response.status)
  }

  return respuesta.data
}

export const obtenerTributos = () => obtenerCatalogo({
  ruta: '/tributos',
  validar: tributoValido,
  mensajeInvalido: 'El servidor devolvió un catálogo de tributos inválido',
  mensajeError: 'No se pudo obtener el catálogo de tributos',
})

export const obtenerTributosRoles = () => obtenerCatalogo({
  ruta: '/tributos-roles',
  validar: rolTributarioValido,
  mensajeInvalido: 'El servidor devolvió un catálogo de roles tributarios inválido',
  mensajeError: 'No se pudo obtener el catálogo de roles tributarios',
})

export default Object.freeze({ obtenerTributos, obtenerTributosRoles })
