import { unlink } from 'node:fs/promises'

import laboratorio2ImagenDirectaService from '../services/laboratorio2ImagenDirectaService.js'
import laboratorio2Service from '../services/laboratorio2Service.js'

// Laboratorio 2 (experimental): preparación de la entrada (sólo lectura), una consulta a la IA por acción explícita y las
// ejecuciones guardadas en archivos JSON propios. No escribe datos productivos.
export const crearLaboratorio2Controller = ({ service = laboratorio2Service, imagenDirecta = laboratorio2ImagenDirectaService } = {}) => {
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
    fuenteHidratacion: envolver((req) => service.fuenteHidratacion({ ...base(req), familia: req.query?.familia })),
    guardarModoDocumental: envolver((req) => service.guardarModoDocumental({ ...base(req), cuerpo: req.body })),
    // `reserva` la deja el middleware exigirReservaDocumento cuando la petición trae un token vigente: se revalida antes de persistir el resultado.
    consultar: envolver((req) => service.consultar({ ...base(req), cuerpo: req.body, usuarioId: req.auth.usuarioId, reserva: req.reservaDocumento ?? null })),
    listar: envolver(async (req) => ({ ejecuciones: await service.listar(base(req)) })),
    obtener: envolver(async (req) => ({ ejecucion: await service.obtener({ ...base(req), ejecucionId: req.params.ejecucionId }) })),
    confirmarRevision: envolver(async (req) => service.confirmarRevision({ ...base(req), ejecucionId: req.params.ejecucionId, usuarioId: req.auth.usuarioId, cuerpo: req.body, reserva: req.reservaDocumento ?? null })),
    evaluar: envolver(async (req) => ({ ejecucion: await service.evaluar({ ...base(req), ejecucionId: req.params.ejecucionId, usuarioId: req.auth.usuarioId, cuerpo: req.body }) })),
    // Recorrido experimental «imagen directa» (separado del OCR actual): una llamada a Terra con el original, el estado de esa interpretación y su composición.
    interpretarImagenDirecta: async (req, res, next) => {
      try {
        res.status(201).json({ ok: true, ...(await imagenDirecta.interpretarImagen({ db: req.prismaEmpresa, empresaId: req.contextoEmpresa.empresaId, usuarioId: req.auth.usuarioId, file: req.file })) })
      } catch (error) {
        next(error)
      } finally {
        if (req.file?.path) await unlink(req.file.path).catch(() => {})
      }
    },
    estadoImagenDirecta: envolver(async (req) => ({ imagenDirecta: await imagenDirecta.estado({ empresaId: req.contextoEmpresa.empresaId, id: req.params.id }) })),
    componerImagenDirecta: envolver((req) => imagenDirecta.componer({ ...base(req), usuarioId: req.auth.usuarioId })),
  }
}

export const {
  preparar, fuenteHidratacion, guardarModoDocumental, consultar, listar, obtener, evaluar, confirmarRevision, interpretarImagenDirecta, estadoImagenDirecta, componerImagenDirecta,
} = crearLaboratorio2Controller()
