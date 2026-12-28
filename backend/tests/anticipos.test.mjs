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
import { crearControladoresOrdenesPago } from '../src/controllers/ordenesPago.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import requerirAdminEmpresa from '../src/middleware/requerirAdminEmpresa.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterOrdenesPago } from '../src/routes/ordenesPago.routes.js'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { crearServicioOrdenesPago } from '../src/services/ordenesPagoService.js'
import { crearServicioMovimientosTesoreria } from '../src/services/tesoreriaMovimientosService.js'

// Anticipos a proveedores (documento 14, sección 21) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_ORDENPAGO_PG_REAL=1, DATABASE_URL con
// permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/anticipos.test.mjs
// Crea y destruye SÓLO las bases descartables ses_anticipo_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227005000_anticipos_proveedores'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_anticipo_a', b: 'ses_anticipo_b', previa: 'ses_anticipo_previa', global: 'ses_anticipo_global' }
const urlDe = (nombre, extra = {}) => {
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  return url.toString()
}
const clienteDe = (nombre, extra) => new PrismaClient({ datasources: { db: { url: urlDe(nombre, extra) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_ORDENPAGO_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const DIA = '2026-03-10'
let admin, global, cadenaPrevia, servidor, url, db, dbB, dbPrevia, ordenes, fondos, tipoFactura, numeroFactura = 0
const empresas = {}
const u = {}
const conexiones = []

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const migrar = (base, schema = join(PRISMA, 'schema.prisma')) => prisma(['migrate', 'deploy', '--schema', schema], { DATABASE_URL: urlDe(base) })
const ctx = (usuario = u.ana) => ({ usuarioId: usuario.id, empresaId: usuario.empresaId })
const rechaza = (promesa, code) => assert.rejects(promesa, (e) => { assert.equal(e.code, code, e.message); return true })
const dia = (fecha) => new Date(`${fecha}T00:00:00Z`)

const proveedor = async () => (await db.compras_proveedores.create({ data: { razon_social: 'P' } })).id
const factura = async (proveedorId, total = '150', datos = {}) => db.compras_comprobantes.create({ data: {
  proveedor_id: proveedorId, comprobante_tipo_id: tipoFactura, punto_venta: 1, numero_comprobante: ++numeroFactura,
  fecha: dia(DIA), total, saldo: total, usuario_id: 1, ...datos,
} })
const cuenta = async (tipo = 'CAJA', saldo = '1000', operadores = [u.ana]) => {
  const { id: tesoreriaId } = await db.compras_tesorerias.create({
    data: { nombre: 'T', responsable_usuario_id: u.ana.id, operadores: { create: operadores.map((o) => ({ usuario_id: o.id })) } },
  })
  const { id } = await db.compras_cuentas_financieras.create({ data: { tesoreria_id: tesoreriaId, nombre: tipo, tipo, medios: { create: { medio: tipo === 'CAJA' ? 'EFECTIVO' : 'TRANSFERENCIA' } } } })
  await fondos.registrarApertura(db, id, { operacionId: randomUUID(), saldo, fecha: DIA }, ctx())
  return { id, tesoreriaId }
}
const emision = (proveedorId, c, importe = '100', extra = {}) => ({
  operacionId: randomUUID(), proveedorId, tesoreriaId: c.tesoreriaId, cuentaId: c.id, medio: 'EFECTIVO', importe, fecha: DIA, ...extra,
})
const emitir = async (proveedorId, c, importe, extra) => (await ordenes.emitirAnticipo(db, emision(proveedorId, c, importe, extra), ctx())).ordenPago
const uso = (f, importe = '60', extra = {}) => ({ operacionId: randomUUID(), facturaId: f.id, importe, fecha: DIA, ...extra })
const reversion = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'error', ...extra })
const anulacion = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'devuelto', tipo: 'DEVOLUCION_RECIBIDA', ...extra })

