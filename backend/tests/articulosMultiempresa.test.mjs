import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  buscarPorCodigoBarras,
  buscarPorCodigoProveedor,
  buscarPorCodigoSes,
  buscarPorDescripcion,
  buscarPorId,
} from '../src/controllers/articulos.controller.js'

const URL_EMPRESA_1 = 'http://articulos-empresa-1.local'
const URL_EMPRESA_2 = 'https://articulos-empresa-2.local/base'
const ARTICULO = {
  articulos_id: 101,
  descripcion: 'Artículo de prueba',
  cod_barras: '779000000001',
  pack_cantidad: 6,
  pack_compra: 24,
  relacion_existe: true,
  precio_costo: 123.45,
  alicuota_iva: 21,
  esCombustible: false,
}

const respuestaJson = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const crearRes = () => ({
  statusCode: 200,
  body: undefined,
  status(codigo) {
    this.statusCode = codigo
    return this
  },
  json(body) {
    this.body = body
    return this
  },
})

const ejecutar = async (controller, req, respuesta = [ARTICULO]) => {
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return typeof respuesta === 'function' ? respuesta(url) : respuestaJson(respuesta)
  }
  const res = crearRes()
  let error

  try {
    await controller(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }

  return { res, error, urls }
}

const reqEmpresa = ({ windevApiUrl = URL_EMPRESA_1, db = {} } = {}) => ({
  contextoEmpresa: {
    empresaId: 'empresa-1',
    postgresDatabase: 'BD_EMPRESA_1',
    windevApiUrl,
  },
  prismaEmpresa: db,
  body: { windevApiUrl: URL_EMPRESA_2, postgresDatabase: 'BD_MALICIOSA', empresaId: 'otra' },
})

test('descripción y Código Proveedor usan la URL empresarial, traducen el proveedor y conservan contrato', async () => {
  const db = { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 7001 }) } }
  const casos = [
    {
      controller: buscarPorDescripcion,
      req: { params: { proveedorId: '7' }, query: { texto: 'café molido' } },
      ruta: '/apicompras/articulos/por-descripcion/7001/caf%C3%A9%20molido',
    },
    {
      controller: buscarPorCodigoProveedor,
      req: { params: { proveedorId: '7', codigo: 'ABC/12' }, query: {} },
      ruta: '/apicompras/articulos/por-proveedor/7001/ABC%2F12',
    },
  ]

  for (const caso of casos) {
    const resultado = await ejecutar(caso.controller, { ...reqEmpresa({ db }), ...caso.req })
    assert.equal(resultado.error, undefined)
    assert.deepEqual(resultado.res.body, { ok: true, data: [ARTICULO] })
    assert.equal(resultado.urls[0], `${URL_EMPRESA_1}${caso.ruta}`)
  }
})

test('Giuseppe: descripción y Código Proveedor envían a WinDev el ID HFSQL (337), no el local (2689)', async () => {
  const consultas = []
  const db = { compras_proveedores: { findUnique: async (args) => { consultas.push(args); return { hfsql_proveedores_id: 337 } } } }
  const descripcion = await ejecutar(buscarPorDescripcion, { ...reqEmpresa({ db }), params: { proveedorId: '2689' }, query: { texto: 'queso' } })
  const codigo = await ejecutar(buscarPorCodigoProveedor, { ...reqEmpresa({ db }), params: { proveedorId: '2689', codigo: 'A1' }, query: {} })
  assert.deepEqual(consultas, [
    { where: { id: 2689 }, select: { hfsql_proveedores_id: true } },
    { where: { id: 2689 }, select: { hfsql_proveedores_id: true } },
  ])
  assert.equal(descripcion.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-descripcion/337/queso`)
  assert.equal(codigo.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-proveedor/337/A1`)
})

