import { sincronizarProveedores as sincronizarProveedoresService } from '../services/proveedoresSyncService.js'

export const sincronizarProveedores = async (req, res, next) => {
  try {
    const resultado = await sincronizarProveedoresService()
    res.json({ ok: true, ...resultado })
  } catch (error) {
    next(error)
  }
}
