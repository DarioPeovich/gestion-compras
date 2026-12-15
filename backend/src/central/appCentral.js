import cors from 'cors'
import express, { Router } from 'express'
import { resolve } from 'node:path'

import { crearCorsOptions } from '../config/corsConfig.js'
import { DIRECTORIO_FRONTEND, montarFrontend } from '../config/frontendEstatico.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { identificarAcceso, activarSupervisorInicial, logout, me, opcionesCookieSesion } from '../controllers/auth.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { errorHandler } from '../middleware/errorHandler.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import adminCatalogoRouter from '../routes/adminCatalogo.routes.js'
import { iniciarSesion, NOMBRE_COOKIE_SESION } from '../services/authService.js'
import { crearDelegacionCompras } from './delegacionCompras.js'

// SES Central (documento 10, sección 20.6): proceso propio con la autenticación y la administración existentes sobre ses_global.
// No abre bases de empresa: lo que las necesita se delega en SES Compras.
export const DIRECTORIO_FRONTEND_CENTRAL = resolve(DIRECTORIO_FRONTEND, '..', 'dist-central')
export const PUERTO_CENTRAL = 3002

const login = async (req, res, next) => {
  try {
    const resultado = await iniciarSesion(req.body ?? {}, { soloSupervisor: true })
    res.cookie(NOMBRE_COOKIE_SESION, resultado.token, opcionesCookieSesion())
    res.json({ ok: true, usuario: resultado.usuario })
  } catch (error) {
    next(error)
  }
}

export const crearAppCentral = ({
  env = process.env,
  autenticar = autenticarRequest,
  db = prismaGlobal,
  delegar = crearDelegacionCompras({ comprasUrl: env.SES_COMPRAS_URL }),
  directorioFrontend = DIRECTORIO_FRONTEND_CENTRAL,
} = {}) => {
  const app = express()
  montarFrontend(app, { env, directorio: directorioFrontend, indice: 'central.html' })
  app.use(cors(crearCorsOptions({ SES_FRONTEND_ORIGINS: env.SES_CENTRAL_ORIGINS?.trim() || env.SES_FRONTEND_ORIGINS, SES_FRONTEND_ORIGIN: env.SES_FRONTEND_ORIGIN })))
  app.use(express.json())

  app.get('/api/status', async (req, res) => {
    try {
      await db.$queryRaw`SELECT 1`
      res.json({ ok: true, servicio: 'SES Central API', estado: 'ACTIVO', database: { estado: 'ACTIVA' } })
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
  auth.get('/me', autenticar, requerirAdminSes, me)
  app.use('/api/auth', auth)

  const admin = Router()
  admin.use(autenticar, requerirAdminSes)
  admin.use('/mantenimiento', delegar)
  admin.use('/empresas/:empresaId/parametros', delegar)
  admin.use(adminCatalogoRouter)
  app.use('/api/admin', admin)

  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Recurso no disponible en SES Central' }))
  app.use(errorHandler)
  return app
}

