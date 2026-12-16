import {
  obtenerCookie,
  opcionesEliminarCookieSesion,
} from '../controllers/auth.controller.js'
import {
  autenticarTokenSesion,
  NOMBRE_COOKIE_SESION,
} from '../services/authService.js'

export const CODIGO_INSTANCIA_INCORRECTA = 'INSTANCIA_INCORRECTA'

// Con SES_INSTANCIA_ID definido (documento 10, sección 20.8) el backend sólo atiende a las empresas asignadas a su instancia, aun si le llegan
// directamente. El Supervisor no pertenece a ninguna empresa y no se limita.
export const crearMiddlewareAutenticacion = ({ autenticar = autenticarTokenSesion, env = process.env } = {}) =>
  async (req, res, next) => {
    const token = obtenerCookie(req, NOMBRE_COOKIE_SESION)

    try {
      req.auth = await autenticar(token)
      if (env.SES_INSTANCIA_ID && req.auth.empresaId != null && req.auth.instanciaId !== env.SES_INSTANCIA_ID) {
        return res.status(403).json({ ok: false, code: CODIGO_INSTANCIA_INCORRECTA, error: 'La empresa no está asignada a esta instancia de SES' })
      }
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
