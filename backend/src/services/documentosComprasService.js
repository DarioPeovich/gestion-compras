import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { Prisma } from '@prisma/client'

import {
  CapturaMovilPdfError,
  generarPdfDesdeImagenes as generarPdfCapturaDefault,
} from './capturaMovilPdfService.js'
import { crearDocumentStorage, crearStorageKeyDocumento } from './documentStorage.js'
import extraerDocumentoComprasDefault from './extractorDocumentoComprasSegunMotor.js'
import resolucionDocumentoComprasService from './resolucionDocumentoComprasService.js'
import { esCuitArgentinoValido } from '../utils/cuitArgentino.js'
import { clasificarDocumentoSubido, validarPdfSubido } from '../utils/pdfValidation.js'
import { validarDocumentoComprasOcrInicial } from '../utils/documentoComprasValidator.js'
import { COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION } from '../schemas/comprasDocumentoV2.schema.js'
import { estadoSalidaDocumentoCompras } from './listoParaRegistrarDocumentoComprasService.js'
import { identificacionDocumentoOcr } from '../utils/identificacionDocumentoOcr.js'
import { revisadoEnLaboratorio2 } from '../utils/resultadoRevision.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class DocumentosComprasError extends Error {
  constructor(message, status, code) {
    super(message)
    this.name = 'DocumentosComprasError'
    this.status = status
    if (code) this.code = code
  }
}

export const validarDocumentoId = (id) => {
  if (typeof id !== 'string' || !UUID_VALIDO.test(id)) {
    throw new DocumentosComprasError('El ID de Documento no es válido', 400)
  }
  return id.toLowerCase()
}

const convertirSize = (value) => value == null ? null : value.toString()

const proyectarDocumento = (documento, { detalle = false } = {}) => ({
  id: documento.id,
  ...(detalle ? { clase: documento.clase } : {}),
  origen: documento.origen,
  estado: documento.estado,
  pdfNombreOriginal: documento.pdf_nombre_original,
  pdfSizeBytes: convertirSize(documento.pdf_size_bytes),
  pdfPageCount: documento.pdf_page_count,
  proveedorId: documento.proveedor_id,
  tieneJson: documento.json_schema_version != null,
  // Listado: lo que leyó el OCR del comprobante (null sin OCR). No es el proveedor ni el tipo confirmados por el operador.
  ...(detalle ? {} : { identificacionOcr: identificacionDocumentoOcr(documento.datos_json) }),
  // Estados derivados separados: listo para registrar (RESUELTO) y pendiente de completar en el
  // ingreso (CONTINGENCIA). Se calculan sin exponer datos_json.
  ...estadoSalidaDocumentoCompras({ jsonSchemaVersion: documento.json_schema_version, datos: documento.datos_json }),
  // Origen de la revisión: true sólo si la confirmó el operador en el circuito de Laboratorio 2.
  revisadoEnLaboratorio2: revisadoEnLaboratorio2(documento.datos_json),
  createdAt: documento.created_at,
  ...(detalle ? {
    updatedAt: documento.updated_at,
    comprobanteId: documento.comprobante_id,
    remitoId: documento.remito_id,
    procesadoAt: documento.procesado_at,
  } : { creadoPorUsuarioId: documento.creado_por_usuario_id }),
})

const SELECT_LISTADO = {
  id: true,
  origen: true,
  estado: true,
  pdf_nombre_original: true,
  pdf_size_bytes: true,
  pdf_page_count: true,
  proveedor_id: true,
  json_schema_version: true,
  datos_json: true,
  created_at: true,
  creado_por_usuario_id: true,
}

const SELECT_DETALLE = {
  id: true,
  clase: true,
  origen: true,
  estado: true,
  pdf_nombre_original: true,
  pdf_size_bytes: true,
  pdf_page_count: true,
  proveedor_id: true,
  json_schema_version: true,
  comprobante_id: true,
  remito_id: true,
  procesado_at: true,
  created_at: true,
  updated_at: true,
}

