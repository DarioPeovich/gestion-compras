import { crearServicioAplicacionNotasCredito } from '../services/aplicacionNotasCreditoService.js'

// El operador, la empresa y su base salen siempre del contexto autenticado.
export const crearControladoresAplicacionNotasCredito = ({ servicio = crearServicioAplicacionNotasCredito() } = {}) => {
  const responder = (accion, status = 200) => async (req, res, next) => {
    try {
      const contexto = { usuarioId: req.auth.usuarioId, empresaId: req.contextoEmpresa.empresaId }
      res.status(status).json({ ok: true, ...(await accion(req, req.prismaEmpresa, contexto)) })
    } catch (error) {
      next(error)
    }
  }
  return {
    consultar: responder((req, db, contexto) => servicio.consultar(db, req.params.id, contexto)),
    aplicar: responder((req, db, contexto) => servicio.aplicar(db, req.params.id, req.body ?? {}, contexto), 201),
    revertir: responder((req, db, contexto) => servicio.revertir(db, req.params.id, req.params.aplicacionId, req.body ?? {}, contexto), 201),
  }
}
