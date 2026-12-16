import { VERSION_BACKEND } from '../config/versionBackend.js'

export const CODIGO_FRONTEND_INCOMPATIBLE = 'FRONTEND_INCOMPATIBLE'
export const CABECERA_VERSION_FRONTEND = 'x-ses-version'

// Con varias instancias (documento 10, sección 20.8) un navegador puede conservar el frontend de otra versión: una pestaña abierta antes de un
// cambio de versión. Sólo opera quien llega con el frontend compilado junto con este backend. Se activa al definir SES_INSTANCIA_ID.
// La administración del Supervisor (/api/admin) no es operación comercial y la usa también SES Central entre servidores; /api/status es el control de estado.
export const crearExigirVersionFrontend = ({ env = process.env, version = VERSION_BACKEND } = {}) => (req, res, next) => {
  if (!env.SES_INSTANCIA_ID) return next()
  const ruta = req.path.toLowerCase()
  if (ruta === '/api/status' || ruta.startsWith('/api/status/') || ruta === '/api/admin' || ruta.startsWith('/api/admin/') || !ruta.startsWith('/api/')) return next()
  if (req.headers[CABECERA_VERSION_FRONTEND] === version) return next()
  res.status(409).json({
    ok: false,
    code: CODIGO_FRONTEND_INCOMPATIBLE,
    error: 'La pantalla abierta pertenece a otra versión de SES. Recargá la página.',
  })
}

export default crearExigirVersionFrontend()
