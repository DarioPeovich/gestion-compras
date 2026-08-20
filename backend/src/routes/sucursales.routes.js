import { Router } from 'express'
import { getSucursales, getDepositosPorSucursal } from '../controllers/sucursales.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa)

router.get('/',                      getSucursales)
router.get('/depositos/:sucursalId', getDepositosPorSucursal)

export default router
