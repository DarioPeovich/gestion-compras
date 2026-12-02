import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import { crearCatalogoParametros } from '../src/domain/parametros/catalogoParametros.js'
import { crearControladoresParametros, NIVELES_ADMIN_EMPRESA, NIVELES_ADMIN_SES } from '../src/controllers/parametros.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import requerirAdminEmpresa from '../src/middleware/requerirAdminEmpresa.js'
import requerirAdminSes from '../src/middleware/requerirAdminSes.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverEmpresaSeleccionada } from '../src/middleware/resolverEmpresaSeleccionada.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterAdminParametros } from '../src/routes/adminParametros.routes.js'
import { crearRouterParametros } from '../src/routes/parametros.routes.js'
import { AuthError } from '../src/services/authService.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Administración de parámetros sobre PostgreSQL REAL (Etapa 2). Se EXCLUYEN de la ejecución normal: requieren
//   SES_PARAMETROS_PG_REAL=1 y DATABASE_URL (servidor con permiso CREATE DATABASE), p. ej.:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/parametrosAdministracionPostgresReal.test.mjs
// Crean y destruyen SÓLO tres bases descartables con nombres fijos (ses_parametros_admin_a/_b/_c); nunca tocan compras_dev, compras_e2e ni otras bases.
// A y B reciben la migración de parámetros; C queda SIN la tabla. Enrutamiento y errorHandler reales; la base global y la autenticación son dobles. Parámetros FICTICIOS.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = Object.freeze({ a: 'ses_parametros_admin_a', b: 'ses_parametros_admin_b', c: 'ses_parametros_admin_c' })
const SQL_MIGRACION = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261202000000_parametros_empresa', 'migration.sql'), 'utf8')
const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const EMPRESA_C = '33333333-3333-4333-8333-333333333333'

const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })

const base = { nombre: 'Parámetro ficticio', descripcion: 'Sólo para pruebas.', seccion: 'Pruebas' }
const catalogo = crearCatalogoParametros([
  { ...base, clave: 'prueba.empresa_activo', tipo: 'booleano', nivelAcceso: 'EMPRESA', valorPredeterminado: true },
  { ...base, clave: 'prueba.empresa_cantidad', tipo: 'entero', minimo: 1, maximo: 10, nivelAcceso: 'EMPRESA', valorPredeterminado: 3 },
  { ...base, clave: 'prueba.supervisor_tasa', tipo: 'decimal', decimales: 2, minimo: 0, maximo: 100, nivelAcceso: 'SUPERVISOR', valorPredeterminado: 21 },
  { ...base, clave: 'prueba.supervisor_modo', tipo: 'seleccion', opciones: ['A', 'B'], nivelAcceso: 'SUPERVISOR', valorPredeterminado: 'A', seccion: 'Otra sección' },
  { ...base, clave: 'prueba.empresa_texto', tipo: 'texto', longitudMaxima: 40, nivelAcceso: 'EMPRESA', valorPredeterminado: 'Ñandú — "€"', seccion: 'Otra sección' },
])
const empresas = new Map([
  [EMPRESA_A, { id: EMPRESA_A, razonSocial: 'Empresa A', cuit: '30000000001', postgresDatabase: BASES.a, windevApiUrl: 'http://a.test', activa: true }],
  [EMPRESA_B, { id: EMPRESA_B, razonSocial: 'Empresa B', cuit: '30000000002', postgresDatabase: BASES.b, windevApiUrl: 'http://b.test', activa: true }],
  [EMPRESA_C, { id: EMPRESA_C, razonSocial: 'Empresa C', cuit: '30000000003', postgresDatabase: BASES.c, windevApiUrl: 'http://c.test', activa: true }],
])
const globalFalsa = { sesEmpresa: { findUnique: async ({ where }) => empresas.get(where.id) ?? null } }

let admin
let servidor
let url
const dbs = {}

