import { unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import multer from 'multer'

export const CAPTURA_MOVIL_MAX_ARCHIVOS = 10
export const CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN = 10 * 1024 * 1024
export const CAPTURA_MOVIL_MAX_BYTES_TOTALES = 60 * 1024 * 1024
export const CAPTURA_MOVIL_MAX_CAMPOS = 1
export const CAPTURA_MOVIL_MAX_BYTES_POR_CAMPO = 4096
// Desde Multer 2.5.0 `parts` es el máximo admitido (se rechaza a partir de parts + 1): 12 admite las 11 partes válidas
// (10 imágenes y `rotaciones`) con una de margen; `files` y `fields` acotan el contenido exacto.
export const CAPTURA_MOVIL_LIMITE_PARTES = 12

const upload = multer({
  dest: path.join(tmpdir(), 'ses-compras-captura-movil-upload'),
  limits: {
    files: CAPTURA_MOVIL_MAX_ARCHIVOS,
    fileSize: CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN,
    fields: CAPTURA_MOVIL_MAX_CAMPOS,
    fieldSize: CAPTURA_MOVIL_MAX_BYTES_POR_CAMPO,
    parts: CAPTURA_MOVIL_LIMITE_PARTES,
  },
})

export class CapturaMovilUploadError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'CapturaMovilUploadError'
    this.status = 400
    this.code = code
  }
}

const errorCaptura = (code, message) => new CapturaMovilUploadError(code, message)

export const limpiarArchivosCapturaMovil = async (files = []) => {
  await Promise.all(files
    .filter((file) => typeof file?.path === 'string' && file.path !== '')
    .map((file) => unlink(file.path).catch(() => {})))
}

const validarContrato = ({ body = {}, query = {} }) => {
  if (Object.keys(body).some((key) => key !== 'rotaciones') || Object.keys(query).length > 0) {
    throw errorCaptura(
      'CAPTURA_CAMPO_INESPERADO',
      'La captura contiene campos no admitidos',
    )
  }
}

const parsearRotaciones = ({ raw, cantidad }) => {
  if (raw == null || raw === '') return Array.from({ length: cantidad }, () => 0)
  if (typeof raw !== 'string') {
    throw errorCaptura('CAPTURA_ROTACIONES_INVALIDAS', 'Las rotaciones no son válidas')
  }

  let rotaciones
  try {
    rotaciones = JSON.parse(raw)
  } catch {
    throw errorCaptura('CAPTURA_ROTACIONES_INVALIDAS', 'Las rotaciones no son válidas')
  }

  if (
    !Array.isArray(rotaciones)
    || rotaciones.length !== cantidad
    || rotaciones.some((value) => !Number.isInteger(value) || value < 0 || value > 3)
  ) {
    throw errorCaptura('CAPTURA_ROTACIONES_INVALIDAS', 'Las rotaciones no son válidas')
  }
  return rotaciones
}

export const prepararPaginasCapturaMovil = ({
  files,
  body,
  query,
  maxBytesPorImagen = CAPTURA_MOVIL_MAX_BYTES_POR_IMAGEN,
  maxBytesTotales = CAPTURA_MOVIL_MAX_BYTES_TOTALES,
} = {}) => {
  validarContrato({ body, query })
  if (!Array.isArray(files) || files.length === 0) {
    throw errorCaptura('CAPTURA_SIN_IMAGENES', 'Debe adjuntar al menos una imagen')
  }
  if (files.length > CAPTURA_MOVIL_MAX_ARCHIVOS) {
    throw errorCaptura('CAPTURA_DEMASIADAS_IMAGENES', 'La captura admite hasta 10 imágenes')
  }
  if (files.some((file) => !Number.isFinite(file?.size) || file.size < 0 || file.size > maxBytesPorImagen)) {
    throw errorCaptura(
      'CAPTURA_TAMANIO_IMAGEN_EXCEDIDO',
      'Una imagen supera el tamaño máximo permitido',
    )
  }
  const totalBytes = files.reduce((total, file) => total + file.size, 0)
  if (totalBytes > maxBytesTotales) {
    throw errorCaptura(
      'CAPTURA_TAMANIO_TOTAL_EXCEDIDO',
      'La captura supera el tamaño total permitido',
    )
  }

  const rotaciones = parsearRotaciones({ raw: body?.rotaciones, cantidad: files.length })
  return files.map((file, index) => ({
    path: file.path,
    rotationQuarterTurns: rotaciones[index],
  }))
}

const traducirErrorMulter = (error) => {
  if (!(error instanceof multer.MulterError)) return error
  if (error.code === 'LIMIT_FILE_SIZE') {
    return errorCaptura(
      'CAPTURA_TAMANIO_IMAGEN_EXCEDIDO',
      'Una imagen supera el tamaño máximo permitido',
    )
  }
  if (error.code === 'LIMIT_FILE_COUNT') {
    return errorCaptura('CAPTURA_DEMASIADAS_IMAGENES', 'La captura admite hasta 10 imágenes')
  }
  if (error.code === 'LIMIT_FIELD_COUNT') {
    return errorCaptura('CAPTURA_DEMASIADOS_CAMPOS', 'La captura contiene demasiados campos')
  }
  if (error.code === 'LIMIT_FIELD_VALUE') {
    return errorCaptura(
      'CAPTURA_TAMANIO_CAMPO_EXCEDIDO',
      'Un campo de la captura supera el tamaño máximo permitido',
    )
  }
  if (error.code === 'LIMIT_PART_COUNT') {
    return errorCaptura('CAPTURA_DEMASIADAS_PARTES', 'La captura contiene demasiadas partes')
  }
  if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    if (error.field === 'imagenes') {
      return errorCaptura('CAPTURA_DEMASIADAS_IMAGENES', 'La captura admite hasta 10 imágenes')
    }
    return errorCaptura(
      'CAPTURA_CAMPO_IMAGEN_INVALIDO',
      'Las imágenes deben enviarse en el campo imagenes',
    )
  }
  return errorCaptura('CAPTURA_MULTIPART_INVALIDO', 'El upload de la captura no es válido')
}

export const crearProcesarUploadCapturaMovil = ({ multerUpload = upload } = {}) => (
  req,
  res,
  next,
) => {
  const limpiarPorAborto = () => { void limpiarArchivosCapturaMovil(req.files) }
  req.once?.('aborted', limpiarPorAborto)

  multerUpload.array('imagenes', CAPTURA_MOVIL_MAX_ARCHIVOS)(req, res, async (error) => {
    req.removeListener?.('aborted', limpiarPorAborto)
    if (error) {
      await limpiarArchivosCapturaMovil(req.files)
      return next(traducirErrorMulter(error))
    }

    try {
      req.capturaMovilPaginas = prepararPaginasCapturaMovil({
        files: req.files,
        body: req.body,
        query: req.query,
      })
      return next()
    } catch (validationError) {
      await limpiarArchivosCapturaMovil(req.files)
      return next(validationError)
    }
  })
}

export const procesarUploadCapturaMovil = crearProcesarUploadCapturaMovil()
