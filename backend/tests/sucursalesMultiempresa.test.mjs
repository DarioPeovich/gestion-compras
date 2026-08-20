import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  getDepositosPorSucursal,
  getSucursales,
} from '../src/controllers/sucursales.controller.js'

const crearRes = () => ({
  body: undefined,
  json(body) { this.body = body; return this },
})

const ejecutar = async (controlador, req, respuesta) => {
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    if (respuesta instanceof Error) throw respuesta
    return { json: async () => respuesta }
  }
  const res = crearRes()
  let error
  try {
    await controlador(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }
  return { res, error, urls }
}

const reqEmpresa = (windevApiUrl, extras = {}) => ({
  contextoEmpresa: { windevApiUrl },
  body: { windevApiUrl: 'https://body-no-permitido.test' },
  query: { windevApiUrl: 'https://query-no-permitida.test' },
  params: {},
  ...extras,
})

test('rutas de sucursales exigen autenticación y contexto sin Prisma empresarial', async () => {
  const rutas = await readFile(new URL('../src/routes/sucursales.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.use\(autenticarRequest, resolverContextoEmpresa\)/)
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
  assert.doesNotMatch(rutas, /resolverPrismaEmpresa/)
})

test('Empresa A y B consultan exclusivamente su WinDev y conservan contrato', async () => {
  const lista = [{ sucursalesID: 1, nombre: 'Central' }]
  const empresaA = await ejecutar(getSucursales, reqEmpresa('https://empresa-a.test'), lista)
  const empresaB = await ejecutar(getSucursales, reqEmpresa('https://empresa-b.test/instalacion/'), lista)

  assert.equal(empresaA.urls[0], 'https://empresa-a.test/apicompras/sucursales')
  assert.equal(empresaB.urls[0], 'https://empresa-b.test/instalacion/apicompras/sucursales')
  assert.deepEqual(empresaA.res.body, { ok: true, data: lista })
  assert.deepEqual(empresaB.res.body, { ok: true, data: lista })
})

test('depósitos conserva sucursalId funcional, lo codifica y usa la misma empresa', async () => {
  const depositos = [{ depositosID: 4 }]
  const resultado = await ejecutar(
    getDepositosPorSucursal,
    reqEmpresa('https://empresa-a.test/base', {
      params: { sucursalId: 'Sucursal / Norte', windevApiUrl: 'https://params-no-permitida.test' },
    }),
    { data: depositos },
  )
  assert.equal(
    resultado.urls[0],
    'https://empresa-a.test/base/apicompras/sucursales/depositos/Sucursal%20%2F%20Norte',
  )
  assert.deepEqual(resultado.res.body, { ok: true, data: depositos })
})

test('ignora WINDEV_API_URL global y no tiene fallback localhost', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'
  try {
    const resultado = await ejecutar(getSucursales, reqEmpresa('https://empresa.test'), [])
    assert.equal(resultado.urls[0], 'https://empresa.test/apicompras/sucursales')

    for (const windevApiUrl of [undefined, '', 'ftp://empresa.test', 'no-es-url']) {
      const invalido = await ejecutar(getSucursales, reqEmpresa(windevApiUrl), [])
      assert.ok(invalido.error)
      assert.equal(invalido.urls.length, 0)
    }
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('WinDev inaccesible conserva propagación al error handler', async () => {
  const resultado = await ejecutar(
    getSucursales,
    reqEmpresa('https://empresa.test'),
    new Error('WinDev inaccesible'),
  )
  assert.match(resultado.error?.message, /WinDev inaccesible/)
  assert.equal(resultado.res.body, undefined)
})

test('controlador de sucursales no contiene env ni localhost', async () => {
  const controlador = await readFile(new URL('../src/controllers/sucursales.controller.js', import.meta.url), 'utf8')
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL|localhost|127\.0\.0\.1/)
})