const recrearBase = async (nombre) => {
  assert.match(nombre, /^ses_parametros_admin_[abc]$/)
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
}

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) await recrearBase(nombre)
  for (const clave of Object.keys(BASES)) dbs[clave] = clienteDe(BASES[clave])
  for (const clave of ['a', 'b']) await dbs[clave].$executeRawUnsafe(SQL_MIGRACION)

  const autenticar = (req, res, next) => {
    const cabecera = req.headers['x-test-auth']
    if (!cabecera) return next(new AuthError('No autenticado', 401))
    req.auth = JSON.parse(cabecera)
    next()
  }
  const porNombre = Object.fromEntries(Object.entries(BASES).map(([clave, nombre]) => [nombre, dbs[clave]]))
  const obtenerPrisma = (nombre) => porNombre[nombre]
  const crearServicio = (db) => crearServicioParametros({ db, catalogo, registrar: () => {} })
  const controlesEmpresa = crearControladoresParametros({ niveles: NIVELES_ADMIN_EMPRESA, crearServicio })
  const controlesSes = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES, crearServicio })
  const app = express()
  app.use(express.json())
  app.use('/api/parametros', crearRouterParametros({
    autenticar, contexto: crearResolverContextoEmpresa({ db: globalFalsa }), exigirAdmin: requerirAdminEmpresa,
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma }), listar: controlesEmpresa.listar, actualizar: controlesEmpresa.actualizar,
  }))
  app.use('/api/admin/empresas/:empresaId/parametros', crearRouterAdminParametros({
    autenticar, exigirAdmin: requerirAdminSes, empresa: crearResolverEmpresaSeleccionada({ db: globalFalsa, obtenerPrisma }),
    listar: controlesSes.listar, actualizar: controlesSes.actualizar,
  }))
  app.use(errorHandler)
  await new Promise((listo) => { servidor = app.listen(0, '127.0.0.1', listo) })
  url = `http://127.0.0.1:${servidor.address().port}`
})

after(async () => {
  if (!HABILITADO) return
  await new Promise((listo) => servidor.close(listo))
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
})

