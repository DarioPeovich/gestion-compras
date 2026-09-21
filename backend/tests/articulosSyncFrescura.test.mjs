import assert from 'node:assert/strict'
import test from 'node:test'

import { asegurarArticulosActualizados } from '../src/services/articulosSyncService.js'

const WINDEV_EMPRESA = 'http://empresa-prueba.local'
const BASE_EMPRESA = 'BD_PRUEBA_ARTICULOS'

const respuestaJson = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const crearDb = ({ cantidad = 0, ultimaFechaHfsql = null, status = null } = {}) => {
  const escrituras = []
  const estados = []
  const db = {
    escrituras,
    estados,
    compras_articulos_cache: {
      count: async () => cantidad,
      aggregate: async () => ({
        _count: { _all: cantidad },
        _max: { updated_at_hfsql: ultimaFechaHfsql },
      }),
    },
    compras_sync_status: {
      findUnique: async () => status,
      upsert: async ({ update, create }) => {
        estados.push(update ?? create)
        return update ?? create
      },
    },
    $transaction: async (callback) => {
      const pendientes = []
      const tx = {
        compras_articulos_cache: {
          upsert: async ({ create }) => { pendientes.push(create) },
        },
      }
      const resultado = await callback(tx)
      escrituras.push(...pendientes)
      return resultado
    },
  }
  return db
}

const fetchIncrementalVacio = (urls = []) => async (url) => {
  urls.push(String(url))
  return respuestaJson([])
}

test('A. caché vigente no sincroniza ni consulta WinDev', async () => {
  const ahora = new Date('2026-09-21T12:00:00Z')
  const db = crearDb({
    cantidad: 12339,
    status: { finalizado_en: new Date('2026-09-21T11:55:00Z') },
  })
  let consultas = 0
  const resultado = await asegurarArticulosActualizados({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    ahora,
    fetchImpl: async () => { consultas += 1; return respuestaJson([]) },
  })

  assert.deepEqual(resultado, { sincronizado: false, motivo: 'cache_vigente' })
  assert.equal(consultas, 0)
})

test('B. caché vencida ejecuta el incremental existente', async () => {
  const ahora = new Date('2026-09-21T12:00:00Z')
  const db = crearDb({
    cantidad: 12339,
    ultimaFechaHfsql: new Date('2026-09-20T10:00:00Z'),
    status: { finalizado_en: new Date('2026-09-21T11:00:00Z') },
  })
  const urls = []
  const resultado = await asegurarArticulosActualizados({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    ahora,
    fetchImpl: fetchIncrementalVacio(urls),
  })

  assert.equal(resultado.sincronizado, true)
  assert.equal(resultado.tipo, 'incremental')
  assert.equal(urls.length, 1)
  assert.match(urls[0], /\/apicompras\/articulos\/sync\//)
})

test('C. caché vacío ejecuta sincronización completa', async () => {
  const db = crearDb({ cantidad: 0 })
  const urls = []
  const resultado = await asegurarArticulosActualizados({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    fetchImpl: async (url) => {
      urls.push(String(url))
      if (String(url).endsWith('/count')) return respuestaJson({ total: 0 })
      return respuestaJson([])
    },
  })

  assert.equal(resultado.sincronizado, true)
  assert.equal(resultado.tipo, 'completa')
})

test('D. WinDev caído con caché previa: no lanza, informa uso de caché anterior', async () => {
  const ahora = new Date('2026-09-21T12:00:00Z')
  const db = crearDb({
    cantidad: 12339,
    ultimaFechaHfsql: new Date('2026-09-20T10:00:00Z'),
    status: { finalizado_en: new Date('2026-09-21T11:00:00Z') },
  })
  const resultado = await asegurarArticulosActualizados({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    ahora,
    fetchImpl: async () => respuestaJson({ error: 'caído' }, 503),
  })

  assert.equal(resultado.sincronizado, false)
  assert.equal(resultado.usandoCacheAnterior, true)
  assert.match(resultado.error.message, /HTTP 503/)
  assert.equal(db.escrituras.length, 0)
})

test('E. dos requests simultáneas de la misma empresa comparten un único incremental real', async () => {
  const ahora = new Date('2026-09-21T12:00:00Z')
  const db = crearDb({
    cantidad: 12339,
    ultimaFechaHfsql: new Date('2026-09-20T10:00:00Z'),
    status: { finalizado_en: new Date('2026-09-21T11:00:00Z') },
  })
  let consultas = 0
  let liberar
  const respuestaPendiente = new Promise((resolve) => { liberar = resolve })
  const opciones = {
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: 'BD_ARTICULOS_CONCURRENTE',
    ahora,
    fetchImpl: async () => { consultas += 1; return respuestaPendiente },
  }

  const primera = asegurarArticulosActualizados(opciones)
  const segunda = asegurarArticulosActualizados(opciones)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(consultas, 1)
  liberar(respuestaJson([]))
  assert.deepEqual(await primera, await segunda)
})
