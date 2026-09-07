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

export const obtenerTributos = async () => {
  const response = await apiClient('/tributos')

  let respuesta
  try {
    respuesta = await response.json()
  } catch (cause) {
    throw new TributosServiceError('El servidor devolvió un catálogo de tributos inválido', response.status, { cause })
  }

  if (!response.ok) {
    const mensaje = typeof respuesta?.error === 'string'
      ? respuesta.error
      : 'No se pudo obtener el catálogo de tributos'
    throw new TributosServiceError(mensaje, response.status)
  }

  if (respuesta?.ok !== true || !Array.isArray(respuesta.data)
    || !respuesta.data.every(tributoValido)) {
    throw new TributosServiceError('El servidor devolvió un catálogo de tributos inválido', response.status)
  }

  return respuesta.data
}

export default Object.freeze({ obtenerTributos })
