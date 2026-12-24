import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import autenticarRequest from '../src/middleware/autenticarRequest.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import resolverContextoEmpresa from '../src/middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../src/middleware/resolverPrismaEmpresa.js'
import comprobantesRouter from '../src/routes/comprobantes.routes.js'
import { consultarDetalleComprobante, interpretarId } from '../src/services/detalleComprobanteService.js'
import { abrirPdfComprobante, obtenerComprobante } from '../src/controllers/comprobantes.controller.js'

// Consulta individual (GET /api/comprobantes/:id). La primera parte corre siempre. La parte sobre PostgreSQL REAL requiere
// SES_LISTADO_PG_REAL=1 y DATABASE_URL con permiso CREATE DATABASE:
//   $env:SES_LISTADO_PG_REAL='1'; node --env-file=.env --test tests/detalleComprobante.test.mjs
// Crea y destruye SÓLO las bases descartables ses_listado_detalle_a y ses_listado_detalle_b.

test('GET /:id está detrás de la autenticación y después de las rutas estáticas', () => {
  const pila = comprobantesRouter.stack
  const rutas = pila.filter((capa) => capa.route).map((capa) => capa.route.path)
  assert.deepEqual(rutas.slice(-2), ['/:id', '/:id/pdf'])
  const detalle = pila.findIndex((capa) => capa.route?.path === '/:id')
  for (const middleware of [autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa]) {
    const indice = pila.findIndex((capa) => capa.handle === middleware)
    assert.ok(indice >= 0 && indice < detalle)
  }
})

test('sin sesión responde 401', async () => {
  const app = express()
  app.use('/api/comprobantes', comprobantesRouter)
  app.use(errorHandler)
  const servidor = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => servidor.once('listening', resolve))
  try {
    assert.equal((await fetch(`http://127.0.0.1:${servidor.address().port}/api/comprobantes/1`)).status, 401)
  } finally {
    servidor.close()
  }
})

test('ID inválido: 400 sin consultar la base', async () => {
  for (const id of ['abc', '0', '-1', '1.5', '2147483648', '']) {
    assert.throws(() => interpretarId(id), { status: 400 }, id)
  }
  const res = { codigo: 200, status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; return this } }
  await obtenerComprobante({ params: { id: 'x' }, prismaEmpresa: {}, contextoEmpresa: {} }, res, (error) => { throw error })
  assert.equal(res.codigo, 400)
})

// ── PostgreSQL real ──

const HABILITADO = process.env.SES_LISTADO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = ['ses_listado_detalle_a', 'ses_listado_detalle_b']
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const OPERADOR = '22222222-2222-4222-8222-222222222222'
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
let admin
let a
let b
const ids = {}
let almacen
const raizAnterior = process.env.SES_DOCUMENT_STORAGE_ROOT