const SELECT_PDF = {
  id: true,
  pdf_storage_key: true,
  pdf_nombre_original: true,
  pdf_size_bytes: true,
}

const SELECT_EXTRACCION = {
  id: true,
  estado: true,
  pdf_storage_key: true,
  datos_json: true,
  json_schema_version: true,
  ocr_fecha: true,
  ocr_proveedor: true,
  ocr_modelo: true,
}

const ADVERTENCIA_CUIT_PROVEEDOR_INVALIDO = Object.freeze({
  codigo: 'OTRO',
  campo: 'proveedorExtraido.cuit',
  mensaje: 'El CUIT leído del comprobante no supera la validación de CUIT argentino.',
})

const esAdvertenciaCuitProveedorInvalido = (advertencia) => (
  advertencia?.codigo === ADVERTENCIA_CUIT_PROVEEDOR_INVALIDO.codigo
  && advertencia?.campo === ADVERTENCIA_CUIT_PROVEEDOR_INVALIDO.campo
)

// Verificación determinística post-OCR: el modelo no valida dígito verificador, así que un CUIT
// mal leído puede llegar bien formado (11 dígitos) pero inválido. No se corrige ni se reemplaza
// por null: sólo se deja constancia para que el operador lo note en Review.
const conAdvertenciaCuitProveedorInvalido = (datos) => {
  const cuit = datos.proveedorExtraido?.cuit
  if (cuit == null || esCuitArgentinoValido(cuit)) return datos
  if (datos.advertencias.some(esAdvertenciaCuitProveedorInvalido)) return datos
  return {
    ...datos,
    advertencias: [...datos.advertencias, { ...ADVERTENCIA_CUIT_PROVEEDOR_INVALIDO }],
  }
}

const validarPdfCapturaGenerado = async ({ pathPdfTemporal, pageCount }) => {
  if (typeof pathPdfTemporal !== 'string' || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10) {
    throw new Error('Resultado inválido del motor PDF de captura')
  }
  const fileStat = await stat(pathPdfTemporal)
  if (!fileStat.isFile() || fileStat.size <= 0) {
    throw new Error('El motor de captura no generó un PDF válido')
  }
}

const traducirErrorCaptura = (error) => {
  if (!(error instanceof CapturaMovilPdfError)) return error
  if (error.code === 'UNSUPPORTED_IMAGE_FORMAT') {
    return new DocumentosComprasError(
      'Una imagen tiene un formato no admitido',
      400,
      'CAPTURA_FORMATO_NO_ADMITIDO',
    )
  }
  if (error.code === 'INVALID_PAGE_COUNT') {
    return new DocumentosComprasError(
      'La cantidad de imágenes no es válida',
      400,
      'CAPTURA_CANTIDAD_INVALIDA',
    )
  }
  if (error.code === 'INVALID_ROTATION') {
    return new DocumentosComprasError(
      'Las rotaciones no son válidas',
      400,
      'CAPTURA_ROTACIONES_INVALIDAS',
    )
  }
  if ([
    'IMAGE_NOT_FOUND',
    'IMAGE_READ_ERROR',
    'IMAGE_NOT_REGULAR_FILE',
    'INVALID_IMAGE',
    'INVALID_IMAGE_DIMENSIONS',
  ].includes(error.code)) {
    return new DocumentosComprasError(
      'Una imagen está corrupta o no puede procesarse',
      400,
      'CAPTURA_IMAGEN_INVALIDA',
    )
  }
  return error
}

const proyectarExtraccion = (documento, reutilizado) => ({
  reutilizado,
  documento: {
    id: documento.id,
    estado: documento.estado,
    tieneJson: documento.datos_json != null,
    jsonSchemaVersion: documento.json_schema_version,
    ocrProveedor: documento.ocr_proveedor,
    ocrModelo: documento.ocr_modelo,
    ocrFecha: documento.ocr_fecha,
    identificacionOcr: identificacionDocumentoOcr(documento.datos_json),
  },
  datos: documento.datos_json,
})

