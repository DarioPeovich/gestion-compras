import { Router } from 'express'
import { getIvaTipos } from '../controllers/iva-tipos.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa)

router.get('/', getIvaTipos)

export default router
