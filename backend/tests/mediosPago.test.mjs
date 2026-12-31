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
import { crearControladoresTesorerias } from '../src/controllers/tesorerias.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import requerirAdminEmpresa from '../src/middleware/requerirAdminEmpresa.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterTesorerias } from '../src/routes/tesorerias.routes.js'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { inicializarTesoreria } from '../src/services/inicializacionTesoreria.js'
import { crearServicioOrdenesPago } from '../src/services/ordenesPagoService.js'
import { crearServicioTesoreria } from '../src/services/tesoreriaAdministracionService.js'
import { crearServicioMovimientosTesoreria } from '../src/services/tesoreriaMovimientosService.js'

// Orden de Pago con múltiples medios (documento 14, sección 25) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_ORDENPAGO_PG_REAL=1,
// DATABASE_URL con permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/mediosPago.test.mjs
// Crea y destruye SÓLO las bases descartables ses_medios_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261228001000_medios_pago_multiples'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_medios_a', previa: 'ses_medios_previa', global: 'ses_medios_global' }
const urlDe = (nombre, extra = {}) => {
  const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v)
  return url.toString()
}
const clienteDe = (nombre, extra) => new PrismaClient({ datasources: { db: { url: urlDe(nombre, extra) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_ORDENPAGO_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)

const DIA = '2026-03-10'
let admin, global, cadenaPrevia, servidor, url, db, dbPrevia, ordenes, fondos, administracion, tipoFactura, tipoNota, empresa, numeroFactura = 0
const u = {}
const conexiones = []

const prisma = (argumentos, variables) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), ...argumentos], { env: { ...process.env, ...variables }, encoding: 'utf8' })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const migrar = (base, schema = join(PRISMA, 'schema.prisma')) => prisma(['migrate', 'deploy', '--schema', schema], { DATABASE_URL: urlDe(base) })
const ctx = () => ({ usuarioId: u.ana.id, empresaId: u.ana.empresaId })
const rechaza = (promesa, code, revisar) => assert.rejects(promesa, (e) => { assert.equal(e.code, code, e.message); revisar?.(e.detalle); return true })
const dia = (fecha) => new Date(`${fecha}T00:00:00Z`)

const numerador = async (base) => base.compras_formularios.create({ data: {
  comprobante_tipo_id: (await base.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'OrdPago' } })).id, prefijo_nro: 3, puesto_emision_id: null,
} })
const tesoreria = async (base = db) => (await base.compras_tesorerias.create({
  data: { nombre: 'T', responsable_usuario_id: u.ana.id, operadores: { create: { usuario_id: u.ana.id } } },
})).id
// El alta por la administración aplica el medio predeterminado.
const cuenta = async (tipo = 'CAJA', saldo = '1000', tesoreriaId) => {
  const t = tesoreriaId ?? await tesoreria()
  const { id } = await administracion.crearCuenta(db, t, { nombre: tipo, tipo })
  await fondos.registrarApertura(db, id, { operacionId: randomUUID(), saldo, fecha: DIA }, ctx())
  return { id, tesoreriaId: t }
}
const proveedor = async () => (await db.compras_proveedores.create({ data: { razon_social: 'P' } })).id
const comprobante = async (proveedorId, total, tipo = tipoFactura) => db.compras_comprobantes.create({ data: {
  proveedor_id: proveedorId, comprobante_tipo_id: tipo, punto_venta: 1, numero_comprobante: ++numeroFactura, fecha: dia(DIA), total, saldo: total, usuario_id: 1,
} })
const fila = (tipo, documento, importe, saldo = importe) => ({ tipo, id: documento.id, importe, saldo })
const efectivo = (c, importe) => ({ medio: 'EFECTIVO', cuentaId: c.id, importe })
const transferencia = (c, importe, referencia = 'TRF-1') => ({ medio: 'TRANSFERENCIA', cuentaId: c.id, importe, referencia })
// Un proveedor con una factura por `total` y el pedido que la paga con los medios indicados.
const pedido = async (total, tesoreriaId, medios, extra = {}) => {
  const proveedorId = await proveedor()
  const factura = await comprobante(proveedorId, total)
  return { factura, proveedorId, cuerpo: { operacionId: randomUUID(), proveedorId, debitos: [fila('FACTURA', factura, total)], creditos: [], tesoreriaId, medios, fecha: DIA, ...extra } }
}
const pagar = (cuerpo, base = db) => ordenes.confirmarConjunta(base, cuerpo, ctx())
const anulacion = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'devuelto', tipo: 'DEVOLUCION_RECIBIDA', ...extra })
const anular = (confirmacionId, cuerpo, base = db) => ordenes.anularConjunta(base, confirmacionId, cuerpo, ctx())

