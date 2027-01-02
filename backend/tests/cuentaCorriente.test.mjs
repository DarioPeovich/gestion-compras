import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { crearReconciliarPendientes, crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'
import { consultarComposicionSaldos, consultarCuentaCorriente, consultarHistorialCuentaCorriente } from '../src/services/cuentaCorrienteService.js'
import { restarDecimal } from '../src/utils/decimalCompras.js'
import { buscarProveedoresEnCache } from '../src/services/proveedoresBusquedaService.js'

// Cuenta Corriente calculada (documento 14, secciones 3.1 y 15) sobre PostgreSQL REAL. Requiere SES_CTACTE_PG_REAL=1 y DATABASE_URL con permiso
// CREATE DATABASE:
//   $env:SES_CTACTE_PG_REAL='1'; node --env-file=.env --test tests/cuentaCorriente.test.mjs
// Crea y destruye SÓLO las bases descartables ses_ctacte_test y ses_ctacte_retiro.

const HABILITADO = process.env.SES_CTACTE_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASE = 'ses_ctacte_test'
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_CTACTE_PG_REAL=1 y DATABASE_URL' }, fn)
let admin
let db

// [id, abreviatura, letra, produce, factor, fiscal]
const TIPOS = [
  [2, 'FacCmp_B', 'B', 'D', 1, true], [5, 'NCCmp_B', 'B', 'C', -1, true], [8, 'NDCmp_B', 'B', 'D', 1, true], [10, 'RtoCmp', 'X', 'N', 1, false],
  [11, 'NDInt_Cmp', 'X', 'D', 1, false], [12, 'NCInt_Cmp', 'X', 'C', -1, false], [13, 'OrdPago', 'X', 'C', -1, false],
]

const insertar = (proveedor, datos, cliente = db) => cliente.compras_comprobantes.create({ data: {
  proveedor_id: proveedor, comprobante_tipo_id: 2, punto_venta: 1, usuario_id: 1, saldo: datos.total,
  ...datos, fecha: new Date(`${datos.fecha}T00:00:00.000Z`),
} })
const pagar = (proveedor, fecha, importe, cliente = db) => cliente.compras_pagos.create({ data: {
  proveedor_id: proveedor, fecha: new Date(`${fecha}T00:00:00.000Z`), importe_total: importe, saldo: importe, usuario_id: 1,
} })
const registrar = async (body) => {
  const res = { codigo: 200, cuerpo: null, status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; return this } }
  await crearRegistrarComprobante()({
    prismaEmpresa: db, contextoEmpresa: { empresaId: 'ctacte', windevApiUrl: null },
    auth: { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'operador', windevUserId: 3 },
    body: { items: [], percepciones: [], iva_detalle_manual: [], modo_ingreso: 'simplificado', subtotal: body.total, ...body },
  }, res, (error) => { throw error })
  assert.equal(res.codigo, 201, JSON.stringify(res.cuerpo))
  return res.cuerpo
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${BASE}" WITH (FORCE)`)
  await admin.$executeRawUnsafe(`CREATE DATABASE "${BASE}"`)
  const push = spawnSync(process.execPath, [
    join(import.meta.dirname, '..', 'node_modules', 'prisma', 'build', 'index.js'),
    'db', 'push', '--skip-generate', '--schema', join(import.meta.dirname, '..', 'prisma', 'schema.prisma'),
  ], { env: { ...process.env, DATABASE_URL: urlDe(BASE) }, encoding: 'utf8' })
  assert.equal(push.status, 0, push.stderr)
  db = clienteDe(BASE)
  await db.compras_comprobantes_tipo.createMany({ data: TIPOS.map(([id, abreviatura, letra, produce, factor, fiscal]) => (
    { id, descripcion: abreviatura, descrip_abrev: abreviatura, letra, produce, factor, cbte_fiscal: fiscal })) })
  await db.compras_proveedores.createMany({ data: [1, 2, 3, 4, 5].map((id) => ({ id, razon_social: `Proveedor ${id}` })) })
  await db.compras_formularios.createMany({ data: [11, 12].map((tipo) => ({ comprobante_tipo_id: tipo, prefijo_nro: 1 })) })
})

after(async () => {
  if (!HABILITADO) return
  await db?.$disconnect()
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${BASE}" WITH (FORCE)`)
  await admin.$disconnect()
})

