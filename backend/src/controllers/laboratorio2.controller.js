import laboratorio2Service from '../services/laboratorio2Service.js'

// Laboratorio 2 (experimental): preparación de la entrada (sólo lectura), una consulta a la IA por acción explícita y las
// ejecuciones guardadas en archivos JSON propios. No escribe datos productivos.
export const crearLaboratorio2Controller = ({ service = laboratorio2Service } = {}) => {
  const base = (req) => ({ db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, windevApiUrl: req.contextoEmpresa.windevApiUrl })
  const envolver = (accion) => async (req, res, next) => {
    try {
      res.json({ ok: true, ...(await accion(req)) })
    } catch (error) {
      next(error)
    }
  }
  return {
    preparar: envolver((req) => service.preparar({ ...base(req), familia: req.query?.familia })),
    fuenteHidratacion: envolver((req) => service.fuenteHidratacion(base(req))),
    guardarModoDocumental: envolver((req) => service.guardarModoDocumental({ ...base(req), cuerpo: req.body })),
    consultar: envolver((req) => service.consultar({ ...base(req), cuerpo: req.body, usuarioId: req.auth.usuarioId })),
    listar: envolver(async (req) => ({ ejecuciones: await service.listar(base(req)) })),
    obtener: envolver(async (req) => ({ ejecucion: await service.obtener({ ...base(req), ejecucionId: req.params.ejecucionId }) })),
    confirmarRevision: envolver(async (req) => service.confirmarRevision({ ...base(req), ejecucionId: req.params.ejecucionId, usuarioId: req.auth.usuarioId, cuerpo: req.body })),
    evaluar: envolver(async (req) => ({ ejecucion: await service.evaluar({ ...base(req), ejecucionId: req.params.ejecucionId, usuarioId: req.auth.usuarioId, cuerpo: req.body }) })),
  }
}

export const { preparar, fuenteHidratacion, guardarModoDocumental, consultar, listar, obtener, evaluar, confirmarRevision } = crearLaboratorio2Controller()
