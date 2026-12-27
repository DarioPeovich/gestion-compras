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
import { crearControladoresAplicacionNotasCredito } from '../src/controllers/aplicacionNotasCredito.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterNotasCredito } from '../src/routes/notasCredito.routes.js'
import { crearServicioAplicacionNotasCredito } from '../src/services/aplicacionNotasCreditoService.js'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { crearServicioOrdenesPago } from '../src/services/ordenesPagoService.js'

// Aplicación de notas de crédito a facturas sobre PostgreSQL REAL, con migrate deploy. Requiere SES_ORDENPAGO_PG_REAL=1, DATABASE_URL con permiso
// CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/aplicacionNotasCredito.test.mjs
// Crea y destruye SÓLO las bases descartables ses_nc_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227006000_aplicacion_notas_credito'
const PRISMA = join(import.meta.dirname, '..', 'prisma')
const CLI = join(import.meta.dirname, '..', 'node_modules', 'prisma', 'build', 'index.js')
const BASES = { a: 'ses_nc_a', b: 'ses_nc_b', previa: 'ses_nc_previa', global: 'ses_nc_global' }
const urlDe = (nombre, extra = {}) => {
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  return url.toString()
}
const clienteDe = (nombre, extra) => new PrismaClient({ datasources: { db: { url: urlDe(nombre, extra) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_ORDENPAGO_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const DIA = '2026-03-10'
let admin, global, cadenaPrevia, servidor, url, db, dbB, dbPrevia, notas, ordenes, numero = 0
const empresas = {}
const u = {}
const tipos = {}
const conexiones = []

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [CLI, ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const migrar = (base, schema = join(PRISMA, 'schema.prisma')) => prisma(['migrate', 'deploy', '--schema', schema], { DATABASE_URL: urlDe(base) })
const ctx = (usuario = u.ana) => ({ usuarioId: usuario.id, empresaId: usuario.empresaId })
const rechaza = (promesa, code) => assert.rejects(promesa, (e) => { assert.equal(e.code, code, e.message); return true })
const dia = (fecha) => new Date(`${fecha}T00:00:00Z`)

const proveedor = async () => (await db.compras_proveedores.create({ data: { razon_social: 'P' } })).id
const comprobante = (tipo) => (proveedorId, total = '150', datos = {}) => db.compras_comprobantes.create({ data: {
  proveedor_id: proveedorId, comprobante_tipo_id: tipos[tipo], punto_venta: 1, numero_comprobante: ++numero,
  fecha: dia(DIA), total, saldo: total, usuario_id: 1, ...datos,
} })
const factura = comprobante('FacCmp_A')
const nota = comprobante('NCCmp_A')
const interna = comprobante('NCInt_Cmp')

const saldo = async (c) => (await db.compras_comprobantes.findUnique({ where: { id: c.id } })).saldo.toFixed(6)
// El pedido lleva los saldos que el operador tiene a la vista al confirmar.
const pedido = async (n, f, importe, extra = {}) => ({
  operacionId: randomUUID(), facturaId: f.id, importe, fecha: DIA, saldoNota: await saldo(n), saldoFactura: await saldo(f), ...extra,
})
const aplicar = async (n, f, importe, extra) => notas.aplicar(db, n.id, await pedido(n, f, importe, extra), ctx())
const reversion = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'error', ...extra })

const ajenos = async () => ({
  pagos: await db.compras_pagos.count(), movimientos: await db.compras_tesoreria_movimientos.count(),
  numeracion: (await db.compras_formularios.findMany({ orderBy: { id: 'asc' } })).map((f) => String(f.ultimo_numero)),
})
// Deuda neta calculada; además exige que coincida con el neto de saldos individuales y con las aplicaciones vigentes.
const deuda = async (proveedorId) => {
  const cc = await consultarCuentaCorriente(db, proveedorId)
  assert.equal(cc.coinciden, true, `${cc.saldoGeneral} / ${cc.saldoDocumentos}`)
  const filas = await db.compras_comprobantes.findMany({
    where: { proveedor_id: proveedorId },
    include: { aplicaciones_como_factura: { where: { anulada_fecha: null } }, aplicaciones_como_nota_credito: { where: { anulada_fecha: null } } },
  })
  for (const c of filas) {
    const aplicado = [...c.aplicaciones_como_factura, ...c.aplicaciones_como_nota_credito].reduce((s, a) => s.minus(a.importe), c.total)
    assert.equal(c.saldo.toFixed(6), aplicado.toFixed(6))
  }
  return cc.saldoGeneral
}
const pedir = async (quien, metodo, ruta, cuerpo) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) })
  return { status: r.status, ...(await r.json()) }
}
const permisos = (usuario, confeccionar, ejecutar = false) => ordenes.asignarPermisos(db, usuario.id, { confeccionar, ejecutar }, empresas.a)

