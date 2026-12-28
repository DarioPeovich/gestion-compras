import { Router } from 'express'

import { crearControladoresTesorerias } from '../controllers/tesorerias.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminEmpresa from '../middleware/requerirAdminEmpresa.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Configuración de Tesorerías: sólo ADMIN_EMPRESA, sobre su propia empresa. Las dependencias son inyectables para probar el enrutamiento real.
export const crearRouterTesorerias = ({
  autenticar = autenticarRequest,
  contexto = resolverContextoEmpresa,
  exigirAdmin = requerirAdminEmpresa,
  prisma = resolverPrismaEmpresa,
  controladores = crearControladoresTesorerias(),
} = {}) => {
  const router = Router()
  router.use(autenticar, contexto, exigirAdmin, prisma)
  router.get('/', controladores.listar)
  router.post('/', controladores.crear)
  router.get('/:id', controladores.obtener)
  router.put('/:id', controladores.actualizar)
  router.post('/:id/cuentas', controladores.crearCuenta)
  router.put('/:id/cuentas/:cuentaId', controladores.renombrarCuenta)
  router.put('/:id/cuentas/:cuentaId/medios/:medio', controladores.habilitarMedio)
  router.delete('/:id/cuentas/:cuentaId/medios/:medio', controladores.deshabilitarMedio)
  router.put('/:id/operadores/:usuarioId', controladores.autorizar)
  router.delete('/:id/operadores/:usuarioId', controladores.revocar)
  return router
}

export default crearRouterTesorerias()
