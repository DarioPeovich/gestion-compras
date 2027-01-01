import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { Prisma, PrismaClient } from '@prisma/client'
import express from 'express'

import { listarComprobantes } from '../src/controllers/comprobantes.controller.js'
import autenticarRequest from '../src/middleware/autenticarRequest.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import resolverContextoEmpresa from '../src/middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa, { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import comprobantesRouter from '../src/routes/comprobantes.routes.js'
import { consultarListadoComprobantes, interpretarNumero } from '../src/services/listadoComprobantesService.js'

// Listado operativo de comprobantes (GET /api/comprobantes). La primera parte usa una base simulada y corre siempre. La parte sobre PostgreSQL
// REAL requiere SES_LISTADO_PG_REAL=1 y DATABASE_URL con permiso CREATE DATABASE:
//   $env:SES_LISTADO_PG_REAL='1'; node --env-file=.env --test tests/listadoComprobantes.test.mjs
// Crea y destruye SÓLO las bases descartables ses_listado_test_a y ses_listado_test_b.

const responder = () => ({
  codigo: 200,
  cuerpo: null,
  status(codigo) { this.codigo = codigo; return this },
  json(cuerpo) { this.cuerpo = cuerpo; return this },
})
const consultar = async (db, query = {}) => {
  const res = responder()
  await listarComprobantes({ prismaEmpresa: db, query }, res, (error) => { throw error })
  return res
}

// Sólo admite las lecturas previstas: cualquier otra tabla (p. ej. parámetros de OCR) o una escritura hace fallar la prueba.
const dbSoloLectura = (usos = []) => {
  const modelo = (nombre, metodos) => new Proxy(metodos, {
    get: (objeto, metodo) => {
      assert.ok(metodo in objeto, `operación no prevista: ${nombre}.${String(metodo)}`)
      return async (args) => { usos.push([`${nombre}.${metodo}`, args]); return objeto[metodo] }
    },
  })
  const modelos = {
    compras_comprobantes: modelo('compras_comprobantes', { findMany: [] }),
    // Las dos consultas unificadas (recuento y página) sólo leen.
    $queryRaw: async (partes, ...valores) => {
      const sql = Prisma.sql(partes, ...valores).sql
      usos.push(['$queryRaw', sql])
      return /^SELECT COUNT/.test(sql) ? [{ total: 0 }] : []
    },
  }
  return new Proxy(modelos, {
    get: (objeto, nombre) => {
      assert.ok(nombre in objeto, `tabla no prevista: ${String(nombre)}`)
      return objeto[nombre]
    },
  })
}

test('la ruta GET / está detrás de la autenticación y del contexto empresarial', () => {
  const pila = comprobantesRouter.stack
  const ruta = pila.findIndex((capa) => capa.route?.path === '/' && capa.route.methods.get)
  for (const middleware of [autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa]) {
    const indice = pila.findIndex((capa) => capa.handle === middleware)
    assert.ok(indice >= 0 && indice < ruta)
  }
})

test('sin sesión responde 401', async () => {
  const app = express()
  app.use('/api/comprobantes', comprobantesRouter)
  app.use(errorHandler)
  const servidor = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => servidor.once('listening', resolve))
  try {
    const respuesta = await fetch(`http://127.0.0.1:${servidor.address().port}/api/comprobantes`)
    assert.equal(respuesta.status, 401)
  } finally {
    servidor.close()
  }
})

test('sólo lee comprobantes: definitivos en el listado, pendientes sin filtros, sin OCR ni Gestión Ventas', async (t) => {
  const red = t.mock.method(globalThis, 'fetch', () => { throw new Error('sin red') })
  const usos = []
  const res = await consultar(dbSoloLectura(usos), { numero: '3-12', desde: '2026-01-01' })
  assert.equal(res.codigo, 200)
  assert.equal(red.mock.callCount(), 0)
  const [recuento, filas, pendientes] = usos
  assert.match(recuento[1], /c\.estado = 'CONFIRMADO'[\s\S]*c\.estado_integracion IN \('APLICADA', 'NO_REQUIERE'\)/)
  assert.match(recuento[1], /UNION ALL[\s\S]*g\.estado IN \('EJECUTADA', 'ANULADA'\)/)
  assert.match(filas[1], /ORDER BY fecha DESC, registrado DESC, origen ASC, id DESC/)
  assert.doesNotMatch(recuento[1] + filas[1], /\b(INSERT|UPDATE|DELETE)\b/)
  assert.deepEqual(pendientes[1].where, { estado_integracion: 'PENDIENTE' })
})

