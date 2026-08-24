import { Router } from 'express'

import {
  abrirPdf,
  crear,
  eliminar,
  extraer,
  listar,
  obtener,
} from '../controllers/documentosCompras.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { procesarUploadDocumento } from '../middleware/documentosUpload.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
router.post('/', procesarUploadDocumento, crear)
router.get('/', listar)
router.get('/:id/pdf', abrirPdf)
router.post('/:id/extraer', extraer)
router.get('/:id', obtener)
router.delete('/:id', eliminar)

export default router
