import prismaGlobal from '../config/prismaGlobal.js'
import { VERSION_BACKEND as VERSION } from '../config/versionBackend.js'
import { ESTADOS_MANTENIMIENTO, crearServicioMantenimiento, estadoMantenimiento } from '../services/mantenimientoEmpresaService.js'

// VERSION: la del backend en ejecución; el frontend recarga si cambia.
// Estado para los operadores: sólo el de su empresa. No abre la base empresarial.
export const crearConsultarEstadoPropio = ({ db = prismaGlobal, ahora = () => new Date(), version = VERSION } = {}) => async (req, res, next) => {
  try {
    const empresa = req.auth.empresaId == null
      ? null
      : await db.sesEmpresa.findUnique({ where: { id: req.auth.empresaId }, select: { mantenimientoBloqueoDesde: true, mantenimientoListoEn: true } })
    const { estado, segundosRestantes } = empresa == null
      ? { estado: ESTADOS_MANTENIMIENTO.NINGUNO, segundosRestantes: null }
      : estadoMantenimiento(empresa, ahora())
    res.json({ ok: true, estado, segundosRestantes, version })
  } catch (error) {
    next(error)
  }
}

export const consultarEstadoPropio = crearConsultarEstadoPropio()

export const crearControladoresMantenimiento = ({ servicio = crearServicioMantenimiento() } = {}) => {
  const responder = (accion) => async (req, res, next) => {
    try {
      res.json({ ok: true, ...(await accion(req)) })
    } catch (error) {
      next(error)
    }
  }
  return {
    listarMantenimientos: responder(async () => ({ empresas: await servicio.listar() })),
    anunciarTodas: responder((req) => servicio.anunciarTodas(req.body ?? {})),
    anunciar: responder(async (req) => ({ empresa: await servicio.anunciar(req.params.empresaId, req.body ?? {}) })),
    confirmar: responder(async (req) => ({ empresa: await servicio.confirmar(req.params.empresaId) })),
    cancelar: responder(async (req) => ({ empresa: await servicio.cancelar(req.params.empresaId) })),
    habilitar: responder(async (req) => ({ empresa: await servicio.habilitar(req.params.empresaId) })),
  }
}

export const { listarMantenimientos, anunciarTodas, anunciar, confirmar, cancelar, habilitar } = crearControladoresMantenimiento()
