import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import { PrismaClient as PrismaGlobal } from '../generated/prisma-global/index.js'
import { crearControladoresTesorerias } from '../src/controllers/tesorerias.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import requerirAdminEmpresa from '../src/middleware/requerirAdminEmpresa.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterTesorerias } from '../src/routes/tesorerias.routes.js'
import { crearServicioTesoreria } from '../src/services/tesoreriaAdministracionService.js'

// Modelo base de Tesorería (documento 14, sección 18) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_TESORERIA_PG_REAL=1, DATABASE_URL con
// permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_TESORERIA_PG_REAL='1'; node --env-file=.env --test tests/tesoreria.test.mjs
// Crea y destruye SÓLO las bases descartables ses_tesoreria_*.

const HABILITADO = process.env.SES_TESORERIA_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227002000_tesoreria_base'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_tesoreria_a', b: 'ses_tesoreria_b', previa: 'ses_tesoreria_previa', global: 'ses_tesoreria_global' }
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_TESORERIA_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

let admin
let global
let cadenaPrevia
let cadenaBase
let servidor
let url
const dbs = {}
const empresas = {}
const usuarios = {}

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const migrar = (base, schema = join(PRISMA, 'schema.prisma')) => prisma(['migrate', 'deploy', '--schema', schema], { DATABASE_URL: urlDe(base) })
const script = (base, ...extra) => {
  const r = spawnSync(process.execPath, ['scripts/inicializarParametros.mjs', '--database', base, ...extra], { cwd: RAIZ, encoding: 'utf8', env: { ...process.env } })
  assert.ok(r.stdout, r.stderr)
  return { codigo: r.status, resultado: JSON.parse(r.stdout)[0] }
}
const ejecutar = (base) => script(base, '--execute', '--confirm-database', base)
const foto = async (db) => ({
  tesorerias: await db.compras_tesorerias.findMany({ orderBy: { id: 'asc' } }),
  cuentas: await db.compras_cuentas_financieras.findMany({ orderBy: { id: 'asc' } }),
  operadores: await db.compras_tesorerias_operadores.findMany(),
  parametros: await db.compras_parametros.findMany({ orderBy: { clave: 'asc' } }),
})
const pedir = async (quien, metodo, ruta, cuerpo) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })
  return { status: r.status, ...(await r.json()) }
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-tesoreria-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const m of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION) rmSync(join(cadenaPrevia, 'migrations', m.name), { recursive: true })
  }
  cadenaBase = mkdtempSync(join(tmpdir(), 'ses-tesoreria-base-'))
  cpSync(PRISMA, cadenaBase, { recursive: true })
  for (const m of readdirSync(join(cadenaBase, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name > MIGRACION) rmSync(join(cadenaBase, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.a), new RegExp(MIGRACION))
  migrar(BASES.b)
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  for (const clave of ['a', 'b', 'previa']) dbs[clave] = clienteDe(BASES[clave])
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })

  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = (await global.sesEmpresa.create({ data: { razonSocial: `Empresa ${clave}`, cuit, postgresDatabase: BASES[clave], windevApiUrl: 'http://windev.invalid' } })).id
  }
  for (const [login, empresa, rol, activo] of [['admin-a', 'a', 'ADMIN_EMPRESA', true], ['ana', 'a', 'USUARIO', true], ['baja', 'a', 'USUARIO', false], ['admin-b', 'b', 'ADMIN_EMPRESA', true], ['ses', null, 'ADMIN_SES', true]]) {
    const u = await global.sesUsuario.create({ data: { login, rol, activo, empresaId: empresa ? empresas[empresa] : null } })
    usuarios[login] = u
  }

  const app = express()
  app.use(express.json())
  app.use('/api/tesorerias', crearRouterTesorerias({
    autenticar: (req, res, next) => {
      const u = usuarios[req.headers['x-usuario']]
      req.auth = { usuarioId: u.id, empresaId: u.empresaId, rol: u.rol }
      next()
    },
    contexto: crearResolverContextoEmpresa({ db: global, env: {} }),
    exigirAdmin: requerirAdminEmpresa,
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma: (base) => (base === BASES.a ? dbs.a : dbs.b) }),
    controladores: crearControladoresTesorerias({ servicio: crearServicioTesoreria({ usuarios: global }) }),
  }))
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/tesorerias`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([...Object.values(dbs), global].map((db) => db?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
  rmSync(cadenaBase, { recursive: true, force: true })
})

pg('base nueva: verificar no escribe; ejecutar crea una Tesorería General y una Caja General; repetir conserva', async () => {
  const antes = await foto(dbs.a)
  const verificacion = script(BASES.a)
  assert.equal(verificacion.codigo, 1)
  assert.deepEqual(verificacion.resultado.tesoreria, { faltantes: ['TESORERIA_GENERAL', 'CAJA_GENERAL'] })
  assert.deepEqual(await foto(dbs.a), antes)

  const primera = ejecutar(BASES.a)
  assert.equal(primera.codigo, 0, JSON.stringify(primera.resultado))
  assert.deepEqual(primera.resultado.tesoreria, { faltantes: [], creados: ['TESORERIA_GENERAL', 'CAJA_GENERAL'] })
  const creada = await foto(dbs.a)
  assert.equal(creada.tesorerias.length, 1)
  assert.equal(creada.cuentas.length, 1)
  assert.deepEqual([creada.tesorerias[0].nombre, creada.tesorerias[0].responsable_usuario_id, creada.tesorerias[0].sucursal_id], ['Tesorería General', null, null])
  const [caja] = creada.cuentas
  assert.deepEqual([caja.nombre, caja.tipo, caja.moneda, caja.tesoreria_id], ['Caja General', 'CAJA', 'ARS', creada.tesorerias[0].id])
  assert.deepEqual(creada.operadores, [])
  assert.ok(creada.parametros.every((p) => !/tesoreria/i.test(p.clave)))

  await dbs.a.compras_tesorerias.update({ where: { id: creada.tesorerias[0].id }, data: { nombre: 'Central', sucursal_id: 3, responsable_usuario_id: usuarios.ana.id } })
  await dbs.a.compras_cuentas_financieras.update({ where: { id: caja.id }, data: { nombre: 'Efectivo' } })
  const configurada = await foto(dbs.a)
  const repetida = ejecutar(BASES.a)
  assert.deepEqual(repetida.resultado.tesoreria, { faltantes: [], creados: [] })
  assert.equal(script(BASES.a).codigo, 0)
  assert.deepEqual(await foto(dbs.a), configurada)
})

pg('desde el esquema anterior: la migración sólo agrega las tres tablas y la inicialización completa lo que falte', async () => {
  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  await dbs.previa.compras_proveedores.create({ data: { id: 1, razon_social: 'Proveedor previo' } })
  const tablas = async () => (await dbs.previa.$queryRawUnsafe(`SELECT table_name::text AS t FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`)).map((f) => f.t)
  const antes = { tablas: await tablas(), proveedores: await dbs.previa.compras_proveedores.findMany() }

  assert.match(migrar(BASES.previa, join(cadenaBase, 'schema.prisma')), new RegExp(MIGRACION))
  assert.deepEqual(await tablas(), [...antes.tablas, 'compras_cuentas_financieras', 'compras_tesorerias', 'compras_tesorerias_operadores'].sort())
  assert.deepEqual(await dbs.previa.compras_proveedores.findMany(), antes.proveedores)
  // La inicialización corre con el esquema al día: antes se aplican las migraciones posteriores.
  migrar(BASES.previa)
  assert.equal(ejecutar(BASES.previa).codigo, 0)

  // Falta sólo la caja: se crea en la Tesorería General existente, sin tocarla.
  await dbs.previa.compras_cuentas_financieras.deleteMany()
  const [general] = await dbs.previa.compras_tesorerias.findMany()
  assert.deepEqual(ejecutar(BASES.previa).resultado.tesoreria.creados, ['CAJA_GENERAL'])
  assert.deepEqual(await dbs.previa.compras_tesorerias.findMany(), [general])
  assert.equal((await dbs.previa.compras_cuentas_financieras.findFirst()).tesoreria_id, general.id)

  const sql = (consulta) => assert.rejects(dbs.previa.$executeRawUnsafe(consulta), /23514|23505|23503/)
  await sql(`INSERT INTO compras_cuentas_financieras (tesoreria_id, nombre, tipo) VALUES (${general.id}, 'x', 'CHEQUE')`)
  await sql(`INSERT INTO compras_cuentas_financieras (tesoreria_id, nombre, tipo, moneda) VALUES (${general.id}, 'x', 'CAJA', 'USD')`)
  await sql(`INSERT INTO compras_cuentas_financieras (tesoreria_id, nombre, tipo) VALUES (999, 'x', 'CAJA')`)
  await sql(`INSERT INTO compras_tesorerias (nombre, clave_sistema) VALUES ('otra', 'TESORERIA_GENERAL')`)
  await sql(`INSERT INTO compras_tesorerias (nombre) VALUES ('  ')`)
})

pg('administración: sólo ADMIN_EMPRESA y sólo su empresa', async () => {
  const antesB = await foto(dbs.b)
  assert.equal((await pedir('ana', 'GET', '')).status, 403)
  assert.equal((await pedir('ses', 'GET', '')).status, 403)

  const nueva = await pedir('admin-a', 'POST', '', { nombre: ' Sucursal Norte ', sucursalId: 2, empresaId: empresas.b, clave_sistema: 'TESORERIA_GENERAL' })
  assert.equal(nueva.status, 201, nueva.error)
  assert.deepEqual([nueva.tesoreria.nombre, nueva.tesoreria.sucursal_id, nueva.tesoreria.clave_sistema, nueva.tesoreria.responsable_usuario_id], ['Sucursal Norte', 2, null, null])
  assert.equal((await pedir('admin-b', 'GET', '')).tesorerias.length, 0)
  assert.equal((await pedir('admin-b', 'PUT', `/${nueva.tesoreria.id}`, { nombre: 'ajena' })).status, 404)
  assert.deepEqual(await foto(dbs.b), antesB)

  for (const cuerpo of [{}, { nombre: '' }, { nombre: 'x', sucursalId: '2' }]) assert.equal((await pedir('admin-a', 'POST', '', cuerpo)).status, 400, JSON.stringify(cuerpo))
  assert.equal((await pedir('admin-a', 'PUT', `/${nueva.tesoreria.id}`, {})).status, 400)
})

pg('responsable y operadores: usuarios activos de la empresa; la designación no autoriza; una vez por Tesorería', async () => {
  const [t1, t2] = (await pedir('admin-a', 'GET', '')).tesorerias
  for (const ajeno of [usuarios.baja.id, usuarios['admin-b'].id, usuarios.ses.id, '99999999-9999-4999-8999-999999999999', 'no-es-uuid']) {
    assert.equal((await pedir('admin-a', 'PUT', `/${t1.id}`, { responsableUsuarioId: ajeno })).status, 400, ajeno)
    assert.equal((await pedir('admin-a', 'PUT', `/${t1.id}/operadores/${ajeno}`)).status, 400, ajeno)
    assert.equal((await pedir('admin-a', 'POST', '', { nombre: 'x', responsableUsuarioId: ajeno })).status, 400, ajeno)
  }
  assert.equal((await pedir('admin-a', 'GET', '')).tesorerias.length, 2)

  const designada = await pedir('admin-a', 'PUT', `/${t2.id}`, { responsableUsuarioId: usuarios.ana.id })
  assert.deepEqual([designada.tesoreria.responsable_usuario_id, designada.tesoreria.operadores], [usuarios.ana.id, []])

  for (const tesoreria of [t1, t2, t2]) assert.equal((await pedir('admin-a', 'PUT', `/${tesoreria.id}/operadores/${usuarios.ana.id}`)).status, 200)
  assert.equal(await dbs.a.compras_tesorerias_operadores.count({ where: { usuario_id: usuarios.ana.id } }), 2)
  await assert.rejects(dbs.a.compras_tesorerias_operadores.create({ data: { tesoreria_id: t2.id, usuario_id: usuarios.ana.id } }), (e) => e.code === 'P2002')
  const ambas = await pedir('admin-a', 'GET', `/${t2.id}`)
  assert.equal(ambas.tesoreria.responsable_usuario_id, usuarios.ana.id)
  assert.deepEqual(ambas.tesoreria.operadores.map((o) => o.usuario_id), [usuarios.ana.id])

  await global.sesUsuario.update({ where: { id: usuarios.ana.id }, data: { activo: false } })
  assert.equal((await pedir('admin-a', 'DELETE', `/${t1.id}/operadores/${usuarios.ana.id}`)).status, 200, 'se puede revocar a un usuario dado de baja')
  assert.equal((await pedir('admin-a', 'DELETE', `/${t1.id}/operadores/${usuarios.ana.id}`)).status, 404)
  assert.equal((await pedir('admin-a', 'PUT', `/${t2.id}`, { responsableUsuarioId: null })).tesoreria.responsable_usuario_id, null)
  assert.equal(await dbs.a.compras_tesorerias_operadores.count(), 1, 'quitar el responsable no revoca autorizaciones')
})

pg('cuentas: alta de caja o banco en ARS y cambio de nombre', async () => {
  const [t1, t2] = (await pedir('admin-a', 'GET', '')).tesorerias
  const banco = await pedir('admin-a', 'POST', `/${t2.id}/cuentas`, { nombre: 'Banco', tipo: 'BANCO' })
  assert.equal(banco.status, 201, banco.error)
  assert.deepEqual([banco.cuenta.tipo, banco.cuenta.moneda, banco.cuenta.clave_sistema], ['BANCO', 'ARS', null])
  for (const cuerpo of [{ nombre: 'x', tipo: 'CHEQUE' }, { nombre: 'x', tipo: 'CAJA', moneda: 'USD' }, { nombre: ' ', tipo: 'CAJA' }]) {
    assert.equal((await pedir('admin-a', 'POST', `/${t2.id}/cuentas`, cuerpo)).status, 400, JSON.stringify(cuerpo))
  }
  assert.equal((await pedir('admin-a', 'PUT', `/${t2.id}/cuentas/${banco.cuenta.id}`, { nombre: 'Banco Nación' })).cuenta.nombre, 'Banco Nación')
  assert.equal((await pedir('admin-a', 'PUT', `/${t2.id}/cuentas/${banco.cuenta.id}`, { nombre: 'x', tipo: 'CAJA' })).status, 400)
  assert.equal((await pedir('admin-a', 'PUT', `/${t1.id}/cuentas/${banco.cuenta.id}`, { nombre: 'x' })).status, 404, 'la cuenta es de otra Tesorería')
})
