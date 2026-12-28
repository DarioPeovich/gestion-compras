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

// Orden de Pago directa (documento 14, sección 20) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_ORDENPAGO_PG_REAL=1, DATABASE_URL con
// permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/ordenPago.test.mjs
// Crea y destruye SÓLO las bases descartables ses_ordenpago_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227004000_orden_pago_directa'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_ordenpago_a', b: 'ses_ordenpago_b', previa: 'ses_ordenpago_previa', global: 'ses_ordenpago_global' }
const urlDe = (nombre, extra = {}) => {
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  return url.toString()
}
const clienteDe = (nombre, extra) => new PrismaClient({ datasources: { db: { url: urlDe(nombre, extra) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_ORDENPAGO_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const DIA = '2026-03-10'
let admin, global, cadenaPrevia, servidor, url, db, dbB, dbPrevia, ordenes, fondos, proveedor, tipoFactura, numeroFactura = 0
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

// Cada escenario usa su propia Tesorería, cuenta y factura.
const tesoreria = async (operadores = [u.ana], responsable = u.ana) =>
  (await db.compras_tesorerias.create({
    data: { nombre: 'T', responsable_usuario_id: responsable?.id ?? null, operadores: { create: operadores.map((o) => ({ usuario_id: o.id })) } },
  })).id
const cuenta = async (tipo = 'CAJA', saldo = '1000', tesoreriaId) => {
  const tid = tesoreriaId ?? await tesoreria()
  const { id } = await db.compras_cuentas_financieras.create({ data: { tesoreria_id: tid, nombre: tipo, tipo, medios: { create: { medio: tipo === 'CAJA' ? 'EFECTIVO' : 'TRANSFERENCIA' } } } })
  if (saldo !== null) await fondos.registrarApertura(db, id, { operacionId: randomUUID(), saldo, fecha: DIA }, ctx())
  return { id, tesoreriaId: tid }
}
const factura = async (total = '100', datos = {}) => db.compras_comprobantes.create({ data: {
  proveedor_id: datos.proveedor_id ?? proveedor, comprobante_tipo_id: tipoFactura, punto_venta: 1, numero_comprobante: ++numeroFactura,
  fecha: new Date(`${DIA}T00:00:00Z`), total, saldo: total, usuario_id: 1, ...datos,
} })
const otroProveedor = async () => (await db.compras_proveedores.create({ data: { razon_social: 'Otro' } })).id
const pago = (f, c, importe = '60', extra = {}) => ({
  operacionId: randomUUID(), proveedorId: f.proveedor_id, facturaId: f.id, tesoreriaId: c.tesoreriaId, cuentaId: c.id, medio: 'EFECTIVO', importe, fecha: DIA, ...extra,
})
const anulacion = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'error', tipo: 'DEVOLUCION_RECIBIDA', ...extra })
const saldoFactura = async (f) => (await db.compras_comprobantes.findUnique({ where: { id: f.id } })).saldo.toFixed(6)
const saldoCuenta = async (c) => (await db.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: c.id } }))
  .reduce((s, m) => s + (m.sentido === 'ENTRADA' ? 1 : -1) * Number(m.importe), 0)
const ultimoNumero = async () => Number((await db.compras_formularios.findFirst({ where: { compras_comprobantes_tipo: { descrip_abrev: 'OrdPago' } } }))?.ultimo_numero)
const huellaDeEfectos = async () => ({
  pagos: await db.compras_pagos.count(), medios: await db.compras_pagos_medios.count(), aplicaciones: await db.compras_cc_aplicaciones.count(),
  movimientos: await db.compras_tesoreria_movimientos.count(), operaciones: await db.compras_tesoreria_operaciones.count(), numero: await ultimoNumero(),
})
const pedir = async (quien, metodo, ruta, cuerpo) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json' }, body: cuerpo && JSON.stringify(cuerpo) })
  return { status: r.status, ...(await r.json()) }
}
const permisos = (usuario, confeccionar, ejecutar) => ordenes.asignarPermisos(db, usuario.id, { confeccionar, ejecutar }, empresas.a)

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-ordenpago-cadena-'))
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
  for (const [login, empresa, rol] of [['ana', 'a', 'USUARIO'], ['beto', 'a', 'USUARIO'], ['jefa', 'a', 'ADMIN_EMPRESA'], ['bruno', 'b', 'USUARIO'], ['jefeb', 'b', 'ADMIN_EMPRESA']]) {
    u[login] = await global.sesUsuario.create({ data: { login, rol, empresaId: empresas[empresa] } })
  }
  proveedor = (await db.compras_proveedores.create({ data: { razon_social: 'Proveedor' } })).id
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

