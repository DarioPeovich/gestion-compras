import { open, readFile, stat } from 'node:fs/promises'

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

export const validarPdfSubido = async ({
  file,
  maxBytes = obtenerDocumentoMaxBytes(),
  maxPages = obtenerDocumentoMaxPages(),
} = {}) => {
  if (!file?.path || typeof file.originalname !== 'string' || file.originalname.trim() === '') {
    throw new PdfValidationError('Debe adjuntar un archivo PDF')
  }
  if (!MIME_PDF_VALIDOS.has(file.mimetype)) {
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
