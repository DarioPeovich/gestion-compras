import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { registrarRemito } from '../src/controllers/remitos.controller.js'
import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'

const URL_EMPRESA_A = 'http://remitos-a.test'
const URL_EMPRESA_B = 'https://remitos-b.test/instalacion'

const bodyValido = (cambios = {}) => ({
  proveedor_id: 10,
  punto_venta: 1,
  numero_remito: 123,
  fecha: '2026-08-18',
  deposito_id: 2,
  sucursal_id: 1,
  observaciones: 'Prueba controlada',
  usuario_id: 3,
  usuario_nombre: 'Operador',
  actualizar_stock: true,
  items: [{
    hfsql_articulos_id: 500,
    articulo_codigo: 'ART-500',
    articulo_descrip: 'Artículo 500',
    cantidad: 2,
    precio_costo: 12.5,
  }],
  windevApiUrl: URL_EMPRESA_B,
  postgresDatabase: 'BD_INYECTADA',
  empresaId: 'empresa-inyectada',
  ...cambios,
})

const crearDb = ({ nombre, duplicado = null } = {}) => {
  const eventos = []
  const remito = {
    id: nombre === 'BD_A' ? 101 : 202,
    proveedor_id: 10,
    punto_venta: 1,
    numero_remito: 123,
    estado: 'CONFIRMADO',
  }
  const tx = {
    compras_remitos: {
      create: async ({ data }) => {
        eventos.push(['crearCabecera', data])
        return { ...remito, ...data }
      },
      delete: async ({ where }) => eventos.push(['eliminarCabecera', where]),
    },
    compras_remitos_detalle: {
      createMany: async ({ data }) => eventos.push(['crearDetalle', data]),
      deleteMany: async ({ where }) => eventos.push(['eliminarDetalle', where]),
    },
  }

  return {
    nombre,
    eventos,
    compras_remitos: {
      findUnique: async (args) => {
        eventos.push(['buscarDuplicado', args])
        return duplicado
      },
      update: async (args) => {
        eventos.push(['actualizarRemito', args])
        return args
      },
    },
    compras_comprobantes_tipo: {
      findFirst: async (args) => {
        eventos.push(['buscarTipo', args])
        return { hfsql_comprobante_tipo_id: 26, factor: 1 }
      },
    },
    $transaction: async (callback) => {
      eventos.push(['transaccion', nombre])
      return callback(tx)
    },
  }
}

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

const ejecutar = async ({
  db,
  windevApiUrl,
  body = bodyValido(),
  fetchImpl,
  query = {},
  params = {},
  auth = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'operador', windevUserId: 3 },
}) => {
  const fetchAnterior = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url, options) => {
    urls.push({ url: String(url), options })
    return fetchImpl(url, options)
  }
  const req = {
    prismaEmpresa: db,
    contextoEmpresa: {
      empresaId: `empresa-${db.nombre}`,
      postgresDatabase: db.nombre,
      windevApiUrl,
    },
    body,
    query,
    params,
    auth,
  }
  const res = crearRes()
  let error

  try {
    await registrarRemito(req, res, (valor) => { error = valor })
  } finally {
    globalThis.fetch = fetchAnterior
  }
  return { req, res, error, urls }
}

const respuestaWinDev = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

test('ruta Remitos usa la cadena multiempresa completa', async () => {
  const rutas = await readFile(
    new URL('../src/routes/remitos.routes.js', import.meta.url),
    'utf8',
  )
  assert.match(
    rutas,
    /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/,
  )
  assert.ok(rutas.indexOf('router.use(') < rutas.indexOf("router.post('/registrar'"))
})

