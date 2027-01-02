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
import { crearServicioAplicacionNotasCredito } from '../src/services/aplicacionNotasCreditoService.js'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { crearServicioOrdenesPago } from '../src/services/ordenesPagoService.js'
import { crearServicioMovimientosTesoreria } from '../src/services/tesoreriaMovimientosService.js'

// Orden de Pago con varios débitos y créditos (documento 14, sección 24) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_ORDENPAGO_PG_REAL=1,
// DATABASE_URL con permiso CREATE DATABASE y el cliente global generado:
//   $env:SES_ORDENPAGO_PG_REAL='1'; node --env-file=.env --test tests/confirmacionConjunta.test.mjs
// Crea y destruye SÓLO las bases descartables ses_conjunta_*.

const HABILITADO = process.env.SES_ORDENPAGO_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227007000_confirmacion_conjunta'
const RAIZ = join(import.meta.dirname, '..')
const PRISMA = join(RAIZ, 'prisma')
const BASES = { a: 'ses_conjunta_a', b: 'ses_conjunta_b', previa: 'ses_conjunta_previa', global: 'ses_conjunta_global' }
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
const sesiones = new Map()
const conexiones = []
const tipos = {}
let notas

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
const pedir = async (quien, metodo, ruta, cuerpo, cabeceras = {}) => {
  const r = await fetch(`${url}${ruta}`, { method: metodo, headers: { 'x-usuario': quien, 'content-type': 'application/json', ...cabeceras }, body: cuerpo && JSON.stringify(cuerpo) })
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
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-conjunta-cadena-'))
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
  notas = crearServicioAplicacionNotasCredito({ usuarios: global })
  for (const [clave, prefijo] of [['nc', 'NCCmp_'], ['nd', 'NDCmp_']]) {
    tipos[clave] = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: prefijo } } })).id
  }
  await db.compras_formularios.create({ data: { comprobante_tipo_id: (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'OrdPago' } })).id, prefijo_nro: 3, puesto_emision_id: null } })
  for (const [clave, cuit] of [['a', '30000000001'], ['b', '30000000002']]) {
    empresas[clave] = (await global.sesEmpresa.create({ data: { razonSocial: clave, cuit, postgresDatabase: BASES[clave], windevApiUrl: 'http://windev.invalid' } })).id
  }
  for (const [login, empresa] of [['ana', 'a'], ['beto', 'a'], ['bruno', 'b']]) {
    u[login] = await global.sesUsuario.create({ data: { login, rol: 'USUARIO', empresaId: empresas[empresa] } })
    sesiones.set(u[login].id, randomUUID())
  }
  tipoFactura = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })).id
  await permisos(u.ana, true, true)

  const app = express()
  app.use(express.json())
  app.use('/api/ordenes-pago', crearRouterOrdenesPago({
    autenticar: (req, res, next) => {
      const q = u[req.headers['x-usuario']]
      req.auth = { usuarioId: q.id, empresaId: q.empresaId, rol: q.rol, sesionId: sesiones.get(q.id) }
      next()
    },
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

// El vencimiento registrado llega tal cual; sin registro va nulo aunque el comprobante tenga fecha.
pg('pendientes informa el vencimiento registrado de cada débito, o nulo', async () => {
  const p = await proveedor()
  const conVto = await factura(p, '10', { fecha_vto: dia('2026-04-09') })
  const sinVto = await factura(p, '20')
  const { debitos } = await ordenes.pendientesDeProveedor(db, p, ctx())
  assert.deepEqual(debitos.map((d) => [d.id, d.vencimiento]), [[conVto.id, '2026-04-09'], [sinVto.id, null]])
})

const nota = (p, total, datos = {}) => factura(p, total, { comprobante_tipo_id: tipos.nc, ...datos })
const notaDebito = (p, total, datos = {}) => factura(p, total, { comprobante_tipo_id: tipos.nd, ...datos })
const saldoDe = async (documento) => (await db.compras_comprobantes.findUnique({ where: { id: documento.id } })).saldo.toFixed(6)
const fila = (tipo, documento, importe, saldo) => ({ tipo, id: documento.id, importe, saldo })
const FAC = (f, importe, saldo = importe) => fila('FACTURA', f, importe, saldo)
const ND = (f, importe, saldo = importe) => fila('NOTA_DEBITO', f, importe, saldo)
const NC = (f, importe, saldo = importe) => fila('NOTA_CREDITO', f, importe, saldo)
const ANT = (a, importe, saldo = importe) => fila('ANTICIPO', a, importe, saldo)
const pedido = (proveedorId, debitos, creditos = [], c = null, extra = {}) => ({
  operacionId: randomUUID(), proveedorId, debitos, creditos, fecha: DIA,
  ...(c ? { tesoreriaId: c.tesoreriaId, cuentaId: c.id, medio: 'EFECTIVO' } : {}), ...extra,
})
const anularActo = (extra = {}) => ({ operacionId: randomUUID(), fecha: DIA, motivo: 'error', tipo: 'DEVOLUCION_RECIBIDA', ...extra })
const cruces = (resultado) => resultado.confirmacion.aplicaciones.map((a) => [a.origen, a.debitoId, a.importe])
const huella = async () => ({ ...await efectos(), saldos: (await db.compras_comprobantes.findMany({ orderBy: { id: 'asc' } })).map((c) => c.saldo.toFixed(6)).join() })
// El disponible de una nota también concilia con sus aplicaciones vigentes (`deuda` comprueba facturas y anticipos).
const conciliar = async (p, documentos) => {
  const cc = await consultarCuentaCorriente(db, p)
  assert.equal(cc.coinciden, true, `${cc.saldoGeneral} / ${cc.saldoDocumentos}`)
  for (const d of documentos) {
    const c = await db.compras_comprobantes.findUnique({
      where: { id: d.id }, include: { aplicaciones_como_factura: true, aplicaciones_como_nota_debito: true, aplicaciones_como_nota_credito: true },
    })
    const vigentes = [...c.aplicaciones_como_factura, ...c.aplicaciones_como_nota_debito, ...c.aplicaciones_como_nota_credito].filter((a) => !a.anulada_fecha)
    assert.equal(c.saldo.toFixed(6), vigentes.reduce((s, a) => s.minus(a.importe), c.total).toFixed(6))
  }
  return Number(cc.saldoGeneral)
}
// Retiene un comprobante hasta que PostgreSQL muestra a todos los actos esperando, cada uno en su propia conexión.
const competirPor = async (documentoId, actos) => {
  const conexionesActos = actos.map(() => clienteDe(BASES.a, { connection_limit: '1' }))
  const retenedor = clienteDe(BASES.a, { connection_limit: '1' })
  conexiones.push(retenedor, ...conexionesActos)
  await Promise.all([retenedor, ...conexionesActos].map((c) => c.$connect()))
  const promesas = []
  await retenedor.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(`SELECT id FROM compras_comprobantes WHERE id = ${documentoId} FOR UPDATE`)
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

pg('migración: base nueva igual al esquema; desde la anterior conserva las aplicaciones y permite compartir la identidad', async () => {
  const diferencia = prisma(['migrate', 'diff', '--from-url', urlDe(BASES.a), '--to-schema-datamodel', join(PRISMA, 'schema.prisma'), '--script'], {})
  assert.doesNotMatch(diferencia, /compras_(pagos|cc_aplicaciones|tesoreria)/, diferencia)

  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  const sql = (consulta) => dbPrevia.$executeRawUnsafe(consulta)
  const [uno, dos] = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
  await sql(`INSERT INTO compras_proveedores (id, razon_social) VALUES (1, 'p')`)
  for (const id of [uno, dos]) await sql(`INSERT INTO compras_tesoreria_operaciones (id, tipo, usuario_id, huella) VALUES ('${id}', 'x', '${uno}', 'x')`)
  const tipo = await dbPrevia.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: { startsWith: 'FacCmp_' } } })
  const crear = (numero) => dbPrevia.compras_comprobantes.create({ data: {
    proveedor_id: 1, comprobante_tipo_id: tipo.id, punto_venta: 1, numero_comprobante: numero, fecha: dia(DIA), total: '150', saldo: '150', usuario_id: 1,
  } })
  const [f, n] = [await crear(1), await crear(2)]
  const insertar = (operacion) => sql(`INSERT INTO compras_cc_aplicaciones (proveedor_id, fecha, importe, nota_credito_id, factura_id, operador_usuario_id, operacion_id)
    VALUES (1, '${DIA}', 60.000004, ${n.id}, ${f.id}, '${uno}', '${operacion}')`)
  await insertar(uno)
  await assert.rejects(insertar(uno), /uq_compras_cc_aplicaciones_operacion|23505/)
  const leer = () => dbPrevia.$queryRawUnsafe('SELECT * FROM compras_cc_aplicaciones ORDER BY id')
  const antes = await leer()
  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await leer(), antes)
  assert.equal(await insertar(uno), 1)
  await assert.rejects(insertar('33333333-3333-4333-8333-333333333333'), /compras_cc_aplicaciones_operacion_id_fkey/)
  assert.equal(await sql(`UPDATE compras_cc_aplicaciones SET anulada_fecha = '${DIA}', anulada_usuario_id = '${uno}', anulada_motivo = 'm', anulacion_operacion_id = '${dos}'`), 2)
})

