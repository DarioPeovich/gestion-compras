import { Router } from 'express'

import { adquirir, estado, liberar, renovar } from '../controllers/reservaDocumento.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import exigirOcrHabilitado from '../middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Reserva exclusiva de trabajo por factura (Etapa 1 de las interfaces operativas de Laboratorio 2). Infraestructura transversal: sirve a las
// pantallas nuevas y a las históricas por igual y no depende de la bandera del Laboratorio IA.
const router = Router()

// OCR por empresa (parámetro ocr.habilitado): bloquea todo este router, incluidos los accesos directos, cuando está deshabilitado o no puede verificarse.
router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrHabilitado)
router.get('/:id', estado)
router.post('/:id', adquirir)
router.put('/:id/renovacion', renovar)
router.post('/:id/liberacion', liberar)

export default router
