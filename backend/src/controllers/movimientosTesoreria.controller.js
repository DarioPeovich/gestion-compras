import { crearServicioMovimientosTesoreria } from '../services/tesoreriaMovimientosService.js'

// El operador, la empresa y su base salen siempre del contexto autenticado.
export const crearControladoresMovimientosTesoreria = ({ servicio = crearServicioMovimientosTesoreria() } = {}) => {
  const responder = (accion, status = 200) => async (req, res, next) => {
    try {
      const contexto = { usuarioId: req.auth.usuarioId, empresaId: req.contextoEmpresa.empresaId }
      res.status(status).json({ ok: true, ...(await accion(req, req.prismaEmpresa, contexto)) })
    } catch (error) {
      next(error)
    }
  }
  const cuerpo = (req) => req.body ?? {}
  const porCuenta = (operacion) => responder((req, db, contexto) => servicio[operacion](db, req.params.cuentaId, cuerpo(req), contexto), 201)
  const porTransferencia = (operacion) => responder((req, db, contexto) => servicio[operacion](db, req.params.id, cuerpo(req), contexto), 201)
  return {
    saldos: responder((req, db, contexto) => servicio.saldos(db, contexto)),
    movimientos: responder(async (req, db, contexto) => ({ movimientos: await servicio.movimientosDeCuenta(db, req.params.cuentaId, contexto) })),
    apertura: porCuenta('registrarApertura'),
    corregirApertura: porCuenta('corregirApertura'),
    ingreso: porCuenta('registrarIngreso'),
    egreso: porCuenta('registrarEgreso'),
    revertirMovimiento: responder((req, db, contexto) => servicio.revertirMovimiento(db, req.params.id, cuerpo(req), contexto), 201),
    transferir: responder((req, db, contexto) => servicio.transferir(db, cuerpo(req), contexto), 201),
    recibir: porTransferencia('recibir'),
    devolver: porTransferencia('devolver'),
    revertirTransferencia: porTransferencia('revertirTransferencia'),
  }
}
