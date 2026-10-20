import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Writable } from 'node:stream'
import test from 'node:test'

import { crearDocumentosComprasController } from '../src/controllers/documentosCompras.controller.js'

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const WINDEV_API_URL = 'http://windev.example'
const POSTGRES_DATABASE = 'compras_prueba'

const crearResponseJson = () => ({
  statusCode: 200,
  body: null,
  status(code) { this.statusCode = code; return this },
  json(body) { this.body = body; return this },
})

test('controller Evaluator delega el cálculo puro y devuelve la resolución sin mapear', async () => {
  const entrada = {
    semanticaCantidad: 'PACK', cantidadDocumental: '3',
    packVenta: '4', packCompra: '24', relacionProveedorDisponible: true,
  }
  const resolucionCantidad = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '18.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }
  let recibida
  const controller = crearDocumentosComprasController({
    evaluadorCantidadService: {
      evaluarCantidad: (valor) => { recibida = valor; return resolucionCantidad },
    },
  })
  const res = crearResponseJson()

  await controller.evaluarCantidad({ body: entrada }, res, assert.fail)

  assert.strictEqual(recibida, entrada)
  assert.deepEqual(res.body, { ok: true, resolucionCantidad })
})

test('controller alta usa auth/contexto, devuelve 201 y limpia temporal', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-controller-upload-'))
  const filePath = path.join(root, 'upload.tmp')
  await writeFile(filePath, 'temporal')
  let args
  const controller = crearDocumentosComprasController({
    service: {
      crearDocumento: async (value) => { args = value; return { id: DOCUMENTO_ID } },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    contextoEmpresa: { empresaId: EMPRESA_ID },
    auth: { usuarioId: USUARIO_ID },
    file: { path: filePath },
  }
  const res = crearResponseJson()
  await controller.crear(req, res, assert.fail)

  assert.equal(res.statusCode, 201)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    file: req.file,
  })
  await assert.rejects(stat(filePath), (error) => error.code === 'ENOENT')
})

test('controller captura móvil usa sesión/contexto, devuelve 201 y limpia todas las imágenes', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-controller-captura-'))
  const paths = [path.join(root, '1.jpg'), path.join(root, '2.png')]
  await Promise.all(paths.map((filePath) => writeFile(filePath, 'temporal')))
  t.after(() => rm(root, { recursive: true, force: true }))
  let args
  const controller = crearDocumentosComprasController({
    service: {
      crearDocumentoDesdeCapturaMovil: async (value) => {
        args = value
        return { id: DOCUMENTO_ID, origen: 'CAPTURA_MOVIL', estado: 'PENDIENTE' }
      },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    contextoEmpresa: { empresaId: EMPRESA_ID },
    auth: { usuarioId: USUARIO_ID },
    files: paths.map((filePath) => ({ path: filePath })),
    capturaMovilPaginas: paths.map((filePath, index) => ({
      path: filePath,
      rotationQuarterTurns: index,
    })),
    body: { empresaId: 'ignorado-por-controller', origen: 'PDF_SUBIDO' },
  }
  const res = crearResponseJson()

  await controller.crearDesdeCapturaMovil(req, res, assert.fail)

  assert.equal(res.statusCode, 201)
  assert.equal(res.body.documento.origen, 'CAPTURA_MOVIL')
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    paginas: req.capturaMovilPaginas,
  })
  for (const filePath of paths) {
    await assert.rejects(stat(filePath), (error) => error.code === 'ENOENT')
  }
})

