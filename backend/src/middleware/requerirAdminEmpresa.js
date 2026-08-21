import { AuthError } from '../services/authService.js'

export const requerirAdminEmpresa = (req, res, next) => {
  if (!req.auth) return next(new AuthError('No autenticado', 401))
  if (
    req.auth.rol !== 'ADMIN_EMPRESA' ||
    req.auth.empresaId == null ||
    !req.contextoEmpresa ||
    req.contextoEmpresa.empresaId !== req.auth.empresaId
  ) {
    return next(new AuthError('Acceso denegado', 403))
  }
  next()
}

export default requerirAdminEmpresa
