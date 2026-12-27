import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'
import express from 'express'

import { PrismaClient as PrismaGlobal } from '../generated/prisma-global/index.js'
import { crearControladoresMovimientosTesoreria } from '../src/controllers/movimientosTesoreria.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterMovimientosTesoreria } from '../src/routes/movimientosTesoreria.routes.js'
import { crearServicioMovimientosTesoreria } from '../src/services/tesoreriaMovimientosService.js'

// Movimientos de Tesorería (documento 14, sección 19) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_TESORERIA_PG_REAL=1, DATABASE_URL con
// permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_TESORERIA_PG_REAL='1'; node --env-file=.env --test tests/tesoreriaMovimientos.test.mjs
// Crea y destruye SÓLO las bases descartables ses_tesmov_*.

const HABILITADO = process.env.SES_TESORERIA_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227003000_tesoreria_movimientos'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_tesmov_a', b: 'ses_tesmov_b', previa: 'ses_tesmov_previa', global: 'ses_tesmov_global' }
const urlDe = (nombre, extra = {}) => {
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  return url.toString()
}
const clienteDe = (nombre, extra) => new PrismaClient({ datasources: { db: { url: urlDe(nombre, extra) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_TESORERIA_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const DIA = '2026-03-10'
let admin, global, cadenaPrevia, servidor, url, db, dbB, dbPrevia, servicio
const empresas = {}
const u = {}
const conexiones = []

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const migrar = (base, schema = join(PRISMA, 'schema.prisma')) => prisma(['migrate', 'deploy', '--schema', schema], { DATABASE_URL: urlDe(base) })

// Cada escenario usa Tesorerías y cuentas propias. `saldo` null deja la cuenta sin apertura.
const tesoreria = async (operadores = [u.ana], { responsable = u.ana, base = db } = {}) =>
  (await base.compras_tesorerias.create({
    data: { nombre: 'T', responsable_usuario_id: responsable?.id ?? null, operadores: { create: operadores.map((o) => ({ usuario_id: o.id })) } },
  })).id
const ctx = (usuario = u.ana) => ({ usuarioId: usuario.id, empresaId: usuario.empresaId })
const cuenta = async (tipo, saldo, tesoreriaId) => {
  const tid = tesoreriaId ?? await tesoreria()
  const { id } = await db.compras_cuentas_financieras.create({ data: { tesoreria_id: tid, nombre: tipo, tipo } })
  if (saldo !== null) await servicio.registrarApertura(db, id, { operacionId: randomUUID(), saldo, fecha: DIA, confirmarSaldoNegativo: true }, ctx())
  return id
}
const op = (datos = {}) => ({ operacionId: randomUUID(), fecha: DIA, concepto: 'prueba', motivo: 'corrección', ...datos })
const saldo = async (id, base = db) => {
  const filas = await base.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: id } })
  return filas.reduce((s, m) => s + (m.sentido === 'ENTRADA' ? 1 : -1) * Number(m.importe), 0)
}
const enTransito = async (...ids) => (await db.compras_tesoreria_transferencias.findMany({ where: { estado: 'PENDIENTE', origen_id: { in: ids } } }))
  .reduce((s, t) => s + Number(t.importe), 0)
const posicion = async (origen, destino) => [await saldo(origen), await saldo(destino), await enTransito(origen)]
const movimientos = (id) => db.compras_tesoreria_movimientos.count({ where: { cuenta_id: id } })
const rechaza = (promesa, code) => assert.rejects(promesa, (e) => { assert.equal(e.code, code, e.message); return true })
const enviar = async (origen, destino, importe = '20000', extra = {}) =>
  (await servicio.transferir(db, op({ origenId: origen, destinoId: destino, importe, modalidad: 'PENDIENTE', ...extra }), ctx())).transferencia.id

// Ejecuta los actos en conexiones independientes mientras una tercera retiene `bloqueo`; sólo libera cuando PostgreSQL muestra a todos esperando.
const competir = async (bloqueo, actos) => {
  const conexionesActos = actos.map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  const retenedor = clienteDe(BASES.a, { connection_limit: '1' })
  conexiones.push(retenedor, ...conexionesActos)
  await Promise.all([retenedor, ...conexionesActos].map((c) => c.$connect()))
  let resultados
  await retenedor.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(bloqueo)
    resultados = Promise.allSettled(actos.map((acto, i) => acto(conexionesActos[i])))
    for (let intento = 0; ; intento++) {
      const [{ n }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = '${BASES.a}' AND wait_event_type = 'Lock'`)
      if (n === actos.length) break
      assert.ok(intento < 100, `sólo ${n} de ${actos.length} actos quedaron esperando el bloqueo`)
      await new Promise((r) => setTimeout(r, 50))
    }
  }, { timeout: 20_000 })
  return resultados
}
const bloqueoCuenta = (id) => `SELECT id FROM compras_cuentas_financieras WHERE id = ${id} FOR UPDATE`
const bloqueoTransferencia = (id) => `SELECT id FROM compras_tesoreria_transferencias WHERE id = ${id} FOR UPDATE`
const estados = (resultados) => resultados.map((r) => r.status).sort()

const pedir = async (quien, metodo, ruta, cuerpo, cabeceras = {}) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json', ...cabeceras }, body: cuerpo && JSON.stringify(cuerpo) })
  return { status: r.status, ...(await r.json()) }
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-tesmov-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const m of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION) rmSync(join(cadenaPrevia, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.a), new RegExp(MIGRACION))
  migrar(BASES.b)
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  db = clienteDe(BASES.a); dbB = clienteDe(BASES.b); dbPrevia = clienteDe(BASES.previa)
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  servicio = crearServicioMovimientosTesoreria({ usuarios: global })
  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = (await global.sesEmpresa.create({ data: { razonSocial: clave, cuit, postgresDatabase: BASES[clave], windevApiUrl: 'http://windev.invalid' } })).id
  }
  for (const [login, empresa, rol] of [['ana', 'a', 'USUARIO'], ['beto', 'a', 'USUARIO'], ['jefa', 'a', 'ADMIN_EMPRESA'], ['resp', 'a', 'USUARIO'], ['bruno', 'b', 'USUARIO']]) {
    u[login] = await global.sesUsuario.create({ data: { login, rol, empresaId: empresas[empresa] } })
  }

  const app = express()
  app.use(express.json())
  // Simula la respuesta perdida: el acto se confirma y la conexión se corta antes de entregar el resultado.
  app.use((req, res, next) => { if (req.headers['x-perder-respuesta']) res.json = () => { res.socket.destroy(); return res }; next() })
  app.use('/api/movimientos-tesoreria', crearRouterMovimientosTesoreria({
    autenticar: (req, res, next) => { const q = u[req.headers['x-usuario']]; req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol }; next() },
    contexto: crearResolverContextoEmpresa({ db: global, env: {} }),
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma: (base) => (base === BASES.a ? db : dbB) }),
    controladores: crearControladoresMovimientosTesoreria({ servicio }),
  }))
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/movimientos-tesoreria`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([db, dbB, dbPrevia, global, ...conexiones].map((c) => c?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
})

pg('desde el esquema anterior: la migración sólo agrega las tres tablas y conserva lo existente', async () => {
  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  const id = await tesoreria([u.ana], { base: dbPrevia })
  await dbPrevia.compras_cuentas_financieras.create({ data: { tesoreria_id: id, nombre: 'Caja', tipo: 'CAJA' } })
  const tablas = async () => (await dbPrevia.$queryRawUnsafe(`SELECT table_name::text AS t FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1`)).map((f) => f.t)
  const antes = { tablas: await tablas(), cuentas: await dbPrevia.compras_cuentas_financieras.findMany() }
  const cadena = mkdtempSync(join(tmpdir(), 'ses-tesmov-corte-'))
  cpSync(PRISMA, cadena, { recursive: true })
  for (const m of readdirSync(join(cadena, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name > MIGRACION) rmSync(join(cadena, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.previa, join(cadena, 'schema.prisma')), new RegExp(MIGRACION))
  rmSync(cadena, { recursive: true, force: true })
  assert.deepEqual(await tablas(), [...antes.tablas, 'compras_tesoreria_movimientos', 'compras_tesoreria_operaciones', 'compras_tesoreria_transferencias'].sort())
  assert.deepEqual(await dbPrevia.compras_cuentas_financieras.findMany(), antes.cuentas)
})

pg('apertura: una sola vigente, cero explícito, banco negativo confirmado y operaciones sólo después', async () => {
  const caja = await cuenta('CAJA', null)
  await rechaza(servicio.registrarEgreso(db, caja, op({ importe: '1' }), ctx()), 'CUENTA_SIN_APERTURA')
  await rechaza(async () => servicio.registrarApertura(db, caja, op({ saldo: '-1', confirmarSaldoNegativo: true }), ctx()), 'DATO_INVALIDO')
  await rechaza(async () => servicio.registrarApertura(db, caja, op({ saldo: '1.001' }), ctx()), 'DATO_INVALIDO')
  await rechaza(async () => servicio.registrarApertura(db, caja, op({ saldo: '1', fecha: '2999-01-01' }), ctx()), 'DATO_INVALIDO')
  await servicio.registrarApertura(db, caja, op({ saldo: '0' }), ctx())
  await rechaza(servicio.registrarApertura(db, caja, op({ saldo: '5' }), ctx()), 'APERTURA_EXISTENTE')
  assert.deepEqual([await saldo(caja), await movimientos(caja)], [0, 1])

  const banco = await cuenta('BANCO', null)
  await rechaza(servicio.registrarApertura(db, banco, op({ saldo: '-500' }), ctx()), 'CONFIRMAR_SALDO_NEGATIVO')
  const abierta = await servicio.registrarApertura(db, banco, op({ saldo: '-500', confirmarSaldoNegativo: true }), ctx())
  assert.deepEqual([abierta.movimientos[0].sentido, abierta.movimientos[0].importe, await saldo(banco)], ['SALIDA', '500.00', -500])
  await assert.rejects(db.$executeRawUnsafe(`INSERT INTO compras_tesoreria_movimientos (operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto)
    SELECT operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto FROM compras_tesoreria_movimientos WHERE cuenta_id = ${banco}`), /23505/)
})

pg('corrección de apertura: reemplazo antes de operar y compensación identificada después, sin modificar movimientos', async () => {
  const caja = await cuenta('CAJA', '0')
  const antes = await servicio.corregirApertura(db, caja, op({ saldo: '1000', fecha: '2026-03-12' }), ctx())
  assert.deepEqual(antes.movimientos.map((m) => [m.clase, m.importe, m.fecha]), [['REVERSION', '0.00', DIA], ['SALDO_INICIAL', '1000.00', '2026-03-12']])
  // La fecha de corte puede adelantarse: la apertura anulada no fija la fecha mínima.
  await servicio.corregirApertura(db, caja, op({ saldo: '900', fecha: '2026-03-05' }), ctx())
  await servicio.registrarIngreso(db, caja, op({ importe: '100', fecha: '2026-03-06' }), ctx())
  assert.equal(await saldo(caja), 1000)

  const historia = await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: caja }, orderBy: { id: 'asc' } })
  const despues = await servicio.corregirApertura(db, caja, op({ saldo: '850', fecha: '2026-03-07' }), ctx())
  const [compensacion] = despues.movimientos
  const vigente = historia.findLast((m) => m.clase === 'SALDO_INICIAL')
  assert.deepEqual([despues.movimientos.length, compensacion.clase, compensacion.importe, compensacion.movimientoOriginalId], [1, 'EGRESO', '50.00', vigente.id])
  assert.deepEqual((await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: caja }, orderBy: { id: 'asc' } })).slice(0, historia.length), historia)
  // Segunda corrección: la diferencia se calcula sobre la apertura ya compensada.
  assert.equal((await servicio.corregirApertura(db, caja, op({ saldo: '870', fecha: '2026-03-07' }), ctx())).movimientos[0].importe, '20.00')
  assert.equal(await saldo(caja), 970)
  await servicio.registrarEgreso(db, caja, op({ importe: '960', fecha: '2026-03-08' }), ctx())
  await rechaza(servicio.corregirApertura(db, caja, op({ saldo: '800', fecha: '2026-03-09' }), ctx()), 'SALDO_INSUFICIENTE')
  assert.equal(await saldo(caja), 10)
})

