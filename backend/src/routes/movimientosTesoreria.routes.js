import { Router } from 'express'

import { crearControladoresMovimientosTesoreria } from '../controllers/movimientosTesoreria.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Operación de fondos: no depende del rol, sino de la autorización en la Tesorería (la valida el servicio en cada acto).
export const crearRouterMovimientosTesoreria = ({
  autenticar = autenticarRequest,
  contexto = resolverContextoEmpresa,
  prisma = resolverPrismaEmpresa,
  controladores = crearControladoresMovimientosTesoreria(),
} = {}) => {
  const router = Router()
  router.use(autenticar, contexto, prisma)
  router.get('/saldos', controladores.saldos)
  router.get('/cuentas/:cuentaId/movimientos', controladores.movimientos)
  router.post('/cuentas/:cuentaId/apertura', controladores.apertura)
  router.post('/cuentas/:cuentaId/apertura/correccion', controladores.corregirApertura)
  router.post('/cuentas/:cuentaId/ingresos', controladores.ingreso)
  router.post('/cuentas/:cuentaId/egresos', controladores.egreso)
  router.post('/movimientos/:id/reversion', controladores.revertirMovimiento)
  router.post('/transferencias', controladores.transferir)
  router.post('/transferencias/:id/recepcion', controladores.recibir)
  router.post('/transferencias/:id/devolucion', controladores.devolver)
  router.post('/transferencias/:id/reversion', controladores.revertirTransferencia)
  return router
}

export default crearRouterMovimientosTesoreria()
