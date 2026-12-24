import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import { abrirPdfRemito, listarRemitos, obtenerRemito } from '../src/controllers/consultaRemitos.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import remitosRouter from '../src/routes/remitos.routes.js'
import { consultarDetalleRemito, consultarListadoRemitos } from '../src/services/consultaRemitosService.js'

// Consulta de Remitos. La primera parte corre siempre. La parte sobre PostgreSQL REAL requiere SES_LISTADO_PG_REAL=1 y DATABASE_URL con
// permiso CREATE DATABASE. Crea y destruye SÓLO las bases descartables ses_listado_remitos_a y ses_listado_remitos_b.

const servir = async (app) => {
  const servidor = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => servidor.once('listening', resolve))
  return { servidor, url: `http://127.0.0.1:${servidor.address().port}` }
}

test('las consultas de Remitos exigen sesión y no dependen del OCR', async () => {
  const app = express()
  app.use('/api/remitos', remitosRouter)
  app.use(errorHandler)
  const { servidor, url } = await servir(app)
  try {
    for (const ruta of ['', '/1', '/1/pdf']) assert.equal((await fetch(`${url}/api/remitos${ruta}`)).status, 401, ruta)
  } finally {
    servidor.close()
  }
  assert.equal(remitosRouter.stack.some((capa) => /ocr/i.test(capa.handle?.name ?? '')), false)
})

test('criterios inválidos se rechazan sin consultar la base', async () => {
  for (const query of [{ orden: 'total' }, { orden: 'tipo' }, { numero: 'x' }, { por_pagina: '7' }, { desde: '2026-13-01' }]) {
    await assert.rejects(consultarListadoRemitos({}, query), { status: 400 }, JSON.stringify(query))
  }
  await assert.rejects(consultarDetalleRemito({}, 'abc'), { status: 400, message: 'El remito solicitado no es válido.' })
})

// ── PostgreSQL real ──

const HABILITADO = process.env.SES_LISTADO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = ['ses_listado_remitos_a', 'ses_listado_remitos_b']
const EMPRESA = '11111111-1111-4111-8111-111111111111'
const OPERADOR = '22222222-2222-4222-8222-222222222222'
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const global = { sesUsuario: { findFirst: async ({ where }) => (
  where.id === OPERADOR && where.empresaId === EMPRESA ? { apellido: 'Prueba', nombre: 'Ana', login: 'ana' } : null
) } }
const raizAnterior = process.env.SES_DOCUMENT_STORAGE_ROOT
const ids = {}
let admin
let a
let b
let almacen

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
  await a.compras_proveedores.create({ data: { id: 1, razon_social: 'Proveedor Simulado SA', cuit: '30-12345678-9' } })
  await a.compras_proveedores.create({ data: { id: 2, razon_social: 'Otro SRL' } })
  const alta = async (clave, datos) => {
    ids[clave] = (await a.compras_remitos.create({ data: {
      proveedor_id: 1, punto_venta: 1, numero_remito: Object.keys(ids).length + 100, deposito_id: 3, usuario_id: 1,
      fecha: new Date('2026-09-15T00:00:00.000Z'), stock_actualizado: true, ...datos,
    } })).id
  }
  await alta('completo', {
    creado_por_usuario_id: OPERADOR, observaciones: 'Entrega parcial',
    compras_remitos_detalle: { create: [{ hfsql_articulos_id: 9, articulo_codigo: 'A-1', articulo_descrip: 'Artículo', cantidad: '2.5' }] },
  })
  await alta('historico', { proveedor_id: 2, punto_venta: 3, fecha: new Date('2026-08-01T00:00:00.000Z') })
  await alta('sinStock', { stock_actualizado: false })
  await alta('anulado', { estado: 'ANULADO' })

  // Archivo documental descartable: nunca el de la instalación.
  almacen = await mkdtemp(join(tmpdir(), 'ses-pdf-rem-'))
  process.env.SES_DOCUMENT_STORAGE_ROOT = almacen
  await mkdir(join(almacen, EMPRESA, 'documentos', '2026', '09'), { recursive: true })
  for (const [clave, n] of [['completo', 1], ['sinStock', 2]]) {
    const id = `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`
    const storageKey = `documentos/2026/09/${id}.pdf`
    await writeFile(join(almacen, EMPRESA, storageKey), `%PDF-1.4 ${clave}`)
    await a.compras_documentos.create({ data: {
      id, clase: 'REMITO', origen: 'PDF', estado: 'PROCESADO', remito_id: ids[clave], pdf_storage_key: storageKey,
      pdf_size_bytes: `%PDF-1.4 ${clave}`.length, pdf_sha256: 'a'.repeat(64), pdf_page_count: 1, creado_por_usuario_id: OPERADOR,
    } })
  }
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
const listar = async (query) => (await consultarListadoRemitos(a, query)).data.map((fila) => fila.id)

