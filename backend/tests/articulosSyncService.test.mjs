import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  formatearFechaHfsql,
  mapearArticuloWinDev,
  parsearFechaHfsqlNaive,
  sincronizarArticulos,
} from '../src/services/articulosSyncService.js'
import { sincronizarArticulos as sincronizarArticulosController } from '../src/controllers/sync.controller.js'

const articulo = (id = 1, cambios = {}) => ({
  hfsql_articulos_id: id,
  descripcion: `Artículo ${id}`,
  cod_barras: '',
  fecha_actualizacion: '2026-08-07T19:36:12.130',
  precio_costo: 12.345678,
  utilidad1: 25.5851,
  utilidad2: 0,
  utilidad3: 0,
  utilidad4: 0,
  utilidad5: 0,
  alicuota_iva: 21,
  imp_interno_tipo: 1,
  imp_interno_alicuota: 0,
  imp_interno_monto: 0,
  itc: 0,
  idc: 0,
  cod_auxiliar: String(id),
  ...cambios,
})

const respuesta = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})

const crearDb = ({ cantidad = 0, ultimaFecha = null, fallarId = null } = {}) => {
  const escrituras = []
  const status = []
  const db = {
    escrituras,
    status,
    compras_articulos_cache: {
      aggregate: async () => ({ _count: { _all: cantidad }, _max: { updated_at_hfsql: ultimaFecha } }),
    },
    compras_sync_status: {
      upsert: async ({ update }) => { status.push(update); return update },
    },
    $transaction: async (callback) => {
      const pendientes = []
      const tx = { compras_articulos_cache: { upsert: async ({ create }) => {
        if (create.hfsql_articulos_id === fallarId) throw new Error('fallo Prisma')
        pendientes.push(create)
      } } }
      const resultado = await callback(tx)
      escrituras.push(...pendientes)
      return resultado
    },
  }
  return db
}

const fetchInicial = (lotes, urls = []) => async (url) => {
  urls.push(String(url))
  if (String(url).endsWith('/count')) return respuesta({ total: lotes.flat().length })
  const match = /\/inicial\/(\d+)\/(\d+)$/.exec(String(url))
  if (!match) throw new Error(`URL inesperada: ${url}`)
  const desde = Number(match[1])
  return respuesta(lotes[Math.floor((desde - 1) / 2)] ?? [])
}

test('fecha HFSQL naive conserva componentes y round-trip con getters UTC', () => {
  const fecha = parsearFechaHfsqlNaive('2026-08-07T19:36:12.130')
  assert.equal(fecha.toISOString(), '2026-08-07T19:36:12.130Z')
  assert.equal(formatearFechaHfsql(fecha), '20260807193612')
})

test('rechaza fechas HFSQL inexistentes o con formato/offset distinto', () => {
  for (const valor of ['2026-02-30T10:00:00.000', '2026-08-07 19:36:12', '2026-08-07T19:36:12Z']) {
    assert.throws(() => parsearFechaHfsqlNaive(valor), /fecha_actualizacion/)
  }
})

test('mapea contrato, preserva extra, normaliza barras y redondea HALF_UP', () => {
  const mapeado = mapearArticuloWinDev(articulo(7, { cod_barras: '  ', utilidad1: 25.5851 }))
  assert.equal(mapeado.cod_barras, null)
  assert.equal(mapeado.utilidad_lista_1, '25.59')
  assert.equal(mapeado.precio_costo, '12.345678')
  assert.deepEqual(mapeado.extra, { cod_auxiliar: '7' })
})

test('valida identidad, descripción, barras, números y fecha antes de Prisma', () => {
  const invalidos = [
    articulo(undefined, { hfsql_articulos_id: 0 }),
    articulo(1, { descripcion: '   ' }),
    articulo(1, { cod_barras: '1'.repeat(21) }),
    articulo(1, { precio_costo: Number.NaN }),
    articulo(1, { utilidad1: Number.POSITIVE_INFINITY }),
    articulo(1, { imp_interno_tipo: 1.5 }),
    articulo(1, { fecha_actualizacion: 'inválida' }),
  ]
  for (const invalido of invalidos) assert.throws(() => mapearArticuloWinDev(invalido))
})