test('controller captura móvil limpia originales cuando falla el caso de uso', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'ses-controller-captura-error-'))
  const filePath = path.join(root, 'captura.jpg')
  await writeFile(filePath, 'temporal')
  t.after(() => rm(root, { recursive: true, force: true }))
  const errorEsperado = new Error('falla controlada')
  const controller = crearDocumentosComprasController({
    service: { crearDocumentoDesdeCapturaMovil: async () => { throw errorEsperado } },
  })
  let errorRecibido

  await controller.crearDesdeCapturaMovil({
    prismaEmpresa: {},
    contextoEmpresa: { empresaId: EMPRESA_ID },
    auth: { usuarioId: USUARIO_ID },
    files: [{ path: filePath }],
    capturaMovilPaginas: [{ path: filePath, rotationQuarterTurns: 0 }],
  }, crearResponseJson(), (error) => { errorRecibido = error })

  assert.equal(errorRecibido, errorEsperado)
  await assert.rejects(stat(filePath), (error) => error.code === 'ENOENT')
})

test('controller listado, metadata y delete conservan contratos', async () => {
  const llamadas = []
  const controller = crearDocumentosComprasController({
    service: {
      listarPendientes: async (args) => { llamadas.push(['listar', args]); return [{ id: DOCUMENTO_ID }] },
      obtenerDocumento: async (args) => { llamadas.push(['obtener', args]); return { id: DOCUMENTO_ID } },
      eliminarPendiente: async (args) => { llamadas.push(['eliminar', args]) },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    contextoEmpresa: { empresaId: EMPRESA_ID },
    params: { id: DOCUMENTO_ID },
  }

  const listado = crearResponseJson()
  await controller.listar(req, listado, assert.fail)
  assert.deepEqual(listado.body, { ok: true, documentos: [{ id: DOCUMENTO_ID }] })

  const metadata = crearResponseJson()
  await controller.obtener(req, metadata, assert.fail)
  assert.deepEqual(metadata.body, { ok: true, documento: { id: DOCUMENTO_ID } })

  const eliminado = crearResponseJson()
  await controller.eliminar(req, eliminado, assert.fail)
  assert.deepEqual(eliminado.body, { ok: true })
  assert.equal(llamadas[2][1].empresaId, EMPRESA_ID)
})

test('streaming configura headers inline seguros y propaga sólo el ID', async () => {
  const source = new EventEmitter()
  source.once = source.once.bind(source)
  let piped = false
  source.pipe = () => { piped = true }
  let args
  const controller = crearDocumentosComprasController({
    service: {
      abrirPdf: async (value) => {
        args = value
        return {
          stream: source,
          id: DOCUMENTO_ID,
          nombreOriginal: 'factura\r\nmaliciosa.pdf',
          sizeBytes: 321,
        }
      },
    },
  })
  const headers = {}
  const res = Object.assign(new Writable({ write(chunk, encoding, callback) { callback() } }), {
    headersSent: false,
    set(values) { Object.assign(headers, values); return this },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    contextoEmpresa: { empresaId: EMPRESA_ID },
    params: { id: DOCUMENTO_ID },
    query: { storageKey: '../../no-usar.pdf' },
  }

  await controller.abrirPdf(req, res, assert.fail)
  assert.equal(piped, true)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    empresaId: EMPRESA_ID,
    id: DOCUMENTO_ID,
  })
  assert.equal(headers['Content-Type'], 'application/pdf')
  assert.equal(headers['Content-Length'], '321')
  assert.equal(headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(headers['Content-Disposition'].includes('\r'), false)
  assert.equal(headers['Content-Disposition'].includes('\n'), false)
  assert.match(headers['Content-Disposition'], /^inline; filename=/)
})

test('controller extraer usa auth y contexto empresarial y devuelve contrato 200', async () => {
  let args
  const resultado = {
    reutilizado: false,
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', tieneJson: true },
    datos: { schemaVersion: 'compras_documento_v1' },
  }
  const controller = crearDocumentosComprasController({
    service: { extraerPendiente: async (value) => { args = value; return resultado } },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    contextoEmpresa: { empresaId: EMPRESA_ID },
    auth: { usuarioId: USUARIO_ID },
    params: { id: DOCUMENTO_ID },
  }
  const res = crearResponseJson()
  await controller.extraer(req, res, assert.fail)
  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, { ok: true, ...resultado })
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    empresaId: EMPRESA_ID,
    usuarioId: USUARIO_ID,
    id: DOCUMENTO_ID,
  })
})