pg('migración: base nueva igual al esquema y base anterior con sus pagos intactos', async () => {
  const diferencia = prisma(['migrate', 'diff', '--from-url', urlDe(BASES.a), '--to-schema-datamodel', join(PRISMA, 'schema.prisma'), '--script'], {})
  assert.doesNotMatch(diferencia, /compras_(pagos|cc_aplicaciones|ordenes_pago|tesoreria)/, diferencia)

  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_proveedores (id, razon_social) VALUES (1, 'p')`)
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_pagos (proveedor_id, fecha, importe_total, saldo, usuario_id) VALUES (1, '${DIA}', 10.005, 10.005, 7)`)
  const leer = () => dbPrevia.$queryRawUnsafe('SELECT id, proveedor_id, fecha, importe_total::text AS total, saldo::text AS saldo, usuario_id FROM compras_pagos')
  const antes = await leer()
  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await leer(), antes)
  assert.equal(await dbPrevia.compras_ordenes_pago_permisos.count(), 0)
  assert.equal((await dbPrevia.compras_pagos.findFirst()).estado, null)
})

pg('pago parcial, pago total y anulación: saldos, numeración, historial, Cuenta Corriente y reintentos', async () => {
  const proveedorId = await otroProveedor()
  const f = await factura('100', { proveedor_id: proveedorId })
  const c = await cuenta('CAJA', '1000')
  // Sin formulario activo no se guarda nada ni se consume numeración.
  const antes = await huellaDeEfectos()
  await rechaza(ordenes.confirmar(db, pago(f, c), ctx()), 'SIN_NUMERACION')
  assert.deepEqual(await huellaDeEfectos(), antes)
  const tipo = await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'OrdPago' } })
  await db.compras_formularios.create({ data: { comprobante_tipo_id: tipo.id, prefijo_nro: 3, puesto_emision_id: null } })

  assert.deepEqual((await ordenes.facturasElegibles(db, proveedorId, ctx())).map((x) => [x.id, x.maximoPagable]), [[f.id, '100.00']])
  const preparada = await huellaDeEfectos()
  assert.equal((await ordenes.preparar(db, f.id, ctx())).saldoExacto, '100.000000')
  assert.deepEqual(await huellaDeEfectos(), preparada, 'preparar no persiste, no reserva ni numera')

  const primero = pago(f, c, '60')
  const uno = await ordenes.confirmar(db, primero, ctx())
  assert.deepEqual([uno.ordenPago.numero, uno.ordenPago.estado, uno.ordenPago.factura.saldoExacto, uno.saldos[0].saldo], ['0003-00000001', 'EJECUTADA', '40.000000', '940.00'])
  const fila = await db.compras_pagos.findUnique({ where: { id: uno.ordenPago.id }, include: { compras_pagos_medios: true, compras_cc_aplicaciones: true, movimientos: true } })
  assert.deepEqual([fila.usuario_id, fila.operador_usuario_id, fila.tesoreria_id, fila.saldo.toFixed(2), fila.importe_total.toFixed(2)], [null, u.ana.id, c.tesoreriaId, '0.00', '60.00'])
  assert.deepEqual([fila.compras_pagos_medios[0].importe, fila.compras_cc_aplicaciones[0].importe, fila.movimientos[0].importe].map((x) => x.toFixed(2)), ['60.00', '60.00', '60.00'])
  const despuesDeUno = await huellaDeEfectos()
  assert.deepEqual(await ordenes.confirmar(db, primero, ctx()), uno)
  await rechaza(ordenes.confirmar(db, { ...primero, importe: '10' }, ctx()), 'OPERACION_REUTILIZADA')
  assert.deepEqual(await huellaDeEfectos(), despuesDeUno)
  await rechaza(fondos.revertirMovimiento(db, fila.movimientos[0].id, { operacionId: randomUUID(), fecha: DIA, motivo: 'x' }, ctx()), 'NO_REVERSIBLE')

  const dos = await ordenes.confirmar(db, pago(f, c, '40'), ctx())
  assert.deepEqual([dos.ordenPago.numero, await saldoFactura(f), await saldoCuenta(c)], ['0003-00000002', '0.000000', 900])
  let cc = await consultarCuentaCorriente(db, proveedorId)
  assert.deepEqual([cc.saldoGeneral, cc.saldoDocumentos, cc.coinciden], ['0.000000', '0.000000', true])

  await rechaza(ordenes.anular(db, uno.ordenPago.id, anulacion({ fecha: '2026-03-09' }), ctx()), 'FECHA_ANTERIOR')
  const pedido = anulacion({ fecha: '2026-03-15', tipo: 'REGISTRO_ERRONEO' })
  const anulada = await ordenes.anular(db, uno.ordenPago.id, pedido, ctx())
  assert.deepEqual([anulada.ordenPago.estado, anulada.ordenPago.numero, anulada.ordenPago.factura.saldoExacto, anulada.saldos[0].saldo], ['ANULADA', '0003-00000001', '60.000000', '960.00'])
  assert.deepEqual([anulada.movimientos[0].clase, anulada.movimientos[0].movimientoOriginalId], ['REVERSION', fila.movimientos[0].id])
  const despuesDeAnular = await huellaDeEfectos()
  assert.deepEqual(await ordenes.anular(db, uno.ordenPago.id, pedido, ctx()), anulada)
  assert.deepEqual(await ordenes.confirmar(db, primero, ctx()), uno, 'el reintento del pago devuelve lo guardado aunque la orden esté anulada')
  await rechaza(ordenes.anular(db, uno.ordenPago.id, anulacion({ fecha: '2026-03-15' }), ctx()), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual(await huellaDeEfectos(), despuesDeAnular)

  const aplicacion = await db.compras_cc_aplicaciones.findFirst({ where: { pago_id: uno.ordenPago.id } })
  assert.equal(aplicacion.anulada_fecha.toISOString().slice(0, 10), '2026-03-15')
  cc = await consultarCuentaCorriente(db, proveedorId)
  assert.deepEqual(cc.movimientos.map((m) => [m.descripcion, m.fecha, Number(m.debito), Number(m.credito), Number(m.saldo)]).slice(1), [
    ['Orden de Pago 0003-00000001', DIA, 0, 60, 40],
    ['Orden de Pago 0003-00000002', DIA, 0, 40, 0],
    ['Anulación Orden de Pago 0003-00000001', '2026-03-15', 60, 0, 60],
  ])
  assert.deepEqual([cc.saldoGeneral, cc.saldoDocumentos, cc.coinciden, await saldoFactura(f)], ['60.000000', '60.000000', true, '60.000000'])
})

