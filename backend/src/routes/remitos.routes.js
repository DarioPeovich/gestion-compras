import { Router } from 'express'

import { abrirPdfRemito, listarRemitos, obtenerRemito } from '../controllers/consultaRemitos.controller.js'
import { registrarRemito } from '../controllers/remitos.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)

router.post('/registrar', registrarRemito)
router.get('/', listarRemitos)
router.get('/:id', obtenerRemito)
router.get('/:id/pdf', abrirPdfRemito)

export default router
