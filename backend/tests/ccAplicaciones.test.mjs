import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

// Integridad estructural de compras_cc_aplicaciones (documento 14, A2) sobre PostgreSQL REAL, con migrate deploy. Requiere SES_CTACTE_PG_REAL=1 y
// DATABASE_URL con permiso CREATE DATABASE:
//   $env:SES_CTACTE_PG_REAL='1'; node --env-file=.env --test tests/ccAplicaciones.test.mjs
// Crea y destruye SÓLO las bases descartables ses_ccaplic_*.

const HABILITADO = process.env.SES_CTACTE_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const MIGRACION = '20261227001000_integridad_cc_aplicaciones'
const PRISMA = join(import.meta.dirname, '..', 'prisma')
const BASES = { nueva: 'ses_ccaplic_nueva', previa: 'ses_ccaplic_previa', incompatible: 'ses_ccaplic_incompatible' }
const RESTRICCIONES = ['nota_credito_id_fkey', 'factura_id_fkey', 'nota_debito_id_fkey', 'origen_check', 'destino_check', 'importe_check']
  .map((sufijo) => `compras_cc_aplicaciones_${sufijo}`).sort()
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_CTACTE_PG_REAL=1 y DATABASE_URL', timeout: 120_000 }, fn)
let admin
let cadenaPrevia // copia de prisma/ sin esta migración: las posteriores no dependen de ella y el cliente actual las necesita
const clientes = []

