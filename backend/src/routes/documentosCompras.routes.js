import { Router } from 'express'

import { reviewV2Habilitada } from '../config/laboratorioIaConfig.js'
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

// Rutas que sólo usa Review V2 (experimental): en producción responden 404 antes de autenticar, reservar o leer nada. La barrera es un enrutador
// propio con los mismos patrones y métodos que los manejadores, para que toda variante de URL que Express enrute allí pase por ella sin adelantar
// ninguna ruta a las barreras de OCR y de reserva. Las compartidas con el circuito operativo (revisión, confirmar-revision, candidatos, PDF,
// documento) no figuran.
export const RUTAS_REVIEW_V2 = Object.freeze([
  ['post', '/evaluar-cantidad'],
  ['get', '/:id/reglas-economicas-proveedor/:proveedorId'],
  ['get', '/:id/mapeos-exactos-proveedor/:proveedorId'],
  ['post', '/:id/evaluar-economia-revision'],
  ['post', '/:id/sugerir-interpretacion-economica'],
  ['post', '/:id/sugerir-interpretacion-integral'],
  ['post', '/:id/verificar-interpretacion-integral'],
  ['post', '/:id/interpretar-etapa'],
  ['patch', '/:id/verificacion-documental'],
  ['post', '/:id/pie-v2/descartar'],
  ['post', '/:id/pie-v2/preparar'],
])
const exigirReviewV2 = (req, res, next) => (
  reviewV2Habilitada() ? next() : res.status(404).json({ ok: false, error: 'No encontrado' })
)
const barreraReviewV2 = Router()
for (const [metodo, ruta] of RUTAS_REVIEW_V2) barreraReviewV2[metodo](ruta, exigirReviewV2)
router.use(barreraReviewV2)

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
