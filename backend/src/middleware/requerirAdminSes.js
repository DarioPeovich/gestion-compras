import { AuthError } from '../services/authService.js'

export const requerirAdminSes = (req, res, next) => {
  if (!req.auth) return next(new AuthError('No autenticado', 401))
  if (req.auth.rol !== 'ADMIN_SES' || req.auth.empresaId !== null) {
    return next(new AuthError('Acceso denegado', 403))
  }
  next()
}

export default requerirAdminSes