const saldoCuenta = async (c, base = db) => (await base.compras_tesoreria_movimientos.findMany({ where: { cuenta_id: c.id } }))
  .reduce((s, m) => s + (m.sentido === 'ENTRADA' ? 1 : -1) * Number(m.importe), 0)
const saldoFactura = async (f, base = db) => (await base.compras_comprobantes.findUnique({ where: { id: f.id } })).saldo.toFixed(2)
const ultimoNumero = async () => Number((await db.compras_formularios.findFirst()).ultimo_numero)
const efectos = async () => ({
  pagos: await db.compras_pagos.count(), medios: await db.compras_pagos_medios.count(), aplicaciones: await db.compras_cc_aplicaciones.count(),
  movimientos: await db.compras_tesoreria_movimientos.count(), operaciones: await db.compras_tesoreria_operaciones.count(), numero: await ultimoNumero(),
})
const habilitaciones = async (base, cuentaId) => (await base.compras_cuentas_medios_pago.findMany({ where: cuentaId ? { cuenta_id: cuentaId } : {}, orderBy: { cuenta_id: 'asc' } }))
  .map((m) => `${m.cuenta_id}:${m.medio}`)
const pedir = async (quien, metodo, ruta) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien } })
  return { status: r.status, ...(await r.json()) }
}

// Los actos corren en conexiones independientes mientras otra retiene una fila; se libera cuando PostgreSQL muestra a todos esperando.
const competir = async (tabla, id, actos) => {
  const conexionesActos = actos.map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  const retenedor = clienteDe(BASES.a, { connection_limit: '1' })
  conexiones.push(retenedor, ...conexionesActos)
  await Promise.all([retenedor, ...conexionesActos].map((c) => c.$connect()))
  const promesas = []
  await retenedor.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM ${tabla} WHERE id = ${id} FOR UPDATE`)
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

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  for (const base of Object.values(BASES)) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  }
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-medios-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const m of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (m.isDirectory() && m.name >= MIGRACION) rmSync(join(cadenaPrevia, 'migrations', m.name), { recursive: true })
  }
  assert.match(migrar(BASES.a), new RegExp(MIGRACION))
  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  prisma(['migrate', 'deploy', '--schema', join(PRISMA, 'global', 'schema.prisma')], { SES_GLOBAL_DATABASE_URL: urlDe(BASES.global) })
  db = clienteDe(BASES.a); dbPrevia = clienteDe(BASES.previa)
  global = new PrismaGlobal({ datasources: { db: { url: urlDe(BASES.global) } } })
  ordenes = crearServicioOrdenesPago({ usuarios: global })
  fondos = crearServicioMovimientosTesoreria({ usuarios: global })
  administracion = crearServicioTesoreria({ usuarios: global })
  empresa = (await global.sesEmpresa.create({ data: { razonSocial: 'a', cuit: '30000000001', postgresDatabase: BASES.a, windevApiUrl: 'http://windev.invalid' } })).id
  u.ana = await global.sesUsuario.create({ data: { login: 'ana', rol: 'ADMIN_EMPRESA', empresaId: empresa } })
  u.beto = await global.sesUsuario.create({ data: { login: 'beto', rol: 'USUARIO', empresaId: empresa } })
  tipoFactura = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })).id
  tipoNota = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'NCCmp_' } } })).id
  await numerador(db)
  await ordenes.asignarPermisos(db, u.ana.id, { confeccionar: true, ejecutar: true }, empresa)

  const app = express()
  app.use(express.json())
  app.use('/api/tesorerias', crearRouterTesorerias({
    autenticar: (req, res, next) => { const q = u[req.headers['x-usuario']]; req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol }; next() },
    contexto: crearResolverContextoEmpresa({ db: global, env: {} }),
    exigirAdmin: requerirAdminEmpresa,
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma: () => db }),
    controladores: crearControladoresTesorerias({ servicio: administracion }),
  }))
  app.use(errorHandler)
  await new Promise((resolve) => { servidor = app.listen(0, '127.0.0.1', resolve) })
  url = `http://127.0.0.1:${servidor.address().port}/api/tesorerias`
})