pg('ingresos, egresos y reversiones: caja sin fondos, confirmación bancaria y fechas', async () => {
  const caja = await cuenta('CAJA', '100')
  await rechaza(servicio.registrarEgreso(db, caja, op({ importe: '100.01', confirmarSaldoNegativo: true }), ctx()), 'SALDO_INSUFICIENTE')
  await rechaza(servicio.registrarIngreso(db, caja, op({ importe: '1', fecha: '2026-03-09' }), ctx()), 'FECHA_ANTERIOR')
  for (const importe of ['0', '-1', '1.005', 'x']) await rechaza(async () => servicio.registrarIngreso(db, caja, op({ importe }), ctx()), 'DATO_INVALIDO')

  const ingreso = (await servicio.registrarIngreso(db, caja, op({ importe: '0.10' }), ctx())).movimientos[0]
  await servicio.registrarEgreso(db, caja, op({ importe: '100.05' }), ctx())
  assert.equal((await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: caja } })).length, 3)
  await rechaza(servicio.revertirMovimiento(db, ingreso.id, op(), ctx()), 'SALDO_INSUFICIENTE')
  await servicio.registrarIngreso(db, caja, op({ importe: '10' }), ctx())
  const reversion = await servicio.revertirMovimiento(db, ingreso.id, op(), ctx())
  assert.deepEqual([reversion.saldos[0].saldo, reversion.movimientos[0].movimientoOriginalId], ['9.95', ingreso.id])
  await rechaza(servicio.revertirMovimiento(db, ingreso.id, op(), ctx()), 'YA_REVERTIDO')
  await rechaza(servicio.revertirMovimiento(db, reversion.movimientos[0].id, op(), ctx()), 'NO_REVERSIBLE')

  const banco = await cuenta('BANCO', '100')
  const egreso = op({ importe: '150' })
  await assert.rejects(servicio.registrarEgreso(db, banco, egreso, ctx()), (e) => e.code === 'CONFIRMAR_SALDO_NEGATIVO' && e.detalle.saldoResultante === '-50.00')
  assert.equal(await movimientos(banco), 1)
  // El rechazo no consume la identidad: la misma operación, confirmada, se registra.
  assert.equal((await servicio.registrarEgreso(db, banco, { ...egreso, confirmarSaldoNegativo: true }, ctx())).saldos[0].saldo, '-50.00')
})