test('búsqueda general: proveedor 0 llega como 0 sin consultar proveedores (aunque no tenga relaciones aprendidas)', async () => {
  const db = { compras_proveedores: { findUnique: async () => assert.fail('no debe traducir el proveedor 0') } }
  const descripcion = await ejecutar(buscarPorDescripcion, { ...reqEmpresa({ db }), params: { proveedorId: '0' }, query: { texto: 'queso' } })
  const codigo = await ejecutar(buscarPorCodigoProveedor, { ...reqEmpresa({ db }), params: { proveedorId: '0', codigo: 'A1' }, query: {} })
  assert.equal(descripcion.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-descripcion/0/queso`)
  assert.equal(codigo.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-proveedor/0/A1`)
  assert.deepEqual(descripcion.res.body, { ok: true, data: [ARTICULO] })
})

test('descripción y Código Proveedor: proveedor inexistente, sin ID HFSQL o inválido no consultan a WinDev', async () => {
  const casos = [
    [null, '9', 404],
    [{ hfsql_proveedores_id: null }, '9', 422],
    [{ hfsql_proveedores_id: 5 }, 'abc', 400],
    [{ hfsql_proveedores_id: 5 }, '-1', 400],
  ]
  for (const [fila, proveedorId, estado] of casos) {
    const db = { compras_proveedores: { findUnique: async () => fila } }
    for (const [controller, params] of [[buscarPorDescripcion, { proveedorId }], [buscarPorCodigoProveedor, { proveedorId, codigo: 'X' }]]) {
      const resultado = await ejecutar(controller, { ...reqEmpresa({ db }), params, query: { texto: 'x' } })
      assert.equal(resultado.res.statusCode, estado)
      assert.equal(resultado.urls.length, 0)
    }
  }
})

test('ID conserva el contrato V1 y traduce proveedor PostgreSQL a HFSQL', async () => {
  const consultas = []
  const db = {
    compras_proveedores: {
      findUnique: async (args) => {
        consultas.push(args)
        return { hfsql_proveedores_id: 7001 }
      },
    },
  }
  const resultado = await ejecutar(buscarPorId, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '7', articuloId: '101' },
    query: {},
  })

  assert.deepEqual(consultas, [{
    where: { id: 7 },
    select: { hfsql_proveedores_id: true },
  }])
  assert.equal(
    resultado.urls[0],
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/7001/101`,
  )
  assert.deepEqual(resultado.res.body, { ok: true, data: [ARTICULO] })
  assert.equal(resultado.res.body.data[0].pack_cantidad, 6)
  assert.equal(resultado.res.body.data[0].pack_compra, 24)
  assert.equal(resultado.res.body.data[0].relacion_existe, true)
})

test('ID recupera la ficha general aunque el artículo no tenga relación con el proveedor', async () => {
  const articuloGeneral = {
    ...ARTICULO,
    articulos_id: 4973,
    es_combustible: false,
    relacion_existe: false,
  }
  const db = {
    compras_proveedores: {
      findUnique: async () => ({ hfsql_proveedores_id: 7001 }),
    },
  }
  const resultado = await ejecutar(buscarPorId, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '0', articuloId: '4973' },
    query: {},
  }, () => respuestaJson([articuloGeneral]))

  assert.equal(resultado.error, undefined)
  assert.deepEqual(resultado.urls, [
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/0/4973`,
  ])
  assert.equal(resultado.res.body.data[0].es_combustible, false)
  assert.equal(resultado.res.body.data[0].relacion_existe, false)
})