test('criterios inválidos: 400 sin consultar la base', async () => {
  const invalidos = [
    { desde: '2026-02-30' }, { hasta: 'ayer' }, { desde: '2026-02-01', hasta: '2026-01-01' }, { numero: 'abc' }, { numero: '-' },
    { numero: '40000-1' }, { tipo_id: 'x' }, { orden: 'saldo' }, { direccion: 'x' }, { pagina: '0' }, { por_pagina: '1000' },
  ]
  for (const query of invalidos) {
    const usos = []
    const res = await consultar(dbSoloLectura(usos), query)
    assert.equal(res.codigo, 400, JSON.stringify(query))
    assert.equal(res.cuerpo.ok, false)
    assert.equal(usos.length, 0)
  }
})

test('número: con o sin punto de venta y ceros de relleno', () => {
  assert.deepEqual(interpretarNumero('00003-00000123'), { punto_venta: 3, numero_comprobante: 123 })
  for (const forma of ['0003-00000123', '3-123']) assert.deepEqual(interpretarNumero(forma), { punto_venta: 3, numero_comprobante: 123 })
  assert.deepEqual(interpretarNumero('123'), { numero_comprobante: 123 })
  assert.deepEqual(interpretarNumero('3-'), { punto_venta: 3 })
  assert.deepEqual(interpretarNumero(' '), {})
})

// ── PostgreSQL real ──

const HABILITADO = process.env.SES_LISTADO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = ['ses_listado_test_a', 'ses_listado_test_b']
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
let admin
let a
let b

const sembrar = async (db, sufijo) => {
  const tipos = [[1, 'Factura Compra A', 'FacCmp_A'], [4, 'NC Compra A', 'NCCmp_A'], [7, 'ND Compra A', 'NDCmp_A'], [10, 'Remito Compra', 'RtoCmp'], [11, 'ND Interna Compra', 'NDInt_Cmp']]
  await db.compras_comprobantes_tipo.createMany({ data: tipos.map(([id, descripcion, abreviatura]) => ({ id, descripcion, descrip_abrev: abreviatura })) })
  await db.compras_proveedores.createMany({ data: [
    { id: 1, razon_social: `Zeta ${sufijo} SA`, cuit: '30-12345678-9' },
    { id: 2, razon_social: `Alfa ${sufijo} SRL`, cuit: '20987654321' },
  ] })
}
const alta = (db, datos) => db.compras_comprobantes.create({ data: {
  proveedor_id: 1, comprobante_tipo_id: 1, punto_venta: 1, usuario_id: 1, ...datos,
  fecha: new Date(`${datos.fecha}T00:00:00.000Z`),
  created_at: new Date(datos.created_at ?? '2026-09-01T12:00:00Z'),
} })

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
  await sembrar(a, 'A')
  await sembrar(b, 'B')
  await alta(a, { fecha: '2026-09-01', numero_comprobante: 10, total: 500, created_at: '2026-09-05T10:00:00Z' })
  await alta(a, { fecha: '2026-09-15', numero_comprobante: 2, total: 90.5, proveedor_id: 2, estado_integracion: 'APLICADA', created_at: '2026-09-20T10:00:00Z' })
  await alta(a, { fecha: '2026-09-30', numero_comprobante: 7, total: 1000, punto_venta: 3, comprobante_tipo_id: 4, created_at: '2026-09-10T10:00:00Z' })
  await alta(a, { fecha: '2026-08-31', numero_comprobante: 1, total: 10, comprobante_tipo_id: 11, proveedor_id: 2, created_at: '2026-10-01T10:00:00Z' })
  await alta(a, { fecha: '2026-09-10', numero_comprobante: 99, total: 77, estado_integracion: 'PENDIENTE' })
  await alta(a, { fecha: '2026-09-11', numero_comprobante: 98, total: 1, estado: 'ANULADO' })
  await alta(a, { fecha: '2026-09-12', numero_comprobante: 97, total: 1, comprobante_tipo_id: 10 })
  await alta(b, { fecha: '2026-09-02', numero_comprobante: 555, total: 3 })
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all([a?.$disconnect(), b?.$disconnect()])
  for (const nombre of BASES) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
})

const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_LISTADO_PG_REAL=1 y DATABASE_URL' }, fn)
const numeros = async (query) => (await consultarListadoComprobantes(a, query)).data.map((c) => c.numero_comprobante)

