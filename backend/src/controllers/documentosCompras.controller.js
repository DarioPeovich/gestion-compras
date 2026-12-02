import { unlink } from 'node:fs/promises'

import { limpiarArchivosCapturaMovil } from '../middleware/capturaMovilUpload.js'
import { asegurarArticulosActualizados } from '../services/articulosSyncService.js'
import documentosComprasService from '../services/documentosComprasService.js'
import revisionDocumentoComprasService from '../services/revisionDocumentoComprasService.js'
import confirmacionRevisionDocumentoComprasService from '../services/confirmacionRevisionDocumentoComprasService.js'
import evaluadorCantidadDocumentoComprasService from '../services/evaluadorCantidadDocumentoComprasService.js'
import verificacionDocumentalService from '../services/verificacionDocumentalService.js'
import { CatalogoTributarioNoDisponibleError } from '../services/catalogoTributarioEmpresaService.js'
import pieV2DocumentoService, { SolicitudPieV2Error } from '../services/pieV2DocumentoService.js'
import preparacionInterpretacionPieV2Service from '../services/preparacionRevisionPieV2Service.js'
import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import {
  CODIGOS_CONFIGURACION_PORTABLE,
  ConfiguracionTributariaPortableError,
} from '../services/tributosIdentidadEmpresaService.js'

// Errores cerrados del pie v2: código público y mensaje fijo del contrato.
const responderErrorPieV2 = (res, error) => res.status(error.status).json({ ok: false, error: error.message, code: error.code })

// Configuración tributaria portable de la empresa (lectura previa a la confirmación v2): status y código
// del error, con un mensaje fijo del contrato que nunca incluye filas, IDs ni datos fiscales.
const MENSAJES_CONFIGURACION_TRIBUTARIA = Object.freeze({
  [CODIGOS_CONFIGURACION_PORTABLE.INVALIDA]: 'La configuración tributaria de la empresa no es válida. Corregila antes de confirmar el pie.',
})
const responderErrorConfiguracionTributaria = (res, error) => res.status(error.status).json({
  ok: false,
  error: MENSAJES_CONFIGURACION_TRIBUTARIA[error.code] ?? 'La configuración tributaria de la empresa no es válida.',
  code: error.code,
})

const nombreInlineSeguro = (nombreOriginal, documentoId) => {
  const nombre = typeof nombreOriginal === 'string'
    ? nombreOriginal.replace(/[^A-Za-z0-9._ -]/g, '_').trim()
    : ''
  return nombre || `documento-${documentoId}.pdf`
}