const saldoFactura = async (f) => (await db.compras_comprobantes.findUnique({ where: { id: f.id } })).saldo.toFixed(6)
const disponible = async (a) => (await db.compras_pagos.findUnique({ where: { id: a.id } })).saldo.toFixed(2)
const saldoCuenta = async (c) => (await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: c.id } }))
  .reduce((s, m) => s + (m.sentido === 'ENTRADA' ? 1 : -1) * Number(m.importe), 0)
const movimientosDe = (a) => db.compras_tesoreria_movimientos.findMany({ where: { pago_id: a.id }, orderBy: { id: 'asc' } })
const ultimoNumero = async () => Number((await db.compras_formularios.findFirst({ where: { compras_comprobantes_tipo: { descrip_abrev: 'OrdPago' } } })).ultimo_numero)
const efectos = async () => ({
  pagos: await db.compras_pagos.count(), medios: await db.compras_pagos_medios.count(), aplicaciones: await db.compras_cc_aplicaciones.count(),
  movimientos: await db.compras_tesoreria_movimientos.count(), operaciones: await db.compras_tesoreria_operaciones.count(), numero: await ultimoNumero(),
})
// Deuda neta calculada; además exige que coincida con el neto de saldos individuales y con las aplicaciones vigentes.
const deuda = async (proveedorId) => {
  const cc = await consultarCuentaCorriente(db, proveedorId)
  assert.equal(cc.coinciden, true, `${cc.saldoGeneral} / ${cc.saldoDocumentos}`)
  const facturas = await db.compras_comprobantes.findMany({ where: { proveedor_id: proveedorId }, include: { aplicaciones_como_factura: { where: { anulada_fecha: null } } } })
  for (const f of facturas) assert.equal(f.saldo.toFixed(6), f.aplicaciones_como_factura.reduce((s, a) => s.minus(a.importe), f.total).toFixed(6))
  const anticipos = await db.compras_pagos.findMany({ where: { proveedor_id: proveedorId, es_anticipo: true }, include: { compras_cc_aplicaciones: { where: { anulada_fecha: null } } } })
  for (const a of anticipos) {
    const esperado = a.estado === 'ANULADA' ? '0.00' : a.compras_cc_aplicaciones.reduce((s, x) => s.minus(x.importe), a.importe_total).toFixed(2)
    assert.equal(a.saldo.toFixed(2), esperado)
  }
  return Number(cc.saldoGeneral)
}
const pedir = async (quien, metodo, ruta, cuerpo) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) })
  return { status: r.status, ...(await r.json()) }
}
const permisos = (usuario, confeccionar, ejecutar) => ordenes.asignarPermisos(db, usuario.id, { confeccionar, ejecutar }, empresas.a)

