import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { crearRegistrarComprobante } from '../src/controllers/comprobantes.controller.js'
import { consultarCuentaCorriente } from '../src/services/cuentaCorrienteService.js'

// Cuenta Corriente calculada (documento 14, secciones 3.1 y 15) sobre PostgreSQL REAL. Requiere SES_CTACTE_PG_REAL=1 y DATABASE_URL con permiso
// CREATE DATABASE:
//   $env:SES_CTACTE_PG_REAL='1'; node --env-file=.env --test tests/cuentaCorriente.test.mjs
// Crea y destruye SÓLO la base descartable ses_ctacte_test.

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

pg('altas reales: fiscales y notas internas integran el saldo y no se graban movimientos', async () => {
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
  assert.equal(await db.compras_cc_movimientos.count(), 0)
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