test('carga inicial usa URL empresarial, db recibido y transacciones por lote', async () => {
  const db = crearDb()
  const urls = []
  const resultado = await sincronizarArticulos({
    db, postgresDatabase: 'empresa_a', windevApiUrl: 'https://empresa-a.test/base/',
    fetchImpl: fetchInicial([[articulo(1), articulo(2)], [articulo(3)]], urls), loteIds: 2,
  })
  assert.deepEqual(resultado, { sincronizados: 3, tipo: 'completa', desde: null })
  assert.equal(db.escrituras.length, 3)
  assert.equal(urls[0], 'https://empresa-a.test/base/apicompras/articulos/count')
  assert.equal(urls[1], 'https://empresa-a.test/base/apicompras/articulos/inicial/1/2')
  assert.equal(urls[2], 'https://empresa-a.test/base/apicompras/articulos/inicial/3/4')
})

test('carga inicial atraviesa rangos vacíos sin confundir count con max ID', async () => {
  const db = crearDb()
  const lotes = [[articulo(1)], [], [articulo(5)]]
  const resultado = await sincronizarArticulos({
    db, postgresDatabase: 'huecos', windevApiUrl: 'http://huecos.test',
    fetchImpl: fetchInicial(lotes), loteIds: 2, maxVacios: 3,
  })
  assert.equal(resultado.sincronizados, 2)
  assert.deepEqual(db.escrituras.map((x) => x.hfsql_articulos_id), [1, 5])
})

test('empresas distintas escriben exclusivamente en su propio db', async () => {
  const dbA = crearDb()
  const dbB = crearDb()
  await Promise.all([
    sincronizarArticulos({
      db: dbA, postgresDatabase: 'aislada-a', windevApiUrl: 'http://a.test',
      fetchImpl: fetchInicial([[articulo(101)]]), loteIds: 1,
    }),
    sincronizarArticulos({
      db: dbB, postgresDatabase: 'aislada-b', windevApiUrl: 'http://b.test',
      fetchImpl: fetchInicial([[articulo(202)]]), loteIds: 1,
    }),
  ])
  assert.deepEqual(dbA.escrituras.map((x) => x.hfsql_articulos_id), [101])
  assert.deepEqual(dbB.escrituras.map((x) => x.hfsql_articulos_id), [202])
})

test('count inválido y lote no-array dejan status error', async () => {
  for (const responder of [
    async () => respuesta({ total: -1 }),
    async (url) => String(url).endsWith('/count') ? respuesta({ total: 1 }) : respuesta({ dato: [] }),
  ]) {
    const db = crearDb()
    await assert.rejects(sincronizarArticulos({
      db, postgresDatabase: `invalida-${Math.random()}`, windevApiUrl: 'http://empresa.test', fetchImpl: responder,
    }))
    assert.equal(db.status.at(-1).estado, 'error')
  }
})

test('traduce HTTP, JSON inválido, red y timeout a errores explícitos', async () => {
  const casos = [
    { fetchImpl: async () => respuesta({}, 503), patron: /HTTP 503/ },
    {
      fetchImpl: async () => new Response('{', { status: 200 }),
      patron: /JSON inválido/,
    },
    { fetchImpl: async () => { throw new TypeError('ECONNREFUSED') }, patron: /No se pudo consultar/ },
    {
      fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(Object.assign(new Error('abort'), { name: 'AbortError' })))
      }),
      patron: /Timeout/,
      timeoutMs: 5,
    },
  ]
  for (const [indice, caso] of casos.entries()) {
    const db = crearDb()
    await assert.rejects(sincronizarArticulos({
      db,
      postgresDatabase: `error-remoto-${indice}`,
      windevApiUrl: 'http://empresa.test',
      fetchImpl: caso.fetchImpl,
      timeoutMs: caso.timeoutMs ?? 100,
    }), caso.patron)
    assert.equal(db.status.at(-1).estado, 'error')
  }
})