pg('altas reales: fiscales y notas internas integran el saldo calculado', async () => {
  const fiscal = (tipo, numero, fecha, total) => ({
    comprobante_tipo_id: tipo, proveedor_id: 1, punto_venta: 3, numero_comprobante: numero, fecha, total,
    ...(tipo === 8 ? { observaciones: 'Interés' } : {}),
  })
  const interna = (tipo, fecha, total) => ({ comprobante_tipo_id: tipo, proveedor_id: 1, fecha, total, observaciones: 'Ajuste' })
  await registrar(fiscal(2, 1, '2026-09-01', '1000'))
  await registrar(fiscal(5, 2, '2026-09-02', '100'))
  await registrar(fiscal(8, 3, '2026-09-03', '10'))
  await registrar(interna(11, '2026-09-04', '7'))
  await registrar(interna(12, '2026-09-05', '3'))

  const cc = await consultarCuentaCorriente(db, 1)
  assert.deepEqual(cc.movimientos.map((m) => [m.descripcion, Number(m.debito), Number(m.credito), Number(m.saldo)]), [
    ['FacCmp_B 0003-00000001', 1000, 0, 1000],
    ['NCCmp_B 0003-00000002', 0, 100, 900],
    ['NDCmp_B 0003-00000003', 10, 0, 910],
    ['NDInt_Cmp 0001-00000001', 7, 0, 917],
    ['NCInt_Cmp 0001-00000001', 0, 3, 914],
  ])
  assert.deepEqual([cc.saldoGeneral, cc.saldoDocumentos, cc.coinciden], ['914.000000', '914.000000', true])
})

pg('sólo operaciones definitivas y con efecto: el pendiente aparece al confirmarse', async () => {
  await insertar(2, { fecha: '2026-09-01', numero_comprobante: 1, total: '50' })
  const pendiente = await insertar(2, { fecha: '2026-09-02', numero_comprobante: 2, total: '70', estado_integracion: 'PENDIENTE' })
  await insertar(2, { fecha: '2026-09-03', numero_comprobante: 3, total: '5', estado: 'ANULADO' })
  await insertar(2, { fecha: '2026-09-04', numero_comprobante: 4, total: '999', comprobante_tipo_id: 10 })
  await insertar(2, { fecha: '2026-09-05', numero_comprobante: 5, total: '888', comprobante_tipo_id: 13 })
  const antes = await consultarCuentaCorriente(db, 2)
  assert.deepEqual([antes.movimientos.length, antes.saldoGeneral, antes.coinciden], [1, '50.000000', true])

  await db.compras_comprobantes.update({ where: { id: pendiente.id }, data: { estado_integracion: 'APLICADA' } })
  const despues = await consultarCuentaCorriente(db, 2)
  assert.deepEqual([despues.movimientos.length, despues.saldoGeneral, despues.coinciden], [2, '120.000000', true])
})

pg('el pago resta completo, se conservan seis decimales y un saldo individual alterado se detecta', async () => {
  const factura = await insertar(3, { fecha: '2026-09-01', numero_comprobante: 1, total: '0.100001' })
  await insertar(3, { fecha: '2026-09-02', numero_comprobante: 2, total: '0.200002' })
  await pagar(3, '2026-09-03', '1')
  const cc = await consultarCuentaCorriente(db, 3)
  assert.deepEqual(cc.movimientos.map((m) => [m.origen, m.saldo]), [['COMPROBANTE', '0.100001'], ['COMPROBANTE', '0.300003'], ['PAGO', '-0.699997']])
  assert.deepEqual([cc.saldoGeneral, cc.saldoDocumentos, cc.coinciden], ['-0.699997', '-0.699997', true])

  await db.compras_comprobantes.update({ where: { id: factura.id }, data: { saldo: '0' } })
  const alterada = await consultarCuentaCorriente(db, 3)
  assert.deepEqual([alterada.saldoGeneral, alterada.saldoDocumentos, alterada.coinciden], ['-0.699997', '-0.799998', false])
})

pg('lectura consistente: una operación confirmada entre ambas lecturas no altera la consulta en curso', async () => {
  await insertar(4, { fecha: '2026-09-01', numero_comprobante: 1, total: '40' })
  const otro = clienteDe(BASE)
  const conPagoIntercalado = {
    $transaction: (fn, opciones) => db.$transaction((tx) => fn({
      compras_comprobantes: { findMany: async (args) => {
        const filas = await tx.compras_comprobantes.findMany(args)
        await pagar(4, '2026-09-02', '15', otro)
        return filas
      } },
      compras_pagos: tx.compras_pagos,
    }), opciones),
  }
  try {
    const durante = await consultarCuentaCorriente(conPagoIntercalado, 4)
    assert.deepEqual([durante.movimientos.length, durante.saldoGeneral], [1, '40.000000'])
    const despues = await consultarCuentaCorriente(db, 4)
    assert.deepEqual([despues.movimientos.length, despues.saldoGeneral], [2, '25.000000'])
  } finally {
    await otro.$disconnect()
  }
})