after(async () => {
  if (!HABILITADO) return
  servidor?.close()
  await Promise.all([db, dbPrevia, global, ...conexiones].map((c) => c?.$disconnect()))
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
})

// Órdenes anteriores escritas como las dejaba el esquema previo: egreso con pago y sin línea de medio.
const ordenAnterior = async ({ proveedorId, factura, c, numero, tipo }) => {
  const operacionId = randomUUID()
  const { id: formularioId } = await dbPrevia.compras_formularios.findFirst()
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${operacionId}', '${tipo}', '${u.ana.id}', 'x')`)
  const pago = await dbPrevia.compras_pagos.create({ data: {
    proveedor_id: proveedorId, fecha: dia(DIA), importe_total: '100', saldo: 0, estado: 'EJECUTADA', tesoreria_id: c.tesoreriaId, formulario_id: formularioId,
    punto_venta: 3, numero, operador_usuario_id: u.ana.id, operacion_id: operacionId,
    compras_pagos_medios: { create: { medio: 'EFECTIVO', importe: '100', cuenta_id: c.id } },
  } })
  await dbPrevia.compras_cc_aplicaciones.create({ data: {
    proveedor_id: proveedorId, pago_id: pago.id, factura_id: factura.id, importe: '100', fecha: dia(DIA),
    ...(tipo === 'CONFIRMACION_CONJUNTA' ? { operacion_id: operacionId, operador_usuario_id: u.ana.id } : {}),
  } })
  await dbPrevia.compras_comprobantes.update({ where: { id: factura.id }, data: { saldo: 0 } })
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_tesoreria_movimientos (operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto, pago_id)
    VALUES ('${operacionId}', ${c.id}, 'EGRESO', 'SALIDA', 100, '${DIA}', '${u.ana.id}', 'x', ${pago.id})`)
  return { id: pago.id, operacionId }
}

pg('transición: habilita el medio compatible una sola vez y las órdenes anteriores se anulan con su trazabilidad', async () => {
  const t = await tesoreria(dbPrevia)
  const alta = async (tipo) => ({ id: (await dbPrevia.compras_cuentas_financieras.create({ data: { tesoreria_id: t, nombre: tipo, tipo } })).id, tesoreriaId: t })
  const [caja, banco] = [await alta('CAJA'), await alta('BANCO')]
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('00000000-0000-0000-0000-000000000001', 'APERTURA', '${u.ana.id}', 'x')`)
  await dbPrevia.$executeRawUnsafe(`INSERT INTO compras_tesoreria_movimientos (operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto)
    VALUES ('00000000-0000-0000-0000-000000000001', ${caja.id}, 'SALDO_INICIAL', 'ENTRADA', 500, '${DIA}', '${u.ana.id}', 'x')`)
  await numerador(dbPrevia)
  await dbPrevia.compras_ordenes_pago_permisos.create({ data: { usuario_id: u.ana.id, confeccionar: true, ejecutar: true } })
  const proveedorId = (await dbPrevia.compras_proveedores.create({ data: { razon_social: 'P' } })).id
  const factura = async (numero) => dbPrevia.compras_comprobantes.create({ data: {
    proveedor_id: proveedorId, comprobante_tipo_id: tipoFactura, punto_venta: 1, numero_comprobante: numero, fecha: dia(DIA), total: '100', saldo: '100', usuario_id: 1,
  } })
  const [f1, f2] = [await factura(1), await factura(2)]
  const directa = await ordenAnterior({ proveedorId, factura: f1, c: caja, numero: 1, tipo: 'ORDEN_PAGO' })
  const conjunta = await ordenAnterior({ proveedorId, factura: f2, c: caja, numero: 2, tipo: 'CONFIRMACION_CONJUNTA' })
  const antes = await dbPrevia.$queryRawUnsafe('SELECT id, operacion_id, pago_id, clase, importe::text FROM compras_tesoreria_movimientos ORDER BY id')

  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await habilitaciones(dbPrevia), [`${caja.id}:EFECTIVO`, `${banco.id}:TRANSFERENCIA`])
  assert.deepEqual(await dbPrevia.$queryRawUnsafe('SELECT id, operacion_id, pago_id, clase, importe::text FROM compras_tesoreria_movimientos ORDER BY id'), antes)
  assert.equal(await dbPrevia.compras_tesoreria_movimientos.count({ where: { pago_medio_id: { not: null } } }), 0)
  assert.doesNotMatch(migrar(BASES.previa), new RegExp(MIGRACION))

  // El administrador deja la caja sin medios: la inicialización repetida no lo repone, y la Caja General nueva nace habilitada una sola vez.
  await administracion.deshabilitarMedio(dbPrevia, t, caja.id, 'EFECTIVO')
  await inicializarTesoreria(dbPrevia)
  const general = await dbPrevia.compras_cuentas_financieras.findUnique({ where: { clave_sistema: 'CAJA_GENERAL' } })
  assert.deepEqual(await habilitaciones(dbPrevia, general.id), [`${general.id}:EFECTIVO`])
  await administracion.deshabilitarMedio(dbPrevia, general.tesoreria_id, general.id, 'EFECTIVO')
  await inicializarTesoreria(dbPrevia)
  await inicializarTesoreria(dbPrevia)
  assert.deepEqual(await habilitaciones(dbPrevia), [`${banco.id}:TRANSFERENCIA`])

  // Con el medio deshabilitado, las órdenes anteriores se anulan por su circuito.
  await ordenes.anular(dbPrevia, directa.id, anulacion(), ctx())
  await ordenes.anularConjunta(dbPrevia, conjunta.operacionId, anulacion(), ctx())
  for (const orden of [directa, conjunta]) {
    const [egreso, reversion] = await dbPrevia.compras_tesoreria_movimientos.findMany({ where: { pago_id: orden.id }, orderBy: { id: 'asc' } })
    assert.deepEqual([reversion.clase, reversion.movimiento_original_id, reversion.pago_medio_id, reversion.cuenta_id], ['REVERSION', egreso.id, null, caja.id])
  }
  assert.equal(await saldoCuenta(caja, dbPrevia), 500)
  assert.deepEqual([await saldoFactura(f1, dbPrevia), await saldoFactura(f2, dbPrevia)], ['100.00', '100.00'])
  assert.deepEqual((await dbPrevia.compras_pagos.findMany({ orderBy: { id: 'asc' } })).map((p) => [p.numero, p.estado]), [[1, 'ANULADA'], [2, 'ANULADA']])
  // Sin línea de medio sigue valiendo un solo egreso por pago.
  await assert.rejects(dbPrevia.$executeRawUnsafe(`INSERT INTO compras_tesoreria_movimientos (operacion_id, cuenta_id, clase, sentido, importe, fecha_efectiva, usuario_id, concepto, pago_id)
    VALUES ('${directa.operacionId}', ${caja.id}, 'EGRESO', 'SALIDA', 1, '${DIA}', '${u.ana.id}', 'x', ${directa.id})`), /23505/)
})