test('ID con proveedor 0 consulta la ficha general para 7035', async () => {
  const articuloGeneral = {
    ...ARTICULO,
    articulos_id: 7035,
    es_combustible: false,
    relacion_existe: false,
  }
  const db = {
    compras_proveedores: {
      findUnique: async () => ({ hfsql_proveedores_id: 7001 }),
    },
  }
  const resultado = await ejecutar(buscarPorId, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '0', articuloId: '7035' },
    query: {},
  }, () => respuestaJson([articuloGeneral]))

  assert.equal(resultado.error, undefined)
  assert.deepEqual(resultado.urls, [
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/0/7035`,
  ])
  assert.equal(resultado.res.statusCode, 200)
  assert.equal(resultado.res.body.data[0].es_combustible, false)
})

test('ID con proveedor 0 consulta la ficha general para 13319', async () => {
  const articuloGeneral = {
    ...ARTICULO,
    articulos_id: 13319,
    es_combustible: false,
    relacion_existe: false,
  }
  const db = {
    compras_proveedores: {
      findUnique: async () => ({ hfsql_proveedores_id: 7001 }),
    },
  }
  const resultado = await ejecutar(buscarPorId, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '0', articuloId: '13319' },
    query: {},
  }, () => respuestaJson([articuloGeneral]))

  assert.equal(resultado.error, undefined)
  assert.deepEqual(resultado.urls, [
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/0/13319`,
  ])
  assert.equal(resultado.res.statusCode, 200)
  assert.equal(resultado.res.body.data[0].es_combustible, false)
})

test('ID reintenta la ficha general cuando WinDev falla transitoriamente', async () => {
  const articuloGeneral = {
    ...ARTICULO,
    articulos_id: 5072,
    es_combustible: false,
    relacion_existe: false,
  }
  const db = {
    compras_proveedores: {
      findUnique: async () => ({ hfsql_proveedores_id: 7001 }),
    },
  }
  let consultasGenerales = 0
  const resultado = await ejecutar(buscarPorId, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '0', articuloId: '5072' },
    query: {},
  }, (url) => {
    consultasGenerales += 1
    return consultasGenerales === 1
      ? respuestaJson({ error: 'WinDev ocupado' }, 500)
      : respuestaJson([articuloGeneral])
  })

  assert.equal(resultado.error, undefined)
  assert.deepEqual(resultado.urls, [
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/0/5072`,
    `${URL_EMPRESA_1}/apicompras/articulos/por-id/0/5072`,
  ])
  assert.equal(resultado.res.statusCode, 200)
  assert.equal(resultado.res.body.data[0].es_combustible, false)
})

test('Código de Barras traduce proveedor con el Prisma empresarial', async () => {
  const consultas = []
  const db = {
    compras_proveedores: {
      findUnique: async (args) => {
        consultas.push(args)
        return { hfsql_proveedores_id: 7001 }
      },
    },
  }
  const resultado = await ejecutar(buscarPorCodigoBarras, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '7', codBarras: '779/01' },
    query: { windevApiUrl: URL_EMPRESA_2, postgresDatabase: 'BD_MALICIOSA' },
  })

  assert.deepEqual(consultas, [{
    where: { id: 7 },
    select: { hfsql_proveedores_id: true },
  }])
  assert.equal(
    resultado.urls[0],
    `${URL_EMPRESA_1}/apicompras/articulos/por-codigo-barras/7001/779%2F01`,
  )
  assert.deepEqual(resultado.res.body, { ok: true, data: [ARTICULO] })
})

test('Código SES traduce proveedor con el Prisma empresarial y conserva validaciones', async () => {
  const db = {
    compras_proveedores: {
      findUnique: async () => ({ hfsql_proveedores_id: 8001 }),
    },
  }
  const resultado = await ejecutar(buscarPorCodigoSes, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '8', articuloId: '101' },
    query: {},
  })

  assert.equal(
    resultado.urls[0],
    `${URL_EMPRESA_1}/apicompras/articulos/por-codigo-ses/8001/101`,
  )
  assert.deepEqual(resultado.res.body, { ok: true, data: [ARTICULO] })

  const invalido = await ejecutar(buscarPorCodigoSes, {
    ...reqEmpresa({ db }),
    params: { proveedorId: '8', articuloId: 'no-numérico' },
    query: {},
  })
  assert.equal(invalido.res.statusCode, 400)
  assert.equal(invalido.urls.length, 0)
})

test('dos empresas usan exclusivamente sus respectivas URLs WinDev', async () => {
  const req1 = {
    ...reqEmpresa({
      windevApiUrl: URL_EMPRESA_1,
      db: { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1001 }) } },
    }),
    params: { proveedorId: '1', articuloId: '10' },
    query: {},
  }
  const req2 = {
    ...reqEmpresa({
      windevApiUrl: URL_EMPRESA_2,
      db: { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 2002 }) } },
    }),
    params: { proveedorId: '2', articuloId: '20' },
    query: {},
  }

  const empresa1 = await ejecutar(buscarPorId, req1)
  const empresa2 = await ejecutar(buscarPorId, req2)
  assert.equal(empresa1.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-id/1001/10`)
  assert.equal(empresa2.urls[0], `${URL_EMPRESA_2}/apicompras/articulos/por-id/2002/20`)
})

