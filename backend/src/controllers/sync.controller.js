import { sincronizarProveedores as sincronizarProveedoresService } from '../services/proveedoresSyncService.js'
import { sincronizarArticulos as sincronizarArticulosService } from '../services/articulosSyncService.js'

export const sincronizarProveedores = async (req, res, next) => {
  try {
    const resultado = await sincronizarProveedoresService({
      db: req.prismaEmpresa,
      windevApiUrl: req.contextoEmpresa.windevApiUrl,
      postgresDatabase: req.contextoEmpresa.postgresDatabase,
    })
    res.json({ ok: true, ...resultado })
  } catch (error) {
    next(error)
  }
}

export const sincronizarArticulos = async (req, res, next) => {
  try {
    const resultado = await sincronizarArticulosService({
      db: req.prismaEmpresa,
      windevApiUrl: req.contextoEmpresa.windevApiUrl,
      postgresDatabase: req.contextoEmpresa.postgresDatabase,
    })
    res.json({ ok: true, ...resultado })
  } catch (error) {
    next(error)
  }
}
