import { Router } from 'express'

import { crearControladoresAplicacionNotasCredito } from '../controllers/aplicacionNotasCredito.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

export const crearRouterNotasCredito = ({
  autenticar = autenticarRequest,
  contexto = resolverContextoEmpresa,
  prisma = resolverPrismaEmpresa,
  controladores = crearControladoresAplicacionNotasCredito(),
} = {}) => {
  const router = Router()
  router.use(autenticar, contexto, prisma)
  router.get('/:id/aplicaciones', controladores.consultar)
  router.post('/:id/aplicaciones', controladores.aplicar)
  router.post('/:id/aplicaciones/:aplicacionId/reversion', controladores.revertir)
  return router
}

export default crearRouterNotasCredito()
