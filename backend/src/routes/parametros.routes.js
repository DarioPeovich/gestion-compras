import { Router } from 'express'

import {
  actualizarParametroEmpresa,
  listarParametrosEmpresa,
} from '../controllers/parametros.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminEmpresa from '../middleware/requerirAdminEmpresa.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// ADMIN_EMPRESA administra los parámetros de nivel EMPRESA de su propia empresa (la empresa sale del token, nunca de la petición).
// Las dependencias son inyectables para probar el enrutamiento real sin la base global.
export const crearRouterParametros = ({
  autenticar = autenticarRequest,
  contexto = resolverContextoEmpresa,
  exigirAdmin = requerirAdminEmpresa,
  prisma = resolverPrismaEmpresa,
  listar = listarParametrosEmpresa,
  actualizar = actualizarParametroEmpresa,
} = {}) => {
  const router = Router()
  router.use(autenticar, contexto, exigirAdmin, prisma)
  router.get('/', listar)
  router.put('/:clave', actualizar)
  return router
}

export default crearRouterParametros()
