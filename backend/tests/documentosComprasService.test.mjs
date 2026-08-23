import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import {
  crearDocumentosComprasService,
  DocumentosComprasError,
} from '../src/services/documentosComprasService.js'

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const OTRA_EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const USUARIO_ID = '33333333-3333-4333-8333-333333333333'
const DOCUMENTO_ID = '44444444-4444-4444-8444-444444444444'
const STORAGE_KEY = `documentos/2026/08/${DOCUMENTO_ID}.pdf`

const documento = (overrides = {}) => ({
  id: DOCUMENTO_ID,
  clase: 'COMPROBANTE_COMPRAS',
  origen: 'PDF_SUBIDO',
  estado: 'PENDIENTE',
  pdf_storage_key: STORAGE_KEY,
  pdf_nombre_original: 'factura.pdf',
  pdf_size_bytes: 123n,
  pdf_page_count: 2,
  proveedor_id: null,
  json_schema_version: null,
  creado_por_usuario_id: USUARIO_ID,
  comprobante_id: null,
  remito_id: null,
  procesado_at: null,
  created_at: new Date('2026-08-22T12:00:00Z'),
  updated_at: new Date('2026-08-22T12:00:00Z'),
  ...overrides,
})

const crearStorageMock = () => {
  const llamadas = []
  return {
    llamadas,
    put: async (args) => {
      llamadas.push(['put', args])
      return { sizeBytes: 123, sha256: 'a'.repeat(64) }
    },
    delete: async (args) => { llamadas.push(['delete', args]); return true },
    openReadStream: async (args) => { llamadas.push(['open', args]); return Readable.from('pdf') },
    moveToTrash: async (args) => { llamadas.push(['move', args]); return { trashKey: '.trash/test.pdf' } },
    restoreFromTrash: async (args) => { llamadas.push(['restore', args]) },
    deleteTrash: async (args) => { llamadas.push(['deleteTrash', args]); return true },
  }
}

test('alta documental persiste contrato fijo y compensa si falla DB', async () => {
  const storage = crearStorageMock()
  const llamadasCreate = []
  const service = crearDocumentosComprasService({
    crearStorage: () => storage,
    generarUuid: () => DOCUMENTO_ID,
    ahora: () => new Date('2026-08-22T12:00:00Z'),
    validarPdf: async () => ({ pageCount: 2, sizeBytes: 123 }),
  })
  const db = {
    compras_documentos: {
      create: async (args) => { llamadasCreate.push(args); return documento() },
    },
  }

  const result = await service.crearDocumento({
    db,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    file: { path: 'temporal', originalname: 'factura.pdf' },
  })

  assert.equal(result.id, DOCUMENTO_ID)
  assert.deepEqual(storage.llamadas[0], ['put', {
    empresaId: EMPRESA_ID,
    storageKey: STORAGE_KEY,
    sourcePath: 'temporal',
  }])
  assert.deepEqual(llamadasCreate[0].data, {
    id: DOCUMENTO_ID,
    clase: 'COMPROBANTE_COMPRAS',
    origen: 'PDF_SUBIDO',
    estado: 'PENDIENTE',
    pdf_storage_key: STORAGE_KEY,
    pdf_nombre_original: 'factura.pdf',
    pdf_mime_type: 'application/pdf',
    pdf_size_bytes: 123n,
    pdf_sha256: 'a'.repeat(64),
    pdf_page_count: 2,
    creado_por_usuario_id: USUARIO_ID,
  })
  assert.equal('empresaId' in llamadasCreate[0].data, false)

  db.compras_documentos.create = async () => { throw new Error('DB fail') }
  await assert.rejects(service.crearDocumento({
    db,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    file: { path: 'temporal', originalname: 'factura.pdf' },
  }), /DB fail/)
  assert.equal(storage.llamadas.at(-1)[0], 'delete')
})

test('listado consulta sólo pendientes, orden DESC y no expone storageKey', async () => {
  let args
  const service = crearDocumentosComprasService()
  const documentos = await service.listarPendientes({
    db: { compras_documentos: { findMany: async (value) => { args = value; return [documento()] } } },
  })
  assert.deepEqual(args.where, { estado: 'PENDIENTE' })
  assert.deepEqual(args.orderBy, { created_at: 'desc' })
  assert.equal(args.select.pdf_storage_key, undefined)
  assert.equal(documentos[0].pdfStorageKey, undefined)
  assert.equal(documentos[0].pdfSizeBytes, '123')
})

