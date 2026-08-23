import { randomUUID } from 'node:crypto'

import { crearDocumentStorage, crearStorageKeyDocumento } from './documentStorage.js'
import { validarPdfSubido } from '../utils/pdfValidation.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export class DocumentosComprasError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'DocumentosComprasError'
    this.status = status
  }
}

const validarDocumentoId = (id) => {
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

export const crearDocumentosComprasService = ({
  crearStorage = crearDocumentStorage,
  generarUuid = randomUUID,
  ahora = () => new Date(),
  validarPdf = validarPdfSubido,
  logger = console,
} = {}) => {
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

  return { crearDocumento, listarPendientes, obtenerDocumento, abrirPdf, eliminarPendiente }
}

const documentosComprasService = crearDocumentosComprasService()
export default documentosComprasService
