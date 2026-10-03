import { fetchWinDev } from '../services/windevHttp.js'

const construirUrlSucursales = (windevApiUrl, segmentos = []) => {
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
  const rutaFinal = ['apicompras', 'sucursales', ...segmentos]
    .map((segmento) => encodeURIComponent(segmento))
    .join('/')
  url.pathname = `${rutaBase}/${rutaFinal}`
  return url.toString()
}

// =============================================================================
// GET /api/sucursales
// =============================================================================
export const getSucursales = async (req, res, next) => {
  try {
    const response = await fetchWinDev(construirUrlSucursales(req.contextoEmpresa.windevApiUrl))
    const data     = await response.json()
    // WinDev devuelve array directo, no { data: [] }
    const lista = Array.isArray(data) ? data : (data.data || [])
    res.json({ ok: true, data: lista })
  } catch (error) {
    next(error)
  }
}

// =============================================================================
// GET /api/sucursales/depositos/:sucursalId
// =============================================================================
export const getDepositosPorSucursal = async (req, res, next) => {
  try {
    const { sucursalId } = req.params
    const response = await fetchWinDev(construirUrlSucursales(
      req.contextoEmpresa.windevApiUrl,
      ['depositos', sucursalId],
    ))
    const data     = await response.json()
    res.json({ ok: true, data: data.data || [] })
  } catch (error) {
    next(error)
  }
}
