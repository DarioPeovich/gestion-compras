import assert from 'node:assert/strict'
import test from 'node:test'

import { crearAlmacenReservasPg, tomarReservaEnTransaccionPg } from '../src/services/almacenReservasDocumentoPg.js'

// El almacén PostgreSQL NO se ejecutó contra una base real (la migración no está aplicada: requiere autorización expresa y una base desechable).
// Estas pruebas usan un cliente Prisma SIMULADO que registra el SQL y sus parámetros: verifican la forma de las sentencias que garantizan la
// exclusión (advisory lock transaccional, escritura por documento) y la conversión fila ↔ objeto. NO prueban la semántica real de PostgreSQL.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'

const crearDbSimulado = ({ respuestas = [] } = {}) => {
  const sentencias = []
  const consultar = (tipo) => async (strings, ...valores) => {
    sentencias.push({ tipo, sql: strings.join('?').replace(/\s+/g, ' ').trim(), valores })
    return tipo === 'query' ? (respuestas.shift() ?? []) : 0
  }
  const tx = { $executeRaw: consultar('exec'), $queryRaw: consultar('query') }
  return { sentencias, $transaction: async (fn) => { sentencias.push({ tipo: 'tx', sql: 'BEGIN', valores: [] }); return fn(tx) }, ...tx }
}
const FILA_PG = {
  documento_id: DOC, token: 'token_0000000000000001', instancia_id: 'pestana_ana_1', usuario_id: '22222222-2222-4222-8222-222222222222', login: 'ana',
  adquirida_en: '2026-11-25T12:00:00.000Z', renovada_en: '2026-11-25T12:00:15.000Z', vence_en: '2026-11-25T12:30:15.000Z', version: 3,
}

test('la transacción de reserva toma un advisory lock por documento ANTES de leer, usa el reloj de la base y mapea la fila', async () => {
  const db = crearDbSimulado({ respuestas: [[{ ahora: '2026-11-25T12:00:30.000Z' }], [FILA_PG]] })
  const resultado = await crearAlmacenReservasPg(db).transaccion(DOC, async (tx) => ({ ahora: await tx.ahora(), fila: await tx.leer() }))
  assert.match(db.sentencias[0].sql, /^BEGIN$/)
  assert.match(db.sentencias[1].sql, /pg_advisory_xact_lock\(hashtextextended\(\?, 0\)\)/)
  assert.deepEqual(db.sentencias[1].valores, [`reserva-documento:${DOC}`])
  assert.match(db.sentencias[2].sql, /clock_timestamp\(\)/)
  assert.match(db.sentencias[3].sql, /FROM compras_reservas_documento WHERE documento_id = \?::uuid/)
  assert.equal(resultado.ahora.toISOString(), '2026-11-25T12:00:30.000Z')
  assert.equal(resultado.fila.venceEn.toISOString(), '2026-11-25T12:30:15.000Z')
  assert.deepEqual(Object.keys(resultado.fila).sort(), ['adquiridaEn', 'documentoId', 'instanciaId', 'login', 'renovadaEn', 'token', 'usuarioId', 'venceEn', 'version'], 'sin columnas de procesamiento ni de borradores')
})

test('guardar hace un único upsert por documento con las 9 columnas y borrar elimina por documento; sin fila, leer devuelve null', async () => {
  const db = crearDbSimulado({ respuestas: [[]] })
  const fecha = new Date('2026-11-25T12:00:00.000Z')
  await crearAlmacenReservasPg(db).transaccion(DOC, async (tx) => {
    assert.equal(await tx.leer(), null)
    await tx.guardar({ documentoId: DOC, token: 't'.repeat(16), instanciaId: 'pestana_ana_1', usuarioId: FILA_PG.usuario_id, login: 'ana', adquiridaEn: fecha, renovadaEn: fecha, venceEn: fecha, version: 1 })
    await tx.borrar()
  })
  const upsert = db.sentencias.find(({ sql }) => /INSERT INTO compras_reservas_documento/.test(sql))
  assert.match(upsert.sql, /ON CONFLICT \(documento_id\) DO UPDATE SET/)
  assert.equal(upsert.valores.length, 9)
  assert.match(db.sentencias.at(-1).sql, /DELETE FROM compras_reservas_documento WHERE documento_id = \?::uuid/)
  assert.deepEqual(db.sentencias.at(-1).valores, [DOC])
})

test('la migración sólo crea la tabla de reservas (sin borradores ni columnas de procesamiento) y el esquema Prisma coincide', async () => {
  const { readFileSync, readdirSync } = await import('node:fs')
  const { join } = await import('node:path')
  const raiz = join(import.meta.dirname, '..', 'prisma')
  const carpetas = readdirSync(join(raiz, 'migrations')).filter((n) => /reserva/.test(n))
  assert.deepEqual(carpetas, ['20261125000000_reserva_trabajo_documento'])
  const sql = readFileSync(join(raiz, 'migrations', carpetas[0], 'migration.sql'), 'utf8')
  assert.equal((sql.match(/CREATE TABLE/g) ?? []).length, 1)
  assert.doesNotMatch(sql, /borrador|proc_|liberar_al_terminar/i)
  const esquema = readFileSync(join(raiz, 'schema.prisma'), 'utf8')
  assert.match(esquema, /model compras_reservas_documento/)
  assert.doesNotMatch(esquema, /compras_borradores_review|proc_token|liberar_al_terminar/)
})

test('B1: sobre la transacción de registración se toma el MISMO advisory lock por documento con el cliente de esa transacción y no se abre otra transacción', async () => {
  const db = crearDbSimulado({ respuestas: [[{ ahora: '2026-11-25T12:00:30.000Z' }], [FILA_PG]] })
  const primitivas = await tomarReservaEnTransaccionPg(db, DOC)
  assert.equal(db.sentencias.some(({ tipo }) => tipo === 'tx'), false, 'no abre una transacción propia: usa la de registración')
  assert.match(db.sentencias[0].sql, /pg_advisory_xact_lock\(hashtextextended\(\?, 0\)\)/)
  assert.deepEqual(db.sentencias[0].valores, [`reserva-documento:${DOC}`], 'misma clave que adquirir, renovar y liberar')
  await primitivas.ahora()
  await primitivas.leer()
  await primitivas.borrar()
  assert.match(db.sentencias.at(-1).sql, /DELETE FROM compras_reservas_documento WHERE documento_id = \?::uuid/)
  assert.deepEqual(db.sentencias.at(-1).valores, [DOC])
})
