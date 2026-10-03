import { fetchWinDev } from '../services/windevHttp.js'

const construirUrlIvaTipos = (windevApiUrl) => {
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
  url.pathname = `${rutaBase}/apicompras/iva-tipos`
  return url.toString()
}

// =============================================================================
// GET /api/iva-tipos
// =============================================================================
export const getIvaTipos = async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlIvaTipos(req.contextoEmpresa.windevApiUrl))
    const data     = await response.json()
    res.json({ ok: true, data: data || [] })
  } catch (error) {
    next(error)
  }
}
