import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { getTributos, getTributosRoles } from '../src/controllers/tributos.controller.js'

const catalogo = [{
  tributosSubTablaID: 5,
  tributosTablaID: 2,
  tributoNombre: 'Ing.Brutos Pcia.Bs.As.',
  tributoNombreAbrev: 'IIBB',
  tributoAfipId: 2,
  tributoTablaDescripcion: 'Impuestos Provinciales',
}]

const ejecutar = async (windevApiUrl, respuesta = catalogo, controlador = getTributos) => {
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    if (respuesta instanceof Error) throw respuesta
    return { json: async () => respuesta }
  }
  const req = {
    contextoEmpresa: { windevApiUrl },
    // 4.4-C: la base de la empresa (sin destinos configurados) aporta el estado de sus destinos.
    prismaEmpresa: { compras_tributos_destino_empresa: { findMany: async () => [] } },
    body: { windevApiUrl: 'https://body-no-permitido.test' },
    query: { windevApiUrl: 'https://query-no-permitida.test' },
    params: { windevApiUrl: 'https://params-no-permitida.test' },
  }
  const res = { body: undefined, json(body) { this.body = body; return this } }
  let error
  try {
    await controlador(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }
  return { res, error, urls }
}

// 4.4-C: los destinos tributarios viven en la base de la empresa; la ruta resuelve su Prisma.
test('ruta tributos exige autenticación, contexto y Prisma empresarial', async () => {
  const rutas = await readFile(new URL('../src/routes/tributos.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/)
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
})

test('cada empresa usa exclusivamente su URL y el catálogo conserva su contrato', async () => {
  const empresaA = await ejecutar('https://empresa-a.test')
  const empresaB = await ejecutar('https://empresa-b.test/instalacion/')
  assert.equal(empresaA.urls[0], 'https://empresa-a.test/apicompras/tributos')
  assert.equal(empresaB.urls[0], 'https://empresa-b.test/instalacion/apicompras/tributos')
  const destinosTributarios = { ICL: { estado: 'NO_CONFIGURADO' }, IDC: { estado: 'NO_CONFIGURADO' }, IMP_INTERNO: { estado: 'NO_CONFIGURADO' } }
  assert.deepEqual(empresaA.res.body, { ok: true, data: catalogo, destinosTributarios })
  assert.deepEqual(empresaB.res.body, { ok: true, data: catalogo, destinosTributarios })
})

test('ignora URL global, no usa fallback y propaga errores al middleware', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'
  try {
    const valido = await ejecutar('https://empresa.test')
    assert.equal(valido.urls[0], 'https://empresa.test/apicompras/tributos')
    for (const windevApiUrl of [undefined, '', 'ftp://empresa.test', 'no-es-url']) {
      const invalido = await ejecutar(windevApiUrl)
      assert.ok(invalido.error)
      assert.equal(invalido.urls.length, 0)
    }
    const inaccesible = await ejecutar('https://empresa.test', new Error('WinDev inaccesible'))
    assert.match(inaccesible.error?.message, /WinDev inaccesible/)
    assert.equal(inaccesible.res.body, undefined)
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('controlador no hardcodea IDs ni usa env o localhost', async () => {
  const controlador = await readFile(new URL('../src/controllers/tributos.controller.js', import.meta.url), 'utf8')
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL|localhost|127\.0\.0\.1/)
  assert.doesNotMatch(controlador, /TRIBUTO_|tributosSubTablaID\s*[:=]\s*\d/)
})

test('ruta roles tributarios exige autenticación y contexto empresarial', async () => {
  const rutas = await readFile(new URL('../src/routes/tributosRoles.routes.js', import.meta.url), 'utf8')
  assert.match(rutas, /router\.use\(autenticarRequest, resolverContextoEmpresa\)/)
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
  assert.doesNotMatch(rutas, /resolverPrismaEmpresa/)
})

test('roles tributarios usan WinDev empresarial y conservan el contrato', async () => {
  const roles = [
    { tributosRolesID: 1, nombre: 'Impuesto' },
    { tributosRolesID: 2, nombre: 'Percepcion' },
    { tributosRolesID: 3, nombre: 'Retencion' },
  ]
  const resultado = await ejecutar('https://empresa.test/instalacion/', roles, getTributosRoles)
  assert.equal(resultado.urls[0], 'https://empresa.test/instalacion/apicompras/tributos-roles')
  assert.deepEqual(resultado.res.body, { ok: true, data: roles })

  for (const invalido of [{}, [{ tributosRolesID: 0, nombre: 'Impuesto' }]]) {
    const respuesta = await ejecutar('https://empresa.test', invalido, getTributosRoles)
    assert.match(respuesta.error?.message, /catálogo de roles tributarios inválido/)
  }
})
