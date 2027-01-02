import { Router } from 'express'

import {
  getTiposComprobante,
  listarComprobantes,
  obtenerComprobante,
  obtenerPago,
  obtenerActo,
  obtenerAplicaciones,
  abrirPdfComprobante,
  reconciliarPendientes,
  verificarDuplicado,
  registrarComprobante,
} from '../controllers/comprobantes.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaDocumentoDeCuerpo } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import { exigirOcrEnRegistroConDocumento } from '../middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
// Registrar desde un documento (documento_id en el cuerpo) exige la misma reserva; el alta manual no.
// Registrar desde un documento OCR exige además el OCR habilitado (parámetro ocr.habilitado); el alta manual no lo exige.
router.use('/registrar', exigirOcrEnRegistroConDocumento(), exigirReservaDocumentoDeCuerpo)

router.get('/', listarComprobantes)
router.get('/tipos',      getTiposComprobante)
router.get('/reconciliar-pendientes', reconciliarPendientes)
router.get('/verificar-duplicado', verificarDuplicado) 
router.post('/registrar', registrarComprobante)
// Al final: las rutas estáticas tienen prioridad sobre el identificador.
router.get('/pagos/:id', obtenerPago)
router.get('/actos/:id', obtenerActo)
router.get('/:id/aplicaciones', obtenerAplicaciones)
router.get('/:id', obtenerComprobante)
router.get('/:id/pdf', abrirPdfComprobante)

export default router