test('controlador no usa Prisma global, env ni localhost', async () => {
  const controlador = await readFile(
    new URL('../src/controllers/remitos.controller.js', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(controlador, /config\/prisma\.js/)
  assert.doesNotMatch(controlador, /process\.env\.WINDEV_API_URL/)
  assert.doesNotMatch(controlador, /localhost/)
  assert.match(controlador, /req\.prismaEmpresa/)
  assert.match(controlador, /req\.contextoEmpresa\.windevApiUrl/)
})

test('Empresa A persiste y actualiza stock sólo con Prisma A y WinDev A', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutar({
    db,
    windevApiUrl: URL_EMPRESA_A,
    query: { windevApiUrl: URL_EMPRESA_B, postgresDatabase: 'BD_B' },
    params: { empresaId: 'empresa-b' },
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.res.body.data.stock_actualizado, true)
  assert.equal(resultado.urls.length, 1)
  assert.equal(resultado.urls[0].url, `${URL_EMPRESA_A}/apicompras/stock/actualizar`)
  assert.equal(resultado.urls[0].options.method, 'POST')
  const payload = JSON.parse(resultado.urls[0].options.body)
  const cabecera = db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1]
  assert.equal(payload.operacionID, cabecera.operacion_id)
  assert.match(payload.operacionID, /^[0-9a-f-]{36}$/)
  assert.ok(db.eventos.some(([tipo]) => tipo === 'crearDetalle'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'actualizarRemito'))
})

test('Empresa B mantiene alineados Prisma B y WinDev B con path base', async () => {
  const db = crearDb({ nombre: 'BD_B' })
  const resultado = await ejecutar({
    db,
    windevApiUrl: URL_EMPRESA_B,
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(
    resultado.urls[0].url,
    `${URL_EMPRESA_B}/apicompras/stock/actualizar`,
  )
  assert.ok(db.eventos.every((evento) => evento[1] !== 'BD_A'))
})

test('duplicado se resuelve en la DB empresarial y no persiste ni llama WinDev', async () => {
  const db = crearDb({ nombre: 'BD_A', duplicado: { id: 999 } })
  const resultado = await ejecutar({
    db,
    windevApiUrl: URL_EMPRESA_A,
    fetchImpl: async () => { throw new Error('No debe llamar WinDev') },
  })

  assert.equal(resultado.res.statusCode, 409)
  assert.equal(resultado.res.body.remito_id, 999)
  assert.equal(resultado.urls.length, 0)
  assert.equal(db.eventos.some(([tipo]) => tipo === 'crearCabecera'), false)
})

test('POST no definitivo consulta operación con la misma URL y operacionID', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  let operacionId
  const resultado = await ejecutar({
    db,
    windevApiUrl: URL_EMPRESA_A,
    fetchImpl: async (url, options) => {
      if (options.method === 'POST') {
        operacionId = JSON.parse(options.body).operacionID
        return respuestaWinDev({ ok: true, estado: 'RECIBIDA', operacionID: operacionId })
      }
      return respuestaWinDev({ ok: true, estado: 'APLICADA', operacionID: operacionId })
    },
  })

  assert.equal(resultado.res.statusCode, 201)
  assert.equal(resultado.urls.length, 2)
  assert.equal(
    resultado.urls[1].url,
    `${URL_EMPRESA_A}/apicompras/operaciones/${operacionId}`,
  )
})

test('ERROR definitivo elimina persistencia local y conserva respuesta 502', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const resultado = await ejecutar({
    db,
    windevApiUrl: URL_EMPRESA_A,
    fetchImpl: async () => respuestaWinDev({
      ok: false,
      estado: 'ERROR',
      error: 'Stock rechazado',
    }, 422),
  })

  assert.equal(resultado.res.statusCode, 502)
  assert.equal(resultado.res.body.error, 'WinDev rechazó la actualización de stock')
  assert.equal(resultado.res.body.detalle, 'Stock rechazado')
  assert.match(resultado.res.body.operacionID, /^[0-9a-f-]{36}$/)
  assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarDetalle'))
  assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarCabecera'))
})

test('WinDev inaccesible elimina el remito y devuelve resultado no confirmable', async () => {
  const db = crearDb({ nombre: 'BD_A' })
  const setTimeoutAnterior = globalThis.setTimeout
  globalThis.setTimeout = (callback) => {
    callback()
    return 1
  }

  try {
    const resultado = await ejecutar({
      db,
      windevApiUrl: URL_EMPRESA_A,
      fetchImpl: async () => { throw new TypeError('ECONNREFUSED') },
    })
    assert.equal(resultado.res.statusCode, 502)
    assert.match(resultado.res.body.error, /No se pudo confirmar/)
    assert.equal(resultado.urls.length, 6)
    assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarCabecera'))
  } finally {
    globalThis.setTimeout = setTimeoutAnterior
  }
})

test('actualizar_stock false o ausente rechaza el remito sin persistir ni llamar WinDev', async () => {
  const { actualizar_stock: _omitido, ...sinCampo } = bodyValido()
  for (const body of [bodyValido({ actualizar_stock: false }), sinCampo]) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutar({
      db,
      windevApiUrl: URL_EMPRESA_A,
      body,
      fetchImpl: async () => { throw new Error('No debe llamar WinDev') },
    })

    assert.equal(resultado.res.statusCode, 400)
    assert.equal(resultado.res.body.error, 'El remito debe actualizar stock')
    assert.deepEqual([db.eventos, resultado.urls], [[], []])
  }
})

test('URL WinDev faltante o inválida compensa y devuelve 503 sin fallback', async () => {
  const anterior = process.env.WINDEV_API_URL
  process.env.WINDEV_API_URL = 'http://entorno-no-permitido.test'

  try {
    for (const [indice, windevApiUrl] of [undefined, '', 'ftp://empresa.test', 'no-es-url'].entries()) {
      const db = crearDb({ nombre: `BD_INVALIDA_${indice}` })
      const resultado = await ejecutar({
        db,
        windevApiUrl,
        fetchImpl: async () => { throw new Error('No debe llamar WinDev') },
      })
      assert.equal(resultado.res.statusCode, 503)
      assert.equal(resultado.urls.length, 0)
      assert.ok(db.eventos.some(([tipo]) => tipo === 'eliminarCabecera'))
    }
  } finally {
    if (anterior === undefined) delete process.env.WINDEV_API_URL
    else process.env.WINDEV_API_URL = anterior
  }
})

