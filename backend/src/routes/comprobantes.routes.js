import { Router } from 'express'

import {
  getTiposComprobante,
  reconciliarPendientes,
  verificarDuplicado,
  registrarComprobante,
} from '../controllers/comprobantes.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)

router.get('/tipos',      getTiposComprobante)
router.get('/reconciliar-pendientes', reconciliarPendientes)
router.get('/verificar-duplicado', verificarDuplicado) 
router.post('/registrar', registrarComprobante)

export default router