pg('configuración por cuenta: alta, administración por ADMIN_EMPRESA y opciones de las cuentas autorizadas', async () => {
  const caja = await cuenta()
  const banco = await cuenta('BANCO', '0', caja.tesoreriaId)
  const ajena = await tesoreria()
  await db.compras_tesorerias_operadores.deleteMany({ where: { tesoreria_id: ajena } })
  const { id: oculta } = await administracion.crearCuenta(db, ajena, { nombre: 'x', tipo: 'CAJA' })
  const opciones = async () => (await fondos.saldos(db, ctx())).cuentas.filter((c) => [caja.id, banco.id, oculta].includes(c.cuentaId)).map((c) => [c.cuentaId, c.medios])
  assert.deepEqual(await opciones(), [[caja.id, ['EFECTIVO']], [banco.id, ['TRANSFERENCIA']]])

  const ruta = `/${caja.tesoreriaId}/cuentas/${caja.id}/medios`
  // El contrato administrativo informa compatibles y habilitados en todas sus respuestas, y sólo lo ve ADMIN_EMPRESA.
  const contrato = (cuentas) => cuentas.map((c) => [c.mediosCompatibles, c.medios])
  const completo = [[['EFECTIVO'], ['EFECTIVO']], [['TRANSFERENCIA'], ['TRANSFERENCIA']]]
  assert.deepEqual(contrato((await pedir('ana', 'GET', `/${caja.tesoreriaId}`)).tesoreria.cuentas), completo)
  assert.deepEqual(contrato((await pedir('ana', 'GET', '')).tesorerias.find((t) => t.id === caja.tesoreriaId).cuentas), completo)
  assert.equal((await pedir('beto', 'GET', '')).status, 403)
  assert.equal((await pedir('beto', 'PUT', `${ruta}/EFECTIVO`)).status, 403)
  const repetida = await pedir('ana', 'PUT', `${ruta}/EFECTIVO`)
  assert.deepEqual([repetida.status, repetida.tesoreria.cuentas.map((c) => c.medios)], [200, [['EFECTIVO'], ['TRANSFERENCIA']]])
  assert.deepEqual(await habilitaciones(db, caja.id), [`${caja.id}:EFECTIVO`])
  assert.equal((await pedir('ana', 'PUT', `${ruta}/TRANSFERENCIA`)).status, 400)
  assert.equal((await pedir('ana', 'PUT', `${ruta}/CHEQUE`)).status, 400)
  assert.equal((await pedir('beto', 'DELETE', `${ruta}/EFECTIVO`)).status, 403)
  assert.equal((await pedir('ana', 'PUT', `/${ajena}/cuentas/${caja.id}/medios/EFECTIVO`)).status, 404)
  assert.deepEqual(contrato((await pedir('ana', 'DELETE', `${ruta}/EFECTIVO`)).tesoreria.cuentas), [[['EFECTIVO'], []], completo[1]])
  assert.deepEqual(await opciones(), [[caja.id, []], [banco.id, ['TRANSFERENCIA']]])

  // El medio deshabilitado se rechaza también en las rutas individuales.
  const proveedorId = await proveedor()
  const factura = await comprobante(proveedorId, '10')
  const individual = { proveedorId, tesoreriaId: caja.tesoreriaId, cuentaId: caja.id, medio: 'EFECTIVO', importe: '10', fecha: DIA }
  const antes = await efectos()
  await rechaza(ordenes.confirmar(db, { ...individual, operacionId: randomUUID(), facturaId: factura.id }, ctx()), 'MEDIO_NO_HABILITADO')
  await rechaza(ordenes.emitirAnticipo(db, { ...individual, operacionId: randomUUID() }, ctx()), 'MEDIO_NO_HABILITADO')
  assert.deepEqual(await efectos(), antes)

  assert.deepEqual(contrato((await pedir('ana', 'PUT', `${ruta}/EFECTIVO`)).tesoreria.cuentas), completo)
  const orden = (await ordenes.confirmar(db, { ...individual, operacionId: randomUUID(), facturaId: factura.id }, ctx())).ordenPago
  await ordenes.anular(db, orden.id, anulacion(), ctx())
  const [medio] = await db.compras_pagos_medios.findMany({ where: { pago_id: orden.id } })
  assert.deepEqual((await db.compras_tesoreria_movimientos.findMany({ where: { pago_id: orden.id } })).map((m) => m.pago_medio_id), [medio.id, medio.id])
})

