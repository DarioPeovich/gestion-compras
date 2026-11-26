import { CABECERA_RESERVA_INSTANCIA, CABECERA_RESERVA_TOKEN } from '../middleware/exigirReservaDocumento.js'
import { DocumentosComprasError, validarDocumentoId } from '../services/documentosComprasService.js'
import { reservaTrabajoDocumentoService } from '../services/reservaTrabajoDocumentoService.js'

// Reserva exclusiva de trabajo por factura: adquirir/reanudar, renovar (heartbeat), liberar y consultar el estado. La identidad del titular sale
// de la sesión autenticada (req.auth): el navegador nunca informa su nombre ni su usuario.
const unico = (valor) => (Array.isArray(valor) ? valor[0] : valor)
const objeto = (valor) => (valor != null && typeof valor === 'object' && !Array.isArray(valor) ? valor : {})

export const crearReservaDocumentoController = ({
  servicio = reservaTrabajoDocumentoService,
  existeDocumento = async ({ db, id }) => (await db.compras_documentos.findUnique({ where: { id }, select: { id: true } })) != null,
} = {}) => {
  const base = (req) => ({ db: req.prismaEmpresa, empresaId: req.contextoEmpresa.empresaId, documentoId: req.params.id })
  const envolver = (accion, status = 200) => async (req, res, next) => {
    try {
      res.status(status).json({ ok: true, ...(await accion(req)) })
    } catch (error) {
      next(error)
    }
  }
  const cabeceras = (req) => ({ token: unico(req.headers?.[CABECERA_RESERVA_TOKEN]), instanciaId: unico(req.headers?.[CABECERA_RESERVA_INSTANCIA]) })

  return {
    estado: envolver(async (req) => ({ reserva: await servicio.estado(base(req)) })),
    adquirir: envolver(async (req) => {
      const id = validarDocumentoId(req.params.id)
      if (!(await existeDocumento({ db: req.prismaEmpresa, id }))) throw new DocumentosComprasError('Documento no encontrado', 404)
      const cuerpo = objeto(req.body)
      return { reserva: await servicio.adquirir({ ...base(req), usuarioId: req.auth.usuarioId, login: req.auth.login, instanciaId: cuerpo.instanciaId, token: cuerpo.token ?? null }) }
    }),
    renovar: envolver(async (req) => ({ reserva: await servicio.renovar({ ...base(req), ...cabeceras(req) }) })),
    // POST (navigator.sendBeacon no envía cabeceras ni DELETE): el token y la instancia de pestaña viajan en el cuerpo (ambos obligatorios). También acepta las cabeceras.
    liberar: envolver(async (req) => ({ liberacion: await servicio.liberar({ ...base(req), token: objeto(req.body).token ?? cabeceras(req).token, instanciaId: objeto(req.body).instanciaId ?? cabeceras(req).instanciaId }) })),
  }
}

export const { estado, adquirir, renovar, liberar } = crearReservaDocumentoController()