pg('medios: transferencia con referencia, caja insuficiente y confirmación bancaria', async () => {
  const caja = await cuenta('CAJA', '50')
  const banco = await cuenta('BANCO', '50', caja.tesoreriaId)
  const f = await factura('100')
  const antes = await huellaDeEfectos()
  await rechaza(ordenes.confirmar(db, pago(f, caja, '60', { confirmarSaldoNegativo: true }), ctx()), 'SALDO_INSUFICIENTE')
  await rechaza(async () => ordenes.confirmar(db, pago(f, banco, '60', { medio: 'TRANSFERENCIA' }), ctx()), 'DATO_INVALIDO')
  await rechaza(ordenes.confirmar(db, pago(f, banco, '10'), ctx()), 'DATO_INVALIDO')
  await rechaza(ordenes.confirmar(db, pago(f, caja, '10', { medio: 'TRANSFERENCIA', referencia: 'r' }), ctx()), 'DATO_INVALIDO')
  for (const importe of ['0', '-1', '1.001', 'NaN']) await rechaza(async () => ordenes.confirmar(db, pago(f, caja, importe), ctx()), 'DATO_INVALIDO')
  const transferencia = pago(f, banco, '60', { medio: 'TRANSFERENCIA', referencia: 'CBU 123' })
  await rechaza(ordenes.confirmar(db, transferencia, ctx()), 'CONFIRMAR_SALDO_NEGATIVO')
  assert.deepEqual(await huellaDeEfectos(), antes)
  const hecha = await ordenes.confirmar(db, { ...transferencia, confirmarSaldoNegativo: true }, ctx())
  assert.deepEqual([hecha.ordenPago.medio, hecha.ordenPago.referencia, hecha.saldos[0].saldo], ['TRANSFERENCIA', 'CBU 123', '-10.00'])
})