// Directorio de usuarios simulado: sólo conoce al operador dentro de su empresa.
const global = { sesUsuario: { findFirst: async ({ where }) => (
  where.id === OPERADOR && where.empresaId === EMPRESA ? { apellido: 'Prueba', nombre: 'Ana', login: 'ana' } : null
) } }
const detalle = (id, db = a, empresaId = EMPRESA) => consultarDetalleComprobante(db, id, { empresaId, global })

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const nombre of BASES) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
    const push = spawnSync(process.execPath, [
      join(import.meta.dirname, '..', 'node_modules', 'prisma', 'build', 'index.js'),
      'db', 'push', '--skip-generate', '--schema', join(import.meta.dirname, '..', 'prisma', 'schema.prisma'),
    ], { env: { ...process.env, DATABASE_URL: urlDe(nombre) }, encoding: 'utf8' })
    assert.equal(push.status, 0, push.stderr)
  }
  a = clienteDe(BASES[0])
  b = clienteDe(BASES[1])
  const tipos = [[1, 'Factura Compra A', 'FacCmp_A', true], [10, 'Remito Compra', 'RtoCmp', false], [11, 'ND Interna Compra', 'NDInt_Cmp', false]]
  await a.compras_comprobantes_tipo.createMany({ data: tipos.map(([id, descripcion, descrip_abrev, cbte_fiscal]) => ({ id, descripcion, descrip_abrev, cbte_fiscal })) })
  await a.compras_proveedores.create({ data: { id: 1, razon_social: 'Proveedor Simulado SA', cuit: '30-12345678-9' } })
  await a.compras_tributos_destino_empresa.create({ data: { destino: 'ICL', tributo_ses_id: 8, tributos_roles_id: 1 } })
  await a.compras_tributos_identidad_empresa.create({ data: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: '902', tributo_ses_id: 5, tributos_roles_id: 2 } })
  let numero = 0
  const alta = async (clave, datos) => {
    numero += 1
    ids[clave] = (await a.compras_comprobantes.create({ data: {
      proveedor_id: 1, comprobante_tipo_id: 1, punto_venta: 2, numero_comprobante: numero, usuario_id: 1,
      fecha: new Date('2026-09-15T00:00:00.000Z'), total: '123456789012.345678', saldo: '0.5', ...datos,
    } })).id
  }
  await alta('articulos', {
    creado_por_usuario_id: OPERADOR, periodo_fiscal: '09/2026', fecha_vto: new Date('2026-10-15T00:00:00.000Z'),
    subtotal: '100.000001', neto_gravado: '90', iva_total: '18.9', observaciones: 'Entrega parcial',
    compras_comprobantes_detalle: { create: [{ articulo_codigo: 'A-1', articulo_descrip: 'Artículo', cantidad: '2.5', precio_costo: '40.000004', importe_linea: '100.00001', alicuota_iva: '21', importe_iva: '21.000002', importe_icl: '3' }] },
    compras_comprobantes_iva_detalle: { create: [{ iva_tipo_id: 1, alicuota: '21', base_imponible: '90', importe_iva: '18.9' }] },
    compras_comprobantes_tributos_detalle: { create: [
      { tributo_id: 8, importe: '3' },
      { tributo_id: 5, tributos_roles_id: 2, importe: '2' },
      { tributo_id: 77, tributos_roles_id: 1, importe: '1' },
    ] },
  })
  await alta('minimo', { creado_por_usuario_id: '33333333-3333-4333-8333-333333333333', estado_integracion: 'APLICADA' })
  await alta('interna', { comprobante_tipo_id: 11, observaciones: 'Diferencia de precio' })
  await alta('pendiente', { estado_integracion: 'PENDIENTE' })
  await alta('anulado', { estado: 'ANULADO' })
  await alta('remito', { comprobante_tipo_id: 10 })

  // Archivo documental descartable: nunca el de la instalación.
  almacen = await mkdtemp(join(tmpdir(), 'ses-pdf-'))
  process.env.SES_DOCUMENT_STORAGE_ROOT = almacen
  await mkdir(join(almacen, EMPRESA, 'documentos', '2026', '09'), { recursive: true })
  const vincular = async (clave, n, conArchivo = true) => {
    const id = `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`
    const storageKey = `documentos/2026/09/${id}.pdf`
    if (conArchivo) await writeFile(join(almacen, EMPRESA, storageKey), `%PDF-1.4 ${clave}`)
    await a.compras_documentos.create({ data: {
      id, clase: 'FACTURA', origen: 'PDF', estado: 'PROCESADO', comprobante_id: ids[clave], pdf_storage_key: storageKey,
      pdf_size_bytes: `%PDF-1.4 ${clave}`.length, pdf_sha256: 'a'.repeat(64), pdf_page_count: 1, creado_por_usuario_id: OPERADOR,
    } })
  }
  await vincular('articulos', 1)
  await vincular('pendiente', 2)
  await vincular('minimo', 3, false)
})

after(async () => {
  if (!HABILITADO) return
  if (raizAnterior === undefined) delete process.env.SES_DOCUMENT_STORAGE_ROOT
  else process.env.SES_DOCUMENT_STORAGE_ROOT = raizAnterior
  if (almacen) await rm(almacen, { recursive: true, force: true })
  await Promise.all([a?.$disconnect(), b?.$disconnect()])
  for (const nombre of BASES) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
})

const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_LISTADO_PG_REAL=1 y DATABASE_URL' }, fn)

