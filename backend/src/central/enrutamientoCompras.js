import cors from 'cors'
import { request as solicitarHttp } from 'node:http'
import { request as solicitarHttps } from 'node:https'
import { pipeline } from 'node:stream'

import { BASE_COMPRAS } from '../config/frontendEstatico.js'
import { obtenerCookie } from '../controllers/auth.controller.js'
import { autenticarTokenSesion, NOMBRE_COOKIE_SESION } from '../services/authService.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE, validarUrlCompras } from './delegacionCompras.js'

// Enrutamiento del acceso único (documento 10, sección 20.7): /compras/* se reenvía a SES Compras tal como llega, en flujo (archivos, PDF,
// imágenes y respuestas largas sin acumularlas ni limitar su duración). Compras sigue autenticando y autorizando con la misma cookie.
const DE_UNA_CONEXION = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'upgrade']

const encabezadosReenviables = (encabezados, excluidos = []) => {
  const propios = String(encabezados.connection ?? '').split(',').map((n) => n.trim().toLowerCase())
  const fuera = new Set([...DE_UNA_CONEXION, ...propios, ...excluidos])
  return Object.fromEntries(Object.entries(encabezados).filter(([nombre]) => !fuera.has(nombre)))
}

const esNavegacion = (req) => (req.method === 'GET' || req.method === 'HEAD') && String(req.headers.accept ?? '').includes('text/html')

const MENSAJE = 'SES Compras no está disponible en este momento.'
const PAGINA_NO_DISPONIBLE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SES Compras no disponible</title>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1.5rem;text-align:center;color:#0f172a">
<h1 style="font-size:1.25rem">${MENSAJE}</h1><p>Tu sesión se conserva. Volvé a intentar en unos minutos.</p>
<p><button onclick="location.reload()">Volver a intentar</button>
<button onclick="fetch('/api/auth/logout',{method:'POST'}).then(()=>location.assign('/'))">Cerrar sesión</button></p></body></html>`

export const crearEnrutamientoCompras = ({
  comprasUrl,
  corsOptions,
  autenticarToken = autenticarTokenSesion,
  registrar = (detalle) => console.error('[central] SES Compras no disponible:', detalle),
}) => {
  const destino = new URL(validarUrlCompras(comprasUrl))
  const solicitar = destino.protocol === 'https:' ? solicitarHttps : solicitarHttp
  // El origen lo controla SES Central; hacia Compras la llamada es entre servidores y no se reenvía.
  const verificarOrigen = cors(corsOptions)

  // Al abrir una pantalla sin sesión (o como Supervisor) se vuelve al ingreso único. La API y los archivos no pasan por acá.
  const exigirIngreso = async (req, res, next) => {
    const ruta = req.path.toLowerCase()
    if (!esNavegacion(req) || ruta.startsWith('/api/') || ruta.startsWith('/assets/')) return next()
    try {
      const sesion = await autenticarToken(obtenerCookie(req, NOMBRE_COOKIE_SESION))
      if (sesion.rol === 'ADMIN_SES') return res.redirect(302, '/')
      next()
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) return res.redirect(302, `/?destino=${encodeURIComponent(req.originalUrl)}`)
      next(error)
    }
  }

  const reenviar = (req, res) => {
    const informar = (error) => {
      registrar(String(error?.code ?? error?.message ?? error))
      if (res.headersSent) return res.destroy()
      res.status(503).set('Cache-Control', 'no-store')
      if (esNavegacion(req)) return res.type('html').send(PAGINA_NO_DISPONIBLE)
      res.json({ ok: false, error: MENSAJE, code: CODIGO_COMPRAS_NO_DISPONIBLE })
    }
    const salida = solicitar({
      protocol: destino.protocol,
      hostname: destino.hostname,
      port: destino.port,
      method: req.method,
      path: req.originalUrl,
      headers: { ...encabezadosReenviables(req.headers, ['origin', 'host']), host: destino.host },
      agent: false,
    }, (respuesta) => {
      res.writeHead(respuesta.statusCode, encabezadosReenviables(respuesta.headers, ['access-control-allow-origin', 'access-control-allow-credentials']))
      pipeline(respuesta, res, () => {})
    })
    salida.on('error', (error) => { if (!res.destroyed) informar(error) })
    // Si el navegador abandona la petición, se corta también hacia Compras.
    res.on('close', () => { if (!res.writableFinished) salida.destroy() })
    req.pipe(salida)
  }

  return (app) => {
    app.use(`${BASE_COMPRAS}/api`, verificarOrigen)
    app.use(BASE_COMPRAS, exigirIngreso, reenviar)
  }
}
