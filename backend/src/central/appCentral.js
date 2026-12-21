import cors from 'cors'
import express, { Router } from 'express'
import { resolve } from 'node:path'

import { crearCorsOptions } from '../config/corsConfig.js'
import { VERSION_BACKEND } from '../config/versionBackend.js'
import { BASE_COMPRAS, DIRECTORIO_FRONTEND, montarFrontend } from '../config/frontendEstatico.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { identificarAcceso, activarSupervisorInicial, login, logout, me } from '../controllers/auth.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { errorHandler } from '../middleware/errorHandler.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import adminCatalogoRouter from '../routes/adminCatalogo.routes.js'
import { crearAdmision } from './admision.js'
import { crearDelegacionInstancias } from './delegacionInstancias.js'
import { crearEnrutamientoCompras } from './enrutamientoCompras.js'
import { crearPromocionAutomatica } from './promocionAutomatica.js'
import { crearConsultaDistribucion, crearConsultaInfraestructura, crearRutasVersiones } from './infraestructura.js'
import { leerDireccionesInstancias } from './instancias.js'

// SES Central (documento 10, sección 20.6): proceso propio con la autenticación y la administración existentes sobre ses_global.
// No abre bases de empresa: lo que las necesita se delega en SES Compras.
export const DIRECTORIO_FRONTEND_CENTRAL = resolve(DIRECTORIO_FRONTEND, '..', 'dist-central')
export const PUERTO_CENTRAL = 3002

// Entradas anteriores sin prefijo (por ejemplo /captura): llevan a la misma pantalla bajo /compras/.
const redirigirEntradasAnteriores = (req, res, next) => {
  const ruta = req.path.toLowerCase()
  const propia = ruta === '/' || /^\/(api|assets|compras)(\/|$)/.test(ruta) || ruta.includes('.')
  if (propia || req.method !== 'GET' || !String(req.headers.accept ?? '').includes('text/html')) return next()
  res.redirect(302, `${BASE_COMPRAS}${req.originalUrl}`)
}

export const crearAppCentral = ({
  env = process.env,
  autenticar = autenticarRequest,
  db = prismaGlobal,
  direcciones = leerDireccionesInstancias(env),
  delegar = crearDelegacionInstancias({ direcciones, db }),
  directorioFrontend = DIRECTORIO_FRONTEND_CENTRAL,
  autenticarToken,
  infraestructura = crearConsultaInfraestructura({ db, direcciones, socketEjecutor: env.SES_EJECUTOR_SOCKET?.trim() || null }),
  // Finalización automática (documento 10, sección 21.6): al terminar el ciclo se pide la promoción de siempre; la comprueba el script.
  promocion = crearPromocionAutomatica({ db, socketEjecutor: env.SES_EJECUTOR_SOCKET?.trim() || null }),
  // Cierre ordenado de la admisión durante la actualización de Central (21.9, 6D.3). Aquí no consulta nada: el arranque (central.js) es quien la inicia.
  admision = crearAdmision({ socketEjecutor: env.SES_EJECUTOR_SOCKET?.trim() || null }),
  versiones = crearRutasVersiones({
    socketEjecutor: env.SES_EJECUTOR_SOCKET?.trim() || null,
    despuesDeResponder: (pedido, status, datos, req) => {
      if (status < 300 && pedido.path === '/v1/distribucion' && req.body?.accion === 'aprobar') promocion.alAprobar(datos?.operacion?.id)
    },
  }),
} = {}) => {
  const app = express()
  const corsOptions = crearCorsOptions({ SES_FRONTEND_ORIGINS: env.SES_CENTRAL_ORIGINS?.trim() || env.SES_FRONTEND_ORIGINS, SES_FRONTEND_ORIGIN: env.SES_FRONTEND_ORIGIN })
  // Primero de todo: con la admisión cerrada (sólo mientras el ejecutor actualiza Central) nada operativo entra, y cada petición admitida se cuenta hasta que termina.
  app.use(admision.middleware)
  // Antes de leer cuerpos: lo que va a SES Compras pasa en flujo.
  crearEnrutamientoCompras({ direcciones, corsOptions, autenticarToken })(app)
  app.use(redirigirEntradasAnteriores)
  montarFrontend(app, { env, directorio: directorioFrontend, indice: 'central.html' })
  app.use(cors(corsOptions))
  app.use(express.json())

  app.get('/api/status', async (req, res) => {
    try {
      await db.$queryRaw`SELECT 1`
      res.json({ ok: true, servicio: 'SES Central API', estado: 'ACTIVO', version: VERSION_BACKEND, database: { estado: 'ACTIVA' } })
    } catch (error) {
      console.error('[central] ses_global no disponible:', error)
      res.status(503).json({ ok: false, servicio: 'SES Central API', estado: 'NO_DISPONIBLE', database: { estado: 'NO_DISPONIBLE' } })
    }
  })

  const auth = Router()
  auth.post('/identificar', identificarAcceso)
  auth.post('/activar-supervisor', activarSupervisorInicial)
  auth.post('/login', login)
  auth.post('/logout', logout)
  auth.get('/me', autenticar, me)
  app.use('/api/auth', auth)

  const admin = Router()
  admin.use(autenticar, requerirAdminSes)
  // Habilitar la última empresa actualizada puede completar el ciclo: después de responder se evalúa la finalización automática.
  admin.use('/mantenimiento', (req, res, next) => {
    if (req.method === 'POST' && /^\/[0-9a-f-]{36}\/habilitar\/?$/i.test(req.path)) res.on('finish', () => { if (res.statusCode < 300) promocion.alHabilitar() })
    next()
  }, delegar)
  admin.use('/empresas/:empresaId/parametros', delegar)
  // Reactivar exige verificar la base de la empresa: lo resuelve su instancia (documento 10, sección 20.9). Desactivar no la necesita.
  admin.patch('/empresas/:empresaId/estado', (req, res, next) => (req.body?.activa === true ? delegar(req, res, next) : next()))
  // Sólo consulta: estado y versiones de las instancias y la infraestructura (documento 10, sección 21.3).
  admin.get('/infraestructura', infraestructura)
  admin.get('/versiones', versiones.versiones)
  // Fuera de /central/ a propósito: no es parte de lo que sigue disponible con la admisión cerrada.
  admin.get('/versiones/central', versiones.versionesCentral)
  admin.get('/instalacion', versiones.consultarInstalacion)
  admin.post('/instalacion', versiones.instalar)
  // Circuito de distribución (documento 10, sección 21.5). El mantenimiento sigue por sus rutas de siempre.
  admin.get('/distribucion', crearConsultaDistribucion({ db }))
  admin.post('/distribucion', versiones.operarDistribucion)
  // Actualización de SES Central (documento 10, sección 21.9, 6D.3): la consulta sigue disponible mientras Central se reinicia; el pedido sólo lo inicia el Supervisor.
  admin.get('/central/operacion', versiones.consultarCentral)
  admin.post('/central/actualizacion', versiones.actualizarCentral)
  admin.get('/respaldos', versiones.listarRespaldos)
  admin.get('/respaldos/operacion', versiones.consultarRespaldo)
  admin.post('/respaldos', versiones.respaldar)
  admin.post('/respaldos/restauracion', versiones.restaurar)
  admin.use(adminCatalogoRouter)
  app.use('/api/admin', admin)

  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Recurso no disponible en SES Central' }))
  app.use(errorHandler)
  return app
}

