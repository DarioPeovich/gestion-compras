import laboratorioIaEntradaIntegral5Service from '../services/laboratorioIaEntradaIntegral5Service.js'
import laboratorioIaInterpretacionService from '../services/laboratorioIaInterpretacionService.js'
import laboratorioIaPresentacionesService, { presentacionesOperativasService as presentacionesOperativasPorDefecto } from '../services/laboratorioIaPresentacionesService.js'
import laboratorioIaService from '../services/laboratorioIaService.js'

// Laboratorio IA (experimental): sólo lectura sobre la base de la empresa autenticada. La
// interpretación integral (Etapa 2) consulta a la IA únicamente por acción explícita del operador.
export const crearLaboratorioIaController = ({
  service = laboratorioIaService,
  interpretacionService = laboratorioIaInterpretacionService,
  presentacionesService = laboratorioIaPresentacionesService,
  // Lectura operativa (ruta GET de presentaciones, disponible al circuito operativo): matching confirmado por documento en PostgreSQL. Las escrituras de
  // esta ruta experimental (PUT y cambio de artículo) siguen usando el almacén de archivos hasta la separación de los laboratorios (Etapa 5).
  presentacionesOperativasService = presentacionesService === laboratorioIaPresentacionesService ? presentacionesOperativasPorDefecto : presentacionesService,
  entradaIntegral5Service = laboratorioIaEntradaIntegral5Service,
} = {}) => {
  const parametros = (req) => ({
    db: req.prismaEmpresa,
    id: req.params.id,
    cuerpo: req.body,
    windevApiUrl: req.contextoEmpresa.windevApiUrl,
  })
  return {
    listarDocumentos: async (req, res, next) => {
      try {
        res.json({ ok: true, documentos: await service.listarDocumentos({ db: req.prismaEmpresa }) })
      } catch (error) {
        next(error)
      }
    },

    obtenerContexto: async (req, res, next) => {
      try {
        res.json({ ok: true, ...(await service.obtenerContexto({ db: req.prismaEmpresa, id: req.params.id })) })
      } catch (error) {
        next(error)
      }
    },

    // Matching confirmado del documento (lectura operativa): PostgreSQL de la empresa. No hay fallback a archivos.
    obtenerPresentaciones: async (req, res, next) => {
      try {
        res.json({ ok: true, ...(await presentacionesOperativasService.obtener({ db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId })) })
      } catch (error) {
        next(error)
      }
    },

    guardarPresentacion: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await presentacionesService.guardar({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, numeroLinea: req.params.numeroLinea, cuerpo: req.body,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    // La pantalla informa un cambio de artículo SES: invalida la confirmación anterior (sólo archivo del laboratorio).
    registrarCambioArticulo: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await presentacionesService.registrarCambioArticulo({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, numeroLinea: req.params.numeroLinea, cuerpo: req.body,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    // Paso 2.1: entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2) o los renglones que impiden prepararla. No consulta a la IA.
    prepararEntradaIntegral5: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await entradaIntegral5Service.preparar({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, windevApiUrl: req.contextoEmpresa.windevApiUrl,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    // Entrada exacta que recibiría la IA, sin consultarla.
    prepararEntradaIntegral: async (req, res, next) => {
      try {
        res.json({ ok: true, ...(await interpretacionService.prepararEntrada(parametros(req))) })
      } catch (error) {
        next(error)
      }
    },

    // Ejecuciones guardadas (archivos JSON del laboratorio) del documento, sólo de la empresa autenticada.
    listarEjecuciones: async (req, res, next) => {
      try {
        const ejecuciones = await interpretacionService.listarEjecuciones({
          db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId,
        })
        res.json({ ok: true, ejecuciones })
      } catch (error) {
        next(error)
      }
    },

    obtenerEjecucion: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await interpretacionService.obtenerEjecucion({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, ejecucionId: req.params.ejecucionId,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    // Reverificación SES de una ejecución guardada (sin consultar a la IA ni escribir).
    reverificarEjecucion: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await interpretacionService.reverificarEjecucion({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, ejecucionId: req.params.ejecucionId,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    guardarDecisiones: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await interpretacionService.guardarDecisiones({
            db: req.prismaEmpresa,
            id: req.params.id,
            empresaId: req.contextoEmpresa.empresaId,
            usuarioId: req.auth.usuarioId,
            ejecucionId: req.params.ejecucionId,
            cuerpo: req.body,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    interpretarIntegral: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await interpretacionService.interpretar({
            ...parametros(req), empresaId: req.contextoEmpresa.empresaId, usuarioId: req.auth.usuarioId,
          })),
        })
      } catch (error) {
        next(error)
      }
    },
  }
}

export const {
  listarDocumentos,
  obtenerContexto,
  obtenerPresentaciones,
  guardarPresentacion,
  registrarCambioArticulo,
  prepararEntradaIntegral5,
  prepararEntradaIntegral,
  interpretarIntegral,
  listarEjecuciones,
  obtenerEjecucion,
  reverificarEjecucion,
  guardarDecisiones,
} = crearLaboratorioIaController()