test('dos bases empresariales traducen proveedor mediante su propio Prisma', async () => {
  const crearDb = (hfsqlId) => ({
    compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: hfsqlId }) },
  })
  const empresa1 = await ejecutar(buscarPorCodigoBarras, {
    ...reqEmpresa({ windevApiUrl: URL_EMPRESA_1, db: crearDb(1100) }),
    params: { proveedorId: '1', codBarras: '779' },
    query: {},
  })
  const empresa2 = await ejecutar(buscarPorCodigoBarras, {
    ...reqEmpresa({ windevApiUrl: URL_EMPRESA_2, db: crearDb(2200) }),
    params: { proveedorId: '1', codBarras: '779' },
    query: {},
  })

  assert.match(empresa1.urls[0], /por-codigo-barras\/1100\/779$/)
  assert.match(empresa2.urls[0], /por-codigo-barras\/2200\/779$/)
})

test('fallo de WinDev se propaga sin consultar compras_articulos_cache', async () => {
  const prismaEmpresa = new Proxy({}, {
    get(target, propiedad) {
      if (propiedad === 'compras_articulos_cache') {
        throw new Error('compras_articulos_cache no debe consultarse')
      }
      if (propiedad === 'compras_proveedores') {
        return { findUnique: async () => ({ hfsql_proveedores_id: 7001 }) }
      }
      return target[propiedad]
    },
  })
  const resultado = await ejecutar(
    buscarPorDescripcion,
    {
      ...reqEmpresa({ db: prismaEmpresa }),
      params: { proveedorId: '7' },
      query: { texto: 'artículo' },
    },
    () => respuestaJson({ error: 'caído' }, 503),
  )

  assert.match(resultado.error?.message, /Error al llamar a WinDev API/)
  assert.equal(resultado.res.body, undefined)
})

test('URL empresarial faltante o inválida falla sin usar entorno ni localhost', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.local'

  try {
    for (const windevApiUrl of [undefined, '', 'ftp://empresa.local', 'no-es-url']) {
      const resultado = await ejecutar(buscarPorId, {
        ...reqEmpresa({
          windevApiUrl,
          db: { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 1001 }) } },
        }),
        contextoEmpresa: { postgresDatabase: 'BD_EMPRESA', windevApiUrl },
        params: { proveedorId: '1', articuloId: '10' },
        query: {},
      })
      assert.ok(resultado.error)
      assert.equal(resultado.urls.length, 0)
    }
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('rutas protegidas y flujo migrado no usan Prisma global, env, localhost ni cache', async () => {
  const [rutas, controlador, bootstrap] = await Promise.all([
    readFile(new URL('../src/routes/articulos.routes.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/controllers/articulos.controller.js', import.meta.url), 'utf8'),
    readFile(new URL('../index.js', import.meta.url), 'utf8'),
  ])

  assert.match(
    rutas,
    /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/,
  )
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf('router.get('))
  assert.doesNotMatch(controlador, /config\/prisma\.js/)
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL/)
  assert.doesNotMatch(controlador, /localhost\/apicompras/)
  assert.doesNotMatch(controlador, /compras_articulos_cache/)
  assert.doesNotMatch(bootstrap, /inicializarArticulos/)
})

