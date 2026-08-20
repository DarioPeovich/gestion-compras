import { Router } from 'express'

import { altaEmpresa, altaUsuario } from '../controllers/admin.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'

const router = Router()

router.use(autenticarRequest, requerirAdminSes)
router.post('/empresas', altaEmpresa)
router.post('/usuarios', altaUsuario)

export default router