test('artículo inválido produce cero escrituras del lote', async () => {
  const db = crearDb()
  await assert.rejects(sincronizarArticulos({
    db, postgresDatabase: 'lote-invalido', windevApiUrl: 'http://empresa.test',
    fetchImpl: fetchInicial([[articulo(1), articulo(2, { descripcion: '' })]]), loteIds: 2,
  }))
  assert.equal(db.escrituras.length, 0)
})

test('fallo posterior conserva lote anterior confirmado y registra error', async () => {
  const db = crearDb({ fallarId: 3 })
  await assert.rejects(sincronizarArticulos({
    db, postgresDatabase: 'fallo-posterior', windevApiUrl: 'http://empresa.test',
    fetchImpl: fetchInicial([[articulo(1), articulo(2)], [articulo(3)]]), loteIds: 2,
  }))
  assert.deepEqual(db.escrituras.map((x) => x.hfsql_articulos_id), [1, 2])
  assert.equal(db.status.at(-1).estado, 'error')
})

test('incremental usa máxima fecha naive y [] finaliza correctamente', async () => {
  const db = crearDb({ cantidad: 10, ultimaFecha: parsearFechaHfsqlNaive('2026-08-07T19:36:12.130') })
  const urls = []
  const resultado = await sincronizarArticulos({
    db, postgresDatabase: 'incremental', windevApiUrl: 'http://empresa.test',
    fetchImpl: async (url) => { urls.push(String(url)); return respuesta([]) },
  })
  assert.deepEqual(resultado, { sincronizados: 0, tipo: 'incremental', desde: '20260807193612' })
  assert.equal(urls[0], 'http://empresa.test/apicompras/articulos/sync/20260807193612')
  assert.equal(db.status.at(-1).estado, 'completo')
})

test('misma base coalesce sync concurrente y bases distintas no se bloquean', async () => {
  let liberar
  const bloqueo = new Promise((resolve) => { liberar = resolve })
  const iniciar = (base) => sincronizarArticulos({
    db: crearDb(), postgresDatabase: base, windevApiUrl: `http://${base}.test`,
    fetchImpl: async (url) => { await bloqueo; return String(url).endsWith('/count') ? respuesta({ total: 0 }) : respuesta([]) },
  })
  const a1 = iniciar('concurrente-a')
  const a2 = iniciar('concurrente-a')
  const b = iniciar('concurrente-b')
  assert.equal(a1, a2)
  assert.notEqual(a1, b)
  liberar()
  await Promise.all([a1, a2, b])
})

test('controller pasa exclusivamente Prisma y contexto empresariales', async () => {
  const source = await readFile(new URL('../src/controllers/sync.controller.js', import.meta.url), 'utf8')
  assert.match(source, /db: req\.prismaEmpresa/)
  assert.match(source, /windevApiUrl: req\.contextoEmpresa\.windevApiUrl/)
  assert.match(source, /postgresDatabase: req\.contextoEmpresa\.postgresDatabase/)
  assert.doesNotMatch(source, /DATABASE_URL|WINDEV_API_URL/)
  assert.equal(typeof sincronizarArticulosController, 'function')
})

test('ruta conserva pipeline multiempresa y bootstrap no inicia sincronización', async () => {
  const [ruta, bootstrap, servicio] = await Promise.all([
    readFile(new URL('../src/routes/sync.routes.js', import.meta.url), 'utf8'),
    readFile(new URL('../index.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/articulosSyncService.js', import.meta.url), 'utf8'),
  ])
  assert.match(ruta, /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/)
  assert.match(ruta, /router\.post\('\/articulos', sincronizarArticulos\)/)
  assert.doesNotMatch(bootstrap, /sincronizarArticulos|inicializarArticulos/)
  assert.doesNotMatch(servicio, /config\/prisma|DATABASE_URL|localhost\/apicompras/)
})