test('controllers de revisión y candidatos delegan contexto requerido y proveedor draft', async () => {
  const llamadas = []
  const controller = crearDocumentosComprasController({
    revisionService: {
      obtenerRevision: async (args) => {
        llamadas.push(['revision', args])
        return { documento: { id: DOCUMENTO_ID }, datos: {}, sugerencias: {} }
      },
      obtenerCandidatos: async (args) => {
        llamadas.push(['candidatos', args])
        return [{ articuloId: 1 }]
      },
    },
    asegurarActualizacionArticulos: async () => ({ sincronizado: false, motivo: 'cache_vigente' }),
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID, numeroLinea: '2' },
    query: { proveedorId: '7' },
    contextoEmpresa: { empresaId: EMPRESA_ID, windevApiUrl: WINDEV_API_URL },
  }

  const revision = crearResponseJson()
  await controller.obtenerRevision(req, revision, assert.fail)
  assert.deepEqual(revision.body, {
    ok: true,
    documento: { id: DOCUMENTO_ID },
    datos: {},
    sugerencias: {},
  })

  const candidatos = crearResponseJson()
  await controller.obtenerCandidatos(req, candidatos, assert.fail)
  assert.deepEqual(candidatos.body, { ok: true, candidatos: [{ articuloId: 1 }] })
  assert.deepEqual(llamadas, [
    ['revision', {
      db: req.prismaEmpresa, id: DOCUMENTO_ID, empresaId: EMPRESA_ID, windevApiUrl: WINDEV_API_URL,
    }],
    ['candidatos', {
      db: req.prismaEmpresa,
      id: DOCUMENTO_ID,
      numeroLinea: '2',
      proveedorId: '7',
    }],
  ])
})

test('obtenerRevision asegura la frescura de artículos con el contexto de la empresa y continúa aunque falle', async () => {
  let argsSync
  const controller = crearDocumentosComprasController({
    revisionService: {
      obtenerRevision: async () => ({ documento: { id: DOCUMENTO_ID }, datos: {}, sugerencias: {} }),
    },
    asegurarActualizacionArticulos: async (args) => {
      argsSync = args
      return { sincronizado: false, usandoCacheAnterior: true, error: new Error('WinDev caído') }
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID },
    contextoEmpresa: { empresaId: EMPRESA_ID, windevApiUrl: WINDEV_API_URL, postgresDatabase: POSTGRES_DATABASE },
  }

  const res = crearResponseJson()
  await controller.obtenerRevision(req, res, assert.fail)

  assert.deepEqual(argsSync, {
    db: req.prismaEmpresa,
    windevApiUrl: WINDEV_API_URL,
    postgresDatabase: POSTGRES_DATABASE,
  })
  assert.deepEqual(res.body, {
    ok: true,
    documento: { id: DOCUMENTO_ID },
    datos: {},
    sugerencias: {},
  })
})

test('controller confirmar revisión delega body, usuario y Prisma empresarial', async () => {
  let args
  const resultado = {
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', listoParaRegistrar: true },
    datos: { schemaVersion: 'compras_documento_v1' },
  }
  const controller = crearDocumentosComprasController({
    confirmacionService: {
      confirmarRevision: async (value) => { args = value; return resultado },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    auth: { usuarioId: USUARIO_ID },
    params: { id: DOCUMENTO_ID },
    body: { updatedAt: 'version' },
    contextoEmpresa: { empresaId: EMPRESA_ID, windevApiUrl: WINDEV_API_URL },
  }
  const res = crearResponseJson()
  await controller.confirmarRevision(req, res, assert.fail)

  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    id: DOCUMENTO_ID,
    usuarioId: USUARIO_ID,
    payload: req.body,
    windevApiUrl: WINDEV_API_URL,
    empresaId: EMPRESA_ID,
  })
  assert.deepEqual(res.body, { ok: true, ...resultado })
})

test('controller evaluación económica transitoria delega documento, Prisma, reglas y catálogo empresarial', async () => {
  let args
  const resultado = { propuestasEconomicas: [{ numeroLinea: 1, estado: 'PROPUESTA' }] }
  const controller = crearDocumentosComprasController({
    revisionService: {
      evaluarEconomiaRevision: async (value) => { args = value; return resultado },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID },
    body: { reglasEconomicas: { PRECIO_COSTO: { version: 1 } } },
    contextoEmpresa: { windevApiUrl: WINDEV_API_URL },
  }
  const res = crearResponseJson()
  await controller.evaluarEconomiaRevision(req, res, assert.fail)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    id: DOCUMENTO_ID,
    payload: req.body,
    windevApiUrl: WINDEV_API_URL,
  })
  assert.deepEqual(res.body, { ok: true, ...resultado })
})

