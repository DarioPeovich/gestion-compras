import articulosWebDevService, { validarSolicitudCodigoBarras } from '../services/articulosWebDevService.js'
import laboratorio2Service, { FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../services/laboratorio2Service.js'
import { presentacionesOperativasService } from '../services/laboratorioIaPresentacionesService.js'
import matchingOperativoDocumentoService from '../services/matchingOperativoDocumentoService.js'

// Matching operativo con persistencia anticipada. La reserva ya fue validada por el guard de ruta (`req.reservaDocumento`);
// el servicio vuelve a cercar sus efectos con `conReservaVigente`.
export const crearMatchingOperativoController = ({ servicio = matchingOperativoDocumentoService, laboratorio2 = laboratorio2Service, articulos = articulosWebDevService, presentaciones = presentacionesOperativasService } = {}) => {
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

    // Incorpora el código de barras faltante de un artículo (dato del MAESTRO, no del documento): la ruta cuelga de la factura sólo para exigir su
    // reserva y comprobar que el artículo esté asociado en esa factura (sólo lectura). No modifica el matching, la confirmación por factura ni PostgreSQL,
    // y su resultado no interviene en el gate ni en la consulta económica.
    incorporarCodigoBarras: async (req, res, next) => {
      try {
        const cuerpo = validarSolicitudCodigoBarras(req.body)
        await servicio.exigirArticuloAsociado({ ...base(req), articuloId: cuerpo.articuloId })
        res.json({ ok: true, resultado: await articulos.incorporarCodigoBarras({ windevApiUrl: req.contextoEmpresa.windevApiUrl, cuerpo }) })
      } catch (error) {
        next(error)
      }
    },

    // Matching confirmado del documento (lectura operativa): sólo PostgreSQL de la empresa. Sin fallback a archivos ni lectura del almacén experimental.
    obtenerPresentaciones: async (req, res, next) => {
      try {
        res.json({ ok: true, ...(await presentaciones.obtener({ db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId })) })
      } catch (error) {
        next(error)
      }
    },

    // Revisión de factura: la ejecución económica vigente del circuito, con las correcciones del operador. Sólo lectura (POST porque lleva cuerpo).
    revisar: async (req, res, next) => {
      try {
        res.json({ ok: true, ...(await laboratorio2.revisionOperativa({ db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, cuerpo: req.body })) })
      } catch (error) {
        next(error)
      }
    },

    // Confirmación del Review operativo. El ORIGEN operativo lo fija este controlador (`operativa: true`; el cliente no puede establecerlo): consulta y escribe sólo
    // PostgreSQL, bajo la reserva vigente (el guard de ruta ya la exige) y su `tx`. La ruta compartida del Laboratorio 2 queda exclusivamente experimental.
    confirmarRevision: async (req, res, next) => {
      try {
        res.json({
          ok: true,
          ...(await laboratorio2.confirmarRevision({
            db: req.prismaEmpresa, id: req.params.id, empresaId: req.contextoEmpresa.empresaId, usuarioId: req.auth?.usuarioId,
            ejecucionId: req.params.ejecucionId, cuerpo: req.body, reserva: req.reservaDocumento ?? null, operativa: true,
          })),
        })
      } catch (error) {
        next(error)
      }
    },

    // Procesar factura (Preparación): GATE efectivo previo a Terra y, sólo si todo renglón obligatorio tiene su artículo confirmado Y respaldado por HFSQL,
    // la consulta económica EXISTENTE con PROMPT_8.8_SIN_PACK (la familia la fija el servidor; no se informa modelo ni contexto comercial y NO viaja
    // PackCompra). No es un motor nuevo.
    procesarFactura: async (req, res, next) => {
      try {
        const parametros = { ...base(req), numeroLinea: undefined }
        const verificacion = await servicio.verificarMatchingCompleto(parametros)
        if (!verificacion.completo) {
          return res.status(409).json({
            ok: false,
            code: 'MATCHING_INCOMPLETO',
            error: 'Hay vinculaciones pendientes o no verificadas: la factura no se procesó ni se consultó a la IA',
            pendientes: verificacion.pendientes,
          })
        }
        const ejecucion = await laboratorio2.consultar({
          db: parametros.db, id: parametros.documentoId, cuerpo: { familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK }, windevApiUrl: parametros.windevApiUrl, empresaId: parametros.empresaId, usuarioId: req.auth.usuarioId, reserva: req.reservaDocumento ?? null, operativa: true,
        })
        return res.json({ ok: true, ...ejecucion })
      } catch (error) {
        return next(error)
      }
    },
  }
}

export const { reconciliarRenglon, confirmarRenglon, incorporarCodigoBarras, procesarFactura, revisar, confirmarRevision, obtenerPresentaciones } = crearMatchingOperativoController()
