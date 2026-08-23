import { tmpdir } from 'node:os'
import path from 'node:path'

import multer from 'multer'

import { obtenerDocumentoMaxBytes } from '../config/documentosConfig.js'

const upload = multer({
  dest: path.join(tmpdir(), 'ses-compras-documentos-upload'),
  limits: {
    files: 1,
    fileSize: obtenerDocumentoMaxBytes(),
  },
})

const crearErrorUpload = (message) => Object.assign(new Error(message), { status: 400 })

export const procesarUploadDocumento = (req, res, next) => {
  upload.single('archivo')(req, res, (error) => {
    if (!error) return next()
    if (error instanceof multer.MulterError) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        return next(crearErrorUpload('El archivo PDF supera el tamaño máximo permitido'))
      }
      if (error.code === 'LIMIT_FILE_COUNT' || error.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(crearErrorUpload('Debe adjuntar un único archivo en el campo archivo'))
      }
      return next(crearErrorUpload('El upload del archivo no es válido'))
    }
    return next(error)
  })
}