const quien = {
  adminA: { usuarioId: 'u1', login: 'admin_a', rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_A },
  adminB: { usuarioId: 'u2', login: 'admin_b', rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_B },
  adminC: { usuarioId: 'u5', login: 'admin_c', rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_C },
  usuarioA: { usuarioId: 'u3', login: 'usuario_a', rol: 'USUARIO', empresaId: EMPRESA_A },
  supervisor: { usuarioId: 'u4', login: 'Supervisor', rol: 'ADMIN_SES', empresaId: null },
}
const pedir = async (metodo, ruta, auth, cuerpo) => {
  const respuesta = await fetch(`${url}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(auth ? { 'x-test-auth': JSON.stringify(auth) } : {}) },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  })
  const texto = await respuesta.text()
  return { status: respuesta.status, cuerpo: texto && String(respuesta.headers.get('content-type')).includes('json') ? JSON.parse(texto) : null }
}
const RUTA_A = `/api/admin/empresas/${EMPRESA_A}/parametros`
const RUTA_B = `/api/admin/empresas/${EMPRESA_B}/parametros`
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)
const reinicializar = async () => {
  for (const clave of ['a', 'b']) {
    await dbs[clave].compras_parametros.deleteMany()
    await crearServicioParametros({ db: dbs[clave], catalogo, registrar: () => {} }).inicializar()
  }
}
const valores = async (clave) => Object.fromEntries((await dbs[clave].compras_parametros.findMany()).map((f) => [f.clave, f.valor]))
const versionDe = (lista, clave) => lista.find((p) => p.clave === clave).version

pg('ADMIN_EMPRESA edita los cinco tipos por la API y la base conserva el JSONB; el Supervisor ve todo', async () => {
  await reinicializar()
  const lista = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  assert.deepEqual(lista.map((p) => p.clave).sort(), ['prueba.empresa_activo', 'prueba.empresa_cantidad', 'prueba.empresa_texto'])
  for (const [clave, valor] of [['prueba.empresa_activo', false], ['prueba.empresa_cantidad', 7], ['prueba.empresa_texto', 'Ñu — ok']]) {
    const resultado = await pedir('PUT', `/api/parametros/${clave}`, quien.adminA, { valor, version: versionDe(lista, clave) })
    assert.equal(resultado.status, 200, JSON.stringify(resultado.cuerpo))
  }
  const supervisor = (await pedir('GET', RUTA_A, quien.supervisor)).cuerpo.parametros
  assert.equal(supervisor.length, 5)
  for (const [clave, valor] of [['prueba.supervisor_tasa', 10.55], ['prueba.supervisor_modo', 'B']]) {
    assert.equal((await pedir('PUT', `${RUTA_A}/${clave}`, quien.supervisor, { valor, version: versionDe(supervisor, clave) })).status, 200)
  }
  assert.deepEqual(await valores('a'), { 'prueba.empresa_activo': false, 'prueba.empresa_cantidad': 7, 'prueba.empresa_texto': 'Ñu — ok', 'prueba.supervisor_tasa': 10.55, 'prueba.supervisor_modo': 'B' })
  const tipos = await dbs.a.$queryRaw`SELECT clave, jsonb_typeof(valor) AS tipo FROM compras_parametros ORDER BY clave`
  assert.deepEqual(tipos.map((t) => t.tipo), ['boolean', 'number', 'string', 'string', 'number'])
})

pg('niveles de acceso con PostgreSQL real: ADMIN_EMPRESA no ve ni modifica los del Supervisor; USUARIO no entra', async () => {
  await reinicializar()
  const vista = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  assert.equal(vista.some((p) => p.clave.startsWith('prueba.supervisor')), false)
  const intento = await pedir('PUT', '/api/parametros/prueba.supervisor_tasa', quien.adminA, { valor: 1, version: new Date().toISOString() })
  assert.deepEqual([intento.status, intento.cuerpo.code], [404, 'PARAMETRO_DESCONOCIDO'])
  assert.equal((await valores('a'))['prueba.supervisor_tasa'], 21)
  assert.equal((await pedir('GET', '/api/parametros', quien.usuarioA)).status, 403)
  assert.equal((await pedir('GET', RUTA_A, quien.adminA)).status, 403)
  assert.equal((await pedir('GET', RUTA_A)).status, 401)
})

pg('concurrencia por HTTP: dos guardados simultáneos con la misma versión → uno 200 y otro 409; la versión devuelta permite seguir editando', async () => {
  await reinicializar()
  const lista = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  const version = versionDe(lista, 'prueba.empresa_cantidad')
  const [uno, dos] = await Promise.all([
    pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 4, version }),
    pedir('PUT', `${RUTA_A}/prueba.empresa_cantidad`, quien.supervisor, { valor: 8, version }),
  ])
  assert.deepEqual([uno.status, dos.status].sort(), [200, 409])
  const perdedor = [uno, dos].find((r) => r.status === 409)
  assert.equal(perdedor.cuerpo.code, 'PARAMETRO_MODIFICADO')
  const ganador = [uno, dos].find((r) => r.status === 200).cuerpo.parametro
  assert.equal((await valores('a'))['prueba.empresa_cantidad'], ganador.valor)
  const siguiente = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 9, version: ganador.version })
  assert.equal(siguiente.status, 200)
})

pg('una fila con el valor por defecto de la base (now()) es editable por la API sin falso conflicto', async () => {
  await dbs.a.compras_parametros.deleteMany()
  await dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.empresa_cantidad', '4'::jsonb)`
  const lista = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  const fila = lista.find((p) => p.clave === 'prueba.empresa_cantidad')
  assert.equal(fila.estado, 'VALIDO')
  assert.equal((await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 6, version: fila.version })).status, 200)
})

