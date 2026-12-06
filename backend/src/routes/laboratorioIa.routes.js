import { Router } from 'express'

import { laboratorioIaHabilitado } from '../config/laboratorioIaConfig.js'
import {
  guardarDecisiones,
  guardarPresentacion,
  interpretarIntegral,
  listarEjecuciones,
  listarDocumentos,
  obtenerContexto,
  obtenerEjecucion,
  obtenerPresentaciones,
  prepararEntradaIntegral5,
  registrarCambioArticulo,
  prepararEntradaIntegral,
  reverificarEjecucion,
} from '../controllers/laboratorioIa.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import { exigirReservaEnMutaciones } from '../middleware/exigirReservaDocumento.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import { exigirOcrSoloSi } from '../middleware/exigirOcrHabilitado.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Laboratorio IA (experimental, sólo lectura). Sin la bandera, 404 antes de autenticar o leer nada.
// La interpretación integral exige además su propia bandera (laboratorioIaConfig.js).
// El PDF se abre con GET /api/documentos-compras/:id/pdf y los datos maestros de artículos con
// /api/articulos (ambos de lectura, existentes).
export const exigirLaboratorioIaHabilitado = ({ habilitado = laboratorioIaHabilitado } = {}) => (req, res, next) => (
  habilitado() ? next() : res.status(404).json({ ok: false, error: 'No encontrado' })
)

// El circuito operativo (Preparación, Revisión e ingreso) usa algunas rutas que viven en los routers del laboratorio. Sólo ésas quedan disponibles
// sin la bandera; todo lo demás sigue siendo experimental. La autenticación, el contexto de empresa y la reserva no cambian.
const coincideConOperativa = (operativas, req) => operativas.some(({ metodo, ruta, admite = () => true }) => req.method === metodo && ruta.test(req.path) && admite(req))

export const exigirLaboratorioSalvoOperativas = (operativas, opciones) => {
  const exigir = exigirLaboratorioIaHabilitado(opciones)
  return (req, res, next) => (coincideConOperativa(operativas, req) ? next() : exigir(req, res, next))
}

// Las rutas operativas del laboratorio pertenecen al circuito OCR: además de la sesión y la empresa exigen el parámetro ocr.habilitado. Las
// experimentales siguen gobernadas sólo por su bandera. Se coloca después de resolverPrismaEmpresa.
export const exigirOcrEnOperativas = (operativas, opciones) => exigirOcrSoloSi((req) => coincideConOperativa(operativas, req), opciones)

// Los patrones toleran la barra final y no distinguen mayúsculas, igual que el enrutador de Express (ver laboratorio2.routes.js).
const OPERATIVAS = [
  { metodo: 'GET', ruta: /^\/documentos\/[^/]+\/contexto\/?$/i },
]

const router = Router()

router.use(exigirLaboratorioSalvoOperativas(OPERATIVAS), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa, exigirOcrEnOperativas(OPERATIVAS))
// Reserva exclusiva de trabajo por factura (Etapa 1 de las interfaces operativas): toda mutación de una factura la valida (ver exigirReservaDocumento.js).
router.use('/documentos/:id', exigirReservaEnMutaciones)
router.get('/documentos', listarDocumentos)
router.get('/documentos/:id/contexto', obtenerContexto)
// Presentación documental (UNIDAD / PACK) confirmada por el operador: se guarda en un archivo JSON del laboratorio (experimental; el circuito operativo lee la suya por /api/matching-operativo).
router.get('/documentos/:id/presentaciones', obtenerPresentaciones)
router.put('/documentos/:id/presentaciones/:numeroLinea', guardarPresentacion)
// Cambio de artículo SES de un renglón: invalida la confirmación anterior (no modifica el matching productivo).
router.post('/documentos/:id/presentaciones/:numeroLinea/cambio-articulo', registrarCambioArticulo)
// Etapa 2: POST porque reciben el matching elegido en la pantalla; no escriben datos productivos.
router.post('/documentos/:id/entrada-integral', prepararEntradaIntegral)
// Paso 2.1: entrada INTEGRAL_5 a partir de las presentaciones confirmadas en el servidor (sólo lectura; no consulta a la IA).
router.get('/documentos/:id/entrada-integral-5', prepararEntradaIntegral5)
router.post('/documentos/:id/interpretacion-integral', interpretarIntegral)
// Ejecuciones experimentales guardadas en archivos JSON (fuera de PostgreSQL).
router.get('/documentos/:id/ejecuciones', listarEjecuciones)
router.get('/documentos/:id/ejecuciones/:ejecucionId', obtenerEjecucion)
router.put('/documentos/:id/ejecuciones/:ejecucionId/decisiones', guardarDecisiones)
// Reverificación con el verificador SES actual: no consulta a la IA y no escribe (ni el archivo).
router.post('/documentos/:id/ejecuciones/:ejecucionId/reverificacion', reverificarEjecucion)

export default router
