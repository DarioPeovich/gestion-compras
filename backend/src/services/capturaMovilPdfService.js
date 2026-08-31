import { readFile, rm, stat, writeFile, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'

export const CAPTURA_MOVIL_MAX_PAGINAS = 10
export const CAPTURA_MOVIL_MAX_LADO = 3000
export const CAPTURA_MOVIL_JPEG_QUALITY = 90

// Límite de seguridad de entrada para controlar el costo de decodificación.
// Es independiente del resize funcional de salida a un máximo de 3000 px.
export const CAPTURA_MOVIL_LIMIT_INPUT_PIXELS = 50_000_000

const FORMATOS_ADMITIDOS = new Set(['jpeg', 'png'])
const WINDOWS_DRIVE_PATH = /^[a-z]:[\\/]/i
const URI_SCHEME = /^[a-z][a-z0-9+.-]*:/i
const PDF_MAX_LADO_PUNTOS = 1000

export class CapturaMovilPdfError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'CapturaMovilPdfError'
    this.code = code
  }
}

const errorCaptura = (code, message, cause) => new CapturaMovilPdfError(
  code,
  message,
  cause ? { cause } : undefined,
)

const esUri = (value) => !WINDOWS_DRIVE_PATH.test(value) && URI_SCHEME.test(value)

const validarPaginas = (paginas) => {
  if (!Array.isArray(paginas) || paginas.length < 1 || paginas.length > CAPTURA_MOVIL_MAX_PAGINAS) {
    throw errorCaptura(
      'INVALID_PAGE_COUNT',
      `La captura debe contener entre 1 y ${CAPTURA_MOVIL_MAX_PAGINAS} páginas`,
    )
  }

  return paginas.map((pagina) => {
    if (
      pagina === null
      || typeof pagina !== 'object'
      || typeof pagina.path !== 'string'
      || pagina.path.trim() === ''
      || esUri(pagina.path.trim())
    ) {
      throw errorCaptura('INVALID_IMAGE_PATH', 'Cada página debe referenciar un archivo temporal local')
    }

    const rotationQuarterTurns = pagina.rotationQuarterTurns ?? 0
    if (!Number.isInteger(rotationQuarterTurns) || rotationQuarterTurns < 0 || rotationQuarterTurns > 3) {
      throw errorCaptura('INVALID_ROTATION', 'La rotación de cada página debe ser 0, 1, 2 o 3')
    }

    return {
      path: pagina.path,
      rotationQuarterTurns,
    }
  })
}

const validarArchivoRegular = async (filePath) => {
  let fileStat
  try {
    fileStat = await stat(filePath)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw errorCaptura('IMAGE_NOT_FOUND', 'No se encontró una de las imágenes de la captura')
    }
    throw errorCaptura('IMAGE_READ_ERROR', 'No se pudo leer una de las imágenes de la captura', error)
  }

  if (!fileStat.isFile()) {
    throw errorCaptura('IMAGE_NOT_REGULAR_FILE', 'Una de las páginas no es un archivo regular')
  }
}

const inspeccionarImagen = async (filePath) => {
  let contenido
  try {
    contenido = await readFile(filePath)
  } catch (error) {
    throw errorCaptura('IMAGE_READ_ERROR', 'No se pudo leer una de las imágenes de la captura', error)
  }

  const imagen = sharp(contenido, {
    failOn: 'error',
    limitInputPixels: CAPTURA_MOVIL_LIMIT_INPUT_PIXELS,
  })
  let metadata
  try {
    metadata = await imagen.metadata()
  } catch (error) {
    throw errorCaptura('INVALID_IMAGE', 'Una de las imágenes está corrupta o no puede decodificarse', error)
  } finally {
    imagen.destroy()
  }

  if (!FORMATOS_ADMITIDOS.has(metadata.format)) {
    throw errorCaptura('UNSUPPORTED_IMAGE_FORMAT', 'Sólo se admiten imágenes JPEG y PNG')
  }
  if (!Number.isInteger(metadata.width) || metadata.width < 1 || !Number.isInteger(metadata.height) || metadata.height < 1) {
    throw errorCaptura('INVALID_IMAGE_DIMENSIONS', 'Una de las imágenes no tiene dimensiones válidas')
  }

  return metadata
}