pg('elegibilidad y residuo: factura no definitiva, proveedor ajeno, máximo pagable y menos de un centavo', async () => {
  const c = await cuenta()
  const antes = await huellaDeEfectos()
  const pendiente = await factura('100', { estado_integracion: 'PENDIENTE' })
  await rechaza(ordenes.confirmar(db, pago(pendiente, c), ctx()), 'FACTURA_NO_ELEGIBLE')
  await rechaza(ordenes.preparar(db, pendiente.id, ctx()), 'FACTURA_NO_ELEGIBLE')
  const nota = await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'NDInt_Cmp' } })
  await rechaza(ordenes.confirmar(db, pago(await factura('100', { comprobante_tipo_id: nota.id }), c), ctx()), 'FACTURA_NO_ELEGIBLE')
  const buena = await factura('100.005001')
  await rechaza(ordenes.confirmar(db, { ...pago(buena, c), proveedorId: await otroProveedor() }, ctx()), 'FACTURA_NO_ELEGIBLE')
  await assert.rejects(ordenes.confirmar(db, pago(buena, c, '100.01'), ctx()), (e) => e.code === 'IMPORTE_EXCEDE_SALDO' && e.detalle.maximoPagable === '100.00' && e.detalle.residuo === '0.005001')
  assert.deepEqual(await huellaDeEfectos(), antes)

  const pagada = await ordenes.confirmar(db, pago(buena, c, '100.00'), ctx())
  assert.deepEqual(pagada.ordenPago.factura, { saldoExacto: '0.005001', maximoPagable: '0.00', residuo: '0.005001' })
  assert.equal(await saldoFactura(buena), '0.005001')
  assert.equal((await ordenes.preparar(db, buena.id, ctx())).maximoPagable, '0.00')
  await rechaza(ordenes.confirmar(db, pago(buena, c, '0.01'), ctx()), 'IMPORTE_EXCEDE_SALDO')
})