pg('proveedor sin operaciones: saldo cero', async () => {
  assert.deepEqual(await consultarCuentaCorriente(db, 5), { movimientos: [], saldoGeneral: '0.000000', saldoDocumentos: '0.000000', coinciden: true })
})

// Transición desde el esquema anterior al retiro de compras_cc_movimientos, con migrate deploy, y reconciliación sobre el esquema resultante.
const RETIRO = '20261227000000_retiro_compras_cc_movimientos'
const BASE_RETIRO = 'ses_ctacte_retiro'
const migrar = (schema) => {
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', schema], {
    env: { ...process.env, DATABASE_URL: urlDe(BASE_RETIRO) }, encoding: 'utf8',
  })
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const tablasDe = async (cliente) => (await cliente.$queryRawUnsafe(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`)).map((f) => f.table_name)
const contenidoDe = async (cliente, tablas) => {
  const salida = {}
  for (const tabla of tablas) salida[tabla] = (await cliente.$queryRawUnsafe(`SELECT to_jsonb(t)::text AS fila FROM "${tabla}" t ORDER BY 1`)).map((f) => f.fila)
  return salida
}
const reconciliarCon = async (cliente, respuestaDe) => {
  const original = globalThis.fetch
  globalThis.fetch = async (url) => {
    const operacionID = decodeURIComponent(String(url).split('/').pop())
    return new Response(JSON.stringify({ operacionID, ...respuestaDe(operacionID) }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const res = { cuerpo: null, status() { return this }, json(c) { this.cuerpo = c; return this } }
    await crearReconciliarPendientes({ registro: { registrar: () => {} } })(
      { prismaEmpresa: cliente, contextoEmpresa: { windevApiUrl: 'http://windev.test/' } }, res, (error) => { throw error })
    return res.cuerpo
  } finally {
    globalThis.fetch = original
  }
}

pg('retiro de la tabla derivada: sólo desaparece ella y la reconciliación sigue conservando o eliminando', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'ses-ctacte-cadena-'))
  let cliente
  try {
    cpSync(join(import.meta.dirname, '..', 'prisma'), carpeta, { recursive: true })
    for (const m of readdirSync(join(carpeta, 'migrations'), { withFileTypes: true })) {
      if (m.isDirectory() && m.name === RETIRO) rmSync(join(carpeta, 'migrations', m.name), { recursive: true })
    }
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${BASE_RETIRO}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${BASE_RETIRO}"`)
    migrar(join(carpeta, 'schema.prisma'))
    cliente = clienteDe(BASE_RETIRO)

    await cliente.compras_comprobantes_tipo.createMany({ data: TIPOS.map(([id, abreviatura, letra, produce, factor, fiscal]) => (
      { id, descripcion: abreviatura, descrip_abrev: abreviatura, letra, produce, factor, cbte_fiscal: fiscal })), skipDuplicates: true })
    await cliente.compras_proveedores.create({ data: { id: 1, razon_social: 'Proveedor 1' } })
    const factura = await insertar(1, { fecha: '2026-09-01', numero_comprobante: 1, total: '100.000001', saldo: '70' }, cliente)
    const pago = await pagar(1, '2026-09-02', '30', cliente)
    await cliente.compras_cc_aplicaciones.create({ data: { proveedor_id: 1, pago_id: pago.id, factura_id: factura.id, importe: '30', usuario_id: 1 } })
    await cliente.$executeRawUnsafe(`INSERT INTO compras_cc_movimientos (proveedor_id, comprobante_id, fecha, debito, saldo_acumulado) VALUES (1, ${factura.id}, '2026-09-01', 100.000001, 100.000001)`)

    const tablasAntes = await tablasDe(cliente)
    const conservadas = tablasAntes.filter((t) => t !== 'compras_cc_movimientos' && t !== '_prisma_migrations')
    const filasAntes = await contenidoDe(cliente, conservadas)
    const ccAntes = await consultarCuentaCorriente(cliente, 1)

    // La base previa tiene todas las migraciones menos el retiro: así se verifica sólo su efecto, con el esquema que usa el código actual.
    cpSync(join(import.meta.dirname, '..', 'prisma', 'migrations', RETIRO), join(carpeta, 'migrations', RETIRO), { recursive: true })
    assert.match(migrar(join(carpeta, 'schema.prisma')), new RegExp(RETIRO))
    assert.deepEqual(await tablasDe(cliente), tablasAntes.filter((t) => t !== 'compras_cc_movimientos'))
    assert.deepEqual(await contenidoDe(cliente, conservadas), filasAntes)
    assert.deepEqual(await consultarCuentaCorriente(cliente, 1), ccAntes)

    const casos = ['APLICADA', 'ERROR', 'NO_ENCONTRADA', 'PROCESANDO']
    const uuidDe = (caso) => `44444444-4444-4444-8444-00000000000${casos.indexOf(caso)}`
    const ids = {}
    for (const [indice, caso] of casos.entries()) {
      ids[caso] = (await insertar(1, { fecha: '2026-09-03', numero_comprobante: 10 + indice, total: '5', estado_integracion: 'PENDIENTE', operacion_id: uuidDe(caso) }, cliente)).id
    }
    const documento = await cliente.compras_documentos.create({ data: {
      id: '33333333-3333-4333-8333-333333333333', clase: 'COMPROBANTE_COMPRAS', origen: 'CAPTURA_MOVIL', estado: 'PROCESADO',
      pdf_storage_key: 'ctacte/retiro.pdf', pdf_size_bytes: 1n, pdf_sha256: 'a'.repeat(64), pdf_page_count: 1,
      creado_por_usuario_id: '22222222-2222-4222-8222-222222222222', procesado_por_usuario_id: '22222222-2222-4222-8222-222222222222',
      procesado_at: new Date(), comprobante_id: ids.NO_ENCONTRADA, proveedor_id: 1,
    } })

    const salida = await reconciliarCon(cliente, (operacion) => {
      const estado = casos.find((caso) => uuidDe(caso) === operacion)
      return { ok: estado === 'APLICADA', estado }
    })
    assert.deepEqual(salida.resueltos.map((r) => [r.id, r.estado]), [[ids.APLICADA, 'APLICADA'], [ids.ERROR, 'ERROR'], [ids.NO_ENCONTRADA, 'NO_ENCONTRADA']])
    assert.deepEqual(salida.pendientes.map((p) => p.id), [ids.PROCESANDO])
    const restantes = await cliente.compras_comprobantes.findMany({ orderBy: { id: 'asc' }, select: { id: true, estado_integracion: true } })
    assert.deepEqual(restantes.map((c) => [c.id, c.estado_integracion]), [[factura.id, 'NO_REQUIERE'], [ids.APLICADA, 'APLICADA'], [ids.PROCESANDO, 'PENDIENTE']])
    const devuelto = await cliente.compras_documentos.findUnique({ where: { id: documento.id } })
    assert.deepEqual([devuelto.estado, devuelto.comprobante_id], ['PENDIENTE', null])
  } finally {
    await cliente?.$disconnect()
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${BASE_RETIRO}" WITH (FORCE)`)
    rmSync(carpeta, { recursive: true, force: true })
  }
})