test('metadata valida UUID, devuelve 404 y no expone storageKey ni JSON', async () => {
  const service = crearDocumentosComprasService()
  await assert.rejects(
    service.obtenerDocumento({ db: {}, id: 'malo' }),
    (error) => error instanceof DocumentosComprasError && error.status === 400,
  )
  const dbNull = { compras_documentos: { findUnique: async () => null } }
  await assert.rejects(service.obtenerDocumento({ db: dbNull, id: DOCUMENTO_ID }),
    (error) => error.status === 404)
  const result = await service.obtenerDocumento({
    db: { compras_documentos: { findUnique: async () => documento({ json_schema_version: '1' }) } },
    id: DOCUMENTO_ID,
  })
  assert.equal(result.tieneJson, true)
  assert.equal(result.pdfStorageKey, undefined)
  assert.equal(result.datosJson, undefined)
})

test('stream toma storageKey exclusivamente de DB y conserva empresa aislada', async () => {
  const storage = crearStorageMock()
  const service = crearDocumentosComprasService({ crearStorage: () => storage })
  const db = { compras_documentos: { findUnique: async () => documento() } }
  const pdf = await service.abrirPdf({ db, empresaId: OTRA_EMPRESA_ID, id: DOCUMENTO_ID })
  assert.equal(pdf.sizeBytes, 123)
  assert.deepEqual(storage.llamadas[0], ['open', {
    empresaId: OTRA_EMPRESA_ID,
    storageKey: STORAGE_KEY,
  }])
  await assert.rejects(
    service.abrirPdf({
      db: { compras_documentos: { findUnique: async () => null } },
      empresaId: EMPRESA_ID,
      id: DOCUMENTO_ID,
    }),
    (error) => error.status === 404,
  )
})

test('delete pendiente usa cuarentena, condición atómica y no toca mapeos', async () => {
  const storage = crearStorageMock()
  let deleteArgs
  const db = {
    compras_documentos: { findUnique: async () => documento() },
    $transaction: async (callback) => callback({
      compras_documentos: {
        findUnique: async () => ({ estado: 'PENDIENTE' }),
        deleteMany: async (args) => { deleteArgs = args; return { count: 1 } },
      },
    }),
  }
  const service = crearDocumentosComprasService({ crearStorage: () => storage })
  await service.eliminarPendiente({ db, empresaId: EMPRESA_ID, id: DOCUMENTO_ID })
  assert.deepEqual(deleteArgs.where, { id: DOCUMENTO_ID, estado: 'PENDIENTE' })
  assert.deepEqual(storage.llamadas.map(([name]) => name), ['move', 'deleteTrash'])
  assert.equal('compras_articulos_mapeo_codigo_proveedor' in db, false)
})

test('delete devuelve 404/409 y restaura ante carrera o fallo DB', async () => {
  const storage = crearStorageMock()
  const service = crearDocumentosComprasService({ crearStorage: () => storage })

  await assert.rejects(service.eliminarPendiente({
    db: { compras_documentos: { findUnique: async () => null } },
    empresaId: EMPRESA_ID,
    id: DOCUMENTO_ID,
  }), (error) => error.status === 404)

  await assert.rejects(service.eliminarPendiente({
    db: { compras_documentos: { findUnique: async () => documento({ estado: 'PROCESADO' }) } },
    empresaId: EMPRESA_ID,
    id: DOCUMENTO_ID,
  }), (error) => error.status === 409)

  const dbCarrera = {
    compras_documentos: { findUnique: async () => documento() },
    $transaction: async (callback) => callback({
      compras_documentos: {
        findUnique: async () => ({ estado: 'PROCESADO' }),
        deleteMany: async () => { throw new Error('no debe borrar') },
      },
    }),
  }
  await assert.rejects(service.eliminarPendiente({
    db: dbCarrera,
    empresaId: EMPRESA_ID,
    id: DOCUMENTO_ID,
  }), (error) => error.status === 409)
  assert.equal(storage.llamadas.at(-1)[0], 'restore')

  const dbFalla = {
    compras_documentos: { findUnique: async () => documento() },
    $transaction: async () => { throw new Error('DB fail') },
  }
  await assert.rejects(service.eliminarPendiente({
    db: dbFalla,
    empresaId: EMPRESA_ID,
    id: DOCUMENTO_ID,
  }), /DB fail/)
  assert.equal(storage.llamadas.at(-1)[0], 'restore')
})