pg('permisos: asignación por ADMIN_EMPRESA, ambos para confirmar, autorización, responsable, reintentos y otra empresa', async () => {
  const c = await cuenta('CAJA', '1000', await tesoreria([u.ana, u.beto]))
  const f = await factura('100')
  assert.equal((await pedir('ana', 'PUT', `/permisos/${u.beto.id}`, { confeccionar: true, ejecutar: true })).status, 403, 'el permiso no lo da un usuario común')
  assert.equal((await pedir('jefa', 'PUT', `/permisos/${u.bruno.id}`, { confeccionar: true, ejecutar: false })).status, 400, 'usuario de otra empresa')
  assert.equal((await pedir('jefeb', 'PUT', `/permisos/${u.ana.id}`, { confeccionar: true, ejecutar: true })).status, 400)

  await rechaza(ordenes.confirmar(db, pago(f, c), ctx(u.jefa)), 'SIN_PERMISO')
  for (const [confeccionar, ejecutar] of [[true, false], [false, true]]) {
    assert.equal((await pedir('jefa', 'PUT', `/permisos/${u.beto.id}`, { confeccionar, ejecutar })).status, 200)
    const r = await pedir('beto', 'POST', '/', pago(f, c))
    assert.deepEqual([r.status, r.code], [403, 'SIN_PERMISO'])
  }
  assert.equal((await pedir('beto', 'GET', `/preparacion?facturaId=${f.id}`)).status, 403, 'preparar exige confeccionar')
  await permisos(u.beto, true, true)
  const ajena = await cuenta('CAJA', '1000')
  await rechaza(ordenes.confirmar(db, pago(f, ajena), ctx(u.beto)), 'SIN_AUTORIZACION')
  await rechaza(ordenes.confirmar(db, { ...pago(f, c), tesoreriaId: ajena.tesoreriaId }, ctx()), 'CUENTA_DE_OTRA_TESORERIA')
  await db.compras_tesorerias.update({ where: { id: c.tesoreriaId }, data: { responsable_usuario_id: null } })
  await rechaza(ordenes.confirmar(db, pago(f, c), ctx(u.beto)), 'SIN_RESPONSABLE')
  await db.compras_tesorerias.update({ where: { id: c.tesoreriaId }, data: { responsable_usuario_id: u.ana.id } })

  const pedido = pago(f, c)
  const hecho = await pedir('beto', 'POST', '/', pedido)
  assert.equal(hecho.status, 201, hecho.error)
  assert.equal((await pedir('bruno', 'POST', '/', pedido)).status >= 400, true)
  assert.equal(await dbB.compras_pagos.count(), 0)
  assert.equal((await pedir('bruno', 'POST', `/${hecho.ordenPago.id}/anulacion`, anulacion())).status, 403)

  // Anular sólo exige ejecutar.
  await permisos(u.beto, false, true)
  const sinConfeccionar = await pedir('beto', 'POST', '/', pedido)
  assert.deepEqual([sinConfeccionar.status, sinConfeccionar.code, sinConfeccionar.ordenPago, sinConfeccionar.saldos], [403, 'SIN_PERMISO', undefined, undefined])
  const baja = anulacion()
  const anulada = await pedir('beto', 'POST', `/${hecho.ordenPago.id}/anulacion`, baja)
  assert.equal(anulada.status, 201, anulada.error)
  assert.deepEqual(await pedir('beto', 'POST', `/${hecho.ordenPago.id}/anulacion`, baja), anulada)
  await db.compras_tesorerias_operadores.delete({ where: { tesoreria_id_usuario_id: { tesoreria_id: c.tesoreriaId, usuario_id: u.beto.id } } })
  const sinAcceso = await pedir('beto', 'POST', `/${hecho.ordenPago.id}/anulacion`, baja)
  assert.deepEqual([sinAcceso.status, sinAcceso.code, sinAcceso.ordenPago], [403, 'SIN_AUTORIZACION', undefined])
  await permisos(u.beto, false, false)
  assert.equal((await pedir('jefa', 'GET', '/permisos')).permisos.some((p) => p.usuarioId === u.beto.id), false)
})

pg('un fallo al registrar el egreso no deja pago, aplicación, saldo ni número consumido', async () => {
  const c = await cuenta()
  const f = await factura('100')
  const antes = await huellaDeEfectos()
  await db.$executeRawUnsafe(`CREATE FUNCTION falla_egreso() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla provocada'; END $$`)
  await db.$executeRawUnsafe(`CREATE TRIGGER falla_egreso BEFORE INSERT ON compras_tesoreria_movimientos FOR EACH ROW WHEN (NEW.pago_id IS NOT NULL) EXECUTE FUNCTION falla_egreso()`)
  const pedido = pago(f, c)
  try {
    await assert.rejects(ordenes.confirmar(db, pedido, ctx()), /falla provocada/)
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER falla_egreso ON compras_tesoreria_movimientos')
    await db.$executeRawUnsafe('DROP FUNCTION falla_egreso()')
  }
  assert.deepEqual(await huellaDeEfectos(), antes)
  assert.deepEqual([await saldoFactura(f), await saldoCuenta(c)], ['100.000000', 1000])
  // La identidad no quedó consumida y el número siguiente es el que correspondía.
  assert.equal((await ordenes.confirmar(db, pedido, ctx())).ordenPago.numero, `0003-${String(antes.numero + 1).padStart(8, '0')}`)
})

// Los actos corren en conexiones independientes mientras una tercera retiene una fila; se libera cuando PostgreSQL muestra a ambos esperando.
const bloqueoFactura = (id) => `SELECT id FROM compras_comprobantes WHERE id = ${id} FOR UPDATE`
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
      assert.ok(intento < 100, `sólo ${n} actos quedaron esperando`)
      await new Promise((r) => setTimeout(r, 50))
    }
  }, { timeout: 20_000 })
  return resultados
}