// Los actos corren en conexiones independientes mientras una tercera retiene la nota; se libera cuando PostgreSQL muestra a ambos esperando.
const competir = async (notaId, actos) => {
  const conexionesActos = actos.map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  const retenedor = clienteDe(BASES.a, { connection_limit: '1' })
  conexiones.push(retenedor, ...conexionesActos)
  await Promise.all([retenedor, ...conexionesActos].map((c) => c.$connect()))
  const promesas = []
  await retenedor.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM compras_comprobantes WHERE id = ${notaId} FOR UPDATE`)
    for (const [i, acto] of actos.entries()) {
      promesas.push(acto(conexionesActos[i]))
      promesas[i].catch(() => {})
      for (let intento = 0; ; intento++) {
        const [{ n }] = await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = '${BASES.a}' AND wait_event_type = 'Lock'`)
        if (n === i + 1) break
        assert.ok(intento < 100, `sólo ${n} actos quedaron esperando`)
        await new Promise((r) => setTimeout(r, 50))
      }
    }
  }, { timeout: 20_000 })
  return Promise.allSettled(promesas)
}
const unSoloExito = (resultados, code) => {
  assert.deepEqual(resultados.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, code)
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-nc-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const m of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION) rmSync(join(cadenaPrevia, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.a), new RegExp(MIGRACION))
  migrar(BASES.b)
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  db = clienteDe(BASES.a); dbB = clienteDe(BASES.b); dbPrevia = clienteDe(BASES.previa)
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  notas = crearServicioAplicacionNotasCredito({ usuarios: global })
  ordenes = crearServicioOrdenesPago({ usuarios: global })
  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = (await global.sesEmpresa.create({ data: { razonSocial: clave, cuit, postgresDatabase: BASES[clave], windevApiUrl: 'http://windev.invalid' } })).id
  }
  for (const [login, empresa] of [['ana', 'a'], ['beto', 'a'], ['bruno', 'b']]) {
    u[login] = await global.sesUsuario.create({ data: { login, rol: 'USUARIO', empresaId: empresas[empresa] } })
  }
  for (const t of await db.compras_comprobantes_tipo.findMany()) tipos[t.descrip_abrev] = t.id
  await permisos(u.ana, true)

  const app = express()
  app.use(express.json())
  app.use('/api/notas-credito', crearRouterNotasCredito({
    autenticar: (req, res, next) => { const q = u[req.headers['x-usuario']]; req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol }; next() },
    contexto: crearResolverContextoEmpresa({ db: global, env: {} }),
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma: (base) => (base === BASES.a ? db : dbB) }),
    controladores: crearControladoresAplicacionNotasCredito({ servicio: notas }),
  }))
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/notas-credito`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([db, dbB, dbPrevia, global, ...conexiones].map((c) => c?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
})

pg('migración: base nueva igual al esquema; desde la anterior conserva las aplicaciones y admite la autoría por UUID', async () => {
  const diferencia = prisma(['migrate', 'diff', '--from-url', urlDe(BASES.a), '--to-schema-datamodel', join(PRISMA, 'schema.prisma'), '--script'], {})
  assert.doesNotMatch(diferencia, /compras_(cc_aplicaciones|comprobantes")/, diferencia)

  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  const sql = (consulta) => dbPrevia.$executeRawUnsafe(consulta)
  const uuid = '11111111-1111-4111-8111-111111111111'
  await sql(`INSERT INTO compras_proveedores (id, razon_social) VALUES (1, 'p')`)
  await sql(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${uuid}', 'x', '${uuid}', 'x')`)
  const tipo = async (abrev) => (await dbPrevia.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: abrev } })).id
  const alta = async (abrev, n) => (await dbPrevia.compras_comprobantes.create({ data: {
    proveedor_id: 1, comprobante_tipo_id: await tipo(abrev), punto_venta: 1, numero_comprobante: n, fecha: dia(DIA), total: '10', saldo: '10', usuario_id: 1,
  } })).id
  const f = await alta('FacCmp_A', 1)
  const n = await alta('NCCmp_A', 2)
  await sql(`INSERT INTO compras_cc_aplicaciones (proveedor_id, fecha, importe, nota_credito_id, factura_id, usuario_id) VALUES (1, '${DIA}', 1, ${n}, ${f}, 7)`)
  const insertar = (autor) => sql(`INSERT INTO compras_cc_aplicaciones (proveedor_id, fecha, importe, nota_credito_id, factura_id, operador_usuario_id, operacion_id)
    VALUES (1, '${DIA}', 0.000001, ${n}, ${f}, ${autor})`)
  await assert.rejects(insertar(`'${uuid}', '${uuid}'`), /compras_cc_aplicaciones_usuario_check/)

  const leer = () => dbPrevia.$queryRawUnsafe(`SELECT id, importe::text AS importe, usuario_id, nota_credito_id FROM compras_cc_aplicaciones ORDER BY id`)
  const antes = await leer()
  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await leer(), antes)
  await assert.rejects(insertar('NULL, NULL'), /compras_cc_aplicaciones_usuario_check/)
  assert.equal(await insertar(`'${uuid}', '${uuid}'`), 1)
  // La reversión de una aplicación sin pago también exige todos sus datos.
  await assert.rejects(sql(`UPDATE compras_cc_aplicaciones SET anulada_fecha = '${DIA}' WHERE operacion_id = '${uuid}'`), /compras_cc_aplicaciones_reversion_check/)
})