pg('lista sólo remitos confirmados con stock actualizado, con filtros, orden y paginación', async () => {
  const todos = await consultarListadoRemitos(a, {})
  assert.deepEqual(todos.paginacion, { pagina: 1, por_pagina: 10, total: 2, total_paginas: 1 })
  assert.deepEqual(todos.data.find((f) => f.id === ids.completo), {
    id: ids.completo, fecha: '2026-09-15', punto_venta: 1, numero_remito: 100, proveedor: 'Proveedor Simulado SA',
  })
  assert.deepEqual(await listar({ desde: '2026-09-01' }), [ids.completo])
  assert.deepEqual(await listar({ numero: '3-101' }), [ids.historico])
  assert.deepEqual(await listar({ numero: '100' }), [ids.completo])
  assert.deepEqual(await listar({ numero: '102' }), [])
  assert.deepEqual(await listar({ proveedor: '30123456789' }), [ids.completo])
  assert.deepEqual(await listar({ proveedor: 'otro' }), [ids.historico])
  assert.deepEqual(await listar({ orden: 'emision', direccion: 'asc' }), [ids.historico, ids.completo])
  assert.deepEqual(await listar({ orden: 'proveedor', direccion: 'asc' }), [ids.historico, ids.completo])
  assert.deepEqual(await listar({ pagina: '9' }), await listar({}))
})

pg('entrega lo registrado sin consultar Gestión Ventas; los datos ausentes quedan ausentes', async (t) => {
  const red = t.mock.method(globalThis, 'fetch', () => { throw new Error('sin red') })
  const completo = await consultarDetalleRemito(a, ids.completo, { empresaId: EMPRESA, global })
  assert.equal(red.mock.callCount(), 0)
  assert.deepEqual([completo.fecha, completo.operador, completo.deposito_id, completo.observaciones, completo.tiene_documento],
    ['2026-09-15', 'Prueba, Ana', 3, 'Entrega parcial', true])
  assert.deepEqual(completo.items.map((i) => [i.codigo, i.descripcion, i.cantidad]), [['A-1', 'Artículo', '2.5']])
  const historico = await consultarDetalleRemito(a, ids.historico, { empresaId: EMPRESA, global })
  assert.deepEqual([historico.operador, historico.observaciones, historico.tiene_documento, historico.proveedor.cuit], [null, null, false, null])
})

pg('sin stock, anulados, inexistentes y remitos de otra empresa no están disponibles', async () => {
  for (const id of [ids.sinStock, ids.anulado, 999999]) assert.equal(await consultarDetalleRemito(a, id, { global }), null, String(id))
  assert.equal(await consultarDetalleRemito(b, ids.completo, { global }), null)
  assert.equal((await consultarListadoRemitos(b, {})).paginacion.total, 0)
})

pg('respuestas HTTP y PDF: sólo el documento del remito consultable de la empresa', async () => {
  let db = a
  const app = express()
  const conEmpresa = (manejador) => (req, res, next) => {
    req.prismaEmpresa = db
    req.contextoEmpresa = { empresaId: EMPRESA }
    return manejador(req, res, next)
  }
  app.get('/', conEmpresa(listarRemitos))
  app.get('/:id', conEmpresa(obtenerRemito))
  app.get('/:id/pdf', conEmpresa(abrirPdfRemito))
  app.use(errorHandler)
  const { servidor, url } = await servir(app)
  const estado = async (ruta) => (await fetch(`${url}${ruta}`)).status
  try {
    assert.equal(await estado('/?orden=total'), 400)
    assert.equal(await estado(`/${ids.historico}`), 200)
    const pdf = await fetch(`${url}/${ids.completo}/pdf?documentoId=aaaaaaaa-aaaa-4aaa-8aaa-000000000002`)
    assert.equal(pdf.status, 200)
    assert.equal(pdf.headers.get('content-type'), 'application/pdf')
    assert.equal(await pdf.text(), '%PDF-1.4 completo')
    for (const id of [ids.historico, ids.sinStock]) assert.equal(await estado(`/${id}/pdf`), 404, String(id))
    db = b
    for (const ruta of [`/${ids.completo}`, `/${ids.completo}/pdf`]) assert.equal(await estado(ruta), 404, ruta)
  } finally {
    servidor.close()
  }
})