pg('permisos: operador activo y autorizado, responsable activo, Tesorería que corresponde y aislamiento por empresa', async () => {
  const origen = await cuenta('CAJA', '1000', await tesoreria([u.ana, u.beto]))
  const destinoT = await tesoreria([u.ana], { responsable: u.resp })
  const destino = await cuenta('BANCO', '0', destinoT)
  // beto opera sólo en origen: envía y recibe la devolución, pero no transfiere en el acto, ni recibe, ni revierte.
  const enviada = (await servicio.transferir(db, op({ origenId: origen, destinoId: destino, importe: '10', modalidad: 'PENDIENTE' }), ctx(u.beto))).transferencia.id
  await rechaza(servicio.transferir(db, op({ origenId: origen, destinoId: destino, importe: '10', modalidad: 'INMEDIATA' }), ctx(u.beto)), 'SIN_AUTORIZACION')
  await rechaza(servicio.recibir(db, enviada, op(), ctx(u.beto)), 'SIN_AUTORIZACION')
  await servicio.recibir(db, enviada, op(), ctx())
  await rechaza(servicio.revertirTransferencia(db, enviada, op(), ctx(u.beto)), 'SIN_AUTORIZACION')
  await rechaza(servicio.registrarIngreso(db, origen, op({ importe: '1' }), ctx(u.jefa)), 'SIN_AUTORIZACION')

  await global.sesUsuario.update({ where: { id: u.resp.id }, data: { activo: false } })
  await rechaza(servicio.registrarIngreso(db, destino, op({ importe: '1' }), ctx()), 'SIN_RESPONSABLE')
  await global.sesUsuario.update({ where: { id: u.resp.id }, data: { activo: true } })
  await db.compras_tesorerias.update({ where: { id: destinoT }, data: { responsable_usuario_id: null } })
  await rechaza(servicio.revertirTransferencia(db, enviada, op(), ctx()), 'SIN_RESPONSABLE')

  await global.sesUsuario.update({ where: { id: u.beto.id }, data: { activo: false } })
  await rechaza(servicio.registrarIngreso(db, origen, op({ importe: '1' }), ctx(u.beto)), 'SIN_AUTORIZACION')
  await global.sesUsuario.update({ where: { id: u.beto.id }, data: { activo: true } })

  assert.equal((await pedir('bruno', 'POST', `/cuentas/${origen}/ingresos`, op({ importe: '1' }))).status, 404, 'la cuenta no existe en la base de la otra empresa')
  assert.deepEqual((await pedir('bruno', 'GET', '/saldos')).cuentas, [])
  assert.equal((await pedir('jefa', 'GET', `/cuentas/${origen}/movimientos`)).status, 404, 'el rol de administración no autoriza')
  const vista = await pedir('beto', 'GET', '/saldos')
  assert.deepEqual([vista.status, vista.cuentas.map((c) => c.cuentaId), vista.cuentas[0].saldo], [200, [origen], '990.00'])
  assert.equal((await pedir('beto', 'GET', `/cuentas/${origen}/movimientos`)).movimientos.length, 2)
})

