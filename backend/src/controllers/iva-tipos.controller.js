import { obtenerTiposIva } from '../services/ivaTiposService.js'

// =============================================================================
// GET /api/iva-tipos
// =============================================================================
export const getIvaTipos = async (req, res, next) => {
  try {
    const data = await obtenerTiposIva({ windevApiUrl: req.contextoEmpresa.windevApiUrl })
    res.json({ ok: true, data: data || [] })
  } catch (error) {
    next(error)
  }
}
