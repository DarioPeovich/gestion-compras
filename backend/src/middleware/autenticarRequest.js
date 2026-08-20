import {
  obtenerCookie,
  opcionesEliminarCookieSesion,
} from '../controllers/auth.controller.js'
import {
  autenticarTokenSesion,
  NOMBRE_COOKIE_SESION,
} from '../services/authService.js'

export const crearMiddlewareAutenticacion = ({ autenticar = autenticarTokenSesion } = {}) =>
  async (req, res, next) => {
    const token = obtenerCookie(req, NOMBRE_COOKIE_SESION)

    try {
      req.auth = await autenticar(token)
      next()
    } catch (error) {
      if (token && (error?.status === 401 || error?.status === 403)) {
        res.clearCookie(NOMBRE_COOKIE_SESION, opcionesEliminarCookieSesion())
      }
      next(error)
    }
  }

const autenticarRequest = crearMiddlewareAutenticacion()

export default autenticarRequest