pg('aislamiento entre empresas por HTTP con bases reales', async () => {
  await reinicializar()
  const lista = (await pedir('GET', RUTA_A, quien.supervisor)).cuerpo.parametros
  await pedir('PUT', `${RUTA_A}/prueba.empresa_cantidad`, quien.supervisor, { valor: 9, version: versionDe(lista, 'prueba.empresa_cantidad') })
  assert.equal((await valores('a'))['prueba.empresa_cantidad'], 9)
  assert.equal((await valores('b'))['prueba.empresa_cantidad'], 3)
  const deB = (await pedir('GET', `/api/parametros?empresaId=${EMPRESA_A}`, quien.adminB)).cuerpo.parametros
  assert.equal(deB.find((p) => p.clave === 'prueba.empresa_cantidad').valor, 3, 'ADMIN_EMPRESA de B no alcanza a A')
  await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminB, { valor: 5, version: versionDe(deB, 'prueba.empresa_cantidad'), empresaId: EMPRESA_A })
  assert.deepEqual([(await valores('a'))['prueba.empresa_cantidad'], (await valores('b'))['prueba.empresa_cantidad']], [9, 5])
  assert.equal((await pedir('GET', RUTA_B, quien.adminB)).status, 403)
})

pg('no se crean ni eliminan parámetros por la API y los registros obsoletos permanecen', async () => {
  await reinicializar()
  await dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.vieja', '{"x": 1}'::jsonb)`
  const antes = await dbs.a.compras_parametros.count()
  for (const [metodo, ruta, auth] of [['POST', '/api/parametros', quien.adminA], ['DELETE', '/api/parametros/prueba.empresa_cantidad', quien.adminA], ['POST', RUTA_A, quien.supervisor], ['DELETE', `${RUTA_A}/prueba.empresa_cantidad`, quien.supervisor]]) {
    assert.equal((await pedir(metodo, ruta, auth, { clave: 'prueba.nuevo', valor: 1 })).status, 404)
  }
  assert.equal((await pedir('PUT', `${RUTA_A}/prueba.vieja`, quien.supervisor, { valor: 1, version: new Date().toISOString() })).status, 404, 'una clave obsoleta no se edita')
  assert.equal((await pedir('PUT', `${RUTA_A}/prueba.nuevo`, quien.supervisor, { valor: 1, version: new Date().toISOString() })).status, 404)
  assert.equal(await dbs.a.compras_parametros.count(), antes)
  assert.deepEqual((await valores('a'))['prueba.vieja'], { x: 1 })
  assert.equal((await pedir('GET', RUTA_A, quien.supervisor)).cuerpo.parametros.some((p) => p.clave === 'prueba.vieja'), false, 'el obsoleto no se muestra')
})

pg('valores almacenados inválidos se informan como INVALIDO y se corrigen por la API con la versión leída', async () => {
  await reinicializar()
  await dbs.a.$executeRaw`UPDATE compras_parametros SET valor = '"ZZ"'::jsonb WHERE clave = 'prueba.supervisor_modo'`
  const lista = (await pedir('GET', RUTA_A, quien.supervisor)).cuerpo.parametros
  const modo = lista.find((p) => p.clave === 'prueba.supervisor_modo')
  assert.equal(modo.estado, 'INVALIDO')
  assert.equal((await valores('a'))['prueba.supervisor_modo'], 'ZZ', 'listar no corrige')
  assert.equal((await pedir('PUT', `${RUTA_A}/prueba.supervisor_modo`, quien.supervisor, { valor: 'B', version: modo.version })).status, 200)
  assert.equal((await valores('a'))['prueba.supervisor_modo'], 'B')
})

pg('base de la empresa sin la tabla: la API informa PARAMETROS_ALMACEN_NO_DISPONIBLE sin afectar a las demás', async () => {
  const sinTabla = await pedir('GET', '/api/parametros', quien.adminC)
  assert.deepEqual([sinTabla.status, sinTabla.cuerpo.code], [500, 'PARAMETROS_ALMACEN_NO_DISPONIBLE'])
  assert.equal((await pedir('GET', `/api/admin/empresas/${EMPRESA_C}/parametros`, quien.supervisor)).cuerpo.code, 'PARAMETROS_ALMACEN_NO_DISPONIBLE')
  assert.equal((await pedir('GET', '/api/parametros', quien.adminA)).status, 200)
})