pg('composición: sólo saldos pendientes y disponibles, con residuo subcentavo, acumulado único y conciliación exacta', async () => {
  const tipo = (id) => ({ comprobante_tipo_id: id })
  await db.compras_proveedores.createMany({ data: [
    { id: 6, razon_social: 'Composicion Inactiva', activo: false }, { id: 7, razon_social: 'Composicion Sin Historial', activo: false },
  ] })
  const parcial = await insertar(6, { fecha: '2026-09-02', numero_comprobante: 61, total: '100.005001', saldo: '0.005001' })
  await insertar(6, { fecha: '2026-09-01', numero_comprobante: 62, total: '80', saldo: '0' })
  await insertar(6, { fecha: '2026-09-01', numero_comprobante: 63, total: '70', estado_integracion: 'PENDIENTE' })
  await insertar(6, { fecha: '2026-09-03', numero_comprobante: 64, total: '30', saldo: '12.5', ...tipo(5) })
  await insertar(6, { fecha: '2026-09-04', numero_comprobante: 65, total: '50', ...tipo(11) })
  const pago = (fecha, importe, saldo, datos = {}) => db.compras_pagos.create({ data: {
    proveedor_id: 6, fecha: new Date(`${fecha}T00:00:00.000Z`), importe_total: importe, saldo, usuario_id: 1, ...datos,
  } })
  // Saldos coherentes con las aplicaciones de los documentos: el general y los individuales coinciden.
  const anticipo = await pago('2026-09-05', '100', '40', { estado: 'EJECUTADA', es_anticipo: true, punto_venta: 1, numero: 2 })
  await pago('2026-09-05', '99.995', '0', { estado: 'EJECUTADA', punto_venta: 1, numero: 1 })
  await pago('2026-09-06', '5', '0', { estado: 'ANULADA', punto_venta: 1, numero: 3, anulacion_fecha: new Date('2026-09-07T00:00:00.000Z'), anulado_at: new Date() })
  await pago('2026-09-06', '6', '0', { estado: 'ANULADA', es_anticipo: true, punto_venta: 1, numero: 4, anulacion_fecha: new Date('2026-09-07T00:00:00.000Z'), anulado_at: new Date() })
  const anterior = await pago('2026-09-08', '17.505', '0')
  await insertar(6, { fecha: '2026-09-01', numero_comprobante: 66, total: '60', saldo: '0' })
  await db.compras_comprobantes.updateMany({ where: { proveedor_id: 6, numero_comprobante: 66 }, data: { total: '0' } })
  // El pago anterior conserva su disponible registrado.
  await db.compras_pagos.update({ where: { id: anterior.id }, data: { saldo: '17.505' } })
  // Total de comprobantes: 100,005001 + 80 - 30 + 50; pagos: 100 + 99,995 + 17,505. Disponibles: nota 12,5, anticipo 40, anterior 17,505.
  await insertar(6, { fecha: '2026-09-09', numero_comprobante: 67, total: '20', saldo: '4.999999' })

  const c = await consultarComposicionSaldos(db, 6)
  assert.deepEqual(c.proveedor, { id: 6, razon_social: 'Composicion Inactiva', cuit: null, activo: false })
  assert.deepEqual(c.filas.map((f) => [f.tipo, f.importeOriginal, f.debe, f.haber, f.saldo, f.detalle]), [
    ['FacCmp_B', '100.005001', '0.005001', '0.000000', '0.005001', true],
    ['NCCmp_B', '30.000000', '0.000000', '12.500000', '-12.494999', true],
    ['NDInt_Cmp', '50.000000', '50.000000', '0.000000', '37.505001', true],
    ['Anticipo', '100.000000', '0.000000', '40.000000', '-2.494999', true],
    ['Pago anterior', '17.505000', '0.000000', '17.505000', '-19.999999', false],
    ['FacCmp_B', '20.000000', '4.999999', '0.000000', '-15.000000', true],
  ])
  assert.equal(c.filas.find((f) => f.id === anticipo.id && f.origen === 'pago').numero_comprobante, 2)
  const general = (await consultarCuentaCorriente(db, 6)).saldoGeneral
  assert.deepEqual([c.saldoComposicion, c.saldoGeneral, c.coinciden], ['-15.000000', general, general === '-15.000000'])

  assert.deepEqual([c.totalDebe, c.totalHaber], ['55.005000', '70.005000'])
  assert.equal(restarDecimal(c.totalDebe, c.totalHaber), c.saldoComposicion)

  // Una discrepancia se informa exacta, sin compensar ni modificar.
  await db.compras_comprobantes.update({ where: { id: parcial.id }, data: { saldo: '0.005002' } })
  const alterada = await consultarComposicionSaldos(db, 6)
  assert.equal(alterada.coinciden, false)
  assert.equal(Number(alterada.saldoGeneral), Number(c.saldoGeneral))
  assert.equal(alterada.saldoComposicion, '-14.999999')
  assert.equal(restarDecimal(alterada.totalDebe, alterada.totalHaber), alterada.saldoComposicion)
  assert.equal((await db.compras_comprobantes.findUnique({ where: { id: parcial.id } })).saldo.toString(), '0.005002')

  assert.deepEqual(await consultarComposicionSaldos(db, 5), {
    proveedor: { id: 5, razon_social: 'Proveedor 5', cuit: null, activo: true }, filas: [],
    saldoComposicion: '0.000000', saldoGeneral: '0.000000', diferencia: '0.000000', coinciden: true,
    totalDebe: '0.000000', totalHaber: '0.000000',
  })
  assert.equal(await consultarComposicionSaldos(db, 9999), null)

  // La búsqueda local admite inactivos sólo si tienen historial; la habitual sigue filtrando activos.
  assert.deepEqual((await buscarProveedoresEnCache(db, 'Composicion', { conHistorial: true })).map((p) => [p.id, p.activo]), [[6, false]])
  assert.deepEqual(await buscarProveedoresEnCache(db, 'Composicion'), [])
})

