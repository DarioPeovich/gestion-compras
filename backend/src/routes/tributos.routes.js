import { Router } from 'express'
import { getTributos } from '../controllers/tributos.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa)

router.get('/', getTributos)

export default router
