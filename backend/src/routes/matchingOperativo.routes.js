import { Router } from 'express'

import { confirmarRenglon, confirmarRevision, incorporarCodigoBarras, obtenerPresentaciones, procesarFactura, reconciliarRenglon, revisar } from '../controllers/matchingOperativo.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { crearExigirReservaEnMutaciones } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import exigirOcrHabilitado from '../middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Matching operativo con persistencia anticipada (nuevo circuito de Preparación). No sustituye ninguna ruta histórica.
// La confirmación es una mutación: pasa por el guard común de reserva exclusiva, que aquí exige token siempre.
const router = Router()

// OCR por empresa (parámetro ocr.habilitado): bloquea todo este router, incluidos los accesos directos, cuando está deshabilitado o no puede verificarse.
router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrHabilitado)
// Exigencia SIEMPRE activa en este endpoint, independiente de SES_RESERVA_DOCUMENTO_EXIGIDA (que sólo gobierna a los circuitos históricos).
router.use('/documentos/:id', crearExigirReservaEnMutaciones({ exigida: () => true }))
// Matching confirmado del documento (sólo lectura, PostgreSQL). Reemplaza al GET compartido de presentaciones del laboratorio, ahora exclusivamente experimental.
router.get('/documentos/:id/presentaciones', obtenerPresentaciones)
router.get('/documentos/:id/renglones/:numeroLinea/reconciliacion', reconciliarRenglon)
router.post('/documentos/:id/renglones/:numeroLinea/confirmacion', confirmarRenglon)
// Código de barras faltante de un artículo: también exige la reserva de la factura que se está preparando.
router.post('/documentos/:id/codigo-barras', incorporarCodigoBarras)
// Gate previo a Terra + consulta económica habitual. La reserva se exige igual que en la confirmación.
router.post('/documentos/:id/procesar', procesarFactura)
// Revisión de factura (sólo lectura de la ejecución vigente, con las correcciones del operador).
router.post('/documentos/:id/revision', revisar)
// Confirmación del Review operativo (escritura en la ejecución PostgreSQL bajo la reserva; el origen operativo lo fija el controlador).
router.put('/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review', confirmarRevision)

export default router
