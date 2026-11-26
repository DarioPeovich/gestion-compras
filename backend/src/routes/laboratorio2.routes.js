import { Router } from 'express'

import {
  componerImagenDirecta, confirmarRevision, consultar, estadoImagenDirecta, evaluar, fuenteHidratacion, guardarModoDocumental, interpretarImagenDirecta, listar, obtener, preparar,
} from '../controllers/laboratorio2.controller.js'
import { procesarUploadDocumento } from '../middleware/documentosUpload.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaEnMutaciones } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'
import { exigirLaboratorioIaHabilitado } from './laboratorioIa.routes.js'

// Laboratorio 2 (experimental). Misma bandera y misma cadena empresarial que el Laboratorio IA. El contexto documental, el PDF,
// la búsqueda de artículos y el guardado de matching / Pack Compra reutilizan las rutas existentes (/api/laboratorio-ia/...).
const router = Router()

router.use(exigirLaboratorioIaHabilitado(), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
// Reserva exclusiva de trabajo por factura (Etapa 1 de las interfaces operativas): toda mutación de una factura la valida (ver exigirReservaDocumento.js).
router.use('/documentos/:id', exigirReservaEnMutaciones)
router.get('/documentos/:id/entrada', preparar)
router.get('/documentos/:id/hidratacion-compacta', fuenteHidratacion)
router.put('/documentos/:id/modo-documental', guardarModoDocumental)
router.post('/documentos/:id/consulta', consultar)
router.get('/documentos/:id/ejecuciones', listar)
router.get('/documentos/:id/ejecuciones/:ejecucionId', obtener)
router.put('/documentos/:id/ejecuciones/:ejecucionId/evaluacion', evaluar)
router.put('/documentos/:id/ejecuciones/:ejecucionId/confirmacion-review', confirmarRevision)
// Recorrido experimental «imagen directa»: sube el original (imagen o PDF), una llamada a Terra y alta del documento; después del matching y del Pack Compra se compone.
router.post('/imagen-directa', procesarUploadDocumento, interpretarImagenDirecta)
router.get('/documentos/:id/imagen-directa', estadoImagenDirecta)
router.post('/documentos/:id/imagen-directa/componer', componerImagenDirecta)

export default router
