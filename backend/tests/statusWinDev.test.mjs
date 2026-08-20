import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { getStatusWinDev } from '../src/controllers/status.controller.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { TIMEOUT_STATUS_WINDEV_MS } from '../src/services/windevClient.js'

const WINDEV_URL = 'http://gestion-ventas.test'
const POSTGRES_DATABASE = 'BD_STATUS_TEST'

function respuestaFetch(body, { status = 200, texto } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (texto === undefined ? JSON.stringify(body) : texto),
  }
}

function respuestaExpress() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      return this
    },
  }
}

async function ejecutar(fetchImpl, opciones = {}) {
  const windevApiUrl = Object.hasOwn(opciones, 'windevApiUrl')
    ? opciones.windevApiUrl
    : WINDEV_URL
  const req = opciones.req ?? {}
  const fetchAnterior = global.fetch
  const urlAnterior = process.env.WINDEV_API_URL
  const consoleErrorAnterior = console.error
  let llamada

  global.fetch = async (url, options) => {
    llamada = { url, options }
    return fetchImpl(url, options)
  }
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'
  console.error = () => {}

  try {
    const res = respuestaExpress()
    await getStatusWinDev({
      contextoEmpresa: {
        postgresDatabase: POSTGRES_DATABASE,
        windevApiUrl,
      },
      query: { windevApiUrl: 'http://query-no-permitida.test' },
      body: { windevApiUrl: 'http://body-no-permitida.test' },
      params: { windevApiUrl: 'http://params-no-permitida.test' },
      ...req,
    }, res)
    return { res, llamada }
  } finally {
    global.fetch = fetchAnterior
    console.error = consoleErrorAnterior
    if (urlAnterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = urlAnterior
  }
}

const respuestaGenerica = {
  ok: false,
  servicio: 'Gestión Ventas API',
  estado: 'NO_DISPONIBLE',
  database: { estado: 'NO_VERIFICADA' },
}

test('estado activo devuelve 200 y conserva el contrato estable', async () => {
  const remoto = {
    ok: true,
    servicio: 'Gestión Ventas API',
    version: '1.0',
    timestamp: '2026-07-27T12:00:00Z',
    estado: 'ACTIVO',
    database: { estado: 'ACTIVA' },
  }
  const { res, llamada } = await ejecutar(() => respuestaFetch(remoto))

  assert.equal(res.statusCode, 200)
  assert.deepEqual(res.body, remoto)
  assert.equal(llamada.url, `${WINDEV_URL}/apicompras/status`)
  assert.equal(llamada.options.method, undefined)
  assert.ok(llamada.options.signal instanceof AbortSignal)
  assert.equal(TIMEOUT_STATUS_WINDEV_MS, 20000)
})

test('dos empresas consultan exclusivamente sus respectivas URLs y preservan path base', async () => {
  const remoto = {
    ok: true,
    servicio: 'Gestión Ventas API',
    version: '2.5',
    timestamp: '2026-08-18T12:00:00Z',
    estado: 'ACTIVO',
    database: { estado: 'ACTIVA' },
  }
  const empresaA = await ejecutar(() => respuestaFetch(remoto), {
    windevApiUrl: 'http://empresa-a.test',
  })
  const empresaB = await ejecutar(() => respuestaFetch(remoto), {
    windevApiUrl: 'https://empresa-b.test/instalacion',
  })

  assert.equal(empresaA.llamada.url, 'http://empresa-a.test/apicompras/status')
  assert.equal(
    empresaB.llamada.url,
    'https://empresa-b.test/instalacion/apicompras/status',
  )
  assert.equal(empresaA.res.body.version, '2.5')
  assert.equal(empresaB.res.body.timestamp, '2026-08-18T12:00:00Z')
})

test('ruta WinDev requiere autenticación y contexto, sin resolver Prisma empresarial', async () => {
  const rutas = await readFile(
    new URL('../src/routes/status.routes.js', import.meta.url),
    'utf8',
  )
  assert.match(
    rutas,
    /router\.get\('\/windev', autenticarRequest, resolverContextoEmpresa, getStatusWinDev\)/,
  )
  assert.doesNotMatch(rutas, /resolverPrismaEmpresa/)
  assert.match(rutas, /router\.get\('\/', getStatus\)/)
})

test('Supervisor sin empresa es rechazado antes del status empresarial', async () => {
  let error
  let consultoEmpresa = false
  const resolver = crearResolverContextoEmpresa({
    db: {
      sesEmpresa: {
        findUnique: async () => {
          consultoEmpresa = true
          return null
        },
      },
    },
  })
  await resolver(
    { auth: { rol: 'ADMIN_SES', empresaId: null } },
    {},
    (valor) => { error = valor },
  )

  assert.equal(error?.status, 403)
  assert.equal(consultoEmpresa, false)
})

test('URL empresarial inválida devuelve status no verificable sin fallback', async () => {
  for (const windevApiUrl of [undefined, '', 'ftp://empresa.test', 'no-es-url']) {
    const { res, llamada } = await ejecutar(
      () => { throw new Error('fetch no debe ejecutarse') },
      { windevApiUrl },
    )
    assert.equal(llamada, undefined)
    assert.equal(res.statusCode, 503)
    assert.deepEqual(res.body, respuestaGenerica)
  }
})

test('HFSQL no disponible devuelve 503 y conserva la respuesta válida', async () => {
  const remoto = {
    ok: false,
    servicio: 'Gestión Ventas API',
    estado: 'NO_DISPONIBLE',
    database: { estado: 'NO_DISPONIBLE' },
  }
  const { res } = await ejecutar(() => respuestaFetch(remoto))

  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, remoto)
})

test('HTTP 503 con contrato válido conserva HFSQL como NO_DISPONIBLE', async () => {
  const remoto = {
    ok: false,
    servicio: 'Gestión Ventas API',
    version: '1.0',
    timestamp: '2026-07-27T12:00:00Z',
    estado: 'NO_DISPONIBLE',
    database: { estado: 'NO_DISPONIBLE' },
  }
  const { res } = await ejecutar(() => respuestaFetch(remoto, { status: 503 }))

  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, remoto)
})

test('error de conexión devuelve 503 sin detalles técnicos', async () => {
  const { res } = await ejecutar(() => {
    throw new TypeError('ECONNREFUSED http://servidor-interno')
  })
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
})

test('timeout devuelve 503 sin detalles técnicos', async () => {
  const { res } = await ejecutar(() => {
    throw new DOMException('The operation was aborted', 'AbortError')
  })
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
})

test('HTTP 503 con respuesta vacía devuelve 503 genérico', async () => {
  const { res } = await ejecutar(() =>
    respuestaFetch(null, { status: 503, texto: '' }),
  )
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
})

test('HTTP 503 con JSON inválido devuelve 503 genérico', async () => {
  const { res } = await ejecutar(() =>
    respuestaFetch(null, { status: 503, texto: '{' }),
  )
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
})

test('respuesta incompleta devuelve 503 genérico', async () => {
  const { res } = await ejecutar(() =>
    respuestaFetch({ ok: true, servicio: 'Gestión Ventas API' }),
  )
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
})

test('fault de WebDev devuelve 503 genérico y no se propaga', async () => {
  const { res } = await ejecutar(() =>
    respuestaFetch(
      { fault: 'HFSQL password=secreto', code: 500 },
      { status: 500 },
    ),
  )
  assert.equal(res.statusCode, 503)
  assert.deepEqual(res.body, respuestaGenerica)
  assert.equal(JSON.stringify(res.body).includes('secreto'), false)
})