pg('entrega lo persistido con su precisión, el operador verificado y los tributos descriptos por la empresa', async (t) => {
  const red = t.mock.method(globalThis, 'fetch', () => { throw new Error('sin red') })
  const c = await detalle(ids.articulos)
  assert.equal(red.mock.callCount(), 0)
  assert.equal(c.importes.total, '123456789012.345678')
  assert.deepEqual([c.importes.subtotal, c.importes.neto_gravado, c.importes.neto_exento, c.importes.saldo], ['100.000001', '90', null, '0.5'])
  assert.deepEqual([c.fecha, c.fecha_vto, c.periodo_fiscal, c.operador], ['2026-09-15', '2026-10-15', '09/2026', 'Prueba, Ana'])
  assert.deepEqual(c.proveedor, { razon_social: 'Proveedor Simulado SA', cuit: '30-12345678-9' })
  assert.deepEqual([c.items[0].codigo, c.items[0].cantidad, c.items[0].precio_costo, c.items[0].importe, c.items[0].icl], ['A-1', '2.5', '40.000004', '100.00001', '3'])
  assert.deepEqual(c.iva.map((f) => [f.alicuota, f.base, f.importe]), [['21', '90', '18.9']])
  assert.deepEqual(c.tributos.map((f) => [f.codigo, f.nombre, f.clase, f.base, f.importe]), [
    [8, 'ICL', null, null, '3'],
    [5, 'IIBB · jurisdicción 902', 'Percepción', null, '2'],
    [77, null, 'Impuesto', null, '1'],
  ])
})

pg('datos históricos ausentes quedan ausentes; un operador de otra empresa no se informa', async () => {
  const c = await detalle(ids.minimo)
  assert.deepEqual([c.fecha_vto, c.periodo_fiscal, c.operador, c.observaciones], [null, null, null, null])
  assert.deepEqual([c.importes.neto_gravado, c.importes.iva_total], [null, null])
  assert.deepEqual([c.items, c.iva, c.tributos], [[], [], []])
  assert.equal((await detalle(ids.articulos, a, '44444444-4444-4444-8444-444444444444')).operador, null)
  assert.equal((await detalle(ids.interna)).observaciones, 'Diferencia de precio')
})

pg('pendientes, anulados, remitos e inexistentes no están disponibles', async () => {
  for (const id of [ids.pendiente, ids.anulado, ids.remito, 999999]) assert.equal(await detalle(id), null, String(id))
})

pg('aislamiento: el ID sólo se busca en la base de la empresa autenticada', async () => {
  assert.equal(await detalle(ids.articulos, b), null)
  const res = { codigo: 200, status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; return this } }
  await obtenerComprobante({ params: { id: String(ids.articulos) }, prismaEmpresa: b, contextoEmpresa: { empresaId: EMPRESA } }, res, (error) => { throw error })
  assert.equal(res.codigo, 404)
})

pg('PDF: sólo el documento del comprobante definitivo de la empresa; sin archivo, los datos siguen consultables', async () => {
  let contexto = { db: a, empresaId: EMPRESA }
  const app = express()
  app.get('/:id/pdf', (req, res, next) => {
    req.prismaEmpresa = contexto.db
    req.contextoEmpresa = { empresaId: contexto.empresaId }
    return abrirPdfComprobante(req, res, next)
  })
  app.use(errorHandler)
  const servidor = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => servidor.once('listening', resolve))
  const pedir = (id) => fetch(`http://127.0.0.1:${servidor.address().port}/${id}/pdf?documentoId=aaaaaaaa-aaaa-4aaa-8aaa-000000000002`)
  try {
    const ok = await pedir(ids.articulos)
    assert.equal(ok.status, 200)
    assert.equal(ok.headers.get('content-type'), 'application/pdf')
    assert.match(ok.headers.get('content-disposition'), /^inline; filename=/)
    assert.equal(await ok.text(), '%PDF-1.4 articulos')
    for (const id of [ids.pendiente, ids.interna, ids.anulado, 999999]) assert.equal((await pedir(id)).status, 404, String(id))
    assert.equal((await pedir('x')).status, 400)
    assert.equal((await pedir(ids.minimo)).status >= 400, true)
    assert.equal((await detalle(ids.minimo)).tiene_documento, true)
    assert.equal((await detalle(ids.interna)).tiene_documento, false)
    // Otra empresa: ni su base conoce el ID, ni su espacio documental contiene el archivo.
    contexto = { db: b, empresaId: EMPRESA }
    assert.equal((await pedir(ids.articulos)).status, 404)
    contexto = { db: a, empresaId: '44444444-4444-4444-8444-444444444444' }
    assert.equal((await pedir(ids.articulos)).status >= 400, true)
  } finally {
    servidor.close()
  }
})
