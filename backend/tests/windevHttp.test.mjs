import assert from 'node:assert/strict'
import test from 'node:test'

import { buscarPorId } from '../src/controllers/articulos.controller.js'
import {
  MAX_CONEXIONES_WINDEV_POR_DEFECTO,
  crearClienteWinDev,
} from '../src/services/windevHttp.js'

const WINDEV = 'http://windev.test'
const FAULT_SATURACION = {
  fault: {
    faultcode: 'server',
    faultstring: 'Conexión rechazada. Se ha alcanzado el número máximo de conexiones simultáneas (10) permitidas por el Webmaster para este sitio.\nVuelva a intentar',
  },
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 1))

// WinDev simulado: cuenta conexiones en curso y rechaza como el Webmaster al superar su límite.
const crearWinDevSimulado = ({ limiteSitio = 10, responder } = {}) => {
  const metricas = { enCurso: 0, maximo: 0, llamadas: [] }
  const fetchImpl = async (url, options = {}) => {
    metricas.llamadas.push({ url: String(url), method: options.method ?? 'GET' })
    metricas.enCurso += 1
    metricas.maximo = Math.max(metricas.maximo, metricas.enCurso)
    try {
      await tick()
      if (metricas.enCurso > limiteSitio) return json(FAULT_SATURACION, 500)
      return responder ? responder(url, options, metricas) : json({ ok: true })
    } finally {
      metricas.enCurso -= 1
    }
  }
  return { fetchImpl, metricas }
}

const sinEspera = async () => {}

test('una precarga con más fichas que el límite del sitio no genera una avalancha', async () => {
  const winDev = crearWinDevSimulado()
  const cliente = crearClienteWinDev({ fetchImpl: winDev.fetchImpl, maxConexiones: 4, esperar: sinEspera })
  const ids = Array.from({ length: 25 }, (_, indice) => 1000 + indice)

  const respuestas = await Promise.all(ids.map((id) => (
    cliente.fetchWinDev(`${WINDEV}/apicompras/articulos/por-id/149/${id}`)
  )))

  assert.equal(respuestas.every((response) => response.ok), true)
  assert.equal(winDev.metricas.llamadas.length, ids.length)
  assert.equal(winDev.metricas.maximo <= 4, true)
  assert.deepEqual(cliente.estado(WINDEV), { activas: 0, enCola: 0, maxConexiones: 4 })
})

test('varios documentos u operadores comparten el mismo cupo por origen WinDev', async () => {
  const winDev = crearWinDevSimulado()
  const cliente = crearClienteWinDev({ fetchImpl: winDev.fetchImpl, maxConexiones: 3, esperar: sinEspera })
  const documento = (prefijo) => Array.from({ length: 11 }, (_, indice) => (
    cliente.fetchWinDev(`${WINDEV}/apicompras/articulos/por-id/${prefijo}/${indice + 1}`)
  ))

  await Promise.all([...documento(149), ...documento(7001), ...documento(0)])

  assert.equal(winDev.metricas.llamadas.length, 33)
  assert.equal(winDev.metricas.maximo <= 3, true)
})

test('orígenes WinDev distintos no se bloquean entre sí', async () => {
  const enCursoPorOrigen = new Map()
  let maximoGlobal = 0
  let enCursoGlobal = 0
  const fetchImpl = async (url) => {
    const origen = new URL(url).origin
    enCursoPorOrigen.set(origen, (enCursoPorOrigen.get(origen) ?? 0) + 1)
    enCursoGlobal += 1
    maximoGlobal = Math.max(maximoGlobal, enCursoGlobal)
    await tick()
    enCursoGlobal -= 1
    enCursoPorOrigen.set(origen, enCursoPorOrigen.get(origen) - 1)
    return json({ ok: true })
  }
  const cliente = crearClienteWinDev({ fetchImpl, maxConexiones: 2, esperar: sinEspera })

  await Promise.all([
    ...Array.from({ length: 4 }, () => cliente.fetchWinDev('http://empresa-a.test/x')),
    ...Array.from({ length: 4 }, () => cliente.fetchWinDev('http://empresa-b.test/x')),
  ])

  assert.equal(maximoGlobal, 4)
})

