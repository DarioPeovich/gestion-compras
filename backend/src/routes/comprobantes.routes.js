import { Router } from 'express'

import {
  getTiposComprobante,
  reconciliarPendientes,
  verificarDuplicado,
  registrarComprobante,
} from '../controllers/comprobantes.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaDocumentoDeCuerpo } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
// Registrar desde un documento (documento_id en el cuerpo) exige la misma reserva; el alta manual no.
router.use('/registrar', exigirReservaDocumentoDeCuerpo)

router.get('/tipos',      getTiposComprobante)
router.get('/reconciliar-pendientes', reconciliarPendientes)
router.get('/verificar-duplicado', verificarDuplicado) 
router.post('/registrar', registrarComprobante)

export default router
