import { crearServicioTesoreria } from '../services/tesoreriaAdministracionService.js'

// La empresa y su base salen siempre del contexto autenticado; nada de la petición las elige.
export const crearControladoresTesorerias = ({ servicio = crearServicioTesoreria() } = {}) => {
  const responder = (clave, accion, status = 200) => async (req, res, next) => {
    try {
      res.status(status).json({ ok: true, [clave]: await accion(req, req.prismaEmpresa, req.contextoEmpresa.empresaId) })
    } catch (error) {
      next(error)
    }
  }
  return {
    listar: responder('tesorerias', (req, db) => servicio.listar(db)),
    obtener: responder('tesoreria', (req, db) => servicio.obtener(db, req.params.id)),
    crear: responder('tesoreria', (req, db, empresaId) => servicio.crear(db, req.body ?? {}, empresaId), 201),
    actualizar: responder('tesoreria', (req, db, empresaId) => servicio.actualizar(db, req.params.id, req.body ?? {}, empresaId)),
    crearCuenta: responder('cuenta', (req, db) => servicio.crearCuenta(db, req.params.id, req.body ?? {}), 201),
    renombrarCuenta: responder('cuenta', (req, db) => servicio.renombrarCuenta(db, req.params.id, req.params.cuentaId, req.body ?? {})),
    habilitarMedio: responder('tesoreria', (req, db) => servicio.habilitarMedio(db, req.params.id, req.params.cuentaId, req.params.medio)),
    deshabilitarMedio: responder('tesoreria', (req, db) => servicio.deshabilitarMedio(db, req.params.id, req.params.cuentaId, req.params.medio)),
    autorizar: responder('tesoreria', (req, db, empresaId) => servicio.autorizar(db, req.params.id, req.params.usuarioId, empresaId)),
    revocar: responder('tesoreria', (req, db) => servicio.revocar(db, req.params.id, req.params.usuarioId)),
  }
}