test('un rechazo transitorio por saturación se reintenta y la ficha se recupera', async () => {
  let intentos = 0
  const pausas = []
  const cliente = crearClienteWinDev({
    maxConexiones: 4,
    esperar: async (ms) => { pausas.push(ms) },
    fetchImpl: async () => {
      intentos += 1
      return intentos === 1 ? json(FAULT_SATURACION, 500) : json([{ articulos_id: 4973 }])
    },
  })

  const response = await cliente.fetchWinDev(`${WINDEV}/apicompras/articulos/por-id/149/4973`)

  assert.equal(response.ok, true)
  assert.deepEqual(await response.json(), [{ articulos_id: 4973 }])
  assert.equal(intentos, 2)
  assert.equal(pausas.length, 1)
})

test('una saturación persistente agota los reintentos y devuelve el rechazo original', async () => {
  let intentos = 0
  const cliente = crearClienteWinDev({
    maxConexiones: 4,
    esperar: sinEspera,
    fetchImpl: async () => {
      intentos += 1
      return json(FAULT_SATURACION, 500)
    },
  })

  const response = await cliente.fetchWinDev(`${WINDEV}/apicompras/articulos/por-id/149/7035`)

  assert.equal(response.status, 500)
  assert.equal((await response.json()).fault.faultcode, 'server')
  assert.equal(intentos, 4)
})

test('otros errores HTTP de WinDev y los POST no se reintentan', async () => {
  let intentos = 0
  const cliente = crearClienteWinDev({
    maxConexiones: 4,
    esperar: sinEspera,
    fetchImpl: async (_url, options = {}) => {
      intentos += 1
      return options.method === 'POST' ? json(FAULT_SATURACION, 500) : json({ error: 'fallo' }, 500)
    },
  })

  assert.equal((await cliente.fetchWinDev(`${WINDEV}/x`)).status, 500)
  assert.equal(intentos, 1)
  assert.equal((await cliente.fetchWinDev(`${WINDEV}/apicompras/operacion`, { method: 'POST' })).status, 500)
  assert.equal(intentos, 2)
})

test('el timeout empieza a correr al obtener el cupo, no durante la espera en cola', async () => {
  const abortadas = []
  const cliente = crearClienteWinDev({
    maxConexiones: 1,
    esperar: sinEspera,
    fetchImpl: async (url, { signal } = {}) => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      if (signal?.aborted) abortadas.push(url)
      return json({ ok: true })
    },
  })

  const respuestas = await Promise.all([1, 2, 3].map((n) => (
    cliente.fetchWinDev(`${WINDEV}/${n}`, {}, { timeoutMs: 50 })
  )))

  assert.equal(respuestas.every((response) => response.ok), true)
  assert.deepEqual(abortadas, [])
})

test('el cupo por defecto deja margen bajo el límite de 10 conexiones del sitio', () => {
  assert.equal(MAX_CONEXIONES_WINDEV_POR_DEFECTO < 10, true)
  assert.equal(crearClienteWinDev().estado(WINDEV).maxConexiones > 0, true)
})

test('por-id: once fichas concurrentes del proveedor se resuelven sin superar el cupo', async () => {
  const winDev = crearWinDevSimulado({
    limiteSitio: MAX_CONEXIONES_WINDEV_POR_DEFECTO,
    responder: (url) => json([{ articulos_id: Number(String(url).split('/').at(-1)) }]),
  })
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = winDev.fetchImpl
  try {
    const ids = [526, 522, 5004, 5015, 5343, 13379, 6881, 4973, 5072, 7035, 13319]
    const resultados = await Promise.all(ids.map(async (id) => {
      const res = {
        statusCode: 200,
        body: null,
        status(codigo) { this.statusCode = codigo; return this },
        json(body) { this.body = body; return this },
      }
      let error
      await buscarPorId({
        params: { proveedorId: '149', articuloId: String(id) },
        contextoEmpresa: { windevApiUrl: WINDEV },
        prismaEmpresa: {
          compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 149 }) },
        },
      }, res, (valor) => { error = valor })
      return { id, res, error }
    }))

    assert.equal(resultados.every(({ error }) => error === undefined), true)
    assert.equal(resultados.every(({ id, res }) => res.body.data[0].articulos_id === id), true)
    assert.equal(winDev.metricas.maximo <= MAX_CONEXIONES_WINDEV_POR_DEFECTO, true)
  } finally {
    globalThis.fetch = fetchAnterior
  }
})