pg('caja y banco en una orden: una fila y un egreso por línea; la anulación revierte cada uno en su cuenta', async () => {
  const caja = await cuenta()
  const banco = await cuenta('BANCO', '500', caja.tesoreriaId)
  const proveedorId = await proveedor()
  const factura = await comprobante(proveedorId, '400')
  const nota = await comprobante(proveedorId, '100', tipoNota)
  const numero = await ultimoNumero()
  const hecho = await pagar({
    operacionId: randomUUID(), proveedorId, debitos: [fila('FACTURA', factura, '400')], creditos: [fila('NOTA_CREDITO', nota, '100')],
    tesoreriaId: caja.tesoreriaId, medios: [efectivo(caja, '100.50'), transferencia(banco, '150'), efectivo(caja, '49.50')], fecha: DIA,
  })

  assert.equal(await ultimoNumero(), numero + 1)
  assert.equal(hecho.ordenPago.importe, '300.00')
  const orden = await db.compras_pagos.findUnique({ where: { id: hecho.ordenPago.id }, include: { compras_pagos_medios: { orderBy: { id: 'asc' } }, movimientos: { orderBy: { id: 'asc' } }, compras_cc_aplicaciones: true } })
  assert.deepEqual(orden.compras_pagos_medios.map((m) => [m.medio, m.cuenta_id, m.importe.toFixed(2)]), [['EFECTIVO', caja.id, '100.50'], ['TRANSFERENCIA', banco.id, '150.00'], ['EFECTIVO', caja.id, '49.50']])
  assert.deepEqual(orden.movimientos.map((m) => [m.clase, m.pago_medio_id, m.cuenta_id, m.importe.toFixed(2)]),
    orden.compras_pagos_medios.map((m) => ['EGRESO', m.id, m.cuenta_id, m.importe.toFixed(2)]))
  assert.equal(orden.compras_cc_aplicaciones.reduce((s, a) => s + Number(a.importe), 0), 300)
  assert.deepEqual([await saldoCuenta(caja), await saldoCuenta(banco), await saldoFactura(factura), await saldoFactura(nota)], [850, 350, '0.00', '0.00'])
  assert.deepEqual(hecho.saldos.map((s) => [s.cuentaId, s.saldo]), [[caja.id, '850.00'], [banco.id, '350.00']])

  await administracion.deshabilitarMedio(db, banco.tesoreriaId, banco.id, 'TRANSFERENCIA')
  const revertido = await anular(hecho.confirmacion.id, anulacion())
  const movimientos = await db.compras_tesoreria_movimientos.findMany({ where: { pago_id: orden.id }, orderBy: { id: 'asc' } })
  const egresos = movimientos.filter((m) => m.clase === 'EGRESO')
  assert.deepEqual(movimientos.filter((m) => m.clase === 'REVERSION').map((m) => [m.movimiento_original_id, m.pago_medio_id, m.cuenta_id, m.importe.toFixed(2)]),
    egresos.map((m) => [m.id, m.pago_medio_id, m.cuenta_id, m.importe.toFixed(2)]))
  assert.deepEqual([await saldoCuenta(caja), await saldoCuenta(banco), await saldoFactura(factura), await saldoFactura(nota)], [1000, 500, '400.00', '100.00'])
  assert.deepEqual([revertido.ordenPago.numero, revertido.ordenPago.estado], [hecho.ordenPago.numero, 'ANULADA'])
  const cc = await consultarCuentaCorriente(db, proveedorId)
  assert.deepEqual([cc.coinciden, Number(cc.saldoGeneral)], [true, 300])
})

