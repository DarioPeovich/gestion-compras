import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { CapturaMovilPdfError } from '../src/services/capturaMovilPdfService.js'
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
    file: { path: 'temporal', originalname: 'factura.pdf', mimetype: 'application/pdf' },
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
    file: { path: 'temporal', originalname: 'factura.pdf', mimetype: 'application/pdf' },
  }), /DB fail/)
  assert.equal(storage.llamadas.at(-1)[0], 'delete')
})

test('upload de escritorio normaliza JPG, JPEG y PNG al mismo PDF documental PENDIENTE', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-documento-imagen-escritorio-'))
  const pdfPath = path.join(root, 'normalizado.pdf')
  await writeFile(pdfPath, '%PDF-normalizado')
  t.after(() => rm(root, { recursive: true, force: true }))

  for (const caso of [
    { nombre: 'factura.jpg', mime: 'image/jpeg', formato: 'jpeg' },
    { nombre: 'factura.jpeg', mime: 'image/jpeg', formato: 'jpeg' },
    { nombre: 'factura.png', mime: 'image/png', formato: 'png' },
  ]) {
    const storage = crearStorageMock()
    let paginasMotor
    let createArgs
    let cleanupCount = 0
    const service = crearDocumentosComprasService({
      crearStorage: () => storage,
      generarUuid: () => DOCUMENTO_ID,
      ahora: () => new Date('2026-08-22T12:00:00Z'),
      generarPdfCaptura: async ({ paginas }) => {
        paginasMotor = paginas
        return {
          pathPdfTemporal: pdfPath,
          pageCount: 1,
          paginas: [{ formatoOriginal: caso.formato }],
          cleanup: async () => { cleanupCount += 1 },
        }
      },
    })
    const db = {
      compras_documentos: {
        create: async (args) => {
          createArgs = args
          return documento({ pdf_nombre_original: caso.nombre, pdf_page_count: 1 })
        },
      },
    }

    const result = await service.crearDocumento({
      db,
      empresaId: EMPRESA_ID,
      usuarioId: USUARIO_ID,
      file: { path: 'imagen-temporal', originalname: caso.nombre, mimetype: caso.mime },
    })

    assert.deepEqual(paginasMotor, [{ path: 'imagen-temporal', rotationQuarterTurns: 0 }])
    assert.equal(result.estado, 'PENDIENTE')
    assert.equal(result.origen, 'PDF_SUBIDO')
    assert.equal(result.pdfNombreOriginal, caso.nombre)
    assert.equal(result.pdfPageCount, 1)
    assert.equal(createArgs.data.pdf_mime_type, 'application/pdf')
    assert.equal(createArgs.data.pdf_nombre_original, caso.nombre)
    assert.equal(createArgs.data.pdf_page_count, 1)
    assert.equal(storage.llamadas[0][1].sourcePath, pdfPath)
    assert.equal(cleanupCount, 1)
  }
})

test('upload de imagen rechaza contenido que no coincide con extensión y MIME', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-documento-imagen-inconsistente-'))
  const pdfPath = path.join(root, 'normalizado.pdf')
  await writeFile(pdfPath, '%PDF-normalizado')
  t.after(() => rm(root, { recursive: true, force: true }))
  const storage = crearStorageMock()
  let cleanupCount = 0
  const service = crearDocumentosComprasService({
    crearStorage: () => storage,
    generarPdfCaptura: async () => ({
      pathPdfTemporal: pdfPath,
      pageCount: 1,
      paginas: [{ formatoOriginal: 'png' }],
      cleanup: async () => { cleanupCount += 1 },
    }),
  })

  await assert.rejects(service.crearDocumento({
    db: { compras_documentos: { create: async () => assert.fail('no debe persistir') } },
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    file: { path: 'imagen-temporal', originalname: 'factura.jpg', mimetype: 'image/jpeg' },
  }), (error) => error instanceof DocumentosComprasError
    && error.code === 'DOCUMENTO_TIPO_INCONSISTENTE')
  assert.equal(storage.llamadas.length, 0)
  assert.equal(cleanupCount, 1)
})

