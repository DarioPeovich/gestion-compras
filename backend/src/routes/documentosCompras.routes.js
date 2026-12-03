import { Router } from 'express'

import {
  abrirPdf,
  crear,
  crearDesdeCapturaMovil,
  confirmarRevision,
  descartarInterpretacionPieV2,
  prepararInterpretacionPieV2,
  evaluarCantidad,
  evaluarEconomiaRevision,
  sugerirInterpretacionEconomica,
  sugerirInterpretacionIntegral,
  verificarInterpretacionIntegral,
  interpretarEtapa,
  eliminar,
  extraer,
  listar,
  obtener,
  obtenerCandidatos,
  obtenerMapeosExactosProveedor,
  obtenerReglasEconomicasProveedor,
  obtenerRevision,
  verificarDocumentacion,
} from '../controllers/documentosCompras.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaEnMutaciones } from '../middleware/exigirReservaDocumento.js'
import { procesarUploadCapturaMovil } from '../middleware/capturaMovilUpload.js'
import { procesarUploadDocumento } from '../middleware/documentosUpload.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import exigirOcrHabilitado from '../middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

// OCR por empresa (parámetro ocr.habilitado): bloquea todo este router, incluidos los accesos directos, cuando está deshabilitado o no puede verificarse.
router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrHabilitado)
// Reserva exclusiva de trabajo por factura (Etapa 1 de las interfaces operativas): toda mutación de una factura la valida (ver exigirReservaDocumento.js).
router.use('/:id', exigirReservaEnMutaciones)
router.post('/', procesarUploadDocumento, crear)
router.post('/captura-movil', procesarUploadCapturaMovil, crearDesdeCapturaMovil)
router.get('/', listar)
router.post('/evaluar-cantidad', evaluarCantidad)
router.get('/:id/pdf', abrirPdf)
router.post('/:id/extraer', extraer)
router.get('/:id/revision', obtenerRevision)
router.get('/:id/reglas-economicas-proveedor/:proveedorId', obtenerReglasEconomicasProveedor)
router.get('/:id/mapeos-exactos-proveedor/:proveedorId', obtenerMapeosExactosProveedor)
router.post('/:id/evaluar-economia-revision', evaluarEconomiaRevision)
router.post('/:id/sugerir-interpretacion-economica', sugerirInterpretacionEconomica)
router.post('/:id/sugerir-interpretacion-integral', sugerirInterpretacionIntegral)
router.post('/:id/verificar-interpretacion-integral', verificarInterpretacionIntegral)
router.post('/:id/interpretar-etapa', interpretarEtapa)
router.patch('/:id/verificacion-documental', verificarDocumentacion)
router.post('/:id/confirmar-revision', confirmarRevision)
router.post('/:id/pie-v2/descartar', descartarInterpretacionPieV2)
router.post('/:id/pie-v2/preparar', prepararInterpretacionPieV2)
router.get('/:id/lineas/:numeroLinea/candidatos', obtenerCandidatos)
router.get('/:id', obtener)
router.delete('/:id', eliminar)

export default router
