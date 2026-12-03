import { Router } from 'express'

import {
  componerImagenDirecta, confirmarRevision, consultar, estadoImagenDirecta, evaluar, fuenteHidratacion, guardarModoDocumental, interpretarImagenDirecta, listar, obtener, preparar,
} from '../controllers/laboratorio2.controller.js'
import { procesarUploadDocumento } from '../middleware/documentosUpload.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaEnMutaciones } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../services/laboratorio2Service.js'
import { exigirLaboratorioSalvoOperativas, exigirOcrEnOperativas } from './laboratorioIa.routes.js'

// Laboratorio 2 (experimental). Misma bandera y misma cadena empresarial que el Laboratorio IA. El contexto documental, el PDF,
// la búsqueda de artículos y el guardado de matching / Pack Compra reutilizan las rutas existentes (/api/laboratorio-ia/...).
// Disponibles sin la bandera porque las usa el circuito operativo. La preparación de la entrada, sólo con su familia; consultar a la IA,
// las ejecuciones, las evaluaciones y la imagen directa siguen siendo experimentales.
// Los patrones toleran la barra final y no distinguen mayúsculas, igual que el enrutador de Express: toda variante de URL que Express enruta a una ruta
// operativa debe clasificarse como operativa (y así quedar sujeta a la barrera OCR).
const OPERATIVAS = [
  { metodo: 'GET', ruta: /^\/documentos\/[^/]+\/entrada\/?$/i, admite: (req) => req.query?.familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK },
  { metodo: 'GET', ruta: /^\/documentos\/[^/]+\/hidratacion-compacta\/?$/i },
  { metodo: 'PUT', ruta: /^\/documentos\/[^/]+\/ejecuciones\/[^/]+\/confirmacion-review\/?$/i },
]

const router = Router()

router.use(exigirLaboratorioSalvoOperativas(OPERATIVAS), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrEnOperativas(OPERATIVAS))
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