pg('validaciones: nada queda registrado ni se consume numeración', async () => {
  const caja = await cuenta('CAJA', '100')
  const banco = await cuenta('BANCO', '50', caja.tesoreriaId)
  const otroBanco = await cuenta('BANCO', '20', caja.tesoreriaId)
  const ajena = await cuenta()
  const antes = await efectos()
  const intento = async (medios, code, revisar, extra) => rechaza(pagar((await pedido('150', caja.tesoreriaId, medios, extra)).cuerpo), code, revisar)

  await intento([efectivo(caja, '100'), transferencia(banco, '49.99')], 'MEDIOS_NO_COINCIDEN', (d) => assert.deepEqual(d, { neto: '150.00', total: '149.99' }))
  await intento([efectivo(caja, '100'), transferencia(banco, '50.01')], 'MEDIOS_NO_COINCIDEN')
  await intento([efectivo(caja, '150'), efectivo(caja, '0')], 'DATO_INVALIDO')
  await intento([efectivo(caja, '100.005'), efectivo(caja, '49.995')], 'DATO_INVALIDO')
  await intento([], 'DATO_INVALIDO')
  await intento([{ medio: 'TRANSFERENCIA', cuentaId: banco.id, importe: '150' }], 'DATO_INVALIDO')
  await intento([efectivo(banco, '150')], 'DATO_INVALIDO')
  await intento([efectivo(caja, '50'), efectivo(ajena, '100')], 'CUENTA_DE_OTRA_TESORERIA')
  // Cada línea cabe en la caja de $100; juntas no.
  await intento([efectivo(caja, '75'), efectivo(caja, '75')], 'SALDO_INSUFICIENTE')
  await administracion.deshabilitarMedio(db, caja.tesoreriaId, otroBanco.id, 'TRANSFERENCIA')
  await intento([efectivo(caja, '100'), transferencia(otroBanco, '50')], 'MEDIO_NO_HABILITADO')
  await administracion.habilitarMedio(db, caja.tesoreriaId, otroBanco.id, 'TRANSFERENCIA')

  // Banco: se acumulan las líneas de cada cuenta y se confirma cuenta por cuenta.
  const medios = [transferencia(banco, '40'), transferencia(banco, '40'), transferencia(otroBanco, '70')]
  const esperado = [{ cuentaId: banco.id, saldoResultante: '-30.00' }, { cuentaId: otroBanco.id, saldoResultante: '-50.00' }]
  await intento(medios, 'CONFIRMAR_SALDO_NEGATIVO', (d) => assert.deepEqual(d, { cuentas: esperado }))
  await intento(medios, 'CONFIRMAR_SALDO_NEGATIVO', (d) => assert.deepEqual(d, { cuentas: [esperado[1]] }), { confirmarSaldosNegativos: [banco.id] })
  await intento(medios, 'CONFIRMAR_SALDO_NEGATIVO', (d) => assert.deepEqual(d, { cuentas: esperado }), { confirmarSaldoNegativo: true })
  assert.deepEqual(await efectos(), antes)

  // El reintento con la misma identidad recalcula bajo bloqueo.
  const { cuerpo } = await pedido('150', caja.tesoreriaId, medios)
  await rechaza(pagar(cuerpo), 'CONFIRMAR_SALDO_NEGATIVO')
  await fondos.registrarEgreso(db, banco.id, { operacionId: randomUUID(), importe: '50', fecha: DIA, concepto: 'x', confirmarSaldoNegativo: true }, ctx())
  const hecho = await pagar({ ...cuerpo, confirmarSaldosNegativos: [banco.id, otroBanco.id] })
  assert.deepEqual(hecho.saldos.map((s) => s.saldo), ['-80.00', '-50.00'])
})