test('captura móvil persiste PDF final como PENDIENTE sin nombre original y limpia motor', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-documento-captura-service-'))
  const pdfPath = path.join(root, 'captura.pdf')
  await writeFile(pdfPath, '%PDF-captura')
  t.after(() => rm(root, { recursive: true, force: true }))
  const storage = crearStorageMock()
  let createArgs
  let cleanupCount = 0
  const service = crearDocumentosComprasService({
    crearStorage: () => storage,
    generarUuid: () => DOCUMENTO_ID,
    ahora: () => new Date('2026-08-22T12:00:00Z'),
    generarPdfCaptura: async () => ({
      pathPdfTemporal: pdfPath,
      pageCount: 2,
      cleanup: async () => { cleanupCount += 1 },
    }),
  })
  const db = {
    compras_documentos: {
      create: async (args) => {
        createArgs = args
        return documento({ origen: 'CAPTURA_MOVIL', pdf_nombre_original: null, pdf_page_count: 2 })
      },
    },
  }

  const result = await service.crearDocumentoDesdeCapturaMovil({
    db,
    empresaId: OTRA_EMPRESA_ID,
    usuarioId: USUARIO_ID,
    paginas: [{ path: 'original-temporal.jpg', rotationQuarterTurns: 1 }],
  })

  assert.equal(result.origen, 'CAPTURA_MOVIL')
  assert.equal(result.pdfNombreOriginal, null)
  assert.equal(result.estado, 'PENDIENTE')
  assert.deepEqual(storage.llamadas[0], ['put', {
    empresaId: OTRA_EMPRESA_ID,
    storageKey: STORAGE_KEY,
    sourcePath: pdfPath,
  }])
  assert.deepEqual(createArgs.data, {
    id: DOCUMENTO_ID,
    clase: 'COMPROBANTE_COMPRAS',
    origen: 'CAPTURA_MOVIL',
    estado: 'PENDIENTE',
    pdf_storage_key: STORAGE_KEY,
    pdf_nombre_original: null,
    pdf_mime_type: 'application/pdf',
    pdf_size_bytes: 123n,
    pdf_sha256: 'a'.repeat(64),
    pdf_page_count: 2,
    creado_por_usuario_id: USUARIO_ID,
  })
  assert.equal(cleanupCount, 1)
})

test('captura móvil no crea fila si storage falla y compensa storage si Prisma falla', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-documento-captura-fallas-'))
  const pdfPath = path.join(root, 'captura.pdf')
  await writeFile(pdfPath, '%PDF-captura')
  t.after(() => rm(root, { recursive: true, force: true }))
  let cleanupCount = 0
  let createCount = 0
  const resultadoMotor = () => ({
    pathPdfTemporal: pdfPath,
    pageCount: 1,
    cleanup: async () => { cleanupCount += 1 },
  })
  const storageFalla = crearStorageMock()
  storageFalla.put = async () => { throw new Error('storage fail') }
  const serviceStorageFalla = crearDocumentosComprasService({
    crearStorage: () => storageFalla,
    generarPdfCaptura: async () => resultadoMotor(),
  })
  const db = { compras_documentos: { create: async () => { createCount += 1 } } }

  await assert.rejects(serviceStorageFalla.crearDocumentoDesdeCapturaMovil({
    db,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    paginas: [{}],
  }), /storage fail/)
  assert.equal(createCount, 0)
  assert.equal(cleanupCount, 1)

  const storage = crearStorageMock()
  const servicePrismaFalla = crearDocumentosComprasService({
    crearStorage: () => storage,
    generarUuid: () => DOCUMENTO_ID,
    ahora: () => new Date('2026-08-22T12:00:00Z'),
    generarPdfCaptura: async () => resultadoMotor(),
  })
  await assert.rejects(servicePrismaFalla.crearDocumentoDesdeCapturaMovil({
    db: { compras_documentos: { create: async () => { throw new Error('DB fail') } } },
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    paginas: [{}],
  }), /DB fail/)
  assert.equal(storage.llamadas.at(-1)[0], 'delete')
  assert.equal(cleanupCount, 2)
})

test('captura móvil traduce errores funcionales del motor sin filtrar su causa', async () => {
  const service = crearDocumentosComprasService({
    generarPdfCaptura: async () => {
      throw new CapturaMovilPdfError(
        'UNSUPPORTED_IMAGE_FORMAT',
        'detalle interno D:\\temporal.webp',
      )
    },
  })

  await assert.rejects(service.crearDocumentoDesdeCapturaMovil({
    db: {},
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    paginas: [{}],
  }), (error) => {
    assert.ok(error instanceof DocumentosComprasError)
    assert.equal(error.status, 400)
    assert.equal(error.code, 'CAPTURA_FORMATO_NO_ADMITIDO')
    assert.doesNotMatch(error.message, /temporal|webp|[A-Z]:\\/i)
    return true
  })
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
