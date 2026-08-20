import prismaGlobal from '../config/prismaGlobal.js'
import { AuthError } from '../services/authService.js'

export const crearResolverContextoEmpresa = ({ db = prismaGlobal } = {}) =>
  async (req, res, next) => {
    try {
      if (!req.auth) throw new AuthError('No autenticado', 401)
      if (req.auth.empresaId == null) throw new AuthError('Acceso denegado', 403)

      const empresa = await db.sesEmpresa.findUnique({
        where: { id: req.auth.empresaId },
        select: {
          id: true,
          razonSocial: true,
          cuit: true,
          postgresDatabase: true,
          windevApiUrl: true,
          activa: true,
        },
      })

      if (!empresa || empresa.activa !== true) {
        throw new AuthError('Acceso denegado', 403)
      }

      req.contextoEmpresa = {
        empresaId: empresa.id,
        razonSocial: empresa.razonSocial,
        cuit: empresa.cuit,
        postgresDatabase: empresa.postgresDatabase,
        windevApiUrl: empresa.windevApiUrl,
      }
      next()
    } catch (error) {
      next(error)
    }
  }

const resolverContextoEmpresa = crearResolverContextoEmpresa()

export default resolverContextoEmpresa
