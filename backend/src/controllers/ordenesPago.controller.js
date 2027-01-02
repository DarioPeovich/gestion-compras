import { crearServicioOrdenesPago } from '../services/ordenesPagoService.js'

// El operador, la empresa y su base salen siempre del contexto autenticado.
export const crearControladoresOrdenesPago = ({ servicio = crearServicioOrdenesPago() } = {}) => {
  const responder = (accion, status = 200) => async (req, res, next) => {
    try {
      const contexto = { usuarioId: req.auth.usuarioId, empresaId: req.contextoEmpresa.empresaId }
      res.status(status).json({ ok: true, ...(await accion(req, req.prismaEmpresa, contexto)) })
    } catch (error) {
      next(error)
    }
  }
  // La cabecera sólo comprueba la continuidad del pedido. La autenticación sigue a cargo de la cookie de sesión.
  const conAlcance = (controlador) => (req, res, next) => {
    const alcance = req.get?.('x-ses-alcance-confirmacion')
    if (alcance !== undefined) {
      const { sesionId, empresaId, usuarioId } = req.auth
      if (!sesionId || alcance !== JSON.stringify([sesionId, empresaId, usuarioId])) {
        return res.status(409).json({
          ok: false, code: 'ALCANCE_CONFIRMACION_CAMBIO',
          error: 'Cambió la sesión, la empresa o el operador. Revise la selección antes de registrar.',
        })
      }
    }
    return controlador(req, res, next)
  }
  return {
    listarPermisos: responder(async (req, db) => ({ permisos: await servicio.listarPermisos(db) })),
    asignarPermisos: responder(async (req, db, contexto) => ({ permisos: await servicio.asignarPermisos(db, req.params.usuarioId, req.body ?? {}, contexto.empresaId) })),
    facturasElegibles: responder(async (req, db, contexto) => ({ facturas: await servicio.facturasElegibles(db, req.query.proveedorId, contexto) })),
    preparar: responder(async (req, db, contexto) => ({ factura: await servicio.preparar(db, req.query.facturaId, contexto) })),
    confirmar: responder((req, db, contexto) => servicio.confirmar(db, req.body ?? {}, contexto), 201),
    anular: conAlcance(responder((req, db, contexto) => servicio.anular(db, req.params.id, req.body ?? {}, contexto), 201)),
    prepararAnticipo: responder(async (req, db, contexto) => ({ anticipo: await servicio.prepararAnticipo(db, req.query.proveedorId, contexto) })),
    anticipos: responder(async (req, db, contexto) => ({ anticipos: await servicio.anticiposDisponibles(db, req.query.proveedorId, contexto) })),
    emitirAnticipo: responder((req, db, contexto) => servicio.emitirAnticipo(db, req.body ?? {}, contexto), 201),
    aplicar: responder((req, db, contexto) => servicio.aplicar(db, req.params.id, req.body ?? {}, contexto), 201),
    revertirAplicacion: responder((req, db, contexto) => servicio.revertirAplicacion(db, req.params.id, req.body ?? {}, contexto), 201),
    pendientes: responder((req, db, contexto) => servicio.pendientesDeProveedor(db, req.query.proveedorId, contexto)),
    prepararConjunta: responder(async (req, db, contexto) => ({ preparacion: await servicio.prepararConjunta(db, req.body ?? {}, contexto) })),
    confirmarConjunta: conAlcance(responder((req, db, contexto) => servicio.confirmarConjunta(db, req.body ?? {}, contexto), 201)),
    anularConjunta: conAlcance(responder((req, db, contexto) => servicio.anularConjunta(db, req.params.id, req.body ?? {}, contexto), 201)),
  }
}
