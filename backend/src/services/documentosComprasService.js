import { randomUUID } from 'node:crypto'
import { Prisma } from '@prisma/client'

import { crearDocumentStorage, crearStorageKeyDocumento } from './documentStorage.js'
import extraerDocumentoComprasDefault from './extractorDocumentoCompras.js'
import resolucionDocumentoComprasService from './resolucionDocumentoComprasService.js'
import { validarPdfSubido } from '../utils/pdfValidation.js'
import { validarComprasDocumentoOcrInicial } from '../utils/comprasDocumentoV1Validator.js'
import { COMPRAS_DOCUMENTO_SCHEMA_VERSION } from '../schemas/comprasDocumentoV1.schema.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class DocumentosComprasError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'DocumentosComprasError'
    this.status = status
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
  },
  datos: documento.datos_json,
})

export const crearDocumentosComprasService = ({
  crearStorage = crearDocumentStorage,
  generarUuid = randomUUID,
  ahora = () => new Date(),
  validarPdf = validarPdfSubido,
  extraerDocumentoCompras = extraerDocumentoComprasDefault,
  validarDatosExtraidos = validarComprasDocumentoOcrInicial,
  resolverDocumentoCompras = resolucionDocumentoComprasService.resolverDocumento,
  logger = console,
} = {}) => {
  const extraccionesEnCurso = new Map()
  const crearDocumento = async ({ db, empresaId, usuarioId, file }) => {
    const { pageCount } = await validarPdf({ file })
    if (file.originalname.length > 255) {
      throw new DocumentosComprasError('El nombre original del archivo es demasiado largo', 400)
    }

    const id = generarUuid()
    const storageKey = crearStorageKeyDocumento({ documentoId: id, fecha: ahora() })
    const storage = crearStorage()
    const metadata = await storage.put({ empresaId, storageKey, sourcePath: file.path })

    try {
      const documento = await db.compras_documentos.create({
        data: {
          id,
          clase: 'COMPROBANTE_COMPRAS',
          origen: 'PDF_SUBIDO',
          estado: 'PENDIENTE',
          pdf_storage_key: storageKey,
          pdf_nombre_original: file.originalname,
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

  const eliminarPendiente = async ({ db, empresaId, id }) => {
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

    try {
      await db.$transaction(async (tx) => {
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

  const ejecutarExtraccion = async ({ db, empresaId, usuarioId, documentoId }) => {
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
    const fecha = ahora()
    const metadata = {
      datos_json: datos,
      json_schema_version: COMPRAS_DOCUMENTO_SCHEMA_VERSION,
      ocr_fecha: fecha,
      ocr_proveedor: 'OPENAI',
      ocr_modelo: resultado.modelo,
      json_updated_at: fecha,
      ocr_por_usuario_id: usuarioId,
      json_updated_by_usuario_id: usuarioId,
      updated_at: fecha,
    }

    const actualizado = await db.compras_documentos.updateMany({
      where: {
        id: documentoId,
        estado: 'PENDIENTE',
        datos_json: { equals: Prisma.DbNull },
      },
      data: metadata,
    })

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

    return proyectarExtraccion({
      ...documento,
      ...metadata,
    }, false)
  }

  const extraerPendiente = async ({ db, empresaId, usuarioId, id }) => {
    const documentoId = validarDocumentoId(id)
    const key = `${empresaId}:${documentoId}`
    const existente = extraccionesEnCurso.get(key)
    if (existente) {
      const resultado = await existente
      return { ...resultado, reutilizado: true }
    }

    const extraccion = ejecutarExtraccion({ db, empresaId, usuarioId, documentoId })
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
