import assert from 'node:assert/strict'
import test from 'node:test'

import {
  asegurarProveedoresActualizados,
  formatearFechaHFSQL,
  sincronizarProveedores,
} from '../src/services/proveedoresSyncService.js'

const respuestaJson = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const crearDb = ({ cantidad = 0, maxFecha = null, status = null } = {}) => {
  const estados = []
  const upserts = []
  return {
    estados,
    upserts,
    compras_proveedores: {
      count: async () => cantidad,
      aggregate: async () => ({
        _count: { _all: cantidad },
        _max: { updated_at_hfsql: maxFecha },
      }),
      upsert: async (args) => upserts.push(args),
    },
    compras_sync_status: {
      findUnique: async () => status,
      upsert: async (args) => estados.push(args),
    },
  }
}

test('tabla vacía ejecuta sincronización completa', async () => {
  const db = crearDb()
  const urls = []
  const resultado = await sincronizarProveedores({
    db,
    fetchImpl: async (url) => {
      urls.push(String(url))
      return respuestaJson([])
    },
  })

  assert.equal(resultado.tipo, 'completa')
  assert.equal(resultado.desde, null)
  assert.match(urls[0], /\/proveedores\/sync\/$/)
})

test('tabla con datos calcula sincronización incremental desde MAX(updated_at_hfsql)', async () => {
  const maxFecha = new Date(2026, 7, 7, 10, 11, 12)
  const db = crearDb({ cantidad: 3, maxFecha })
  const urls = []
  const resultado = await sincronizarProveedores({
    db,
    fetchImpl: async (url) => {
      urls.push(String(url))
      return respuestaJson([])
    },
  })

  assert.equal(resultado.tipo, 'incremental')
  assert.equal(resultado.desde, formatearFechaHFSQL(maxFecha))
  assert.ok(urls[0].endsWith(`/proveedores/sync/${resultado.desde}`))
})

test('cache vigente evita consultar WinDev', async () => {
  const ahora = new Date('2026-08-07T12:00:00Z')
  const db = crearDb({
    cantidad: 3,
    status: { finalizado_en: new Date('2026-08-07T11:55:00Z') },
  })
  let consultas = 0
  const resultado = await asegurarProveedoresActualizados({
    db,
    ahora,
    fetchImpl: async () => {
      consultas++
      return respuestaJson([])
    },
  })

  assert.deepEqual(resultado, { sincronizado: false, motivo: 'cache_vigente' })
  assert.equal(consultas, 0)
})

test('cache vencida vuelve a sincronizar', async () => {
  const ahora = new Date('2026-08-07T12:00:00Z')
  const db = crearDb({
    cantidad: 3,
    maxFecha: new Date('2026-08-07T10:00:00Z'),
    status: { finalizado_en: new Date('2026-08-07T11:40:00Z') },
  })
  let consultas = 0
  const resultado = await asegurarProveedoresActualizados({
    db,
    ahora,
    fetchImpl: async () => {
      consultas++
      return respuestaJson([])
    },
  })

  assert.equal(resultado.sincronizado, true)
  assert.equal(consultas, 1)
})

test('un error remoto se registra y no borra la cache', async () => {
  const db = crearDb({ cantidad: 3, maxFecha: new Date('2026-08-07T10:00:00Z') })

  await assert.rejects(
    sincronizarProveedores({
      db,
      fetchImpl: async () => respuestaJson({ error: 'caído' }, 503),
    }),
    /HTTP 503/
  )

  assert.equal(db.upserts.length, 0)
  assert.equal(db.estados.at(-1).update.estado, 'error')
  assert.match(db.estados.at(-1).update.ultimo_error, /HTTP 503/)
})