test('controller sugerencia contextual delega documento, Prisma y catálogo empresarial sin escribir', async () => {
  let args
  const resultado = { estado: 'APLICABLE', aplicable: true, propuestasEconomicas: [] }
  const controller = crearDocumentosComprasController({
    revisionService: {
      sugerirInterpretacionEconomica: async (value) => { args = value; return resultado },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID },
    body: { proveedorId: 7, reglasEconomicas: {} },
    contextoEmpresa: { windevApiUrl: WINDEV_API_URL, empresaId: 'e-1' },
    auth: { usuarioId: 'u-1' },
  }
  const res = crearResponseJson()
  await controller.sugerirInterpretacionEconomica(req, res, assert.fail)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    id: DOCUMENTO_ID,
    empresaId: 'e-1',
    usuarioId: 'u-1',
    payload: req.body,
    windevApiUrl: WINDEV_API_URL,
  })
  assert.deepEqual(res.body, { ok: true, ...resultado })

  const error = new Error('falló')
  const fallida = crearDocumentosComprasController({
    revisionService: { sugerirInterpretacionEconomica: async () => { throw error } },
  })
  let recibido = null
  await fallida.sugerirInterpretacionEconomica(req, crearResponseJson(), (e) => { recibido = e })
  assert.equal(recibido, error)
})

test('controller defaults económicos delega documento, proveedor y Prisma empresarial', async () => {
  let args
  const reglasEconomicasProveedor = { ICL: { version: 1 } }
  const controller = crearDocumentosComprasController({
    revisionService: {
      obtenerReglasEconomicasProveedor: async (value) => {
        args = value
        return reglasEconomicasProveedor
      },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID, proveedorId: '21' },
  }
  const res = crearResponseJson()
  await controller.obtenerReglasEconomicasProveedor(req, res, assert.fail)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    id: DOCUMENTO_ID,
    proveedorId: '21',
  })
  assert.deepEqual(res.body, { ok: true, reglasEconomicasProveedor })
})

test('controller verificar documentación delega Prisma, ID y confirmada', async () => {
  let args
  const verificacionDocumental = { confirmada: true }
  const controller = crearDocumentosComprasController({
    verificacionService: {
      confirmarVerificacion: async (value) => { args = value; return { verificacionDocumental } },
    },
  })
  const req = {
    prismaEmpresa: { tenant: 'A' },
    params: { id: DOCUMENTO_ID },
    body: { confirmada: true },
    auth: { usuarioId: 'u-1' },
  }
  const res = crearResponseJson()
  await controller.verificarDocumentacion(req, res, assert.fail)
  assert.deepEqual(args, {
    db: req.prismaEmpresa,
    id: DOCUMENTO_ID,
    confirmada: true,
    correcciones: null,
    usuarioId: 'u-1',
  })
  assert.deepEqual(res.body, { ok: true, verificacionDocumental })
})
