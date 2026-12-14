import { Router } from 'express'

import { consultarEstadoPropio } from '../controllers/mantenimiento.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'

// Estado de mantenimiento de la empresa propia. Queda disponible durante el bloqueo; la administración está en /api/admin/mantenimiento.
const router = Router()

router.get('/', autenticarRequest, consultarEstadoPropio)

export default router
