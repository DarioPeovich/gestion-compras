import { Router } from 'express'

import {
  activarSupervisorInicial,
  identificarAcceso,
  login,
  logout,
  me,
  obtenerContextoEmpresa,
  obtenerPrismaContextoEmpresa,
} from '../controllers/auth.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa, { crearResolverContextoEmpresa } from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.post('/identificar', identificarAcceso)
router.post('/activar-supervisor', activarSupervisorInicial)
router.post('/login', login)
router.post('/logout', logout)
router.get('/me', autenticarRequest, me)
router.get(
  '/contexto-empresa',
  autenticarRequest,
  crearResolverContextoEmpresa({ permitirBloqueada: true }),
  obtenerContextoEmpresa,
)
router.get(
  '/contexto-empresa/prisma',
  autenticarRequest,
  resolverContextoEmpresa,
  resolverPrismaEmpresa,
  obtenerPrismaContextoEmpresa,
)

export default router
