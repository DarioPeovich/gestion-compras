import { Router } from 'express'

import { anunciar, anunciarTodas, cancelar, confirmar, habilitar, listarMantenimientos } from '../controllers/mantenimiento.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import adminCatalogoRouter from './adminCatalogo.routes.js'
import adminParametrosRouter from './adminParametros.routes.js'

const router = Router()

router.use(autenticarRequest, requerirAdminSes)
router.use('/empresas/:empresaId/parametros', adminParametrosRouter)
router.get('/mantenimiento', listarMantenimientos)
router.post('/mantenimiento', anunciarTodas)
router.post('/mantenimiento/:empresaId', anunciar)
router.post('/mantenimiento/:empresaId/confirmar', confirmar)
router.post('/mantenimiento/:empresaId/habilitar', habilitar)
router.delete('/mantenimiento/:empresaId', cancelar)
router.use(adminCatalogoRouter)

export default router