pg('historial: límites inclusivos, saldo anterior, anulación, anticipo, subcentavo y períodos sin movimientos', async () => {
  await db.compras_proveedores.create({ data: { id: 8, razon_social: 'Historial' } })
  await insertar(8, { fecha: '2026-10-01', numero_comprobante: 81, total: '100.000001', saldo: '100.000001' })
  await insertar(8, { fecha: '2026-10-05', numero_comprobante: 82, total: '40', saldo: '0' })
  const pago = (fecha, importe, datos) => db.compras_pagos.create({ data: {
    proveedor_id: 8, fecha: new Date(`${fecha}T00:00:00.000Z`), importe_total: importe, saldo: '0', usuario_id: 1, ...datos,
  } })
  // La factura de 40 está saldada por esta orden: figura en el historial y no en la composición.
  await pago('2026-10-05', '40', { estado: 'EJECUTADA', punto_venta: 1, numero: 3 })
  const anulada = { estado: 'ANULADA', anulacion_fecha: new Date('2026-10-20T00:00:00.000Z'), anulado_at: new Date() }
  const orden = await pago('2026-10-10', '30', { ...anulada, punto_venta: 1, numero: 1 })
  const anticipo = await pago('2026-10-10', '25', { estado: 'EJECUTADA', es_anticipo: true, saldo: '25', punto_venta: 1, numero: 2 })
  const pedir = (desde, hasta) => consultarHistorialCuentaCorriente(db, 8, {
    desde: desde ? new Date(`${desde}T00:00:00.000Z`) : null, hasta: hasta ? new Date(`${hasta}T00:00:00.000Z`) : null,
  })
  const resumen = (h) => [h.saldoAnterior, h.totalDebe, h.totalHaber, h.saldoCierre, h.saldoGeneral]

  const todo = await pedir()
  assert.deepEqual(todo.filas.map((f) => [f.fecha, f.tipo, f.anulacion, f.debe, f.haber, f.saldo]), [
    ['2026-10-01', 'FacCmp_B', false, '100.000001', '0.000000', '100.000001'],
    ['2026-10-05', 'FacCmp_B', false, '40.000000', '0.000000', '140.000001'],
    ['2026-10-05', 'Orden de Pago', false, '0.000000', '40.000000', '100.000001'],
    ['2026-10-10', 'Orden de Pago', false, '0.000000', '30.000000', '70.000001'],
    ['2026-10-10', 'Anticipo', false, '0.000000', '25.000000', '45.000001'],
    ['2026-10-20', 'Orden de Pago', true, '30.000000', '0.000000', '75.000001'],
  ])
  assert.deepEqual(resumen(todo), ['0.000000', '170.000001', '95.000000', '75.000001', '75.000001'])
  assert.deepEqual([todo.filas[5].id, todo.filas[5].detalle, todo.filas[4].id], [orden.id, true, anticipo.id])
  assert.equal(todo.saldoGeneral, (await consultarComposicionSaldos(db, 8)).saldoComposicion)

  // Desde y Hasta inclusivos.
  const medio = await pedir('2026-10-05', '2026-10-10')
  assert.deepEqual(medio.filas.map((f) => f.saldo), ['140.000001', '100.000001', '70.000001', '45.000001'])
  assert.deepEqual(resumen(medio), ['100.000001', '40.000000', '95.000000', '45.000001', '75.000001'])
  // Sólo la anulación: el pago original queda dentro del saldo anterior.
  const soloAnulacion = await pedir('2026-10-20', '2026-10-20')
  assert.deepEqual(soloAnulacion.filas.map((f) => f.anulacion), [true])
  assert.deepEqual(resumen(soloAnulacion), ['45.000001', '30.000000', '0.000000', '75.000001', '75.000001'])
  // Sin movimientos: el cierre conserva el anterior, antes, en el medio y después del historial.
  for (const [desde, hasta, saldo] of [['2026-09-01', '2026-09-30', '0.000000'], ['2026-10-11', '2026-10-19', '45.000001'], ['2026-11-01', null, '75.000001']]) {
    const vacio = await pedir(desde, hasta)
    assert.deepEqual([vacio.filas.length, vacio.saldoAnterior, vacio.saldoCierre, vacio.totalDebe], [0, saldo, saldo, '0.000000'], desde)
  }
  assert.equal(await consultarHistorialCuentaCorriente(db, 9999), null)
})
