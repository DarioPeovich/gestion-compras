import { pedirEjecutor } from './infraestructura.js'
import { VERSION_BACKEND } from '../config/versionBackend.js'

// Admisión de peticiones de SES Central durante su propia actualización (documento 10, sección 21.9, 6D.3).
// Central consulta al ejecutor del anfitrión, por su socket privado, si debe tener la admisión cerrada. No hay ningún control que alguien pueda activar desde
// afuera: sólo el ejecutor, mientras actualiza, puede pedir el cierre, y lo hace con una vigencia corta que renueva en cada consulta. Si el ejecutor se
// interrumpe, el cierre vence solo y Central vuelve a admitir peticiones sin ningún paso manual.
// Cerrada la admisión: las peticiones operativas nuevas (SES Compras bajo /compras/ y la API, salvo las de estado y progreso) reciben 503; las que ya estaban
// admitidas terminan. La pantalla, el estado y la consulta de la operación de actualización siguen disponibles.
export const CODIGO_CENTRAL_ACTUALIZANDO = 'CENTRAL_ACTUALIZANDO'
const MENSAJE = 'SES Central se está actualizando. Volvé a intentar en unos minutos.'
const PAGINA = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>SES se está actualizando</title>
<body style="font-family:system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1.5rem;text-align:center;color:#0f172a">
<h1 style="font-size:1.25rem">SES se está actualizando.</h1><p>Es una interrupción breve. Tu sesión se conserva: volvé a intentar en unos minutos.</p>
<p><button onclick="location.reload()">Volver a intentar</button></p></body></html>`

// Lo que sigue disponible con la admisión cerrada: pantalla y archivos (no son operaciones), el estado, la sesión y la consulta de la actualización.
export const esPeticionPermitida = (req) => {
  const ruta = String(req.path ?? '').toLowerCase()
  if (ruta === '/api/status') return true
  if (req.method === 'GET' && ruta === '/api/auth/me') return true
  if (req.method === 'GET' && /^\/api\/admin\/central(\/|$)/.test(ruta)) return true
  return !/^\/(api|compras)(\/|$)/.test(ruta)
}

export const crearAdmision = ({
  socketEjecutor, pedir = pedirEjecutor, version = VERSION_BACKEND, intervaloMs = 1000, ahora = Date.now,
  registrar = (detalle) => console.error('[central] Consulta de admisión al ejecutor:', detalle),
} = {}) => {
  let cierre = null
  let enCurso = 0
  let temporizador = null
  let consultando = false

  const cerrada = () => cierre !== null && ahora() < cierre.hasta

  const rechazar = (req, res) => {
    res.status(503).set({ 'Cache-Control': 'no-store', 'Retry-After': '30' })
    const pantalla = (req.method === 'GET' || req.method === 'HEAD') && String(req.headers.accept ?? '').includes('text/html')
    if (pantalla) return res.type('html').send(PAGINA)
    return res.json({ ok: false, error: MENSAJE, code: CODIGO_CENTRAL_ACTUALIZANDO })
  }

  // Lo que se cuenta como «en curso»: cada petición operativa admitida, hasta que su respuesta termina o la conexión se corta.
  const middleware = (req, res, next) => {
    if (esPeticionPermitida(req)) return next()
    if (cerrada()) return rechazar(req, res)
    enCurso += 1
    let contada = true
    res.once('close', () => { if (contada) { contada = false; enCurso -= 1 } })
    return next()
  }

  // Informa al ejecutor lo que Central aplicó, cuántas peticiones tiene en curso y su versión; recibe si debe tener la admisión cerrada.
  const consultar = async () => {
    if (!socketEjecutor || consultando) return
    consultando = true
    try {
      const { status, datos } = await pedir(socketEjecutor, {
        method: 'POST', path: '/v1/central/admision', tiempoMaximoMs: 3000,
        cuerpo: { id: cierre?.id ?? null, cerrada: cerrada(), enCurso, version },
      })
      if (status === 200 && datos?.ok === true) {
        const vigenciaMs = Number.isFinite(datos.vigenciaMs) ? Math.min(Math.max(datos.vigenciaMs, 1000), 60_000) : 15_000
        cierre = datos.cerrada === true && typeof datos.id === 'string' ? { id: datos.id, hasta: ahora() + vigenciaMs } : null
      }
      // Cualquier otra respuesta (ejecutor viejo, sin socket) no renueva el cierre: vence solo.
    } catch (error) {
      registrar(error.code ?? error.message)
    } finally {
      consultando = false
    }
  }

  return {
    middleware,
    consultar,
    cerrada,
    enCurso: () => enCurso,
    iniciar() {
      if (temporizador || !socketEjecutor) return
      consultar()
      temporizador = setInterval(consultar, intervaloMs)
      temporizador.unref()
    },
    detener() { clearInterval(temporizador); temporizador = null },
  }
}