pg('definitivos, orden inicial por fecha, «Últimos ingresados» y aviso de pendientes independiente de los filtros', async () => {
  const r = await consultarListadoComprobantes(a, {})
  assert.deepEqual(r.data.map((c) => c.numero_comprobante), [7, 2, 10, 1])
  assert.equal(r.paginacion.total, 4)
  assert.deepEqual(r.pendientes.map((c) => c.numero_comprobante), [99])
  assert.equal(r.data[2].fecha, '2026-09-01')
  assert.equal(r.data[2].total, '500')
  assert.deepEqual(r.data.map((c) => c.tipo_codigo), ['NCCmp_A', 'FacCmp_A', 'FacCmp_A', 'NDInt_Cmp'])
  assert.deepEqual(await numeros({ orden: 'registracion' }), [1, 2, 7, 10])
  const filtrado = await consultarListadoComprobantes(a, { numero: '12345', desde: '2030-01-01' })
  assert.equal(filtrado.paginacion.total, 0)
  assert.deepEqual(filtrado.pendientes.map((c) => [c.tipo, c.proveedor, c.total]), [['Factura Compra A', 'Zeta A SA', '77']])
})

pg('filtros: fechas inclusivas, proveedor por razón social o CUIT, tipo, número y combinados', async () => {
  const filtrados = (query) => numeros({ orden: 'registracion', ...query })
  assert.deepEqual(await filtrados({ desde: '2026-09-01', hasta: '2026-09-30' }), [2, 7, 10])
  assert.deepEqual(await filtrados({ desde: '2026-09-30', hasta: '2026-09-30' }), [7])
  assert.deepEqual(await filtrados({ proveedor: 'alfa' }), [1, 2])
  assert.deepEqual(await filtrados({ proveedor: '30123456789' }), [7, 10])
  assert.deepEqual(await filtrados({ proveedor: '20-98765432' }), [1, 2])
  assert.deepEqual(await filtrados({ tipo_id: '4' }), [7])
  assert.deepEqual(await filtrados({ tipo_id: '10' }), [], 'los remitos no integran este listado')
  assert.deepEqual(await filtrados({ numero: '00003-00000007' }), [7])
  assert.deepEqual(await filtrados({ numero: '0003-00000007' }), [7])
  assert.deepEqual(await filtrados({ numero: '3-7' }), [7])
  assert.deepEqual(await filtrados({ numero: '2' }), [2])
  assert.deepEqual(await filtrados({ proveedor: 'zeta', tipo_id: '1', desde: '2026-09-01', numero: '1-10' }), [10])
  assert.deepEqual(await filtrados({ proveedor: 'zeta', tipo_id: '11' }), [])
})

pg('ordenamiento por cada columna sobre todos los resultados', async () => {
  const casos = [
    ['emision', 'desc', [7, 2, 10, 1]],
    ['tipo', 'asc', [2, 10, 7, 1]],
    ['numero', 'desc', [7, 10, 2, 1]],
    ['proveedor', 'asc', [1, 2, 7, 10]],
    ['total', 'desc', [7, 10, 2, 1]],
    ['total', 'asc', [1, 2, 10, 7]],
  ]
  for (const [orden, direccion, esperado] of casos) assert.deepEqual(await numeros({ orden, direccion }), esperado, `${orden} ${direccion}`)
})

pg('paginación: tamaños admitidos, orden antes de paginar y página fuera de rango', async () => {
  for (let n = 100; n < 123; n += 1) await alta(b, { fecha: '2026-09-03', numero_comprobante: n, total: n })
  const segunda = await consultarListadoComprobantes(b, { orden: 'total', direccion: 'asc', pagina: '2' })
  assert.deepEqual(segunda.paginacion, { pagina: 2, por_pagina: 10, total: 24, total_paginas: 3 })
  assert.equal(segunda.data[0].numero_comprobante, 109)
  const ultima = await consultarListadoComprobantes(b, { pagina: '99' })
  assert.equal(ultima.paginacion.pagina, 3)
  assert.equal(ultima.data.length, 4)
  assert.equal((await consultarListadoComprobantes(b, { por_pagina: '25' })).data.length, 24)
})

pg('aislamiento: la base la decide el contexto autenticado, no la petición', async () => {
  const resolver = crearResolverPrismaEmpresa({ obtenerPrisma: (nombre) => ({ [BASES[0]]: a, [BASES[1]]: b })[nombre] })
  const req = {
    auth: {}, contextoEmpresa: { postgresDatabase: BASES[0] },
    query: { postgresDatabase: BASES[1], empresaId: 'otra', numero: '555' },
  }
  await new Promise((resolve) => resolver(req, {}, resolve))
  const res = responder()
  await listarComprobantes(req, res, (error) => { throw error })
  assert.equal(res.cuerpo.paginacion.total, 0)
  assert.deepEqual(res.cuerpo.pendientes.map((c) => c.proveedor), ['Zeta A SA'])
})