export const crearDocumentosComprasController = ({
  service = documentosComprasService,
  revisionService = revisionDocumentoComprasService,
  confirmacionService = confirmacionRevisionDocumentoComprasService,
  evaluadorCantidadService = evaluadorCantidadDocumentoComprasService,
  verificacionService = verificacionDocumentalService,
  asegurarActualizacionArticulos = asegurarArticulosActualizados,
  pieV2Service = pieV2DocumentoService,
  preparacionPieV2Service = preparacionInterpretacionPieV2Service,
} = {}) => ({
  crear: async (req, res, next) => {
    try {
      const documento = await service.crearDocumento({
        db: req.prismaEmpresa,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        file: req.file,
      })
      res.status(201).json({ ok: true, documento })
    } catch (error) {
      next(error)
    } finally {
      if (req.file?.path) {
        await unlink(req.file.path).catch(() => {})
      }
    }
  },

  crearDesdeCapturaMovil: async (req, res, next) => {
    try {
      const documento = await service.crearDocumentoDesdeCapturaMovil({
        db: req.prismaEmpresa,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        paginas: req.capturaMovilPaginas,
      })
      res.status(201).json({ ok: true, documento })
    } catch (error) {
      next(error)
    } finally {
      await limpiarArchivosCapturaMovil(req.files)
    }
  },

  listar: async (req, res, next) => {
    try {
      const documentos = await service.listarPendientes({ db: req.prismaEmpresa })
      res.json({ ok: true, documentos })
    } catch (error) {
      next(error)
    }
  },

  obtener: async (req, res, next) => {
    try {
      const documento = await service.obtenerDocumento({
        db: req.prismaEmpresa,
        id: req.params.id,
      })
      res.json({ ok: true, documento })
    } catch (error) {
      next(error)
    }
  },

  abrirPdf: async (req, res, next) => {
    try {
      const pdf = await service.abrirPdf({
        db: req.prismaEmpresa,
        empresaId: req.contextoEmpresa.empresaId,
        id: req.params.id,
      })
      const filename = nombreInlineSeguro(pdf.nombreOriginal, pdf.id)
      res.set({
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdf.sizeBytes),
        'Content-Disposition': `inline; filename="${filename}"`,
        'X-Content-Type-Options': 'nosniff',
      })
      pdf.stream.once('error', (error) => {
        if (res.headersSent) res.destroy(error)
        else next(error)
      })
      pdf.stream.pipe(res)
    } catch (error) {
      next(error)
    }
  },

  eliminar: async (req, res, next) => {
    try {
      await service.eliminarPendiente({
        db: req.prismaEmpresa,
        empresaId: req.contextoEmpresa.empresaId,
        id: req.params.id,
        ...(req.reservaDocumento == null ? {} : { reserva: req.reservaDocumento }),
      })
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  },

  extraer: async (req, res, next) => {
    try {
      const resultado = await service.extraerPendiente({
        db: req.prismaEmpresa,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        id: req.params.id,
        ...(req.reservaDocumento == null ? {} : { reserva: req.reservaDocumento }),
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      next(error)
    }
  },

  obtenerRevision: async (req, res, next) => {
    try {
      const resultadoSync = await asegurarActualizacionArticulos({
        db: req.prismaEmpresa,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
        postgresDatabase: req.contextoEmpresa.postgresDatabase,
      })
      if (resultadoSync.usandoCacheAnterior) {
        console.error(
          `[articulos] No se pudo actualizar la cache de ${req.contextoEmpresa.postgresDatabase}; se utilizará el estado local`,
        )
      }

      const resultado = await revisionService.obtenerRevision({
        db: req.prismaEmpresa,
        id: req.params.id,
        empresaId: req.contextoEmpresa.empresaId,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof PieV2Error) {
        responderErrorPieV2(res, error)
        return
      }
      next(error)
    }
  },

  obtenerCandidatos: async (req, res, next) => {
    try {
      const candidatos = await revisionService.obtenerCandidatos({
        db: req.prismaEmpresa,
        id: req.params.id,
        numeroLinea: req.params.numeroLinea,
        proveedorId: req.query.proveedorId,
      })
      res.json({ ok: true, candidatos })
    } catch (error) {
      next(error)
    }
  },

  obtenerReglasEconomicasProveedor: async (req, res, next) => {
    try {
      const reglasEconomicasProveedor = await revisionService.obtenerReglasEconomicasProveedor({
        db: req.prismaEmpresa,
        id: req.params.id,
        proveedorId: req.params.proveedorId,
      })
      res.json({ ok: true, reglasEconomicasProveedor })
    } catch (error) {
      next(error)
    }
  },

  obtenerMapeosExactosProveedor: async (req, res, next) => {
    try {
      const mapeos = await revisionService.obtenerMapeosExactosProveedor({
        db: req.prismaEmpresa,
        id: req.params.id,
        proveedorId: req.params.proveedorId,
      })
      res.json({ ok: true, mapeos })
    } catch (error) {
      next(error)
    }
  },

  evaluarCantidad: async (req, res, next) => {
    try {
      const resolucionCantidad = evaluadorCantidadService.evaluarCantidad(req.body ?? {})
      res.json({ ok: true, resolucionCantidad })
    } catch (error) {
      next(error)
    }
  },

  evaluarEconomiaRevision: async (req, res, next) => {
    try {
      const resultado = await revisionService.evaluarEconomiaRevision({
        db: req.prismaEmpresa,
        id: req.params.id,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      next(error)
    }
  },

  sugerirInterpretacionEconomica: async (req, res, next) => {
    try {
      const resultado = await revisionService.sugerirInterpretacionEconomica({
        db: req.prismaEmpresa,
        id: req.params.id,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      next(error)
    }
  },

  sugerirInterpretacionIntegral: async (req, res, next) => {
    try {
      const resultado = await revisionService.sugerirInterpretacionIntegral({
        db: req.prismaEmpresa,
        id: req.params.id,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      next(error)
    }
  },

  // IA por etapas de Review: una inferencia acotada a la etapa, verificada por SES (sólo lectura).
  interpretarEtapa: async (req, res, next) => {
    try {
      const resultado = await revisionService.interpretarEtapa({
        db: req.prismaEmpresa,
        id: req.params.id,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      next(error)
    }
  },

  // Reverificación sin IA de un borrador integral corregido por el operador (sólo lectura).
  verificarInterpretacionIntegral: async (req, res, next) => {
    try {
      const resultado = await revisionService.verificarInterpretacionIntegral({
        db: req.prismaEmpresa,
        id: req.params.id,
        empresaId: req.contextoEmpresa.empresaId,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof CatalogoTributarioNoDisponibleError) {
        res.status(error.status).json({ ok: false, error: error.message })
        return
      }
      next(error)
    }
  },

  confirmarRevision: async (req, res, next) => {
    try {
      const resultado = await confirmacionService.confirmarRevision({
        db: req.prismaEmpresa,
        id: req.params.id,
        usuarioId: req.auth.usuarioId,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
        // Habilitación del pie v2 por empresa (R2).
        empresaId: req.contextoEmpresa.empresaId,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof CatalogoTributarioNoDisponibleError) {
        res.status(error.status).json({ ok: false, error: error.message })
        return
      }
      if (error instanceof PieV2Error) {
        responderErrorPieV2(res, error)
        return
      }
      if (error instanceof ConfiguracionTributariaPortableError) {
        responderErrorConfiguracionTributaria(res, error)
        return
      }
      next(error)
    }
  },

  // Descarte explícito y auditable del pie v2 vigente (independiente de la habilitación de escritura).
  // Preparación determinística y de sólo lectura del pie v2 (P7B-1): huella vigente y P2 → P1, sin IA.
  prepararInterpretacionPieV2: async (req, res, next) => {
    try {
      const resultado = await preparacionPieV2Service.prepararInterpretacionPieV2({
        db: req.prismaEmpresa,
        id: req.params.id,
        payload: req.body,
        windevApiUrl: req.contextoEmpresa.windevApiUrl,
        empresaId: req.contextoEmpresa.empresaId,
        usuarioId: req.auth.usuarioId,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof CatalogoTributarioNoDisponibleError) {
        res.status(error.status).json({ ok: false, error: error.message })
        return
      }
      if (error instanceof PieV2Error) {
        responderErrorPieV2(res, error)
        return
      }
      if (error instanceof ConfiguracionTributariaPortableError) {
        responderErrorConfiguracionTributaria(res, error)
        return
      }
      next(error)
    }
  },

  descartarInterpretacionPieV2: async (req, res, next) => {
    try {
      const resultado = await pieV2Service.descartarInterpretacionPieV2({
        db: req.prismaEmpresa,
        id: req.params.id,
        payload: req.body,
        usuarioId: req.auth.usuarioId,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof PieV2Error) {
        responderErrorPieV2(res, error)
        return
      }
      if (error instanceof SolicitudPieV2Error) {
        res.status(error.status).json({ ok: false, error: error.message })
        return
      }
      next(error)
    }
  },

  verificarDocumentacion: async (req, res, next) => {
    try {
      const resultado = await verificacionService.confirmarVerificacion({
        db: req.prismaEmpresa,
        id: req.params.id,
        confirmada: req.body?.confirmada,
        correcciones: req.body?.correcciones ?? null,
        usuarioId: req.auth?.usuarioId ?? null,
      })
      res.json({ ok: true, ...resultado })
    } catch (error) {
      if (error instanceof PieV2Error) {
        responderErrorPieV2(res, error)
        return
      }
      next(error)
    }
  },
})

const controller = crearDocumentosComprasController()

export const crear = controller.crear
export const crearDesdeCapturaMovil = controller.crearDesdeCapturaMovil
export const listar = controller.listar
export const obtener = controller.obtener
export const abrirPdf = controller.abrirPdf
export const eliminar = controller.eliminar
export const extraer = controller.extraer
export const obtenerRevision = controller.obtenerRevision
export const obtenerCandidatos = controller.obtenerCandidatos
export const obtenerReglasEconomicasProveedor = controller.obtenerReglasEconomicasProveedor
export const obtenerMapeosExactosProveedor = controller.obtenerMapeosExactosProveedor
export const evaluarCantidad = controller.evaluarCantidad
export const evaluarEconomiaRevision = controller.evaluarEconomiaRevision
export const sugerirInterpretacionEconomica = controller.sugerirInterpretacionEconomica
export const sugerirInterpretacionIntegral = controller.sugerirInterpretacionIntegral
export const verificarInterpretacionIntegral = controller.verificarInterpretacionIntegral
export const confirmarRevision = controller.confirmarRevision
export const descartarInterpretacionPieV2 = controller.descartarInterpretacionPieV2
export const prepararInterpretacionPieV2 = controller.prepararInterpretacionPieV2
export const interpretarEtapa = controller.interpretarEtapa
export const verificarDocumentacion = controller.verificarDocumentacion