test('aislamiento PostgreSQL real con remito transitorio revertido', async () => {
  const prismaDescartable = obtenerPrismaEmpresa('ses_compras_baseline_test')
  const prismaCompras = obtenerPrismaEmpresa('compras_dev')
  const cantidadDescartableAntes = await prismaDescartable.compras_remitos.count()
  const cantidadComprasAntes = await prismaCompras.compras_remitos.count()
  const MARCA_ROLLBACK = 'ROLLBACK_AISLAMIENTO_REMITOS'

  await assert.rejects(
    prismaDescartable.$transaction(async (tx) => {
      const proveedor = await tx.compras_proveedores.create({
        data: {
          hfsql_proveedores_id: -2147482999,
          razon_social: 'PROVEEDOR TRANSITORIO REMITO',
        },
      })
      const remito = await tx.compras_remitos.create({
        data: {
          proveedor_id: proveedor.id,
          fecha: new Date('2026-08-18'),
          deposito_id: 1,
          usuario_id: 1,
          punto_venta: 9999,
          numero_remito: 2147480000,
          operacion_id: null,
        },
      })
      await tx.compras_remitos_detalle.create({
        data: {
          remito_id: remito.id,
          hfsql_articulos_id: 1,
          articulo_codigo: 'TRANSITORIO',
          articulo_descrip: 'TRANSITORIO',
          cantidad: 1,
        },
      })
      assert.equal(await tx.compras_remitos.count(), cantidadDescartableAntes + 1)
      assert.equal(await prismaCompras.compras_remitos.count(), cantidadComprasAntes)
      throw new Error(MARCA_ROLLBACK)
    }),
    new RegExp(MARCA_ROLLBACK),
  )

  assert.equal(await prismaDescartable.compras_remitos.count(), cantidadDescartableAntes)
  assert.equal(await prismaCompras.compras_remitos.count(), cantidadComprasAntes)
})

test.after(async () => {
  await desconectarPrismasEmpresa()
})


test('operador: dos usuarios quedan identificados por su sesión; el navegador no puede suplantarlo', async () => {
  for (const [auth, nombreEnviado] of [
    [{ usuarioId: '22222222-2222-4222-8222-222222222222', login: 'ana', windevUserId: 2, apellido: 'Pérez', nombre: 'Ana' }, 'Pérez, Ana'],
    [{ usuarioId: '44444444-4444-4444-8444-444444444444', login: 'largo', windevUserId: 4, apellido: 'A'.repeat(40), nombre: 'B'.repeat(40) }, `${'A'.repeat(40)}, ${'B'.repeat(8)}`],
    [{ usuarioId: '33333333-3333-4333-8333-333333333333', login: 'bruno', windevUserId: 3, apellido: null, nombre: '' }, 'bruno'],
  ]) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutar({
      db,
      windevApiUrl: URL_EMPRESA_A,
      auth,
      body: bodyValido({ usuario_id: 999, usuario_nombre: 'suplantado', creado_por_usuario_id: '99999999-9999-4999-8999-999999999999' }),
      fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
    })
    assert.equal(resultado.res.statusCode, 201)
    const enviado = JSON.parse(resultado.urls[0].options.body)
    assert.deepEqual([enviado.usuarioId, enviado.usuarioNombre], [auth.windevUserId, nombreEnviado])
    const cabecera = db.eventos.find(([tipo]) => tipo === 'crearCabecera')[1]
    assert.deepEqual([cabecera.usuario_id, cabecera.creado_por_usuario_id], [auth.windevUserId, auth.usuarioId])
  }
})

test('operador: sin identidad en la sesión no se registra el remito ni se llama a WinDev', async () => {
  for (const auth of [null, {}, { login: 'operador' }, { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'operador', windevUserId: null }]) {
    const db = crearDb({ nombre: 'BD_A' })
    const resultado = await ejecutar({
      db, windevApiUrl: URL_EMPRESA_A, auth,
      fetchImpl: async () => { throw new Error('No debe llamar WinDev') },
    })
    assert.equal(resultado.res.statusCode, 401)
    assert.deepEqual([db.eventos, resultado.urls], [[], []])
  }
})

test('operador: el remito no exige usuario_id en la petición', async () => {
  const { usuario_id: _id, usuario_nombre: _nombre, ...body } = bodyValido()
  const resultado = await ejecutar({
    db: crearDb({ nombre: 'BD_A' }),
    windevApiUrl: URL_EMPRESA_A,
    body,
    fetchImpl: async () => respuestaWinDev({ ok: true, estado: 'APLICADA' }),
  })
  assert.equal(resultado.res.statusCode, 201)
})
