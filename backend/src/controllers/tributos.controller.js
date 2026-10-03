import { fetchWinDev } from '../services/windevHttp.js'

const construirUrlCatalogo = (windevApiUrl, recurso) => {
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

const rolValido = (rol) => rol != null
  && typeof rol === 'object'
  && !Array.isArray(rol)
  && Number.isSafeInteger(rol.tributosRolesID)
  && rol.tributosRolesID > 0
  && typeof rol.nombre === 'string'
  && rol.nombre.trim().length > 0

// =============================================================================
// GET /api/tributos
// =============================================================================
export const getTributos = async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlCatalogo(
      req.contextoEmpresa.windevApiUrl,
      'tributos',
    ))
    const data = await response.json()
    res.json({ ok: true, data: data || [] })
  } catch (error) {
    next(error)
  }
}

// =============================================================================
// GET /api/tributos-roles
// =============================================================================
export const getTributosRoles = async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlCatalogo(
      req.contextoEmpresa.windevApiUrl,
      'tributos-roles',
    ))
    if (response.ok === false) {
      throw new Error(`WinDev rechazó el catálogo de roles tributarios (HTTP ${response.status})`)
    }
    const data = await response.json()
    if (!Array.isArray(data) || !data.every(rolValido)) {
      throw new Error('WinDev devolvió un catálogo de roles tributarios inválido')
    }
    res.json({ ok: true, data })
  } catch (error) {
    next(error)
  }
}