pg('nota fiscal: parcial, otra factura, total y reversión; saldos, historial, conciliación y reintentos sin órdenes ni movimientos', async () => {
  const p = await proveedor()
  const n = await nota(p, '100')
  const f1 = await factura(p, '60.005001')
  const f2 = await factura(p, '500')
  const antes = await ajenos()
  const general = await deuda(p)

  const uno = await pedido(n, f1, '60.005001')
  const total = await notas.aplicar(db, n.id, uno, ctx())
  assert.deepEqual([total.nota.disponible, total.factura.saldo, total.movimientos, total.saldos], ['39.994999', '0.000000', [], []])
  assert.equal(total.aplicacion.operadorUsuarioId, u.ana.id)
  const parcial = await aplicar(n, f2, '9.994999')
  await aplicar(n, f2, '30')
  assert.deepEqual([await saldo(n), await saldo(f2), await deuda(p)], ['0.000000', '460.005001', general])

  const vista = await notas.consultar(db, n.id, ctx())
  assert.deepEqual([vista.nota.disponible, vista.facturas, vista.aplicaciones.length, vista.aplicaciones[0].destino.id, vista.aplicaciones[0].revertible],
    ['0.000000', [], 3, f1.id, true])

  const revertir = reversion({ fecha: '2026-03-12' })
  const revertida = await notas.revertir(db, n.id, total.aplicacion.id, revertir, ctx())
  assert.deepEqual([await saldo(n), await saldo(f1), await deuda(p)], ['60.005001', '60.005001', general])
  const fila = await db.compras_cc_aplicaciones.findUnique({ where: { id: total.aplicacion.id } })
  assert.deepEqual([fila.importe.toFixed(6), fila.fecha.toISOString().slice(0, 10), fila.operador_usuario_id, fila.anulada_usuario_id, fila.anulada_motivo, fila.pago_id],
    ['60.005001', DIA, u.ana.id, u.ana.id, 'error', null])

  // Reintentos: mismo resultado guardado, aunque los saldos hayan cambiado; datos distintos con la misma identidad se rechazan.
  assert.deepEqual(await notas.aplicar(db, n.id, uno, ctx()), total)
  assert.deepEqual(await notas.revertir(db, n.id, total.aplicacion.id, revertir, ctx()), revertida)
  await rechaza(notas.aplicar(db, n.id, { ...uno, importe: '1' }, ctx()), 'OPERACION_REUTILIZADA')
  await rechaza(notas.revertir(db, n.id, parcial.aplicacion.id, revertir, ctx()), 'OPERACION_REUTILIZADA')
  await rechaza(notas.revertir(db, n.id, total.aplicacion.id, reversion({ fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual([await saldo(n), await saldo(f1)], ['60.005001', '60.005001'])
  assert.deepEqual(await ajenos(), antes)
})

pg('nota interna: importe inferior a un centavo, se aplica y revierte sin truncar', async () => {
  const p = await proveedor()
  const n = await interna(p, '0.000004')
  const f = await factura(p, '10')
  const general = await deuda(p)
  const hecha = await aplicar(n, f, '0.000004')
  assert.deepEqual([await saldo(n), await saldo(f), await deuda(p)], ['0.000000', '9.999996', general])
  await notas.revertir(db, n.id, hecha.aplicacion.id, reversion(), ctx())
  assert.deepEqual([await saldo(n), await saldo(f), await deuda(p)], ['0.000004', '10.000000', general])
})

pg('rechazos: documento no elegible, otro proveedor, fechas, topes y saldos cambiados, sin efectos', async () => {
  const p = await proveedor()
  const n = await nota(p, '100', { fecha: dia('2026-03-15') })
  const f = await factura(p, '40')
  const pendiente = await factura(p, '40', { estado_integracion: 'PENDIENTE' })
  const ajena = await factura(await proveedor(), '40')
  const fecha = '2026-03-15'
  const contar = () => db.compras_cc_aplicaciones.count()
  const antes = await contar()

  for (const destino of [pendiente, ajena, await nota(p, '5')]) await rechaza(aplicar(n, destino, '1', { fecha }), 'FACTURA_NO_ELEGIBLE')
  await rechaza(aplicar(await nota(p, '5', { estado_integracion: 'PENDIENTE' }), f, '1', { fecha }), 'NO_ENCONTRADO')
  await rechaza(aplicar(await factura(p, '5'), f, '1', { fecha }), 'NO_ENCONTRADO')
  await rechaza(aplicar(n, f, '1', { fecha: '2026-03-14' }), 'FECHA_ANTERIOR')
  await rechaza(aplicar(await nota(p, '5'), await factura(p, '5', { fecha: dia('2026-03-20') }), '1', { fecha: '2026-03-19' }), 'FECHA_ANTERIOR')
  await rechaza(aplicar(n, f, '1', { fecha: '2999-01-01' }), 'DATO_INVALIDO')
  for (const importe of ['0', '-1', '0.0000001', 'NaN']) await rechaza(aplicar(n, f, importe, { fecha }), 'DATO_INVALIDO')
  await rechaza(aplicar(n, f, '40.000001', { fecha }), 'IMPORTE_EXCEDE_SALDO')
  await assert.rejects(aplicar(n, f, '1', { fecha, saldoFactura: '41' }), (e) => {
    assert.deepEqual([e.code, e.detalle], ['SALDOS_CAMBIARON', { saldoNota: '100.000000', saldoFactura: '40.000000' }])
    return true
  })
  assert.deepEqual([await contar(), await saldo(n), await saldo(f)], [antes, '100.000000', '40.000000'])

  const hecha = await aplicar(n, f, '10', { fecha })
  await rechaza(notas.revertir(db, n.id, hecha.aplicacion.id, reversion({ fecha: '2026-03-14' }), ctx()), 'FECHA_ANTERIOR')
  // Otra nota no puede revertirla, ni el circuito de anticipos.
  await rechaza(notas.revertir(db, (await nota(p, '5')).id, hecha.aplicacion.id, reversion({ fecha }), ctx()), 'NO_ENCONTRADO')
  await rechaza(ordenes.revertirAplicacion(db, hecha.aplicacion.id, reversion({ fecha }), ctx()), 'NO_ENCONTRADO')
  assert.equal(await saldo(n), '90.000000')
})

pg('permisos: confeccionar y usuario activo, también al reintentar; otra empresa no ve la nota; sin autorización de Tesorería', async () => {
  const p = await proveedor()
  const n = await nota(p, '100')
  const f = await factura(p, '40')
  const cuerpo = await pedido(n, f, '10')

  const sinPermiso = await pedir('beto', 'GET', `/${n.id}/aplicaciones`)
  assert.deepEqual([sinPermiso.status, sinPermiso.puedeOperar, sinPermiso.facturas, sinPermiso.nota.disponible], [200, false, [], '100.000000'])
  const negado = await pedir('beto', 'POST', `/${n.id}/aplicaciones`, cuerpo)
  assert.deepEqual([negado.status, negado.code], [403, 'SIN_PERMISO'])
  for (const [metodo, ruta, datos] of [['GET', `/${n.id}/aplicaciones`], ['POST', `/${n.id}/aplicaciones`, cuerpo]]) {
    assert.notEqual((await pedir('bruno', metodo, ruta, datos)).status, 200)
  }
  assert.equal(await saldo(n), '100.000000')

  const creada = await pedir('ana', 'POST', `/${n.id}/aplicaciones`, cuerpo)
  assert.deepEqual([creada.status, creada.nota.disponible], [201, '90.000000'])
  assert.equal(await db.compras_tesorerias.count(), 0)
  const baja = reversion()
  const ruta = `/${n.id}/aplicaciones/${creada.aplicacion.id}/reversion`
  assert.equal((await pedir('ana', 'POST', ruta, baja)).status, 201)

  await permisos(u.ana, false, true)
  assert.equal((await pedir('ana', 'POST', `/${n.id}/aplicaciones`, cuerpo)).code, 'SIN_PERMISO')
  assert.equal((await pedir('ana', 'POST', ruta, baja)).code, 'SIN_PERMISO')
  await permisos(u.ana, true)
  await global.sesUsuario.update({ where: { id: u.ana.id }, data: { activo: false } })
  await rechaza(notas.aplicar(db, n.id, cuerpo, ctx()), 'SIN_AUTORIZACION')
  await rechaza(notas.revertir(db, n.id, creada.aplicacion.id, baja, ctx()), 'SIN_AUTORIZACION')
  await global.sesUsuario.update({ where: { id: u.ana.id }, data: { activo: true } })
  assert.equal((await pedir('ana', 'POST', `/${n.id}/aplicaciones`, cuerpo)).status, 201)
})

pg('concurrencia: dos aplicaciones no consumen el mismo crédito y dos reversiones restituyen una sola vez', async () => {
  const p = await proveedor()
  const n = await nota(p, '100')
  const [f1, f2] = [await factura(p, '100'), await factura(p, '100')]
  const general = await deuda(p)
  const cuerpos = [await pedido(n, f1, '70'), await pedido(n, f2, '70')]
  unSoloExito(await competir(n.id, cuerpos.map((c) => (conexion) => notas.aplicar(conexion, n.id, c, ctx()))), 'SALDOS_CAMBIARON')
  assert.deepEqual([await saldo(n), await deuda(p)], ['30.000000', general])

  const [vigente] = await db.compras_cc_aplicaciones.findMany({ where: { nota_credito_id: n.id } })
  const bajas = [reversion(), reversion()]
  unSoloExito(await competir(n.id, bajas.map((b) => (conexion) => notas.revertir(conexion, n.id, vigente.id, b, ctx()))), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual([await saldo(n), await saldo(f1), await saldo(f2), await deuda(p)], ['100.000000', '100.000000', '100.000000', general])
})
