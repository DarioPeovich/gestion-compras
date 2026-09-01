import { Router } from 'express'
import { sincronizarArticulos, sincronizarProveedores } from '../controllers/sync.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)

router.post('/proveedores', sincronizarProveedores)
router.post('/articulos', sincronizarArticulos)

export default router
