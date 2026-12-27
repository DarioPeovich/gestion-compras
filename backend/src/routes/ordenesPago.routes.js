import { Router } from 'express'

import { crearControladoresOrdenesPago } from '../controllers/ordenesPago.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminEmpresa from '../middleware/requerirAdminEmpresa.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Sólo la asignación de permisos depende del rol; operar órdenes depende de los permisos y de la Tesorería (los valida el servicio).
export const crearRouterOrdenesPago = ({
  autenticar = autenticarRequest,
  contexto = resolverContextoEmpresa,
  exigirAdmin = requerirAdminEmpresa,
  prisma = resolverPrismaEmpresa,
  controladores = crearControladoresOrdenesPago(),
} = {}) => {
  const router = Router()
  router.use(autenticar, contexto, prisma)
  router.get('/permisos', exigirAdmin, controladores.listarPermisos)
  router.put('/permisos/:usuarioId', exigirAdmin, controladores.asignarPermisos)
  router.get('/facturas-elegibles', controladores.facturasElegibles)
  router.get('/preparacion', controladores.preparar)
  router.post('/', controladores.confirmar)
  router.post('/:id/anulacion', controladores.anular)
  return router
}

export default crearRouterOrdenesPago()
