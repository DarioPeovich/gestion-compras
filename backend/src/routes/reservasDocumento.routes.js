import { Router } from 'express'

import { adquirir, estado, liberar, renovar } from '../controllers/reservaDocumento.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Reserva exclusiva de trabajo por factura (Etapa 1 de las interfaces operativas de Laboratorio 2). Infraestructura transversal: sirve a las
// pantallas nuevas y a las históricas por igual y no depende de la bandera del Laboratorio IA.
const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
router.get('/:id', estado)
router.post('/:id', adquirir)
router.put('/:id/renovacion', renovar)
router.post('/:id/liberacion', liberar)

export default router