const deploy = (base, schema = join(PRISMA, 'schema.prisma')) => spawnSync(process.execPath, [
  join(import.meta.dirname, '..', 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', schema,
], { env: { ...process.env, DATABASE_URL: urlDe(base) }, encoding: 'utf8' })
const migrar = (base, schema) => {
  const r = deploy(base, schema)
  assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
  return r.stdout
}
const crearBase = async (base) => {
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
}
const conectar = (base) => { const db = clienteDe(base); clientes.push(db); return db }

// Proveedor, factura (1), nota de crédito (2), nota de débito (3) y pago (1).
const sembrar = async (db) => {
  await db.compras_comprobantes_tipo.createMany({ data: [[1, 'D', 1], [4, 'C', -1], [7, 'D', 1]].map(([id, produce, factor]) => (
    { id, descripcion: `Tipo ${id}`, descrip_abrev: `T${id}`, letra: 'A', produce, factor, cbte_fiscal: true })), skipDuplicates: true })
  await db.compras_proveedores.create({ data: { id: 1, razon_social: 'Proveedor 1' } })
  for (const [id, tipo] of [[1, 1], [2, 4], [3, 7]]) {
    await db.compras_comprobantes.create({ data: {
      id, proveedor_id: 1, comprobante_tipo_id: tipo, punto_venta: 1, numero_comprobante: id, fecha: new Date('2026-09-01'), total: '100', saldo: '100', usuario_id: 1,
    } })
  }
  await db.compras_pagos.create({ data: { id: 1, proveedor_id: 1, importe_total: '100', saldo: '100', usuario_id: 1 } })
}
const VALIDA = { pago_id: 1, nota_credito_id: null, factura_id: 1, nota_debito_id: null, importe: '10.000001' }
const insertar = (db, cambios = {}) => {
  const f = { ...VALIDA, ...cambios }
  const sql = (valor) => (valor == null ? 'NULL' : `'${valor}'`)
  return db.$executeRawUnsafe(`INSERT INTO compras_cc_aplicaciones (proveedor_id, pago_id, nota_credito_id, factura_id, nota_debito_id, importe, usuario_id)
    VALUES (1, ${sql(f.pago_id)}, ${sql(f.nota_credito_id)}, ${sql(f.factura_id)}, ${sql(f.nota_debito_id)}, ${sql(f.importe)}, 1)`)
}
// Las cuatro combinaciones de origen y destino, con parciales repetidas sobre los mismos documentos.
const COMBINACIONES = [
  {}, { importe: '0.000001' }, { factura_id: null, nota_debito_id: 3 },
  { pago_id: null, nota_credito_id: 2 }, { pago_id: null, nota_credito_id: 2, factura_id: null, nota_debito_id: 3 },
]
const filasDe = async (db) => (await db.$queryRawUnsafe('SELECT to_jsonb(a)::text AS fila FROM compras_cc_aplicaciones a ORDER BY id')).map((f) => f.fila)
const restriccionesDe = async (db) => (await db.$queryRawUnsafe(`SELECT conname::text AS nombre FROM pg_constraint
  WHERE conrelid = 'compras_cc_aplicaciones'::regclass AND convalidated ORDER BY conname`)).map((f) => f.nombre)

const verificarRechazos = async (db) => {
  const casos = [
    [{ pago_id: null, nota_credito_id: 999 }, 'nota_credito_id_fkey'],
    [{ factura_id: 999 }, 'factura_id_fkey'],
    [{ factura_id: null, nota_debito_id: 999 }, 'nota_debito_id_fkey'],
    [{ pago_id: null }, 'origen_check'],
    [{ nota_credito_id: 2 }, 'origen_check'],
    [{ factura_id: null }, 'destino_check'],
    [{ nota_debito_id: 3 }, 'destino_check'],
    [{ importe: '0' }, 'importe_check'],
    [{ importe: '-0.000001' }, 'importe_check'],
    [{ importe: 'NaN' }, 'importe_check'],
  ]
  const antes = await filasDe(db)
  for (const [cambios, restriccion] of casos) {
    await assert.rejects(insertar(db, cambios), new RegExp(`compras_cc_aplicaciones_${restriccion}`), JSON.stringify(cambios))
  }
  await assert.rejects(insertar(db, { importe: 'Infinity' }), /22003/, 'infinito: fuera del rango de DECIMAL(19,6)')
  await assert.rejects(insertar(db, { importe: null }), /23502/, 'importe obligatorio')
  for (const [id, restriccion] of [[1, 'factura_id_fkey'], [2, 'nota_credito_id_fkey'], [3, 'nota_debito_id_fkey']]) {
    await assert.rejects(db.$executeRawUnsafe(`DELETE FROM compras_comprobantes WHERE id = ${id}`), new RegExp(`compras_cc_aplicaciones_${restriccion}`), `borrado de ${id}`)
  }
  assert.deepEqual(await filasDe(db), antes)
  assert.equal(await db.compras_comprobantes.count(), 3)
}

before(async () => {
  if (!HABILITADO) return
  admin = clienteDe('postgres')
  cadenaPrevia = mkdtempSync(join(tmpdir(), 'ses-ccaplic-cadena-'))
  cpSync(PRISMA, cadenaPrevia, { recursive: true })
  for (const nombre of readdirSync(join(cadenaPrevia, 'migrations'), { withFileTypes: true })) {
    if (nombre.isDirectory() && nombre.name === MIGRACION) rmSync(join(cadenaPrevia, 'migrations', nombre.name), { recursive: true })
  }
  for (const base of Object.values(BASES)) await crearBase(base)
})

after(async () => {
  if (!HABILITADO) return
  for (const db of clientes) await db.$disconnect()
  for (const base of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(cadenaPrevia, { recursive: true, force: true })
})

pg('base nueva con la cadena completa: admite las aplicaciones válidas y rechaza las inválidas', async () => {
  assert.match(migrar(BASES.nueva), new RegExp(MIGRACION))
  const db = conectar(BASES.nueva)
  await sembrar(db)
  for (const cambios of COMBINACIONES) await insertar(db, cambios)
  assert.equal(await db.compras_cc_aplicaciones.count(), COMBINACIONES.length)
  const nc = await db.compras_comprobantes.findUnique({ where: { id: 2 }, include: { aplicaciones_como_nota_credito: { include: { compras_factura: true, compras_nota_debito: true } } } })
  assert.deepEqual(nc.aplicaciones_como_nota_credito.map((a) => [a.compras_factura?.id ?? null, a.compras_nota_debito?.id ?? null]).sort(), [[1, null], [null, 3]].sort())
  assert.deepEqual(await db.compras_pagos.count(), 1, 'aplicar una nota de crédito no genera pagos')
  await verificarRechazos(db)
})

pg('desde el esquema anterior: conserva las filas válidas y queda con las restricciones', async () => {
  migrar(BASES.previa, join(cadenaPrevia, 'schema.prisma'))
  const db = conectar(BASES.previa)
  await sembrar(db)
  for (const cambios of COMBINACIONES) await insertar(db, cambios)
  const antes = await filasDe(db)
  const restriccionesAntes = await restriccionesDe(db)

  assert.match(migrar(BASES.previa), new RegExp(MIGRACION))
  assert.deepEqual(await filasDe(db), antes)
  assert.deepEqual(await restriccionesDe(db), [...restriccionesAntes, ...RESTRICCIONES].sort())
  await verificarRechazos(db)
})

pg('con una fila incompatible la migración falla, sin alterarla ni dejar restricciones parciales', async () => {
  migrar(BASES.incompatible, join(cadenaPrevia, 'schema.prisma'))
  const db = conectar(BASES.incompatible)
  await sembrar(db)
  await insertar(db)
  await insertar(db, { importe: 'NaN' })
  const antes = await filasDe(db)
  const restriccionesAntes = await restriccionesDe(db)

  const r = deploy(BASES.incompatible)
  assert.notEqual(r.status, 0)
  assert.match(`${r.stdout} ${r.stderr}`, /compras_cc_aplicaciones_importe_check/)
  assert.deepEqual(await filasDe(db), antes)
  assert.deepEqual(await restriccionesDe(db), restriccionesAntes)
})
