import { open, readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { PDFDocument } from 'pdf-lib'

import { obtenerDocumentoMaxBytes, obtenerDocumentoMaxPages } from '../config/documentosConfig.js'

export class PdfValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PdfValidationError'
    this.status = 400
  }
}

const MIME_PDF_VALIDOS = new Set(['application/pdf', 'application/x-pdf'])
const FORMATOS_DOCUMENTO = new Map([
  ['.pdf', { tipo: 'PDF', formato: 'pdf', mimes: MIME_PDF_VALIDOS }],
  ['.jpg', { tipo: 'IMAGEN', formato: 'jpeg', mimes: new Set(['image/jpeg']) }],
  ['.jpeg', { tipo: 'IMAGEN', formato: 'jpeg', mimes: new Set(['image/jpeg']) }],
  ['.png', { tipo: 'IMAGEN', formato: 'png', mimes: new Set(['image/png']) }],
])

export const clasificarDocumentoSubido = ({ file } = {}) => {
  if (!file?.path || typeof file.originalname !== 'string' || file.originalname.trim() === '') {
    throw new PdfValidationError('Debe adjuntar un documento')
  }

  const extension = path.extname(file.originalname).toLowerCase()
  const formato = FORMATOS_DOCUMENTO.get(extension)
  if (!formato) {
    throw new PdfValidationError('La extensión del documento no está admitida; use PDF, JPG, JPEG o PNG')
  }
  if (!formato.mimes.has(file.mimetype)) {
    throw new PdfValidationError('El tipo MIME del documento no coincide con un formato admitido')
  }

  return { tipo: formato.tipo, formato: formato.formato }
}

export const validarPdfSubido = async ({
  file,
  maxBytes = obtenerDocumentoMaxBytes(),
  maxPages = obtenerDocumentoMaxPages(),
} = {}) => {
  const clasificacion = clasificarDocumentoSubido({ file })
  if (clasificacion.tipo !== 'PDF') {
    throw new PdfValidationError('El archivo debe declarar un tipo MIME PDF válido')
  }

  const fileStat = await stat(file.path)
  if (!fileStat.isFile() || fileStat.size <= 0) {
    throw new PdfValidationError('El archivo PDF está vacío')
  }
  if (fileStat.size > maxBytes) {
    throw new PdfValidationError('El archivo PDF supera el tamaño máximo permitido')
  }

  const handle = await open(file.path, 'r')
  try {
    const magic = Buffer.alloc(5)
    const { bytesRead } = await handle.read(magic, 0, magic.length, 0)
    if (bytesRead !== 5 || magic.toString('ascii') !== '%PDF-') {
      throw new PdfValidationError('El archivo no contiene una cabecera PDF válida')
    }
  } finally {
    await handle.close()
  }

  let pdf
  try {
    pdf = await PDFDocument.load(await readFile(file.path), {
      ignoreEncryption: false,
      updateMetadata: false,
    })
  } catch {
    throw new PdfValidationError('El archivo PDF está corrupto, cifrado o no puede abrirse')
  }

  const pageCount = pdf.getPageCount()
  if (pageCount < 1) throw new PdfValidationError('El PDF debe contener al menos una página')
  if (pageCount > maxPages) throw new PdfValidationError('El PDF supera la cantidad máxima de páginas')

  return { pageCount, sizeBytes: fileStat.size }
}
