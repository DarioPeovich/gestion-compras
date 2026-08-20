import assert from 'node:assert/strict'
import test from 'node:test'

import {
  asegurarProveedoresActualizados,
  formatearFechaHFSQL,
  sincronizarProveedores,
} from '../src/services/proveedoresSyncService.js'

const WINDEV_EMPRESA = 'http://empresa-prueba.local'
const BASE_EMPRESA = 'BD_PRUEBA'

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
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    fetchImpl: async (url) => {
      urls.push(String(url))
      return respuestaJson([])
    },
  })

  assert.equal(resultado.tipo, 'completa')
  assert.equal(resultado.desde, null)
  assert.equal(urls[0], `${WINDEV_EMPRESA}/apicompras/proveedores/sync/`)
})

test('tabla con datos calcula sincronización incremental desde MAX(updated_at_hfsql)', async () => {
  const maxFecha = new Date(2026, 7, 7, 10, 11, 12)
  const db = crearDb({ cantidad: 3, maxFecha })
  const urls = []
  const resultado = await sincronizarProveedores({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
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
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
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
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    ahora,
    fetchImpl: async () => {
      consultas++
      return respuestaJson([])
    },
  })

  assert.equal(resultado.sincronizado, true)
  assert.equal(consultas, 1)
})

test('windevApiUrl es obligatoria y no usa entorno ni localhost como fallback', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.local'
  let consultas = 0

  try {
    await assert.rejects(
      sincronizarProveedores({
        db: crearDb(),
        postgresDatabase: BASE_EMPRESA,
        fetchImpl: async () => {
          consultas++
          return respuestaJson([])
        },
      }),
      /windevApiUrl empresarial no está configurada/,
    )
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }

  assert.equal(consultas, 0)
})

test('cache vencida con WinDev caído informa uso de cache anterior', async () => {
  const db = crearDb({
    cantidad: 3,
    maxFecha: new Date('2026-08-07T10:00:00Z'),
    status: { finalizado_en: new Date('2026-08-07T11:00:00Z') },
  })
  const resultado = await asegurarProveedoresActualizados({
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: BASE_EMPRESA,
    ahora: new Date('2026-08-07T12:00:00Z'),
    fetchImpl: async () => respuestaJson({ error: 'caído' }, 503),
  })

  assert.equal(resultado.sincronizado, false)
  assert.equal(resultado.usandoCacheAnterior, true)
  assert.match(resultado.error.message, /HTTP 503/)
  assert.equal(db.upserts.length, 0)
})

test('sincronizaciones simultáneas de la misma base comparten un único proceso', async () => {
  const db = crearDb()
  let consultas = 0
  let liberar
  const respuestaPendiente = new Promise((resolve) => { liberar = resolve })
  const opciones = {
    db,
    windevApiUrl: WINDEV_EMPRESA,
    postgresDatabase: 'BD_CONCURRENTE',
    fetchImpl: async () => {
      consultas++
      return respuestaPendiente
    },
  }

  const primera = sincronizarProveedores(opciones)
  const segunda = sincronizarProveedores(opciones)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(consultas, 1)
  liberar(respuestaJson([]))
  assert.deepEqual(await primera, await segunda)
})

test('sincronizaciones simultáneas de bases diferentes son independientes', async () => {
  let consultas = 0
  const fetchImpl = async () => {
    consultas++
    return respuestaJson([])
  }

  await Promise.all([
    sincronizarProveedores({
      db: crearDb(),
      windevApiUrl: 'http://empresa-1.local',
      postgresDatabase: 'BD_EMPRESA_1',
      fetchImpl,
    }),
    sincronizarProveedores({
      db: crearDb(),
      windevApiUrl: 'http://empresa-2.local',
      postgresDatabase: 'BD_EMPRESA_2',
      fetchImpl,
    }),
  ])

  assert.equal(consultas, 2)
})

test('un error remoto se registra y no borra la cache', async () => {
  const db = crearDb({ cantidad: 3, maxFecha: new Date('2026-08-07T10:00:00Z') })

  await assert.rejects(
    sincronizarProveedores({
      db,
      windevApiUrl: WINDEV_EMPRESA,
      postgresDatabase: BASE_EMPRESA,
      fetchImpl: async () => respuestaJson({ error: 'caído' }, 503),
    }),
    /HTTP 503/
  )

  assert.equal(db.upserts.length, 0)
  assert.equal(db.estados.at(-1).update.estado, 'error')
  assert.match(db.estados.at(-1).update.ultimo_error, /HTTP 503/)
})