const normalizarPagina = async ({ pagina, indice, operationDirectory }) => {
  await validarArchivoRegular(pagina.path)
  const metadata = await inspeccionarImagen(pagina.path)
  const normalizedPath = path.join(
    operationDirectory,
    `pagina-${String(indice + 1).padStart(2, '0')}.jpg`,
  )

  let info
  try {
    // El orden es intencional: EXIF físico, giro del operador, resize y salida JPEG.
    info = await sharp(pagina.path, {
      failOn: 'error',
      limitInputPixels: CAPTURA_MOVIL_LIMIT_INPUT_PIXELS,
    })
      .autoOrient()
      .rotate(pagina.rotationQuarterTurns * 90)
      .resize({
        width: CAPTURA_MOVIL_MAX_LADO,
        height: CAPTURA_MOVIL_MAX_LADO,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: CAPTURA_MOVIL_JPEG_QUALITY })
      .toFile(normalizedPath)
  } catch (error) {
    throw errorCaptura('INVALID_IMAGE', 'Una de las imágenes está corrupta o no puede normalizarse', error)
  }

  return {
    normalizedPath,
    metadata: {
      width: info.width,
      height: info.height,
      formatoOriginal: metadata.format,
      rotationQuarterTurns: pagina.rotationQuarterTurns,
    },
  }
}

const dimensionesPaginaPdf = (width, height) => {
  const escala = Math.min(1, PDF_MAX_LADO_PUNTOS / Math.max(width, height))
  return {
    width: width * escala,
    height: height * escala,
  }
}

const construirPdf = async ({ paginasNormalizadas, outputPath }) => {
  try {
    const pdf = await PDFDocument.create()
    for (const paginaNormalizada of paginasNormalizadas) {
      const jpeg = await pdf.embedJpg(await readFile(paginaNormalizada.normalizedPath))
      const size = dimensionesPaginaPdf(jpeg.width, jpeg.height)
      const page = pdf.addPage([size.width, size.height])
      page.drawImage(jpeg, { x: 0, y: 0, width: size.width, height: size.height })
    }
    await writeFile(outputPath, await pdf.save())
  } catch (error) {
    throw errorCaptura('PDF_GENERATION_FAILED', 'No se pudo generar el PDF de la captura', error)
  }
}

const validarPdfGenerado = async ({ outputPath, expectedPages }) => {
  try {
    const [pdfStat, pdfBytes] = await Promise.all([stat(outputPath), readFile(outputPath)])
    if (!pdfStat.isFile() || pdfStat.size < 1 || pdfBytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('PDF generado inválido')
    }
    const pdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: false, updateMetadata: false })
    if (pdf.getPageCount() !== expectedPages) throw new Error('Cantidad de páginas inconsistente')
    return pdfStat.size
  } catch (error) {
    throw errorCaptura('PDF_GENERATION_FAILED', 'El PDF generado no es válido', error)
  }
}

const crearDirectorioOperacion = async (temporaryRoot) => {
  try {
    return await mkdtemp(path.join(temporaryRoot, 'ses-captura-pdf-'))
  } catch (error) {
    throw errorCaptura(
      'TEMPORARY_STORAGE_ERROR',
      'No se pudo preparar el almacenamiento temporal de la captura',
      error,
    )
  }
}

export const crearCapturaMovilPdfService = ({ temporaryRoot = tmpdir() } = {}) => {
  const generarPdfDesdeImagenes = async ({ paginas } = {}) => {
    const paginasValidadas = validarPaginas(paginas)
    const operationDirectory = await crearDirectorioOperacion(temporaryRoot)
    const cleanup = async () => {
      await rm(operationDirectory, { recursive: true, force: true })
    }

    try {
      const paginasNormalizadas = []
      for (const [indice, pagina] of paginasValidadas.entries()) {
        paginasNormalizadas.push(await normalizarPagina({ pagina, indice, operationDirectory }))
      }

      const pathPdfTemporal = path.join(operationDirectory, 'captura.pdf')
      await construirPdf({ paginasNormalizadas, outputPath: pathPdfTemporal })
      const pdfSizeBytes = await validarPdfGenerado({
        outputPath: pathPdfTemporal,
        expectedPages: paginasNormalizadas.length,
      })

      return {
        pathPdfTemporal,
        pageCount: paginasNormalizadas.length,
        pdfSizeBytes,
        paginas: paginasNormalizadas.map(({ metadata }) => metadata),
        cleanup,
      }
    } catch (error) {
      await cleanup().catch(() => {})
      if (error instanceof CapturaMovilPdfError) throw error
      throw errorCaptura('PDF_GENERATION_FAILED', 'No se pudo generar el PDF de la captura', error)
    }
  }

  return { generarPdfDesdeImagenes }
}

export const generarPdfDesdeImagenes = (...args) => (
  crearCapturaMovilPdfService().generarPdfDesdeImagenes(...args)
)
