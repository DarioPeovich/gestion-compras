import documentosComprasService from '../services/documentosComprasService.js'
import { buscarDocumentoDeRemito, consultarDetalleRemito, consultarListadoRemitos } from '../services/consultaRemitosService.js'
import { ConsultaComprobantesError } from '../services/listadoComprobantesService.js'
import { enviarPdfDocumental } from '../utils/respuestaPdf.js'

const rechazar = (res, status, error) => res.status(status).json({ ok: false, error })

const manejar = (operacion) => async (req, res, next) => {
  try {
    await operacion(req, res, next)
  } catch (error) {
    if (error instanceof ConsultaComprobantesError) return rechazar(res, error.status, error.message)
    next(error)
  }
}

// GET /api/remitos
export const listarRemitos = manejar(async (req, res) => {
  res.json({ ok: true, ...await consultarListadoRemitos(req.prismaEmpresa, req.query) })
})

// GET /api/remitos/:id
export const obtenerRemito = manejar(async (req, res) => {
  const data = await consultarDetalleRemito(req.prismaEmpresa, req.params.id, { empresaId: req.contextoEmpresa.empresaId })
  if (!data) return rechazar(res, 404, 'El remito no está disponible.')
  res.json({ ok: true, data })
})

// GET /api/remitos/:id/pdf
// Lectura del original archivado: no depende de ocr.habilitado. El documento lo decide el remito, nunca la petición.
export const crearAbrirPdfRemito = ({ service = documentosComprasService } = {}) => manejar(async (req, res, next) => {
  const documentoId = await buscarDocumentoDeRemito(req.prismaEmpresa, req.params.id)
  if (!documentoId) return rechazar(res, 404, 'El documento original no está disponible.')
  const pdf = await service.abrirPdf({ db: req.prismaEmpresa, empresaId: req.contextoEmpresa.empresaId, id: documentoId })
  enviarPdfDocumental(res, next, pdf)
})
export const abrirPdfRemito = crearAbrirPdfRemito()
