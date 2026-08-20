import { Router } from 'express'

import { getStatus, getStatusWinDev } from '../controllers/status.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.get('/', getStatus)
router.get('/windev', autenticarRequest, resolverContextoEmpresa, getStatusWinDev)

export default router