pg('transferencias: saldos y tránsito en cada paso; recepción, devolución, fechas y reversión completa', async () => {
  const caja = await cuenta('CAJA', '100000')
  const banco = await cuenta('BANCO', '50000')
  await rechaza(enviar(caja, await cuenta('CAJA', null)), 'CUENTA_SIN_APERTURA')
  await rechaza(enviar(caja, banco, '100000.01'), 'SALDO_INSUFICIENTE')

  const devuelta = await enviar(caja, banco, '20000', { fecha: '2026-03-12' })
  assert.deepEqual(await posicion(caja, banco), [80000, 50000, 20000])
  const vista = await servicio.saldos(db, ctx())
  assert.ok(vista.transferenciasPendientes.some((t) => t.id === devuelta))
  for (const acto of ['recibir', 'devolver']) await rechaza(servicio[acto](db, devuelta, op({ fecha: '2026-03-11' }), ctx()), 'FECHA_ANTERIOR')
  assert.deepEqual(await posicion(caja, banco), [80000, 50000, 20000])
  await servicio.devolver(db, devuelta, op({ fecha: '2026-03-12' }), ctx())
  assert.deepEqual(await posicion(caja, banco), [100000, 50000, 0])
  await rechaza(servicio.recibir(db, devuelta, op({ fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')
  await rechaza(servicio.revertirTransferencia(db, devuelta, op({ fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')

  const recibida = await enviar(caja, banco, '20000', { fecha: '2026-03-12' })
  await servicio.recibir(db, recibida, op({ fecha: '2026-03-13' }), ctx())
  assert.deepEqual(await posicion(caja, banco), [80000, 70000, 0])
  const pata = await db.compras_tesoreria_movimientos.findFirst({ where: { transferencia_id: recibida } })
  await rechaza(servicio.revertirMovimiento(db, pata.id, op({ fecha: '2026-03-13' }), ctx()), 'NO_REVERSIBLE')
  const reversion = await servicio.revertirTransferencia(db, recibida, op({ fecha: '2026-03-13' }), ctx())
  assert.deepEqual([reversion.transferencia.estado, reversion.movimientos.length], ['REVERTIDA', 2])
  assert.deepEqual(await posicion(caja, banco), [100000, 50000, 0])
  await rechaza(servicio.revertirTransferencia(db, recibida, op({ fecha: '2026-03-13' }), ctx()), 'ESTADO_INCOMPATIBLE')
})

pg('reversión rechazada entera cuando la caja que debe entregar no tiene fondos; el banco que entrega exige confirmación', async () => {
  const banco = await cuenta('BANCO', '50000')
  const caja = await cuenta('CAJA', '0')
  const id = (await servicio.transferir(db, op({ origenId: banco, destinoId: caja, importe: '20000', modalidad: 'INMEDIATA' }), ctx())).transferencia.id
  await servicio.registrarEgreso(db, caja, op({ importe: '1' }), ctx())
  const antes = [await posicion(banco, caja), await movimientos(banco), await movimientos(caja)]
  await rechaza(servicio.revertirTransferencia(db, id, op({ confirmarSaldoNegativo: true }), ctx()), 'SALDO_INSUFICIENTE')
  assert.deepEqual([await posicion(banco, caja), await movimientos(banco), await movimientos(caja)], antes)
  assert.equal((await db.compras_tesoreria_transferencias.findUnique({ where: { id } })).estado, 'RECIBIDA')

  const origen = await cuenta('CAJA', '100')
  const destino = await cuenta('BANCO', '0')
  const otra = (await servicio.transferir(db, op({ origenId: origen, destinoId: destino, importe: '100', modalidad: 'INMEDIATA' }), ctx())).transferencia.id
  await servicio.registrarEgreso(db, destino, op({ importe: '60', confirmarSaldoNegativo: true }), ctx())
  await rechaza(servicio.revertirTransferencia(db, otra, op(), ctx()), 'CONFIRMAR_SALDO_NEGATIVO')
  await servicio.revertirTransferencia(db, otra, op({ confirmarSaldoNegativo: true }), ctx())
  assert.deepEqual(await posicion(origen, destino), [100, -60, 0])
})

pg('identidad: respuesta perdida y reintento sin duplicar; reutilización con otros datos rechazada', async () => {
  const caja = await cuenta('CAJA', '100000')
  const banco = await cuenta('BANCO', '50000')
  const envio = op({ origenId: caja, destinoId: banco, importe: '20000', modalidad: 'PENDIENTE' })
  await assert.rejects(pedir('ana', 'POST', '/transferencias', envio, { 'x-perder-respuesta': '1' }))
  const reenviado = await pedir('ana', 'POST', '/transferencias', envio)
  assert.equal(reenviado.status, 201, reenviado.error)
  assert.deepEqual(await posicion(caja, banco), [80000, 50000, 20000])

  const id = reenviado.transferencia.id
  const recepcion = op()
  await assert.rejects(pedir('ana', 'POST', `/transferencias/${id}/recepcion`, recepcion, { 'x-perder-respuesta': '1' }))
  assert.deepEqual(await posicion(caja, banco), [80000, 70000, 0], 'la recepción quedó confirmada aunque se perdió la respuesta')
  const reintento = await pedir('ana', 'POST', `/transferencias/${id}/recepcion`, recepcion)
  assert.deepEqual([reintento.status, reintento.transferencia.estado, reintento.saldos], [201, 'RECIBIDA', [{ cuentaId: banco, saldo: '70000.00' }]])
  assert.equal(await movimientos(banco), 2)

  const otroIntento = await pedir('ana', 'POST', `/transferencias/${id}/recepcion`, op())
  assert.deepEqual([otroIntento.status, otroIntento.code], [409, 'ESTADO_INCOMPATIBLE'])
  for (const [ruta, cuerpo] of [
    [`/transferencias/${id}/recepcion`, { ...recepcion, fecha: '2026-03-11' }],
    [`/transferencias/${id}/devolucion`, recepcion],
    ['/transferencias', { ...envio, importe: '1' }],
    [`/cuentas/${caja}/ingresos`, { ...envio, importe: '1' }],
  ]) {
    const r = await pedir('ana', 'POST', ruta, cuerpo)
    assert.deepEqual([r.status, r.code], [409, 'OPERACION_REUTILIZADA'], ruta)
  }
  assert.deepEqual(await posicion(caja, banco), [80000, 70000, 0])
})

pg('concurrencia: doble recepción, con la misma identidad y con identidades distintas', async () => {
  for (const misma of [true, false]) {
    const caja = await cuenta('CAJA', '100000')
    const banco = await cuenta('BANCO', '50000')
    const id = await enviar(caja, banco)
    const primera = op()
    const segunda = misma ? primera : op()
    const resultados = await competir(bloqueoTransferencia(id), [primera, segunda].map((cuerpo) => (c) => servicio.recibir(c, id, cuerpo, ctx())))
    if (misma) {
      assert.deepEqual(estados(resultados), ['fulfilled', 'fulfilled'])
      assert.deepEqual(resultados[0].value, resultados[1].value)
    } else {
      assert.deepEqual(estados(resultados), ['fulfilled', 'rejected'])
      assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, 'ESTADO_INCOMPATIBLE')
    }
    assert.deepEqual(await posicion(caja, banco), [80000, 70000, 0])
    assert.equal(await movimientos(banco), 2)
  }
})

pg('concurrencia: recepción contra devolución resuelve una sola vez', async () => {
  for (const orden of [['recibir', 'devolver'], ['devolver', 'recibir']]) {
    const caja = await cuenta('CAJA', '100000')
    const banco = await cuenta('BANCO', '50000')
    const id = await enviar(caja, banco)
    const resultados = await competir(bloqueoTransferencia(id), orden.map((acto) => (c) => servicio[acto](c, id, op(), ctx())))
    assert.deepEqual(estados(resultados), ['fulfilled', 'rejected'])
    assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, 'ESTADO_INCOMPATIBLE')
    const { estado } = resultados.find((r) => r.status === 'fulfilled').value.transferencia
    assert.deepEqual(await posicion(caja, banco), estado === 'RECIBIDA' ? [80000, 70000, 0] : [100000, 50000, 0])
    assert.equal(await db.compras_tesoreria_movimientos.count({ where: { transferencia_id: id, sentido: 'ENTRADA' } }), 1)
  }
})

pg('concurrencia: dos egresos de $70.000 sobre una caja de $100.000 confirman sólo uno', async () => {
  const caja = await cuenta('CAJA', '100000')
  const resultados = await competir(bloqueoCuenta(caja), [1, 2].map(() => (c) => servicio.registrarEgreso(c, caja, op({ importe: '70000' }), ctx())))
  assert.deepEqual(estados(resultados), ['fulfilled', 'rejected'])
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, 'SALDO_INSUFICIENTE')
  assert.deepEqual([await saldo(caja), await movimientos(caja)], [30000, 2])

  const banco = await cuenta('BANCO', '100000')
  const enBanco = await competir(bloqueoCuenta(banco), [1, 2].map(() => (c) => servicio.registrarEgreso(c, banco, op({ importe: '70000' }), ctx())))
  assert.deepEqual(estados(enBanco), ['fulfilled', 'rejected'])
  assert.equal(enBanco.find((r) => r.status === 'rejected').reason.code, 'CONFIRMAR_SALDO_NEGATIVO')
  assert.equal(await saldo(banco), 30000)
})

pg('reintento: exige la autorización vigente en las Tesorerías del acto y no expone el resultado guardado', async () => {
  const origen = await cuenta('CAJA', '1000', await tesoreria([u.ana, u.beto]))
  const destinoT = await tesoreria([u.ana, u.beto])
  const destino = await cuenta('BANCO', '0', destinoT)
  const transferencia = op({ origenId: origen, destinoId: destino, importe: '100', modalidad: 'INMEDIATA' })
  const primera = await pedir('beto', 'POST', '/transferencias', transferencia)
  assert.equal(primera.status, 201, primera.error)
  // El reintento autorizado devuelve lo guardado aunque después la transferencia haya cambiado de estado.
  await servicio.revertirTransferencia(db, primera.transferencia.id, op(), ctx())
  assert.deepEqual(await pedir('beto', 'POST', '/transferencias', transferencia), primera)

  const antes = [await movimientos(origen), await movimientos(destino)]
  // El acto exigía ambas Tesorerías: perder una sola alcanza para rechazar.
  await db.compras_tesorerias_operadores.delete({ where: { tesoreria_id_usuario_id: { tesoreria_id: destinoT, usuario_id: u.beto.id } } })
  const sinAcceso = await pedir('beto', 'POST', '/transferencias', transferencia)
  assert.deepEqual([sinAcceso.status, sinAcceso.code], [403, 'SIN_AUTORIZACION'])
  assert.deepEqual(Object.keys(sinAcceso).sort(), ['code', 'error', 'ok', 'status'])
  assert.deepEqual([await movimientos(origen), await movimientos(destino)], antes)
})

pg('historial: dentro de una fecha manda el orden de registro bajo el bloqueo, no el inicio de la transacción', async () => {
  const caja = await cuenta('CAJA', '0')
  const [conexionEgreso, conexionIngreso, retenedor] = [1, 2, 3].map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  conexiones.push(conexionEgreso, conexionIngreso, retenedor)
  const egreso = op({ importe: '70' })
  let pendiente
  // El retenedor ocupa sin confirmar la identidad del egreso: su transacción ya empezó, pero no llega a bloquear la cuenta.
  await assert.rejects(retenedor.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${egreso.operacionId}', 'x', '${u.ana.id}', 'x')`)
    pendiente = servicio.registrarEgreso(conexionEgreso, caja, egreso, ctx())
    pendiente.catch(() => {})
    for (let intento = 0; ; intento++) {
      const [{ n }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = '${BASES.a}' AND wait_event_type = 'Lock'`)
      if (n === 1) break
      assert.ok(intento < 100, 'el egreso no quedó esperando')
      await new Promise((r) => setTimeout(r, 50))
    }
    await servicio.registrarIngreso(conexionIngreso, caja, op({ importe: '100' }), ctx())
    throw new Error('liberar')
  }, { timeout: 20_000 }), /liberar/)
  assert.equal((await pendiente).saldos[0].saldo, '30.00')
  const historial = await servicio.movimientosDeCuenta(db, caja, ctx())
  assert.deepEqual(historial.map((m) => m.clase), ['SALDO_INICIAL', 'INGRESO', 'EGRESO'])
  const inicio = async (m) => (await db.compras_tesoreria_operaciones.findFirst({ where: { movimientos: { some: { id: m.id } } } })).created_at
  assert.ok(await inicio(historial[2]) < await inicio(historial[1]), 'la transacción del egreso empezó antes que la del ingreso')
  assert.equal(await saldo(caja), 30)
})

pg('importes: PostgreSQL rechaza NaN en movimientos y transferencias', async () => {
  const origen = await cuenta('CAJA', null)
  const destino = await cuenta('BANCO', null)
  const operacion = randomUUID()
  await db.compras_tesoreria_operaciones.create({ data: { id: operacion, tipo: 'x', usuario_id: u.ana.id, huella: 'x' } })
  for (const clase of ['INGRESO', 'SALDO_INICIAL']) {
    await assert.rejects(db.$executeRawUnsafe(`INSERT INTO compras_tesoreria_movimientos (operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto)
      VALUES ('${operacion}', ${origen}, '${clase}', 'ENTRADA', 'NaN', '${DIA}', '${u.ana.id}', 'x')`), /compras_tesoreria_movimientos_importe_check/, clase)
  }
  await assert.rejects(db.$executeRawUnsafe(`INSERT INTO compras_tesoreria_transferencias (origen_id, destino_id, importe, estado, concepto, envio_fecha, envio_usuario_id)
    VALUES (${origen}, ${destino}, 'NaN', 'PENDIENTE', 'x', '${DIA}', '${u.ana.id}')`), /compras_tesoreria_transferencias_importe_check/)
  assert.equal(await movimientos(origen), 0)
})
