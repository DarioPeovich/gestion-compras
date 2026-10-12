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

const obtenerRespuestaCatalogo = async ({ ruta, validar, mensajeInvalido, mensajeError }) => {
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

  return respuesta
}

const obtenerCatalogo = async (opciones) => (await obtenerRespuestaCatalogo(opciones)).data

const DESTINOS_TRIBUTARIOS = ['ICL', 'IDC', 'IMP_INTERNO']
const ESTADOS_DESTINO = new Set(['CONFIGURADO', 'NO_CONFIGURADO', 'NO_VERIFICABLE', 'INVALIDO'])
const destinosTributariosValidos = (destinos) => destinos != null && typeof destinos === 'object'
  && DESTINOS_TRIBUTARIOS.every((destino) => {
    const entrada = destinos[destino]
    if (!ESTADOS_DESTINO.has(entrada?.estado)) return false
    return entrada.estado !== 'CONFIGURADO'
      || (Number.isSafeInteger(entrada.tributoSesId) && entrada.tributoSesId > 0
        && Number.isSafeInteger(entrada.tributosRolesID) && entrada.tributosRolesID > 0)
  })

// Catálogo de tributos más los destinos tributarios (ICL, IDC, IMP_INTERNO) que el backend validó
// contra la configuración de la empresa. El cliente los consume; nunca define su semántica.
export const obtenerCatalogoTributarioConDestinos = async () => {
  const opciones = {
    ruta: '/tributos',
    validar: tributoValido,
    mensajeInvalido: 'El servidor devolvió un catálogo de tributos inválido',
    mensajeError: 'No se pudo obtener el catálogo de tributos',
  }
  const respuesta = await obtenerRespuestaCatalogo(opciones)
  if (!destinosTributariosValidos(respuesta.destinosTributarios)) {
    throw new TributosServiceError('El servidor devolvió destinos tributarios inválidos')
  }
  return { tributos: respuesta.data, destinosTributarios: respuesta.destinosTributarios }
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