pg('un fallo al guardar el segundo egreso deshace toda la transacción', async () => {
  const caja = await cuenta()
  const banco = await cuenta('BANCO', '500', caja.tesoreriaId)
  const { cuerpo, factura } = await pedido('100', caja.tesoreriaId, [efectivo(caja, '66.67'), transferencia(banco, '33.33')])
  const antes = await efectos()
  await db.$executeRawUnsafe(`CREATE FUNCTION falla_egreso() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falla provocada'; END $$`)
  await db.$executeRawUnsafe('CREATE TRIGGER falla_egreso BEFORE INSERT ON compras_tesoreria_movimientos FOR EACH ROW WHEN (NEW.importe = 33.33) EXECUTE FUNCTION falla_egreso()')
  try {
    await assert.rejects(pagar(cuerpo), /falla provocada/)
  } finally {
    await db.$executeRawUnsafe('DROP TRIGGER falla_egreso ON compras_tesoreria_movimientos')
  }
  assert.deepEqual(await efectos(), antes)
  assert.deepEqual([await saldoFactura(factura), await saldoCuenta(caja), await saldoCuenta(banco)], ['100.00', 1000, 500])
  assert.equal((await pagar(cuerpo)).movimientos.length, 2)
})

pg('concurrencia: una sola confirmación consume los fondos y una sola anulación revierte cada egreso', async () => {
  const caja = await cuenta('CAJA', '100')
  const banco = await cuenta('BANCO', '500', caja.tesoreriaId)
  const uno = await pedido('80', caja.tesoreriaId, [efectivo(caja, '70'), transferencia(banco, '10')])
  const dos = await pedido('90', caja.tesoreriaId, [transferencia(banco, '20'), efectivo(caja, '70')])
  const antes = await efectos()
  const confirmaciones = await competir('compras_cuentas_financieras', caja.id, [uno, dos].map((p) => (base) => pagar(p.cuerpo, base)))
  assert.deepEqual(confirmaciones.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(confirmaciones.find((r) => r.status === 'rejected').reason.code, 'SALDO_INSUFICIENTE')
  const despues = await efectos()
  assert.deepEqual([despues.numero - antes.numero, despues.pagos - antes.pagos, despues.movimientos - antes.movimientos], [1, 1, 2])
  assert.equal(await saldoCuenta(caja), 30)

  const hecho = confirmaciones.find((r) => r.status === 'fulfilled').value
  const anulaciones = await competir('compras_pagos', hecho.ordenPago.id, [1, 2].map(() => (base) => anular(hecho.confirmacion.id, anulacion(), base)))
  assert.deepEqual(anulaciones.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(anulaciones.find((r) => r.status === 'rejected').reason.code, 'ESTADO_INCOMPATIBLE')
  const movimientos = await db.compras_tesoreria_movimientos.findMany({ where: { pago_id: hecho.ordenPago.id } })
  for (const egreso of movimientos.filter((m) => m.clase === 'EGRESO')) assert.equal(movimientos.filter((m) => m.movimiento_original_id === egreso.id).length, 1)
  assert.equal(movimientos.length, 4)
  assert.deepEqual([await saldoCuenta(caja), await saldoCuenta(banco)], [100, 500])
})

pg('respuesta perdida: los reenvíos recuperan el resultado; el contrato de un medio y el neto cero se conservan', async () => {
  const caja = await cuenta()
  const banco = await cuenta('BANCO', '500', caja.tesoreriaId)
  const { cuerpo } = await pedido('100', caja.tesoreriaId, [efectivo(caja, '60'), transferencia(banco, '40')])
  const hecho = await pagar(cuerpo)
  await administracion.deshabilitarMedio(db, caja.tesoreriaId, caja.id, 'EFECTIVO')
  let antes = await efectos()
  assert.deepEqual(await pagar(cuerpo), hecho)
  await rechaza(pagar({ ...cuerpo, medios: [efectivo(caja, '50'), transferencia(banco, '50')] }), 'OPERACION_REUTILIZADA')
  await rechaza(pagar({ ...cuerpo, medios: [efectivo(caja, '60'), transferencia(banco, '40', 'otra')] }), 'OPERACION_REUTILIZADA')
  assert.deepEqual(await efectos(), antes)

  const pedidoAnulacion = anulacion()
  const revertido = await anular(hecho.confirmacion.id, pedidoAnulacion)
  antes = await efectos()
  assert.deepEqual(await anular(hecho.confirmacion.id, pedidoAnulacion), revertido)
  await rechaza(anular(hecho.confirmacion.id, { ...pedidoAnulacion, motivo: 'otro' }), 'OPERACION_REUTILIZADA')
  assert.deepEqual(await efectos(), antes)

  // Contrato anterior de un solo medio.
  const simple = await pedido('25', banco.tesoreriaId, undefined, { cuentaId: banco.id, medio: 'TRANSFERENCIA', referencia: 'TRF-9' })
  const uno = await pagar(simple.cuerpo)
  assert.deepEqual([uno.ordenPago.cuentaId, uno.ordenPago.medio, uno.ordenPago.referencia, uno.movimientos.length], [banco.id, 'TRANSFERENCIA', 'TRF-9', 1])
  assert.equal(uno.movimientos[0].pagoMedioId, uno.ordenPago.medios[0].id)
  assert.deepEqual(await pagar(simple.cuerpo), uno)

  // Neto cero: sin orden, numeración, medios ni movimientos.
  const proveedorId = await proveedor()
  const factura = await comprobante(proveedorId, '40')
  const nota = await comprobante(proveedorId, '40', tipoNota)
  antes = await efectos()
  const cero = await pagar({ operacionId: randomUUID(), proveedorId, debitos: [fila('FACTURA', factura, '40')], creditos: [fila('NOTA_CREDITO', nota, '40')], fecha: DIA })
  assert.equal(cero.ordenPago, undefined)
  const despues = await efectos()
  assert.deepEqual([despues.numero, despues.pagos, despues.medios, despues.movimientos], [antes.numero, antes.pagos, antes.medios, antes.movimientos])
  await anular(cero.confirmacion.id, anulacion({ tipo: undefined }))
  assert.equal(await saldoFactura(factura), '40.00')
})