test('Código de Barras y Código SES: proveedor 0 se envía literalmente a WinDev sin consultar proveedores', async () => {
  const db = { compras_proveedores: { findUnique: async () => assert.fail('no debe traducir el proveedor 0') } }
  const barras = await ejecutar(buscarPorCodigoBarras, { ...reqEmpresa({ db }), params: { proveedorId: '0', codBarras: '779/01' }, query: {} })
  const ses = await ejecutar(buscarPorCodigoSes, { ...reqEmpresa({ db }), params: { proveedorId: '0', articuloId: '101' }, query: {} })
  assert.equal(barras.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-codigo-barras/0/779%2F01`)
  assert.equal(ses.urls[0], `${URL_EMPRESA_1}/apicompras/articulos/por-codigo-ses/0/101`)
  assert.deepEqual(barras.res.body, { ok: true, data: [ARTICULO] })
  assert.deepEqual(ses.res.body, { ok: true, data: [ARTICULO] })
})

test('Giuseppe: Código de Barras y Código SES envían a WinDev el ID HFSQL (337), no el local (2689)', async () => {
  const consultas = []
  const db = { compras_proveedores: { findUnique: async (args) => { consultas.push(args); return { hfsql_proveedores_id: 337 } } } }
  const barras = await ejecutar(buscarPorCodigoBarras, { ...reqEmpresa({ db }), params: { proveedorId: '2689', codBarras: '779' }, query: {} })
  const ses = await ejecutar(buscarPorCodigoSes, { ...reqEmpresa({ db }), params: { proveedorId: '2689', articuloId: '101' }, query: {} })
  assert.equal(consultas.length, 2)
  assert.ok(consultas.every((c) => c.where.id === 2689 && c.select.hfsql_proveedores_id === true))
  assert.match(barras.urls[0], /por-codigo-barras\/337\/779$/)
  assert.match(ses.urls[0], /por-codigo-ses\/337\/101$/)
})

test('Código de Barras y Código SES: proveedor inexistente, sin ID HFSQL o inválido se rechaza sin llamar a WinDev', async () => {
  const casos = [
    [null, '9', 404],
    [{ hfsql_proveedores_id: null }, '9', 422],
    [{ hfsql_proveedores_id: 5 }, 'abc', 400],
    [{ hfsql_proveedores_id: 5 }, '-1', 400],
  ]
  for (const [fila, proveedorId, estado] of casos) {
    const db = { compras_proveedores: { findUnique: async () => fila } }
    for (const [controller, params] of [[buscarPorCodigoBarras, { proveedorId, codBarras: '779' }], [buscarPorCodigoSes, { proveedorId, articuloId: '101' }]]) {
      const resultado = await ejecutar(controller, { ...reqEmpresa({ db }), params, query: {} })
      assert.equal(resultado.error, undefined)
      assert.equal(resultado.res.statusCode, estado)
      assert.equal(resultado.urls.length, 0)
    }
  }
})

test('Código SES conserva la validación del artículo también con proveedor 0 y la del formato de respuesta', async () => {
  const db = { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 8001 }) } }
  for (const articuloId of ['0', '-4', 'x', '1.5']) {
    const resultado = await ejecutar(buscarPorCodigoSes, { ...reqEmpresa({ db }), params: { proveedorId: '0', articuloId }, query: {} })
    assert.equal(resultado.res.statusCode, 400)
    assert.equal(resultado.urls.length, 0)
  }
  const formato = await ejecutar(buscarPorCodigoSes, { ...reqEmpresa({ db }), params: { proveedorId: '0', articuloId: '101' }, query: {} }, { no: 'array' })
  assert.equal(formato.res.statusCode, 502)
})