pg('concurrencia: dos pagos de $70 sobre una factura de $100 desde cajas distintas confirman sólo uno', async () => {
  const uno = await cuenta()
  const dos = await cuenta()
  const f = await factura('100')
  const antes = await huellaDeEfectos()
  const resultados = await competir(bloqueoFactura(f.id), [uno, dos].map((c) => (con) => ordenes.confirmar(con, pago(f, c, '70'), ctx())))
  assert.deepEqual(resultados.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, 'IMPORTE_EXCEDE_SALDO')
  const despues = await huellaDeEfectos()
  assert.deepEqual([despues.pagos - antes.pagos, despues.aplicaciones - antes.aplicaciones, despues.movimientos - antes.movimientos, despues.numero - antes.numero], [1, 1, 1, 1])
  assert.deepEqual([await saldoFactura(f), await saldoCuenta(uno) + await saldoCuenta(dos)], ['30.000000', 1930])

  // La misma identidad en paralelo devuelve un único resultado.
  const otra = await factura('100')
  const pedido = pago(otra, uno, '70')
  const repetidos = await competir(bloqueoFactura(otra.id), [1, 2].map(() => (con) => ordenes.confirmar(con, pedido, ctx())))
  assert.deepEqual(repetidos.map((r) => r.status), ['fulfilled', 'fulfilled'])
  assert.deepEqual(repetidos[0].value, repetidos[1].value)
  assert.equal(await saldoFactura(otra), '30.000000')
})

pg('fecha del pago: se rechaza la anterior a la factura sin efectos y se admite la misma', async () => {
  const c = await cuenta('CAJA', '1000')
  const f = await factura('100', { fecha: new Date('2026-03-12T00:00:00Z') })
  const antes = await huellaDeEfectos()
  await rechaza(ordenes.confirmar(db, pago(f, c, '60', { fecha: '2026-03-11' }), ctx()), 'FECHA_ANTERIOR')
  assert.deepEqual(await huellaDeEfectos(), antes)
  assert.deepEqual([await saldoFactura(f), await saldoCuenta(c)], ['100.000000', 1000])

  const hecha = await ordenes.confirmar(db, pago(f, c, '60', { fecha: '2026-03-12' }), ctx())
  assert.deepEqual([hecha.ordenPago.fecha, await saldoFactura(f), await saldoCuenta(c)], ['2026-03-12', '40.000000', 940])
  assert.equal(await ultimoNumero(), antes.numero + 1)
})

pg('concurrencia: dos anulaciones de la misma orden con identidades distintas confirman sólo una', async () => {
  const c = await cuenta('CAJA', '1000')
  const f = await factura('100')
  const { ordenPago } = await ordenes.confirmar(db, pago(f, c, '60'), ctx())
  const pedidos = [anulacion({ fecha: '2026-03-15' }), anulacion({ fecha: '2026-03-16' })]
  const antes = await huellaDeEfectos()
  const resultados = await competir(`SELECT id FROM compras_pagos WHERE id = ${ordenPago.id} FOR UPDATE`,
    pedidos.map((pedido) => (con) => ordenes.anular(con, ordenPago.id, pedido, ctx())))
  assert.deepEqual(resultados.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(resultados.find((r) => r.status === 'rejected').reason.code, 'ESTADO_INCOMPATIBLE')

  const ganadora = resultados.find((r) => r.status === 'fulfilled').value
  const despues = await huellaDeEfectos()
  assert.deepEqual([despues.movimientos - antes.movimientos, despues.operaciones - antes.operaciones, despues.aplicaciones - antes.aplicaciones], [1, 1, 0])
  assert.equal(await db.compras_tesoreria_movimientos.count({ where: { pago_id: ordenPago.id, clase: 'REVERSION' } }), 1)
  assert.deepEqual([await saldoFactura(f), await saldoCuenta(c)], ['100.000000', 1000])
  const aplicaciones = await db.compras_cc_aplicaciones.findMany({ where: { pago_id: ordenPago.id } })
  const orden = await db.compras_pagos.findUnique({ where: { id: ordenPago.id } })
  const fecha = ganadora.ordenPago.anulacion.fecha
  assert.deepEqual(aplicaciones.map((a) => a.anulada_fecha?.toISOString().slice(0, 10)), [fecha])
  assert.deepEqual([orden.estado, orden.anulacion_operacion_id, orden.anulacion_fecha.toISOString().slice(0, 10)], ['ANULADA', ganadora.operacionId, fecha])
})