pg('circuito mixto: $80.000 y $70.000 con una nota de $100.000 dan tres cruces, una orden y un egreso; anulación y reintentos', async () => {
  const p = await proveedor()
  const c = await cuenta('CAJA', '60000')
  const f1 = await factura(p, '80000', { fecha: dia('2026-03-01') })
  const f2 = await factura(p, '70000', { fecha: dia('2026-03-02') })
  const n = await nota(p, '120000')
  const pendientes = await ordenes.pendientesDeProveedor(db, p, ctx())
  assert.deepEqual(pendientes.debitos.map((d) => [d.tipo, d.id, d.saldo]), [['FACTURA', f1.id, '80000.000000'], ['FACTURA', f2.id, '70000.000000']])
  assert.deepEqual(pendientes.creditos.map((d) => [d.tipo, d.id, d.saldo]), [['NOTA_CREDITO', n.id, '120000.000000']])

  // El orden en que llegan las filas no cambia la distribución: manda la fecha.
  const acto = pedido(p, [FAC(f2, '70000'), FAC(f1, '80000')], [NC(n, '100000', '120000')], c)
  const antes = await huella()
  const preparada = await ordenes.prepararConjunta(db, acto, ctx())
  assert.deepEqual(await huella(), antes, 'preparar es de sólo lectura')
  assert.deepEqual([preparada.neto, preparada.fechaMinima, preparada.creditos[0].saldoResultante], ['50000.00', DIA, '20000.000000'])
  assert.deepEqual(preparada.cruces.map((x) => [x.origen, x.debitoId, x.importe]),
    [['NOTA_CREDITO', f1.id, '80000.000000'], ['NOTA_CREDITO', f2.id, '20000.000000'], ['ORDEN_PAGO', f2.id, '50000.00']])

  const hecho = await ordenes.confirmarConjunta(db, acto, ctx())
  assert.deepEqual(cruces(hecho), preparada.cruces.map((x) => [x.origen, x.debitoId, x.importe]))
  assert.deepEqual([hecho.ordenPago.importe, hecho.ordenPago.estado, hecho.movimientos.length, hecho.movimientos[0].importe, hecho.saldos[0].saldo], ['50000.00', 'EJECUTADA', 1, '50000.00', '10000.00'])
  const orden = await db.compras_pagos.findUnique({ where: { id: hecho.ordenPago.id }, include: { compras_pagos_medios: true, compras_cc_aplicaciones: true } })
  assert.deepEqual([orden.saldo.toFixed(2), orden.compras_pagos_medios.length, orden.compras_cc_aplicaciones.map((a) => a.importe.toFixed(2))], ['0.00', 1, ['50000.00']])
  assert.equal(await db.compras_cc_aplicaciones.count({ where: { operacion_id: acto.operacionId } }), 3)
  assert.deepEqual([await saldoDe(f1), await saldoDe(f2), await saldoDe(n)], ['0.000000', '0.000000', '20000.000000'])
  assert.equal(await conciliar(p, [f1, f2, n]), -20000)

  // Respuesta perdida: el mismo pedido, aun con las filas en otro orden, recupera lo registrado. Con otros datos se rechaza.
  const despues = await huella()
  assert.deepEqual(await ordenes.confirmarConjunta(db, { ...acto, debitos: [...acto.debitos].reverse() }, ctx()), hecho)
  await rechaza(ordenes.confirmarConjunta(db, { ...acto, fecha: '2026-03-11' }, ctx()), 'OPERACION_REUTILIZADA')
  assert.deepEqual(await huella(), despues)
  await permisos(u.ana, true, false)
  await rechaza(ordenes.confirmarConjunta(db, acto, ctx()), 'SIN_PERMISO')
  await permisos(u.ana, true, true)

  // Ninguna ruta individual desarma el acto.
  const [porNota, , porOrden] = hecho.confirmacion.aplicaciones
  await rechaza(notas.revertir(db, n.id, porNota.id, reversion(), ctx()), 'ACTO_CONJUNTO')
  await rechaza(ordenes.revertirAplicacion(db, porOrden.id, reversion(), ctx()), 'ACTO_CONJUNTO')
  await rechaza(ordenes.anular(db, hecho.ordenPago.id, anulacion(), ctx()), 'ACTO_CONJUNTO')
  assert.deepEqual((await notas.consultar(db, n.id, ctx())).aplicaciones.map((a) => a.revertible), [false, false])
  assert.deepEqual(await huella(), despues)

  await rechaza(ordenes.anularConjunta(db, acto.operacionId, anularActo({ tipo: undefined }), ctx()), 'DATO_INVALIDO')
  await rechaza(ordenes.anularConjunta(db, acto.operacionId, anularActo({ fecha: '2026-03-09' }), ctx()), 'FECHA_ANTERIOR')
  const anular = anularActo({ fecha: '2026-03-12' })
  const anulado = await ordenes.anularConjunta(db, acto.operacionId, anular, ctx())
  assert.deepEqual([anulado.ordenPago.estado, anulado.ordenPago.numero, anulado.movimientos[0].clase, anulado.saldos[0].saldo], ['ANULADA', hecho.ordenPago.numero, 'REVERSION', '60000.00'])
  assert.deepEqual([await saldoDe(f1), await saldoDe(f2), await saldoDe(n), await saldoCuenta(c)], ['80000.000000', '70000.000000', '120000.000000', 60000])
  assert.equal(await conciliar(p, [f1, f2, n]), 30000)
  const historial = await db.compras_cc_aplicaciones.findMany({ where: { operacion_id: acto.operacionId } })
  assert.deepEqual(historial.map((a) => a.anulacion_operacion_id), [anular.operacionId, anular.operacionId, anular.operacionId])
  const trasAnular = await huella()
  assert.deepEqual(await ordenes.anularConjunta(db, acto.operacionId, anular, ctx()), anulado)
  await rechaza(ordenes.anularConjunta(db, acto.operacionId, anularActo({ fecha: '2026-03-12' }), ctx()), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual(await huella(), trasAnular)
})

pg('anticipo y nota de débito con selección parcial; neto cero sin orden, numeración ni movimientos', async () => {
  const p = await proveedor()
  const c = await cuenta('CAJA', '1000')
  const a = await emitir(p, c, '100')
  const d = await notaDebito(p, '90.000004', { fecha: dia('2026-03-02') })
  const f = await factura(p, '200')
  const n = await nota(p, '50.000004')

  // Parcial: la nota de débito (más antigua) recibe primero la nota de crédito y después el anticipo.
  const mixto = pedido(p, [ND(d, '80.000004', '90.000004'), FAC(f, '50', '200')], [ANT(a, '60', '100'), NC(n, '30.000004', '50.000004')], c)
  const hecho = await ordenes.confirmarConjunta(db, mixto, ctx())
  assert.deepEqual(cruces(hecho), [['NOTA_CREDITO', d.id, '30.000004'], ['ANTICIPO', d.id, '50.00'], ['ANTICIPO', f.id, '10.00'], ['ORDEN_PAGO', f.id, '40.00']])
  assert.deepEqual([hecho.confirmacion.neto, await saldoDe(d), await saldoDe(f), await saldoDe(n), await disponible(a), await saldoCuenta(c)],
    ['40.00', '10.000000', '150.000000', '20.000000', '40.00', 860])
  await conciliar(p, [d, f, n])
  await rechaza(ordenes.anular(db, a.id, anulacion(), ctx()), 'ANTICIPO_APLICADO')

  // Neto cero: sólo aplicaciones. No hace falta cuenta ni permiso de ejecutar.
  await permisos(u.ana, true, false)
  const antes = await efectos()
  const cero = pedido(p, [ND(d, '10'), FAC(f, '50', '150')], [NC(n, '20'), ANT(a, '40')])
  const sinPago = await ordenes.confirmarConjunta(db, cero, ctx())
  assert.deepEqual([sinPago.ordenPago, sinPago.movimientos, sinPago.saldos, sinPago.confirmacion.neto], [undefined, [], [], '0.00'])
  const luego = await efectos()
  assert.deepEqual([luego.pagos, luego.medios, luego.movimientos, luego.numero], [antes.pagos, antes.medios, antes.movimientos, antes.numero])
  assert.deepEqual([await saldoDe(d), await saldoDe(f), await saldoDe(n), await disponible(a)], ['0.000000', '100.000000', '0.000000', '0.00'])
  await conciliar(p, [d, f, n])
  assert.deepEqual(await ordenes.confirmarConjunta(db, cero, ctx()), sinPago)

  const reversa = anularActo({ tipo: undefined })
  const revertido = await ordenes.anularConjunta(db, cero.operacionId, reversa, ctx())
  assert.deepEqual([revertido.ordenPago, revertido.movimientos], [undefined, []])
  assert.deepEqual([await saldoDe(d), await saldoDe(f), await saldoDe(n), await disponible(a)], ['10.000000', '150.000000', '20.000000', '40.00'])
  assert.deepEqual(await ordenes.anularConjunta(db, cero.operacionId, reversa, ctx()), revertido)
  assert.equal((await efectos()).movimientos, antes.movimientos)
  // El acto con dinero nuevo exige ejecutar para anularse.
  await rechaza(ordenes.anularConjunta(db, mixto.operacionId, anularActo(), ctx()), 'SIN_PERMISO')
  await permisos(u.ana, true, true)
  await ordenes.anularConjunta(db, mixto.operacionId, anularActo(), ctx())
  assert.deepEqual([await saldoDe(d), await saldoDe(f), await saldoDe(n), await disponible(a), await saldoCuenta(c)], ['90.000004', '200.000000', '50.000004', '100.00', 900])
  await conciliar(p, [d, f, n])
  // Liberado, el anticipo vuelve a anularse por su ruta individual.
  await ordenes.anular(db, a.id, anulacion(), ctx())
  assert.equal(await saldoCuenta(c), 1000)
})

// Equivalencia con el alta desde la nota de crédito, que se retira de la interfaz (documento 14, sección 29.5).
pg('neto cero sólo con Confeccionar: nota fiscal, nota interna y anticipo, por el total y en parte, sin orden ni movimientos', async () => {
  const p = await proveedor()
  const c = await cuenta('CAJA', '1000')
  const interna = (await db.compras_comprobantes_tipo.findFirst({ where: { descrip_abrev: 'NCInt_Cmp' } })).id
  const fiscal = await nota(p, '30.000004')
  const deCompra = await nota(p, '20', { comprobante_tipo_id: interna })
  const a = await emitir(p, c, '50')
  const f = await factura(p, '200.000004')
  await permisos(u.ana, true, false)
  const antes = await efectos()

  let saldo = '200.000004'
  const pasos = [
    [NC(fiscal, '10', '30.000004'), '190.000004'], [NC(fiscal, '20.000004'), '170.000000'],
    [NC(deCompra, '5', '20'), '165.000000'], [NC(deCompra, '15'), '150.000000'],
    [ANT(a, '20', '50'), '130.000000'], [ANT(a, '30'), '100.000000'],
  ]
  for (const [credito, resultante] of pasos) {
    const hecho = await ordenes.confirmarConjunta(db, pedido(p, [FAC(f, credito.importe, saldo)], [credito]), ctx())
    assert.deepEqual([hecho.confirmacion.neto, hecho.ordenPago, hecho.movimientos, cruces(hecho).length], ['0.00', undefined, [], 1])
    saldo = await saldoDe(f)
    assert.equal(saldo, resultante)
  }
  const luego = await efectos()
  assert.deepEqual([luego.pagos, luego.medios, luego.movimientos, luego.numero, luego.aplicaciones - antes.aplicaciones], [antes.pagos, antes.medios, antes.movimientos, antes.numero, 6])
  assert.deepEqual([await saldoDe(fiscal), await saldoDe(deCompra), await disponible(a)], ['0.000000', '0.000000', '0.00'])
  await conciliar(p, [f, fiscal, deCompra])
  await permisos(u.ana, true, true)
})

// El anticipo admite 13 cifras enteras: el saldo revisado de ese rango debe poder confirmarse (documento 14, sección 29.5).
pg('anticipo con disponible de 13 cifras: se aplica con neto cero; los comprobantes conservan su límite', async () => {
  const p = await proveedor()
  const c = await cuenta('CAJA', '1000000000000.00')
  const a = await emitir(p, c, '1000000000000.00')
  const f = await factura(p, '100')
  await permisos(u.ana, true, false)

  const acto = pedido(p, [FAC(f, '60', '100.000000')], [ANT(a, '60', '1000000000000.00')])
  const preparada = await ordenes.prepararConjunta(db, acto, ctx())
  assert.deepEqual([preparada.neto, preparada.creditos[0].saldo], ['0.00', '1000000000000.00'])
  const antes = await efectos()
  for (const creditos of [[ANT(a, '60', '10000000000000.00')], [ANT(a, '60', '1000000000000.001')]]) {
    await rechaza(ordenes.confirmarConjunta(db, { ...acto, operacionId: randomUUID(), creditos }, ctx()), 'DATO_INVALIDO')
  }
  await rechaza(ordenes.confirmarConjunta(db, { ...acto, operacionId: randomUUID(), debitos: [FAC(f, '60', '1000000000000')] }, ctx()), 'DATO_INVALIDO')
  assert.deepEqual(await efectos(), antes)

  const hecho = await ordenes.confirmarConjunta(db, acto, ctx())
  assert.deepEqual([hecho.ordenPago, hecho.movimientos, cruces(hecho)], [undefined, [], [['ANTICIPO', f.id, '60.00']]])
  assert.deepEqual([await disponible(a), await saldoDe(f)], ['999999999940.00', '40.000000'])
  await permisos(u.ana, true, true)
})

pg('precisión: seis decimales exactos con notas; una distribución sin centavos exactos se rechaza sin efectos', async () => {
  const p = await proveedor()
  const c = await cuenta()
  const exacta = await factura(p, '100.000004')
  const n = await nota(p, '0.000004')
  const hecho = await ordenes.confirmarConjunta(db, pedido(p, [FAC(exacta, '100.000004')], [NC(n, '0.000004')], c), ctx())
  assert.deepEqual(cruces(hecho), [['NOTA_CREDITO', exacta.id, '0.000004'], ['ORDEN_PAGO', exacta.id, '100.00']])

  const [f1, f2] = [await factura(p, '10.005'), await factura(p, '9.995')]
  const a = await emitir(p, c, '10')
  const antes = await huella()
  const casos = [
    pedido(p, [FAC(f1, '10.005'), FAC(f2, '9.995')], [], c), // el neto es exacto, los cruces de la orden no
    pedido(p, [FAC(f1, '10.005'), FAC(f2, '9.995')], [ANT(a, '10')], c),
    pedido(p, [FAC(f1, '10.005')], [], c), // el neto mismo no es exacto
  ]
  for (const caso of casos) {
    await rechaza(ordenes.prepararConjunta(db, caso, ctx()), 'DISTRIBUCION_NO_REPRESENTABLE')
    await rechaza(ordenes.confirmarConjunta(db, caso, ctx()), 'DISTRIBUCION_NO_REPRESENTABLE')
  }
  assert.deepEqual(await huella(), antes)
})

pg('rechazos: selección, saldos cambiados, fechas, fondos, proveedor, permisos y empresa; contrato HTTP', async () => {
  const p = await proveedor()
  const c = await cuenta('CAJA', '10')
  const banco = await cuenta('BANCO', '10')
  const f = await factura(p, '100')
  const n = await nota(p, '30')
  const ajena = await factura(await proveedor(), '100')
  const pendiente = await factura(p, '100', { estado_integracion: 'PENDIENTE' })
  const antes = await huella()
  const rechazos = [
    [pedido(p, [FAC(f, '1', '100'), FAC(f, '1', '100')], [], c), 'DATO_INVALIDO'],
    [pedido(p, [FAC(f, '1', '100'), ND(f, '1', '100')], [], c), 'DATO_INVALIDO'],
    [pedido(p, [], [NC(n, '30')]), 'DATO_INVALIDO'],
    [pedido(p, [FAC(f, '10', '100')], [NC(n, '30')]), 'CREDITOS_SUPERAN_DEBITOS'],
    [pedido(p, [FAC(f, '101', '100')], [], c), 'IMPORTE_EXCEDE_SALDO'],
    [pedido(p, [FAC(ajena, '1', '100')], [], c), 'DOCUMENTO_NO_ELEGIBLE'],
    [pedido(p, [FAC(pendiente, '1', '100')], [], c), 'DOCUMENTO_NO_ELEGIBLE'],
    [pedido(p, [ND(f, '1', '100')], [], c), 'DOCUMENTO_NO_ELEGIBLE'],
    [pedido(p, [FAC(f, '5', '100')], [], c, { fecha: '2026-03-09' }), 'FECHA_ANTERIOR'],
    [pedido(p, [FAC(f, '50', '100')], [], c), 'SALDO_INSUFICIENTE'],
    [pedido(p, [FAC(f, '50', '100')], [], banco, { medio: 'TRANSFERENCIA', referencia: 'T1' }), 'CONFIRMAR_SALDO_NEGATIVO'],
    [pedido(p, [FAC(f, '5', '100')]), 'NO_ENCONTRADO'], // con importe a pagar la cuenta es obligatoria
  ]
  for (const [caso, code] of rechazos) await rechaza(ordenes.confirmarConjunta(db, caso, ctx()), code)
  await assert.rejects(
    ordenes.confirmarConjunta(db, pedido(p, [FAC(f, '5', '90')], [NC(n, '5', '30')]), ctx()),
    (e) => { assert.equal(e.code, 'SALDOS_CAMBIARON'); assert.deepEqual(e.detalle.cambios, [{ tipo: 'FACTURA', id: f.id, saldo: '100.000000' }]); return true },
  )
  await rechaza(ordenes.confirmarConjunta(db, pedido(p, [FAC(f, '5', '100')], [], c), ctx(u.beto)), 'SIN_PERMISO')
  await rechaza(ordenes.confirmarConjunta(db, pedido(p, [FAC(f, '5', '100')], [], c), { usuarioId: u.bruno.id, empresaId: empresas.a }), 'SIN_AUTORIZACION')
  assert.deepEqual(await huella(), antes)

  const porHttp = await pedir('ana', 'POST', '/confirmaciones/preparacion', pedido(p, [FAC(f, '40', '100')], [NC(n, '30')]))
  assert.deepEqual([porHttp.status, porHttp.preparacion.neto], [200, '10.00'])
  assert.equal((await pedir('ana', 'GET', `/confirmaciones/pendientes?proveedorId=${p}`)).debitos.length, 1)
  // La confirmación del saldo bancario negativo no cambia la identidad.
  const porBanco = pedido(p, [FAC(f, '50', '100')], [], banco, { medio: 'TRANSFERENCIA', referencia: 'T1' })
  assert.equal((await pedir('ana', 'POST', '/confirmaciones', porBanco)).code, 'CONFIRMAR_SALDO_NEGATIVO')
  const confirmada = await pedir('ana', 'POST', '/confirmaciones', { ...porBanco, confirmarSaldoNegativo: true })
  assert.deepEqual([confirmada.status, confirmada.saldos[0].saldo], [201, '-40.00'])
  const anulada = await pedir('ana', 'POST', `/confirmaciones/${porBanco.operacionId}/anulacion`, anularActo())
  assert.deepEqual([anulada.status, anulada.ordenPago.estado], [201, 'ANULADA'])
  assert.equal((await pedir('ana', 'POST', `/confirmaciones/${randomUUID()}/anulacion`, anularActo())).status, 404)
})

pg('la confirmación vinculada sólo admite la sesión, empresa y operador autenticados', async () => {
  const p = await proveedor()
  const f = await factura(p, '100')
  const banco = await cuenta('BANCO', '10')
  const acto = pedido(p, [FAC(f, '50', '100')], [], null, {
    tesoreriaId: banco.tesoreriaId,
    medios: [{ cuentaId: banco.id, medio: 'TRANSFERENCIA', importe: '50', referencia: 'T1' }],
  })
  const alcance = [sesiones.get(u.ana.id), empresas.a, u.ana.id]
  const post = (cuerpo, esperado) => pedir('ana', 'POST', '/confirmaciones', cuerpo, {
    'x-ses-alcance-confirmacion': JSON.stringify(esperado),
  })

  const antes = await huella()
  const ajenos = alcance.map((_, i) => alcance.map((valor, j) => (i === j ? randomUUID() : valor)))
  assert.equal((await post(acto, ajenos[0])).code, 'ALCANCE_CONFIRMACION_CAMBIO')
  assert.equal((await post(acto, alcance)).code, 'CONFIRMAR_SALDO_NEGATIVO')
  const aceptado = { ...acto, confirmarSaldosNegativos: [banco.id] }
  for (const ajeno of ajenos) {
    const rechazo = await post(aceptado, ajeno)
    assert.deepEqual([rechazo.status, rechazo.code, rechazo.confirmacion], [409, 'ALCANCE_CONFIRMACION_CAMBIO', undefined])
  }
  assert.deepEqual(await huella(), antes)

  const hecho = await post(aceptado, alcance)
  assert.deepEqual([hecho.status, hecho.ordenPago.importe, hecho.movimientos.length], [201, '50.00', 1])
  const despues = await huella()
  assert.equal((await post(aceptado, ajenos[0])).code, 'ALCANCE_CONFIRMACION_CAMBIO')
  assert.deepEqual(await post(aceptado, alcance), hecho)
  assert.deepEqual(await huella(), despues)

  // La anulación desde el detalle usa la misma comprobación de continuidad, en las dos rutas.
  const reversa = anularActo()
  const anular = (ruta, esperado) => pedir('ana', 'POST', ruta, reversa, { 'x-ses-alcance-confirmacion': JSON.stringify(esperado) })
  for (const ruta of [`/confirmaciones/${acto.operacionId}/anulacion`, `/${hecho.ordenPago.id}/anulacion`]) {
    for (const ajeno of ajenos) assert.equal((await anular(ruta, ajeno)).code, 'ALCANCE_CONFIRMACION_CAMBIO')
  }
  assert.deepEqual(await huella(), despues)
  const anulado = await anular(`/confirmaciones/${acto.operacionId}/anulacion`, alcance)
  assert.deepEqual([anulado.status, anulado.ordenPago.estado], [201, 'ANULADA'])
})

pg('concurrencia: saldo compartido, reenvío simultáneo y doble anulación', async () => {
  const p = await proveedor()
  const f = await factura(p, '100')
  const [c1, c2] = [await cuenta(), await cuenta()]
  const numero = await ultimoNumero()
  const actos = [c1, c2].map((c) => pedido(p, [FAC(f, '70', '100')], [], c))
  const ganador = unSoloExito(await competirPor(f.id, actos.map((acto) => (con) => ordenes.confirmarConjunta(con, acto, ctx()))), 'SALDOS_CAMBIARON')
  assert.deepEqual([await saldoDe(f), await ultimoNumero(), await saldoCuenta(c1) + await saldoCuenta(c2)], ['30.000000', numero + 1, 1930])

  // El mismo pedido enviado dos veces a la vez devuelve un solo resultado.
  const repetido = pedido(p, [FAC(f, '30')], [], c1)
  const dobles = await competirPor(f.id, [0, 1].map(() => (con) => ordenes.confirmarConjunta(con, repetido, ctx())))
  assert.deepEqual(dobles.map((r) => r.status), ['fulfilled', 'fulfilled'])
  assert.deepEqual(dobles[0].value, dobles[1].value)
  assert.deepEqual([await saldoDe(f), await ultimoNumero(), await db.compras_cc_aplicaciones.count({ where: { factura_id: f.id } })], ['0.000000', numero + 2, 2])

  const id = ganador.confirmacion.id
  unSoloExito(await competirPor(f.id, [0, 1].map(() => (con) => ordenes.anularConjunta(con, id, anularActo(), ctx()))), 'ESTADO_INCOMPATIBLE')
  assert.deepEqual([await saldoDe(f), await db.compras_tesoreria_movimientos.count({ where: { pago_id: ganador.ordenPago.id } })], ['70.000000', 2])
  await conciliar(p, [f])
})

pg('concurrencia: la confirmación conjunta y la aplicación individual no consumen el mismo anticipo', async () => {
  const p = await proveedor()
  const c = await cuenta()
  const a = await emitir(p, c, '100')
  const [f1, f2] = [await factura(p, '100'), await factura(p, '100')]
  const resultados = await competir(a.id, [
    (con) => ordenes.confirmarConjunta(con, pedido(p, [FAC(f1, '70', '100')], [ANT(a, '70', '100')]), ctx()),
    (con) => ordenes.aplicar(con, a.id, uso(f2, '70'), ctx()),
  ])
  unSoloExito(resultados, 'IMPORTE_EXCEDE_SALDO')
  assert.equal(await disponible(a), '30.00')
  await conciliar(p, [f1, f2])
})