export const crearDocumentosComprasService = ({
  crearStorage = crearDocumentStorage,
  generarUuid = randomUUID,
  ahora = () => new Date(),
  validarPdf = validarPdfSubido,
  clasificarDocumento = clasificarDocumentoSubido,
  extraerDocumentoCompras = extraerDocumentoComprasDefault,
  validarDatosExtraidos = (datos) => validarDocumentoComprasOcrInicial({
    datos,
    jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
  }),
  resolverDocumentoCompras = resolucionDocumentoComprasService.resolverDocumento,
  generarPdfCaptura = generarPdfCapturaDefault,
  validarPdfCaptura = validarPdfCapturaGenerado,
  reservas = null,
  logger = console,
} = {}) => {
  const extraccionesEnCurso = new Map()
  const persistirPdfDocumento = async ({
    db,
    empresaId,
    usuarioId,
    pathPdf,
    pageCount,
    origen,
    nombreOriginal,
  }) => {
    const id = generarUuid()
    const storageKey = crearStorageKeyDocumento({ documentoId: id, fecha: ahora() })
    const storage = crearStorage()
    const metadata = await storage.put({ empresaId, storageKey, sourcePath: pathPdf })

    try {
      const documento = await db.compras_documentos.create({
        data: {
          id,
          clase: 'COMPROBANTE_COMPRAS',
          origen,
          estado: 'PENDIENTE',
          pdf_storage_key: storageKey,
          pdf_nombre_original: nombreOriginal,
          pdf_mime_type: 'application/pdf',
          pdf_size_bytes: BigInt(metadata.sizeBytes),
          pdf_sha256: metadata.sha256,
          pdf_page_count: pageCount,
          creado_por_usuario_id: usuarioId,
        },
        select: SELECT_DETALLE,
      })
      return proyectarDocumento(documento, { detalle: true })
    } catch (error) {
      try {
        await storage.delete({ empresaId, storageKey })
      } catch {
        logger.error('No se pudo compensar el PDF después de fallar el alta documental')
      }
      throw error
    }
  }

  const crearDocumento = async ({ db, empresaId, usuarioId, file }) => {
    const clasificacion = clasificarDocumento({ file })
    if (file.originalname.length > 255) {
      throw new DocumentosComprasError('El nombre original del archivo es demasiado largo', 400)
    }

    if (clasificacion.tipo === 'PDF') {
      const { pageCount } = await validarPdf({ file })
      return persistirPdfDocumento({
        db,
        empresaId,
        usuarioId,
        pathPdf: file.path,
        pageCount,
        origen: 'PDF_SUBIDO',
        nombreOriginal: file.originalname,
      })
    }

    let resultado
    try {
      resultado = await generarPdfCaptura({
        paginas: [{ path: file.path, rotationQuarterTurns: 0 }],
      })
      await validarPdfCaptura(resultado)
      if (resultado.paginas?.[0]?.formatoOriginal !== clasificacion.formato) {
        throw new DocumentosComprasError(
          'El contenido de la imagen no coincide con su extensión y tipo MIME',
          400,
          'DOCUMENTO_TIPO_INCONSISTENTE',
        )
      }
      return await persistirPdfDocumento({
        db,
        empresaId,
        usuarioId,
        pathPdf: resultado.pathPdfTemporal,
        pageCount: resultado.pageCount,
        origen: 'PDF_SUBIDO',
        nombreOriginal: file.originalname,
      })
    } catch (error) {
      throw traducirErrorCaptura(error)
    } finally {
      if (resultado?.cleanup) {
        try {
          await resultado.cleanup()
        } catch {
          logger.error('No se pudieron limpiar los temporales del PDF del documento subido')
        }
      }
    }
  }

  const crearDocumentoDesdeCapturaMovil = async ({ db, empresaId, usuarioId, paginas }) => {
    let resultado
    try {
      resultado = await generarPdfCaptura({ paginas })
      await validarPdfCaptura(resultado)
      return await persistirPdfDocumento({
        db,
        empresaId,
        usuarioId,
        pathPdf: resultado.pathPdfTemporal,
        pageCount: resultado.pageCount,
        origen: 'CAPTURA_MOVIL',
        nombreOriginal: null,
      })
    } catch (error) {
      throw traducirErrorCaptura(error)
    } finally {
      if (resultado?.cleanup) {
        try {
          await resultado.cleanup()
        } catch {
          logger.error('No se pudieron limpiar los temporales del PDF de captura móvil')
        }
      }
    }
  }

  const listarPendientes = async ({ db }) => {
    const documentos = await db.compras_documentos.findMany({
      where: { estado: 'PENDIENTE' },
      orderBy: { created_at: 'desc' },
      select: SELECT_LISTADO,
    })
    return documentos.map((documento) => proyectarDocumento(documento))
  }

  const obtenerDocumento = async ({ db, id }) => {
    const documentoId = validarDocumentoId(id)
    const documento = await db.compras_documentos.findUnique({
      where: { id: documentoId },
      select: SELECT_DETALLE,
    })
    if (!documento) throw new DocumentosComprasError('Documento no encontrado', 404)
    return proyectarDocumento(documento, { detalle: true })
  }

  const abrirPdf = async ({ db, empresaId, id }) => {
    const documentoId = validarDocumentoId(id)
    const documento = await db.compras_documentos.findUnique({
      where: { id: documentoId },
      select: SELECT_PDF,
    })
    if (!documento) throw new DocumentosComprasError('Documento no encontrado', 404)

    const stream = await crearStorage().openReadStream({
      empresaId,
      storageKey: documento.pdf_storage_key,
    })
    return {
      stream,
      id: documento.id,
      nombreOriginal: documento.pdf_nombre_original,
      sizeBytes: Number(documento.pdf_size_bytes),
    }
  }

  const eliminarPendiente = async ({ db, empresaId, id, reserva = null }) => {
    const documentoId = validarDocumentoId(id)
    const documento = await db.compras_documentos.findUnique({
      where: { id: documentoId },
      select: { id: true, estado: true, pdf_storage_key: true },
    })
    if (!documento) throw new DocumentosComprasError('Documento no encontrado', 404)
    if (documento.estado !== 'PENDIENTE') {
      throw new DocumentosComprasError('Sólo se pueden eliminar Documentos pendientes', 409)
    }

    const storage = crearStorage()
    const { trashKey } = await storage.moveToTrash({
      empresaId,
      storageKey: documento.pdf_storage_key,
    })

    const protectorReserva = reserva == null ? null : await obtenerReservas()
    try {
      await db.$transaction(async (tx) => {
        // Mismo cierre que la registración: se toma el lock de la reserva dentro de ESTA transacción y, si sigue siendo propia, se borra con ella.
        const proteccion = protectorReserva == null
          ? null
          : await protectorReserva.protegerEnTransaccion({ tx, documentoId, token: reserva.token, instanciaId: reserva.instanciaId })
        const actual = await tx.compras_documentos.findUnique({
          where: { id: documentoId },
          select: { estado: true },
        })
        if (!actual) throw new DocumentosComprasError('Documento no encontrado', 404)
        if (actual.estado !== 'PENDIENTE') {
          throw new DocumentosComprasError('El Documento ya no está pendiente', 409)
        }

        const resultado = await tx.compras_documentos.deleteMany({
          where: { id: documentoId, estado: 'PENDIENTE' },
        })
        if (resultado.count !== 1) {
          throw new DocumentosComprasError('El Documento ya no está pendiente', 409)
        }
        await proteccion?.liberar()
      })
    } catch (error) {
      try {
        await storage.restoreFromTrash({
          empresaId,
          storageKey: documento.pdf_storage_key,
          trashKey,
        })
      } catch {
        logger.error('No se pudo restaurar el PDF después de fallar el borrado documental')
      }
      throw error
    }

    try {
      await storage.deleteTrash({ empresaId, trashKey })
    } catch {
      logger.error('No se pudo purgar un PDF de la cuarentena documental')
    }
  }

  // Reserva de trabajo por factura, ya existente. Se importa al usarla porque ese módulo importa a éste (validarDocumentoId).
  const obtenerReservas = async () => reservas ?? (await import('./reservaTrabajoDocumentoService.js')).reservaTrabajoDocumentoService

  const ejecutarExtraccion = async ({ db, empresaId, usuarioId, documentoId, reserva }) => {
    const documento = await db.compras_documentos.findUnique({
      where: { id: documentoId },
      select: SELECT_EXTRACCION,
    })
    if (!documento) throw new DocumentosComprasError('Documento no encontrado', 404)
    if (documento.estado !== 'PENDIENTE') {
      throw new DocumentosComprasError('Sólo se pueden extraer Documentos pendientes', 409)
    }
    if (documento.datos_json != null) return proyectarExtraccion(documento, true)

    const pdf = await crearStorage().openReadStream({
      empresaId,
      storageKey: documento.pdf_storage_key,
    })

    let resultado
    try {
      resultado = await extraerDocumentoCompras({ pdf })
    } finally {
      pdf.destroy?.()
    }
    const datos = validarDatosExtraidos(resultado.datos)
    const datosConAdvertencias = conAdvertenciaCuitProveedorInvalido(datos)
    const fecha = ahora()
    const metadata = {
      datos_json: datosConAdvertencias,
      json_schema_version: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      ocr_fecha: fecha,
      ocr_proveedor: resultado.proveedor,
      ocr_modelo: resultado.modelo,
      json_updated_at: fecha,
      ocr_por_usuario_id: usuarioId,
      json_updated_by_usuario_id: usuarioId,
      updated_at: fecha,
    }

    // El OCR tarda: la reserva se revalida DENTRO de la sección serializada en la que se escribe. Si se perdió, el resultado no se publica.
    const escribir = () => db.compras_documentos.updateMany({
      where: {
        id: documentoId,
        estado: 'PENDIENTE',
        datos_json: { equals: Prisma.DbNull },
      },
      data: metadata,
    })
    const actualizado = reserva == null
      ? await escribir()
      : await (await obtenerReservas()).conReservaVigente({ db, empresaId, documentoId, token: reserva.token, instanciaId: reserva.instanciaId }, escribir)

    if (actualizado.count !== 1) {
      const vigente = await db.compras_documentos.findUnique({
        where: { id: documentoId },
        select: SELECT_EXTRACCION,
      })
      if (vigente?.estado === 'PENDIENTE' && vigente.datos_json != null) {
        return proyectarExtraccion(vigente, true)
      }
      throw new DocumentosComprasError('El Documento cambió durante la extracción', 409)
    }

    return {
      ...proyectarExtraccion({
        ...documento,
        ...metadata,
      }, false),
      // Observabilidad del OCR (modelo, tokens, duración y costo estimado) sólo cuando el motor la informa.
      ...(resultado.metricas == null ? {} : { ocrMetricas: resultado.metricas }),
    }
  }

  const extraerPendiente = async ({ db, empresaId, usuarioId, id, reserva = null }) => {
    const documentoId = validarDocumentoId(id)
    const key = `${empresaId}:${documentoId}`
    const existente = extraccionesEnCurso.get(key)
    if (existente) {
      const resultado = await existente
      return { ...resultado, reutilizado: true }
    }

    const extraccion = ejecutarExtraccion({ db, empresaId, usuarioId, documentoId, reserva })
    extraccionesEnCurso.set(key, extraccion)
    try {
      return await extraccion
    } finally {
      extraccionesEnCurso.delete(key)
    }
  }

  const resolverPendiente = ({ db, usuarioId, id }) => resolverDocumentoCompras({
    db,
    usuarioId,
    documentoId: validarDocumentoId(id),
  })

  return {
    crearDocumento,
    crearDocumentoDesdeCapturaMovil,
    listarPendientes,
    obtenerDocumento,
    abrirPdf,
    eliminarPendiente,
    extraerPendiente,
    resolverPendiente,
  }
}

const documentosComprasService = crearDocumentosComprasService()
export default documentosComprasService
