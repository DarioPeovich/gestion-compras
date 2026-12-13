import { constants, createReadStream } from 'node:fs'
import { copyFile, link, lstat, mkdir, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

import { calcularSha256Archivo } from '../utils/fileHash.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ESQUEMA_URL = /^[a-z][a-z0-9+.-]*:/i

export class DocumentStorageError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = 'DocumentStorageError'
    this.code = code
  }
}

const validarUuid = (valor, nombre, code) => {
  if (typeof valor !== 'string' || !UUID_VALIDO.test(valor)) {
    throw new DocumentStorageError(code, `${nombre} debe ser un UUID válido`)
  }
  return valor.toLowerCase()
}

const validarStorageKey = (storageKey) => {
  if (
    typeof storageKey !== 'string' ||
    storageKey === '' ||
    storageKey !== storageKey.trim() ||
    storageKey.includes('\\') ||
    path.posix.isAbsolute(storageKey) ||
    ESQUEMA_URL.test(storageKey)
  ) {
    throw new DocumentStorageError('INVALID_STORAGE_KEY', 'storageKey no es una clave relativa válida')
  }

  const segmentos = storageKey.split('/')
  if (segmentos.some((segmento) => segmento === '' || segmento === '.' || segmento === '..')) {
    throw new DocumentStorageError('INVALID_STORAGE_KEY', 'storageKey contiene segmentos inválidos')
  }

  return storageKey
}

const resolverRoot = (root) => {
  if (typeof root !== 'string' || root.trim() === '') {
    throw new DocumentStorageError(
      'STORAGE_NOT_CONFIGURED',
      'SES_DOCUMENT_STORAGE_ROOT no está configurada',
    )
  }
  if (!path.isAbsolute(root.trim())) {
    throw new DocumentStorageError(
      'INVALID_STORAGE_ROOT',
      'SES_DOCUMENT_STORAGE_ROOT debe ser una ruta absoluta',
    )
  }
  return path.resolve(root.trim())
}

const estaDentroDe = (root, candidate) => {
  const relative = path.relative(root, candidate)
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
}

const traducirErrorFilesystem = (error, operacion) => {
  if (error instanceof DocumentStorageError) return error
  return new DocumentStorageError(
    'FILESYSTEM_ERROR',
    `No se pudo ${operacion} el archivo documental`,
    { cause: error },
  )
}

const asegurarDirectorioSinSymlinks = async (root, empresaRoot, destinationDirectory) => {
  await mkdir(root, { recursive: true })
  const rootInfo = await lstat(root)
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new DocumentStorageError('PATH_OUTSIDE_ROOT', 'El root documental es inseguro')
  }

  const relative = path.relative(root, destinationDirectory)
  let current = root
  for (const segmento of [path.basename(empresaRoot), ...relative.split(path.sep).slice(1)]) {
    current = path.join(current, segmento)
    try {
      const info = await lstat(current)
      if (info.isSymbolicLink() || !info.isDirectory()) {
        throw new DocumentStorageError('PATH_OUTSIDE_ROOT', 'La ruta documental contiene un componente inseguro')
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      try {
        await mkdir(current)
      } catch (mkdirError) {
        if (mkdirError.code !== 'EEXIST') throw mkdirError
        const info = await lstat(current)
        if (info.isSymbolicLink() || !info.isDirectory()) {
          throw new DocumentStorageError('PATH_OUTSIDE_ROOT', 'La ruta documental contiene un componente inseguro')
        }
      }
    }
  }
}

export const crearStorageKeyDocumento = ({ documentoId, fecha = new Date() } = {}) => {
  const id = validarUuid(documentoId, 'documentoId', 'INVALID_DOCUMENT_ID')
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) {
    throw new TypeError('fecha debe ser una fecha válida')
  }

  const year = fecha.getUTCFullYear()
  const month = String(fecha.getUTCMonth() + 1).padStart(2, '0')
  return `documentos/${year}/${month}/${id}.pdf`
}

