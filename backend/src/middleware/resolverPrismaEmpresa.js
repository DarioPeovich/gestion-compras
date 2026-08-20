import { obtenerPrismaEmpresa } from '../config/prismaEmpresaManager.js'
import { AuthError } from '../services/authService.js'

export const crearResolverPrismaEmpresa = ({ obtenerPrisma = obtenerPrismaEmpresa } = {}) =>
  (req, res, next) => {
    try {
      if (!req.auth) throw new AuthError('No autenticado', 401)
      if (!req.contextoEmpresa) throw new AuthError('Acceso denegado', 403)

      req.prismaEmpresa = obtenerPrisma(req.contextoEmpresa.postgresDatabase)
      next()
    } catch (error) {
      next(error)
    }
  }

const resolverPrismaEmpresa = crearResolverPrismaEmpresa()

export default resolverPrismaEmpresa

