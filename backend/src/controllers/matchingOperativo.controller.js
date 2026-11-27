import matchingOperativoDocumentoService from '../services/matchingOperativoDocumentoService.js'

// Matching operativo con persistencia anticipada. La reserva ya fue validada por el guard de ruta (`req.reservaDocumento`);
// el servicio vuelve a cercar sus efectos con `conReservaVigente`.
export const crearMatchingOperativoController = ({ servicio = matchingOperativoDocumentoService } = {}) => {
  const base = (req) => ({
    db: req.prismaEmpresa,
    empresaId: req.contextoEmpresa.empresaId,
    windevApiUrl: req.contextoEmpresa.windevApiUrl,
    documentoId: req.params.id,
    numeroLinea: req.params.numeroLinea,
  })
  return {
    reconciliarRenglon: async (req, res, next) => {
      try {
        res.json({ ok: true, renglon: await servicio.reconciliarRenglon(base(req)) })
      } catch (error) {
        next(error)
      }
    },

    confirmarRenglon: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          renglon: await servicio.confirmarRenglon({
            ...base(req), usuarioId: req.auth?.usuarioId, reserva: req.reservaDocumento ?? null, cuerpo: req.body,
          }),
        })
      } catch (error) {
        next(error)
      }
    },
  }
}

export const { reconciliarRenglon, confirmarRenglon } = crearMatchingOperativoController()
