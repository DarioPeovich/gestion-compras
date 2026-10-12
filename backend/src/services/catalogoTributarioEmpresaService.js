import { fetchWinDev } from './windevHttp.js'

// Catálogos tributarios de una empresa (tributos y roles). Viven en el WinDev de cada empresa:
// sus IDs son locales a esa instalación y no tienen semántica portable.

export class CatalogoTributarioNoDisponibleError extends Error {
  constructor(message = 'No se pudo verificar el catálogo tributario de la empresa. Reintentá en unos minutos.') {
    super(message)
    this.name = 'CatalogoTributarioNoDisponibleError'
    this.status = 503
  }
}

export const construirUrlCatalogoTributario = (windevApiUrl, recurso) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') {
    throw new Error('windevApiUrl empresarial no está configurada')
  }

  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new Error('windevApiUrl empresarial no tiene un formato válido')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('windevApiUrl empresarial debe utilizar HTTP o HTTPS')
  }

  const rutaBase = url.pathname.replace(/\/+$/, '')
  url.pathname = `${rutaBase}/apicompras/${recurso}`
  return url.toString()
}

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

export const rolTributarioValido = (rol) => rol != null
  && typeof rol === 'object'
  && !Array.isArray(rol)
  && idPositivo(rol.tributosRolesID)
  && typeof rol.nombre === 'string'
  && rol.nombre.trim().length > 0

export const tributoCatalogoValido = (tributo) => tributo != null
  && typeof tributo === 'object'
  && !Array.isArray(tributo)
  && idPositivo(tributo.tributosSubTablaID)

const TIMEOUT_CATALOGO_MS = 10000

const leerCatalogo = async ({ windevApiUrl, recurso, validar, fetchImpl, timeoutMs }) => {
  const response = await fetchImpl(construirUrlCatalogoTributario(windevApiUrl, recurso), {}, { timeoutMs })
  if (!response || response.ok === false) throw new Error(`HTTP ${response?.status}`)
  const data = await response.json()
  if (!Array.isArray(data) || data.length === 0 || !data.every(validar)) throw new Error('catálogo inválido')
  return data
}

// Carga estricta para validar pertenencia: cualquier falla (sin URL, WinDev caído, respuesta
// inválida o vacía) se informa como catálogo no disponible, sin exponer detalles internos.
export const cargarCatalogoTributarioEmpresa = async ({
  windevApiUrl,
  fetchImpl = fetchWinDev,
  timeoutMs = TIMEOUT_CATALOGO_MS,
}) => {
  try {
    const [tributos, roles] = await Promise.all([
      leerCatalogo({ windevApiUrl, recurso: 'tributos', validar: tributoCatalogoValido, fetchImpl, timeoutMs }),
      leerCatalogo({ windevApiUrl, recurso: 'tributos-roles', validar: rolTributarioValido, fetchImpl, timeoutMs }),
    ])
    return {
      tributos: new Set(tributos.map((tributo) => tributo.tributosSubTablaID)),
      roles: new Set(roles.map((rol) => rol.tributosRolesID)),
    }
  } catch {
    throw new CatalogoTributarioNoDisponibleError()
  }
}