export const crearDocumentStorage = ({ root = process.env.SES_DOCUMENT_STORAGE_ROOT } = {}) => {
  const storageRoot = resolverRoot(root)

  const resolvePath = ({ empresaId, storageKey }) => {
    const empresa = validarUuid(empresaId, 'empresaId', 'INVALID_EMPRESA_ID')
    const key = validarStorageKey(storageKey)
    const empresaRoot = path.resolve(storageRoot, empresa)
    const filePath = path.resolve(empresaRoot, ...key.split('/'))

    if (!estaDentroDe(storageRoot, empresaRoot) || !estaDentroDe(empresaRoot, filePath)) {
      throw new DocumentStorageError('PATH_OUTSIDE_ROOT', 'La ruta documental queda fuera del namespace empresarial')
    }

    return { empresaRoot, filePath }
  }

  const put = async ({ empresaId, storageKey, sourcePath } = {}) => {
    if (typeof sourcePath !== 'string' || sourcePath === '') {
      throw new TypeError('sourcePath es obligatorio')
    }

    const { empresaRoot, filePath } = resolvePath({ empresaId, storageKey })
    const destinationDirectory = path.dirname(filePath)
    const temporaryPath = path.join(destinationDirectory, `.tmp-${randomUUID()}`)

    try {
      await asegurarDirectorioSinSymlinks(storageRoot, empresaRoot, destinationDirectory)
      await copyFile(sourcePath, temporaryPath, constants.COPYFILE_EXCL)
      const [fileStat, sha256] = await Promise.all([
        stat(temporaryPath),
        calcularSha256Archivo(temporaryPath),
      ])

      try {
        await link(temporaryPath, filePath)
      } catch (error) {
        if (error.code === 'EEXIST') {
          throw new DocumentStorageError('FILE_EXISTS', 'El archivo documental ya existe')
        }
        throw error
      }

      return { sizeBytes: fileStat.size, sha256 }
    } catch (error) {
      throw traducirErrorFilesystem(error, 'guardar')
    } finally {
      await unlink(temporaryPath).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
    }
  }

  const exists = async ({ empresaId, storageKey } = {}) => {
    const { filePath } = resolvePath({ empresaId, storageKey })
    try {
      return (await stat(filePath)).isFile()
    } catch (error) {
      if (error.code === 'ENOENT') return false
      throw traducirErrorFilesystem(error, 'verificar')
    }
  }

  const openReadStream = async ({ empresaId, storageKey } = {}) => {
    const { filePath } = resolvePath({ empresaId, storageKey })
    try {
      const fileStat = await stat(filePath)
      if (!fileStat.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' })
      return createReadStream(filePath)
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new DocumentStorageError('FILE_NOT_FOUND', 'El archivo documental no existe')
      }
      throw traducirErrorFilesystem(error, 'abrir')
    }
  }

  const deleteFile = async ({ empresaId, storageKey } = {}) => {
    const { filePath } = resolvePath({ empresaId, storageKey })
    try {
      await unlink(filePath)
      return true
    } catch (error) {
      if (error.code === 'ENOENT') return false
      throw traducirErrorFilesystem(error, 'eliminar')
    }
  }

  const moveToTrash = async ({ empresaId, storageKey } = {}) => {
    const { empresaRoot, filePath } = resolvePath({ empresaId, storageKey })
    const trashKey = `.trash/${randomUUID()}.pdf`
    const { filePath: trashPath } = resolvePath({ empresaId, storageKey: trashKey })

    try {
      await asegurarDirectorioSinSymlinks(storageRoot, empresaRoot, path.dirname(trashPath))
      await rename(filePath, trashPath)
      return { trashKey }
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new DocumentStorageError('FILE_NOT_FOUND', 'El archivo documental no existe')
      }
      throw traducirErrorFilesystem(error, 'mover a cuarentena')
    }
  }

  const restoreFromTrash = async ({ empresaId, storageKey, trashKey } = {}) => {
    const { empresaRoot, filePath } = resolvePath({ empresaId, storageKey })
    const { filePath: trashPath } = resolvePath({ empresaId, storageKey: trashKey })

    try {
      await asegurarDirectorioSinSymlinks(storageRoot, empresaRoot, path.dirname(filePath))
      await link(trashPath, filePath)
      await unlink(trashPath)
    } catch (error) {
      if (error.code === 'EEXIST') {
        throw new DocumentStorageError('FILE_EXISTS', 'El archivo documental ya existe')
      }
      if (error.code === 'ENOENT') {
        throw new DocumentStorageError('FILE_NOT_FOUND', 'El archivo en cuarentena no existe')
      }
      throw traducirErrorFilesystem(error, 'restaurar desde cuarentena')
    }
  }

  const deleteTrash = async ({ empresaId, trashKey } = {}) => {
    if (typeof trashKey !== 'string' || !trashKey.startsWith('.trash/')) {
      throw new DocumentStorageError('INVALID_STORAGE_KEY', 'trashKey no es una clave de cuarentena válida')
    }
    return deleteFile({ empresaId, storageKey: trashKey })
  }

  return {
    // Ruta física validada de un documento (la usan los respaldos para copiarlo y comprobarlo).
    resolvePath: (args) => resolvePath(args).filePath,
    put,
    exists,
    openReadStream,
    delete: deleteFile,
    moveToTrash,
    restoreFromTrash,
    deleteTrash,
  }
}

const conStorageConfigurado = (operacion) => (args) => crearDocumentStorage()[operacion](args)

export const put = conStorageConfigurado('put')
export const exists = conStorageConfigurado('exists')
export const openReadStream = conStorageConfigurado('openReadStream')
export const deleteDocument = conStorageConfigurado('delete')
