import { Router } from 'express'
import { getTributosRoles } from '../controllers/tributos.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa)

router.get('/', getTributosRoles)

export default router