// Los actos corren en conexiones independientes mientras una tercera retiene el anticipo; se libera cuando PostgreSQL muestra a ambos esperando.
// Los actos quedan en la cola del bloqueo en el orden en que se inician.
const competir = async (anticipoId, actos) => {
  const conexionesActos = actos.map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  const retenedor = clienteDe(BASES.a, { connection_limit: '1' })
  conexiones.push(retenedor, ...conexionesActos)
  await Promise.all([retenedor, ...conexionesActos].map((c) => c.$connect()))
  const promesas = []
  await retenedor.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM compras_pagos WHERE id = ${anticipoId} FOR UPDATE`)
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
  return resultados.find((r) => r.status === 'fulfilled').value
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-anticipo-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const m of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION) rmSync(join(cadenaPrevia, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.a), new RegExp(MIGRACION))
  migrar(BASES.b)
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  db = clienteDe(BASES.a); dbB = clienteDe(BASES.b); dbPrevia = clienteDe(BASES.previa)
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  ordenes = crearServicioOrdenesPago({ usuarios: global })
  fondos = crearServicioMovimientosTesoreria({ usuarios: global })
  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = (await global.sesEmpresa.create({ data: { razonSocial: clave, cuit, postgresDatabase: BASES[clave], windevApiUrl: 'http://windev.invalid' } })).id
  }
  for (const [login, empresa] of [['ana', 'a'], ['beto', 'a'], ['bruno', 'b']]) {
    u[login] = await global.sesUsuario.create({ data: { login, rol: 'USUARIO', empresaId: empresas[empresa] } })
  }
  tipoFactura = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })).id
  await permisos(u.ana, true, true)

  const app = express()
  app.use(express.json())
  app.use('/api/ordenes-pago', crearRouterOrdenesPago({
    autenticar: (req, res, next) => { const q = u[req.headers['x-usuario']]; req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol }; next() },
    contexto: crearResolverContextoEmpresa({ db: global, env: {} }),
    exigirAdmin: requerirAdminEmpresa,
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma: (base) => (base === BASES.a ? db : dbB) }),
    controladores: crearControladoresOrdenesPago({ servicio: ordenes }),
  }))
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/ordenes-pago`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([db, dbB, dbPrevia, global, ...conexiones].map((c) => c?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
})

pg('migración: base nueva igual al esquema; una orden directa y un pago anteriores quedan intactos', async () => {
  const diferencia = prisma(['migrate', 'diff', '--from-url', urlDe(BASES.a), '--to-schema-datamodel', join(PRISMA, 'schema.prisma'), '--script'], {})
  assert.doesNotMatch(diferencia, /compras_(pagos|cc_aplicaciones|tesoreria)/, diferencia)

  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  const sql = (consulta) => dbPrevia.$executeRawUnsafe(consulta)
  const uuid = '11111111-1111-4111-8111-111111111111'
  await sql(`INSERT INTO compras_proveedores (id, razon_social) VALUES (1, 'p')`)
  await sql(`INSERT INTO compras_tesorerias (id, nombre) VALUES (1, 't')`)
  await sql(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${uuid}', 'x', '${uuid}', 'x')`)
  await sql(`INSERT INTO compras_formularios (id, comprobante_tipo_id, prefijo_nro) SELECT 1, id, 1 FROM compras_comprobantes_tipo WHERE descrip_abrev = 'OrdPago'`)
  await sql(`INSERT INTO compras_pagos (proveedor_id, fecha, importe_total, saldo, usuario_id) VALUES (1, '${DIA}', 10.005, 10.005, 7)`)
  await sql(`INSERT INTO compras_pagos (proveedor_id, fecha, importe_total, saldo, estado, tesoreria_id, formulario_id, punto_venta, numero, operador_usuario_id, operacion_id)
    VALUES (1, '${DIA}', 60, 0, 'EJECUTADA', 1, 1, 1, 1, '${uuid}', '${uuid}')`)
  const leer = () => dbPrevia.$queryRawUnsafe(`SELECT id, importe_total::text AS total, saldo::text AS saldo, estado, usuario_id, numero FROM compras_pagos ORDER BY id`)
  const antes = await leer()
  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await leer(), antes)
  assert.deepEqual((await dbPrevia.compras_pagos.findMany()).map((p) => p.es_anticipo), [false, false])
  // La regla de saldo cero del pago directo se mantiene; un anticipo no puede superar su importe ni quedar disponible anulado.
  await assert.rejects(sql(`UPDATE compras_pagos SET saldo = 1 WHERE estado = 'EJECUTADA'`), /compras_pagos_orden_check/)
  for (const saldo of ['60.01', '-0.01', `'NaN'`]) await assert.rejects(sql(`UPDATE compras_pagos SET es_anticipo = true, saldo = ${saldo} WHERE estado = 'EJECUTADA'`), /compras_pagos_orden_check/)

  // Un anticipo exige estado, aun con saldo cero y el resto de la orden completo; un pago anterior sin estado sigue admitido.
  for (const saldo of ['0', '30']) await assert.rejects(sql(`UPDATE compras_pagos SET es_anticipo = true, estado = NULL, saldo = ${saldo} WHERE estado = 'EJECUTADA'`), /compras_pagos_orden_check/)
  await assert.rejects(sql(`UPDATE compras_pagos SET es_anticipo = true, saldo = 0 WHERE estado IS NULL`), /compras_pagos_orden_check/)
  assert.equal(await sql(`INSERT INTO compras_pagos (proveedor_id, fecha, importe_total, saldo, usuario_id) VALUES (1, '${DIA}', 5, 0, 7)`), 1)

  // Reversión de una aplicación de anticipo (con operación propia): todos sus datos. La del pago directo sólo registra anulada_fecha.
  const otra = '22222222-2222-4222-8222-222222222222'
  await sql(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${otra}', 'x', '${uuid}', 'x')`)
  const tipo = await dbPrevia.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })
  const { id: facturaId } = await dbPrevia.compras_comprobantes.create({ data: {
    proveedor_id: 1, comprobante_tipo_id: tipo.id, punto_venta: 1, numero_comprobante: 1, fecha: dia(DIA), total: '150', saldo: '150', usuario_id: 1,
  } })
  const [{ id: anticipoId }] = await dbPrevia.$queryRawUnsafe(`INSERT INTO compras_pagos
      (proveedor_id, fecha, importe_total, saldo, es_anticipo, estado, tesoreria_id, formulario_id, punto_venta, numero, operador_usuario_id, operacion_id)
    VALUES (1, '${DIA}', 100, 40, true, 'EJECUTADA', 1, 1, 1, 2, '${uuid}', '${otra}') RETURNING id`)
  const [{ id: delAnticipo }] = await dbPrevia.$queryRawUnsafe(`INSERT INTO compras_cc_aplicaciones (proveedor_id, fecha, importe, pago_id, factura_id, operador_usuario_id, operacion_id)
    VALUES (1, '${DIA}', 60, ${anticipoId}, ${facturaId}, '${uuid}', '${uuid}') RETURNING id`)
  const revertir = (cambios = {}) => {
    const v = { anulada_fecha: `'${DIA}'`, anulada_usuario_id: `'${uuid}'`, anulada_motivo: `'error'`, anulacion_operacion_id: `'${otra}'`, ...cambios }
    return sql(`UPDATE compras_cc_aplicaciones SET ${Object.entries(v).map(([k, x]) => `${k} = ${x}`).join(', ')} WHERE id = ${delAnticipo}`)
  }
  const sinDatos = { anulada_usuario_id: 'NULL', anulada_motivo: 'NULL', anulacion_operacion_id: 'NULL' }
  const invalidas = [
    sinDatos, { anulada_usuario_id: 'NULL' }, { anulada_motivo: 'NULL' }, { anulacion_operacion_id: 'NULL' },
    { anulada_fecha: 'NULL' }, { anulada_fecha: `'2026-03-09'` },
  ]
  for (const cambios of invalidas) await assert.rejects(revertir(cambios), /compras_cc_aplicaciones_reversion_check/, JSON.stringify(cambios))
  assert.equal(await revertir(), 1)

  const [{ id: directa }] = await dbPrevia.$queryRawUnsafe(`INSERT INTO compras_cc_aplicaciones (proveedor_id, fecha, importe, pago_id, factura_id)
    SELECT 1, '${DIA}', 60, id, ${facturaId} FROM compras_pagos WHERE estado = 'EJECUTADA' AND NOT es_anticipo RETURNING id`)
  assert.equal(await sql(`UPDATE compras_cc_aplicaciones SET anulada_fecha = '${DIA}' WHERE id = ${directa}`), 1)
})

