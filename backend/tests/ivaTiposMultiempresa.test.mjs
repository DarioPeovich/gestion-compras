import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { getIvaTipos } from '../src/controllers/iva-tipos.controller.js'

const ejecutar = async (windevApiUrl, respuesta = [{ codigo: 21 }]) => {
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    if (respuesta instanceof Error) throw respuesta
    return { json: async () => respuesta }
  }
  const req = {
    contextoEmpresa: { windevApiUrl },
    body: { windevApiUrl: 'https://body-no-permitido.test' },
    query: { windevApiUrl: 'https://query-no-permitida.test' },
    params: { windevApiUrl: 'https://params-no-permitida.test' },
  }
  const res = { body: undefined, json(body) { this.body = body; return this } }
  let error
  try {
    await getIvaTipos(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }
  return { res, error, urls }
}

test('ruta IVA exige autenticación y contexto sin Prisma empresarial', async () => {
  const rutas = await readFile(new URL('../src/routes/iva-tipos.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.use\(autenticarRequest, resolverContextoEmpresa\)/)
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
  assert.doesNotMatch(rutas, /resolverPrismaEmpresa/)
})

test('Empresa A y B usan exclusivamente su URL y conservan contrato JSON', async () => {
  const tipos = [{ ivaTiposID: 21, descripcion: 'IVA 21%' }]
  const empresaA = await ejecutar('https://empresa-a.test', tipos)
  const empresaB = await ejecutar('https://empresa-b.test/instalacion/', tipos)
  assert.equal(empresaA.urls[0], 'https://empresa-a.test/apicompras/iva-tipos')
  assert.equal(empresaB.urls[0], 'https://empresa-b.test/instalacion/apicompras/iva-tipos')
  assert.deepEqual(empresaA.res.body, { ok: true, data: tipos })
  assert.deepEqual(empresaB.res.body, { ok: true, data: tipos })
})

test('ignora WINDEV_API_URL global y no usa localhost como fallback', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'
  try {
    const valido = await ejecutar('https://empresa.test')
    assert.equal(valido.urls[0], 'https://empresa.test/apicompras/iva-tipos')

    for (const windevApiUrl of [undefined, '', 'ftp://empresa.test', 'no-es-url']) {
      const invalido = await ejecutar(windevApiUrl)
      assert.ok(invalido.error)
      assert.equal(invalido.urls.length, 0)
    }
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('WinDev inaccesible conserva propagación al error handler', async () => {
  const resultado = await ejecutar('https://empresa.test', new Error('WinDev inaccesible'))
  assert.match(resultado.error?.message, /WinDev inaccesible/)
  assert.equal(resultado.res.body, undefined)
})

test('controlador IVA no contiene env ni localhost', async () => {
  const controlador = await readFile(new URL('../src/controllers/iva-tipos.controller.js', import.meta.url), 'utf8')
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL|localhost|127\.0\.0\.1/)
})
