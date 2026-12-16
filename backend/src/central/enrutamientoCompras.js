import cors from 'cors'
import { request as solicitarHttp } from 'node:http'
import { request as solicitarHttps } from 'node:https'
import { pipeline } from 'node:stream'

import { BASE_COMPRAS } from '../config/frontendEstatico.js'
import { obtenerCookie } from '../controllers/auth.controller.js'
import { autenticarTokenSesion, NOMBRE_COOKIE_SESION } from '../services/authService.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE } from './delegacionCompras.js'

// Enrutamiento del acceso único (documento 10, secciones 20.7 y 20.8): /compras/* se reenvía tal como llega, en flujo (archivos, PDF, imágenes y
// respuestas largas sin acumularlas ni limitar su duración), a la instancia (A o B) de la empresa de la sesión. Esa instancia sirve el frontend y la API
// de su propia versión, así que ambos siempre corresponden. La instancia sigue autenticando y autorizando con la misma cookie.
const DE_UNA_CONEXION = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'upgrade']

const encabezadosReenviables = (encabezados, excluidos = []) => {
  const propios = String(encabezados.connection ?? '').split(',').map((n) => n.trim().toLowerCase())
  const fuera = new Set([...DE_UNA_CONEXION, ...propios, ...excluidos])
  return Object.fromEntries(Object.entries(encabezados).filter(([nombre]) => !fuera.has(nombre)))
}

const esNavegacion = (req) => (req.method === 'GET' || req.method === 'HEAD') && String(req.headers.accept ?? '').includes('text/html')

const MENSAJE = 'SES Compras no está disponible en este momento.'
const SIN_SESION = 'No autenticado'
const PAGINA_NO_DISPONIBLE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SES Compras no disponible</title>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1.5rem;text-align:center;color:#0f172a">
<h1 style="font-size:1.25rem">${MENSAJE}</h1><p>Tu sesión se conserva. Volvé a intentar en unos minutos.</p>
<p><button onclick="location.reload()">Volver a intentar</button>
<button onclick="fetch('/api/auth/logout',{method:'POST'}).then(()=>location.assign('/'))">Cerrar sesión</button></p></body></html>`

export const crearEnrutamientoCompras = ({
  direcciones,
  corsOptions,
  autenticarToken = autenticarTokenSesion,
  registrar = (detalle) => console.error('[central] SES Compras no disponible:', detalle),
}) => {
  const destinos = Object.fromEntries(Object.entries(direcciones).map(([id, direccion]) => {
    const url = new URL(direccion)
    return [id, { url, solicitar: url.protocol === 'https:' ? solicitarHttps : solicitarHttp }]
  }))
  // El origen lo controla SES Central; hacia Compras la llamada es entre servidores y no se reenvía.
  const verificarOrigen = cors(corsOptions)

  // Sin sesión se vuelve al ingreso único (en pantallas) o se responde 401. El Supervisor no usa Compras. Los usuarios de empresa siguen a su instancia.
  const exigirIngreso = async (req, res, next) => {
    const ruta = req.path.toLowerCase()
    const pantalla = esNavegacion(req) && !ruta.startsWith('/api/') && !ruta.startsWith('/assets/')
    try {
      const sesion = await autenticarToken(obtenerCookie(req, NOMBRE_COOKIE_SESION))
      if (sesion.rol === 'ADMIN_SES') return pantalla ? res.redirect(302, '/') : res.status(403).json({ ok: false, error: 'Acceso denegado' })
      req.instancia = sesion.instanciaId
      next()
    } catch (error) {
      if (error?.status !== 401 && error?.status !== 403) return next(error)
      if (pantalla) return res.redirect(302, `/?destino=${encodeURIComponent(req.originalUrl)}`)
      res.status(error.status).json({ ok: false, error: error.status === 401 ? SIN_SESION : 'Acceso denegado' })
    }
  }

  const reenviar = (req, res) => {
    const destino = destinos[req.instancia]
    const informar = (error) => {
      registrar(String(error?.code ?? error?.message ?? error))
      if (res.headersSent) return res.destroy()
      res.status(503).set('Cache-Control', 'no-store')
      if (esNavegacion(req)) return res.type('html').send(PAGINA_NO_DISPONIBLE)
      res.json({ ok: false, error: MENSAJE, code: CODIGO_COMPRAS_NO_DISPONIBLE })
    }
    if (!destino) return informar(new Error(`La instancia ${req.instancia} no está configurada`))
    const salida = destino.solicitar({
      protocol: destino.url.protocol,
      hostname: destino.url.hostname,
      port: destino.url.port,
      method: req.method,
      path: req.originalUrl,
      headers: { ...encabezadosReenviables(req.headers, ['origin', 'host']), host: destino.url.host },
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