pg('circuito 21.6: emisión, factura, aplicación, reversión y anulación, con reintentos y saldos en cada paso', async () => {
  const tipo = await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'OrdPago' } })
  const p = await proveedor()
  const c = await cuenta()
  // Sin formulario no se guarda nada; preparar tampoco persiste.
  const sinEfectos = async () => [await db.compras_pagos.count(), await db.compras_tesoreria_operaciones.count()]
  const antes = await sinEfectos()
  await rechaza(ordenes.emitirAnticipo(db, emision(p, c), ctx()), 'SIN_NUMERACION')
  assert.deepEqual(await sinEfectos(), antes)
  await db.compras_formularios.create({ data: { comprobante_tipo_id: tipo.id, prefijo_nro: 2, puesto_emision_id: null } })
  assert.equal((await ordenes.prepararAnticipo(db, p, ctx())).proveedorId, p)
  assert.equal(await ultimoNumero(), 0)

  const pedido = emision(p, c)
  const emitido = await ordenes.emitirAnticipo(db, pedido, ctx())
  const a = emitido.ordenPago
  assert.deepEqual([a.numero, a.modalidad, a.importe, a.disponible, emitido.saldos[0].saldo], ['0002-00000001', 'ANTICIPO', '100.00', '100.00', '900.00'])
  assert.deepEqual([await deuda(p), await db.compras_cc_aplicaciones.count({ where: { pago_id: a.id } })], [-100, 0])

  const f = await factura(p, '150')
  assert.equal(await deuda(p), 50)
  const uno = uso(f, '60')
  const aplicado = await ordenes.aplicar(db, a.id, uno, ctx())
  assert.deepEqual([await saldoFactura(f), await disponible(a), await deuda(p), await saldoCuenta(c)], ['90.000000', '40.00', 50, 900])
  assert.deepEqual([aplicado.movimientos, aplicado.anticipo.disponible, aplicado.factura.saldoExacto, aplicado.aplicacion.operadorUsuarioId], [[], '40.00', '90.000000', u.ana.id])
  assert.deepEqual((await movimientosDe(a)).map((m) => [m.clase, m.importe.toFixed(2)]), [['EGRESO', '100.00']])

  const revertir = reversion({ fecha: '2026-03-12' })
  const revertido = await ordenes.revertirAplicacion(db, aplicado.aplicacion.id, revertir, ctx())
  assert.deepEqual([await saldoFactura(f), await disponible(a), await deuda(p), await saldoCuenta(c)], ['150.000000', '100.00', 50, 900])
  const fila = await db.compras_cc_aplicaciones.findUnique({ where: { id: aplicado.aplicacion.id } })
  assert.deepEqual([fila.importe.toFixed(2), fila.operacion_id, fila.anulada_usuario_id, fila.anulada_motivo, fila.anulacion_operacion_id], ['60.00', uno.operacionId, u.ana.id, 'error', revertir.operacionId])

  // No puede fecharse antes de la reversión que liberó el anticipo.
  await rechaza(ordenes.anular(db, a.id, anulacion({ fecha: '2026-03-11' }), ctx()), 'FECHA_ANTERIOR')
  const baja = anulacion({ fecha: '2026-03-12' })
  const anulado = await ordenes.anular(db, a.id, baja, ctx())
  assert.deepEqual([anulado.ordenPago.estado, anulado.ordenPago.numero, anulado.ordenPago.importe, anulado.ordenPago.disponible], ['ANULADA', a.numero, '100.00', '0.00'])
  assert.deepEqual([await saldoFactura(f), await disponible(a), await deuda(p), await saldoCuenta(c)], ['150.000000', '0.00', 150, 1000])
  const [egreso, inverso] = await movimientosDe(a)
  assert.equal(inverso.movimiento_original_id, egreso.id)
  const cc = await consultarCuentaCorriente(db, p)
  assert.deepEqual(cc.movimientos.map((m) => [m.origen, Number(m.debito), Number(m.credito)]), [['PAGO', 0, 100], ['COMPROBANTE', 150, 0], ['ANULACION_PAGO', 100, 0]])

  const final = await efectos()
  assert.deepEqual(await ordenes.emitirAnticipo(db, pedido, ctx()), emitido)
  assert.deepEqual(await ordenes.aplicar(db, a.id, uno, ctx()), aplicado)
  assert.deepEqual(await ordenes.revertirAplicacion(db, aplicado.aplicacion.id, revertir, ctx()), revertido)
  assert.deepEqual(await ordenes.anular(db, a.id, baja, ctx()), anulado)
  await rechaza(ordenes.aplicar(db, a.id, { ...uno, importe: '1' }, ctx()), 'OPERACION_REUTILIZADA')
  await rechaza(ordenes.revertirAplicacion(db, aplicado.aplicacion.id, { ...revertir, motivo: 'otro' }, ctx()), 'OPERACION_REUTILIZADA')
  await rechaza(ordenes.aplicar(db, a.id, uso(f, '1', { fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')
  await rechaza(ordenes.anular(db, a.id, anulacion({ fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual(await efectos(), final)
})

pg('aplicaciones: total, varias facturas, topes, residuo, elegibilidad, fechas y anulación con aplicaciones vigentes', async () => {
  const p = await proveedor()
  const c = await cuenta()
  const a = await emitir(p, c, '100')
  const chica = await factura(p, '60.005001')
  const posterior = await factura(p, '500', { fecha: dia('2026-03-20') })
  const antes = await efectos()

  await rechaza(ordenes.aplicar(db, a.id, uso(await factura(await proveedor()), '1'), ctx()), 'FACTURA_NO_ELEGIBLE')
  await rechaza(ordenes.aplicar(db, a.id, uso(await factura(p, '10', { estado_integracion: 'PENDIENTE' }), '1'), ctx()), 'FACTURA_NO_ELEGIBLE')
  await rechaza(ordenes.aplicar(db, a.id, uso(chica, '60', { fecha: '2026-03-09' }), ctx()), 'FECHA_ANTERIOR')
  await rechaza(ordenes.aplicar(db, a.id, uso(posterior, '1', { fecha: '2026-03-19' }), ctx()), 'FECHA_ANTERIOR')
  await assert.rejects(ordenes.aplicar(db, a.id, uso(chica, '60.01'), ctx()), (e) => e.code === 'IMPORTE_EXCEDE_SALDO' && e.detalle.maximoAplicable === '60.00')
  await assert.rejects(ordenes.aplicar(db, a.id, uso(posterior, '100.01', { fecha: '2026-03-20' }), ctx()), (e) => e.detalle.maximoAplicable === '100.00')
  for (const importe of ['0', '-1', '0.001', 'NaN']) await rechaza(async () => ordenes.aplicar(db, a.id, uso(chica, importe), ctx()), 'DATO_INVALIDO')
  assert.deepEqual(await efectos(), antes)

  const primera = await ordenes.aplicar(db, a.id, uso(chica, '60.00'), ctx())
  assert.deepEqual([primera.factura.saldoExacto, primera.factura.residuo, primera.factura.maximoPagable], ['0.005001', '0.005001', '0.00'])
  await rechaza(ordenes.aplicar(db, a.id, uso(chica, '0.01'), ctx()), 'IMPORTE_EXCEDE_SALDO')
  const segunda = await ordenes.aplicar(db, a.id, uso(posterior, '40', { fecha: '2026-03-20' }), ctx())
  assert.deepEqual([segunda.anticipo.disponible, await saldoFactura(posterior)], ['0.00', '460.000000'])
  assert.deepEqual(await ordenes.anticiposDisponibles(db, p, ctx()), [])

  await rechaza(ordenes.anular(db, a.id, anulacion({ fecha: '2026-03-25' }), ctx()), 'ANTICIPO_APLICADO')
  await rechaza(ordenes.revertirAplicacion(db, segunda.aplicacion.id, reversion({ fecha: '2026-03-19' }), ctx()), 'FECHA_ANTERIOR')
  await ordenes.revertirAplicacion(db, segunda.aplicacion.id, reversion({ fecha: '2026-03-21' }), ctx())
  await rechaza(ordenes.revertirAplicacion(db, segunda.aplicacion.id, reversion({ fecha: '2026-03-21' }), ctx()), 'ESTADO_INCOMPATIBLE')
  await rechaza(ordenes.anular(db, a.id, anulacion({ fecha: '2026-03-25' }), ctx()), 'ANTICIPO_APLICADO')
  await deuda(p)

  // La aplicación de un pago directo no se revierte por este camino, y el egreso del anticipo no se revierte a mano.
  const directa = await ordenes.confirmar(db, { ...emision(p, c, '10', { fecha: '2026-03-20' }), facturaId: posterior.id }, ctx())
  await rechaza(ordenes.revertirAplicacion(db, directa.ordenPago.aplicacionId, reversion({ fecha: '2026-03-21' }), ctx()), 'NO_ENCONTRADO')
  await rechaza(ordenes.aplicar(db, directa.ordenPago.id, uso(posterior, '1', { fecha: '2026-03-21' }), ctx()), 'NO_ENCONTRADO')
  const [egreso] = await movimientosDe(a)
  await rechaza(fondos.revertirMovimiento(db, egreso.id, reversion({ fecha: '2026-03-21' }), ctx()), 'NO_REVERSIBLE')
  await deuda(p)
})

pg('emisión: caja insuficiente, confirmación bancaria, referencia, permisos, reintentos y otra empresa', async () => {
  const p = await proveedor()
  const caja = await cuenta('CAJA', '50', [u.ana, u.beto])
  const banco = await cuenta('BANCO', '50')
  const antes = await efectos()
  await rechaza(ordenes.emitirAnticipo(db, emision(p, caja, '60'), ctx()), 'SALDO_INSUFICIENTE')
  await rechaza(async () => ordenes.emitirAnticipo(db, emision(p, banco, '60', { medio: 'TRANSFERENCIA' }), ctx()), 'DATO_INVALIDO')
  const transferencia = emision(p, banco, '60', { medio: 'TRANSFERENCIA', referencia: 'CBU' })
  await rechaza(ordenes.emitirAnticipo(db, transferencia, ctx()), 'CONFIRMAR_SALDO_NEGATIVO')
  await rechaza(ordenes.emitirAnticipo(db, emision(999999, caja, '1'), ctx()), 'NO_ENCONTRADO')
  await rechaza(ordenes.emitirAnticipo(db, emision(p, banco, '1', { medio: 'TRANSFERENCIA', referencia: 'r' }), ctx(u.beto)), 'SIN_PERMISO')
  assert.deepEqual(await efectos(), antes)
  assert.equal((await ordenes.emitirAnticipo(db, { ...transferencia, confirmarSaldoNegativo: true }, ctx())).saldos[0].saldo, '-10.00')

  const f = await factura(p)
  const pedido = emision(p, caja, '20')
  for (const [confeccionar, ejecutar] of [[true, false], [false, true]]) {
    await permisos(u.beto, confeccionar, ejecutar)
    await rechaza(ordenes.emitirAnticipo(db, emision(p, caja, '1'), ctx(u.beto)), 'SIN_PERMISO')
  }
  await permisos(u.beto, true, true)
  await rechaza(ordenes.emitirAnticipo(db, emision(p, banco, '1', { medio: 'TRANSFERENCIA', referencia: 'r' }), ctx(u.beto)), 'SIN_AUTORIZACION')
  const hecho = await pedir('beto', 'POST', '/anticipos', pedido)
  assert.equal(hecho.status, 201, hecho.error)
  const id = hecho.ordenPago.id

  // Aplicar y revertir sólo exigen confeccionar y usuario activo, sin autorización en Tesorería.
  await permisos(u.beto, true, false)
  await db.compras_tesorerias_operadores.deleteMany({ where: { usuario_id: u.beto.id } })
  const lista = await pedir('beto', 'GET', `/anticipos?proveedorId=${p}`)
  assert.equal(lista.anticipos.some((x) => x.id === id && x.disponible === '20.00'), true)
  assert.equal((await pedir('beto', 'GET', `/anticipos/preparacion?proveedorId=${p}`)).status, 200)
  const aplicar = uso(f, '5')
  const aplicado = await pedir('beto', 'POST', `/anticipos/${id}/aplicaciones`, aplicar)
  assert.equal(aplicado.status, 201, aplicado.error)
  const revertir = reversion()
  assert.equal((await pedir('beto', 'POST', `/aplicaciones/${aplicado.aplicacion.id}/reversion`, revertir)).status, 201)
  assert.equal((await pedir('beto', 'POST', `/${id}/anulacion`, anulacion())).status, 403)
  await permisos(u.beto, false, true)
  // La emisión ya no tiene autorización en Tesorería, que se comprueba antes que los permisos.
  for (const [ruta, cuerpo, code] of [[`/anticipos/${id}/aplicaciones`, aplicar, 'SIN_PERMISO'], [`/aplicaciones/${aplicado.aplicacion.id}/reversion`, revertir, 'SIN_PERMISO'], ['/anticipos', pedido, 'SIN_AUTORIZACION']]) {
    const r = await pedir('beto', 'POST', ruta, cuerpo)
    assert.deepEqual([r.status, r.code, r.anticipo, r.ordenPago], [403, code, undefined, undefined], ruta)
  }
  await permisos(u.beto, true, true)
  await global.sesUsuario.update({ where: { id: u.beto.id }, data: { activo: false } })
  await rechaza(ordenes.aplicar(db, id, uso(f, '1'), ctx(u.beto)), 'SIN_AUTORIZACION')
  await global.sesUsuario.update({ where: { id: u.beto.id }, data: { activo: true } })
  // Anular exige autorización en la Tesorería original (beto la perdió).
  await rechaza(ordenes.anular(db, id, anulacion(), ctx(u.beto)), 'SIN_AUTORIZACION')
  assert.equal((await pedir('bruno', 'POST', `/anticipos/${id}/aplicaciones`, uso(f, '1'))).status, 403)
  assert.equal(await dbB.compras_pagos.count(), 0)
})

pg('concurrencia: dos aplicaciones sobre el mismo disponible confirman sólo una', async () => {
  const p = await proveedor()
  const a = await emitir(p, await cuenta(), '100')
  const [f1, f2] = [await factura(p), await factura(p)]
  const antes = await efectos()
  unSoloExito(await competir(a.id, [f1, f2].map((f) => (con) => ordenes.aplicar(con, a.id, uso(f, '70'), ctx()))), 'IMPORTE_EXCEDE_SALDO')
  assert.equal(await disponible(a), '30.00')
  assert.deepEqual([await saldoFactura(f1), await saldoFactura(f2)].sort(), ['150.000000', '80.000000'])
  assert.equal((await efectos()).aplicaciones - antes.aplicaciones, 1)
  assert.equal(await deuda(p), 200)
})

pg('concurrencia: dos reversiones de una misma aplicación restituyen una sola vez', async () => {
  const p = await proveedor()
  const a = await emitir(p, await cuenta(), '100')
  const f = await factura(p)
  const { aplicacion } = await ordenes.aplicar(db, a.id, uso(f, '60'), ctx())
  const ganadora = unSoloExito(await competir(a.id, ['2026-03-11', '2026-03-12'].map((fecha) => (con) => ordenes.revertirAplicacion(con, aplicacion.id, reversion({ fecha }), ctx()))), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual([await saldoFactura(f), await disponible(a), await deuda(p)], ['150.000000', '100.00', 50])
  const fila = await db.compras_cc_aplicaciones.findUnique({ where: { id: aplicacion.id } })
  assert.deepEqual([fila.anulacion_operacion_id, fila.anulada_fecha.toISOString().slice(0, 10)], [ganadora.operacionId, ganadora.aplicacion.reversion.fecha])
})

pg('concurrencia: aplicación contra anulación, en los dos órdenes de llegada', async () => {
  for (const aplicaPrimero of [true, false]) {
    const p = await proveedor()
    const c = await cuenta()
    const a = await emitir(p, c, '100')
    const f = await factura(p)
    const actos = [
      (con) => ordenes.aplicar(con, a.id, uso(f, '60'), ctx()),
      (con) => ordenes.anular(con, a.id, anulacion(), ctx()),
    ]
    unSoloExito(await competir(a.id, aplicaPrimero ? actos : [...actos].reverse()), aplicaPrimero ? 'ANTICIPO_APLICADO' : 'ESTADO_INCOMPATIBLE')
    const esperado = aplicaPrimero
      ? { factura: '90.000000', disponible: '40.00', caja: 900, deuda: 50, movimientos: 1, aplicaciones: 1 }
      : { factura: '150.000000', disponible: '0.00', caja: 1000, deuda: 150, movimientos: 2, aplicaciones: 0 }
    assert.deepEqual({
      factura: await saldoFactura(f), disponible: await disponible(a), caja: await saldoCuenta(c), deuda: await deuda(p),
      movimientos: (await movimientosDe(a)).length, aplicaciones: await db.compras_cc_aplicaciones.count({ where: { pago_id: a.id } }),
    }, esperado)
  }
})
