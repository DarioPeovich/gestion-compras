import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  buscarProveedores,
  createProveedor,
  getProveedorById,
  getProveedores,
  updateProveedor,
} from '../src/controllers/proveedores.controller.js'
import { sincronizarProveedores as sincronizarProveedoresController } from '../src/controllers/sync.controller.js'
import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'

const CONTEXTO = {
  postgresDatabase: 'BD_CONTROLADA',
  windevApiUrl: 'http://empresa-controlada.local',
}

const PROVEEDOR = { id: 7, razon_social: 'Proveedor empresa' }

const crearRes = () => {
  const res = {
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
  }
  return res
}

const dbConCacheVigente = () => {
  const llamadas = []
  return {
    llamadas,
    compras_proveedores: {
      count: async () => 1,
      findMany: async (args) => {
        llamadas.push(['findMany', args])
        return [PROVEEDOR]
      },
      findUnique: async (args) => {
        llamadas.push(['findUnique', args])
        return PROVEEDOR
      },
      create: async (args) => {
        llamadas.push(['create', args])
        return { id: 8, ...args.data }
      },
      update: async (args) => {
        llamadas.push(['update', args])
        return { id: args.where.id, ...args.data }
      },
    },
    compras_sync_status: {
      findUnique: async () => ({ finalizado_en: new Date() }),
    },
    $queryRaw: async () => {
      llamadas.push(['queryRaw'])
      return [PROVEEDOR]
    },
  }
}

const ejecutarController = async (controller, req) => {
  const res = crearRes()
  let error
  await controller(req, res, (valor) => { error = valor })
  return { res, error }
}

test('listado y búsqueda utilizan exclusivamente el db empresarial inyectado', async () => {
  const db = dbConCacheVigente()
  const baseReq = { prismaEmpresa: db, contextoEmpresa: CONTEXTO }

  const listado = await ejecutarController(getProveedores, baseReq)
  const busqueda = await ejecutarController(buscarProveedores, {
    ...baseReq,
    query: { q: 'proveedor', postgresDatabase: 'compras_dev' },
    body: { postgresDatabase: 'compras_dev' },
    params: { postgresDatabase: 'compras_dev' },
  })

  assert.equal(listado.error, undefined)
  assert.deepEqual(listado.res.body, { ok: true, data: [PROVEEDOR] })
  assert.equal(busqueda.error, undefined)
  assert.deepEqual(busqueda.res.body, { ok: true, data: [PROVEEDOR] })
  assert.ok(db.llamadas.some(([operacion]) => operacion === 'findMany'))
  assert.ok(db.llamadas.some(([operacion]) => operacion === 'queryRaw'))
})

test('consulta por ID, alta y modificación utilizan el db empresarial inyectado', async () => {
  const db = dbConCacheVigente()
  const contextoRequest = { prismaEmpresa: db, contextoEmpresa: CONTEXTO }

  const consulta = await ejecutarController(getProveedorById, {
    ...contextoRequest,
    params: { id: '7' },
  })
  const alta = await ejecutarController(createProveedor, {
    ...contextoRequest,
    body: { razon_social: 'Nuevo' },
  })
  const modificacion = await ejecutarController(updateProveedor, {
    ...contextoRequest,
    params: { id: '7' },
    body: { razon_social: 'Modificado' },
  })

  assert.deepEqual(consulta.res.body.data, PROVEEDOR)
  assert.equal(alta.res.statusCode, 201)
  assert.equal(alta.res.body.data.razon_social, 'Nuevo')
  assert.equal(modificacion.res.body.data.razon_social, 'Modificado')
  assert.deepEqual(db.llamadas.map(([operacion]) => operacion), [
    'findUnique',
    'create',
    'update',
  ])
})

test('controlador de proveedores no importa el Prisma monobase', async () => {
  const fuente = await readFile(
    new URL('../src/controllers/proveedores.controller.js', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(fuente, /config\/prisma\.js/)
  assert.match(fuente, /req\.prismaEmpresa/)
})

test('todas las rutas de proveedores y sync usan la cadena multiempresa', async () => {
  const [rutasProveedores, rutasSync] = await Promise.all([
    readFile(new URL('../src/routes/proveedores.routes.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/routes/sync.routes.js', import.meta.url), 'utf8'),
  ])
  const cadena = /router\.use\(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa\)/

  assert.match(rutasProveedores, cadena)
  assert.ok(rutasProveedores.indexOf('router.use(') < rutasProveedores.indexOf('router.get('))
  assert.match(rutasSync, cadena)
  assert.ok(rutasSync.indexOf('router.use(') < rutasSync.indexOf("router.post('/proveedores'"))
})

test('sin req.prismaEmpresa el controlador falla sin usar otra base', async () => {
  const resultado = await ejecutarController(getProveedores, {
    contextoEmpresa: CONTEXTO,
  })
  assert.match(resultado.error?.message, /Prisma empresarial no está disponible/)
  assert.equal(resultado.res.body, undefined)
})

test('listado y búsqueda conservan datos locales cuando falla WinDev', async () => {
  const crearDbVencida = () => ({
    compras_proveedores: {
      count: async () => 1,
      aggregate: async () => ({
        _count: { _all: 1 },
        _max: { updated_at_hfsql: new Date('2026-08-01T00:00:00Z') },
      }),
      findMany: async () => [PROVEEDOR],
      upsert: async () => { throw new Error('No debe escribir proveedores') },
    },
    compras_sync_status: {
      findUnique: async () => ({ finalizado_en: new Date('2026-08-01T00:00:00Z') }),
      upsert: async () => undefined,
    },
    $queryRaw: async () => [PROVEEDOR],
  })
  const fetchAnterior = globalThis.fetch
  const errorAnterior = console.error
  globalThis.fetch = async () => new Response('', { status: 503 })
  console.error = () => {}

  try {
    const listado = await ejecutarController(getProveedores, {
      prismaEmpresa: crearDbVencida(),
      contextoEmpresa: CONTEXTO,
    })
    const busqueda = await ejecutarController(buscarProveedores, {
      prismaEmpresa: crearDbVencida(),
      contextoEmpresa: { ...CONTEXTO, postgresDatabase: 'BD_CONTROLADA_BUSQUEDA' },
      query: { q: 'proveedor' },
    })

    assert.deepEqual(listado.res.body.data, [PROVEEDOR])
    assert.deepEqual(busqueda.res.body.data, [PROVEEDOR])
  } finally {
    globalThis.fetch = fetchAnterior
    console.error = errorAnterior
  }
})

test('endpoint manual propaga el error de WinDev', async () => {
  const db = {
    compras_proveedores: {
      aggregate: async () => ({ _count: { _all: 0 }, _max: { updated_at_hfsql: null } }),
    },
    compras_sync_status: { upsert: async () => undefined },
  }
  const fetchAnterior = globalThis.fetch
  globalThis.fetch = async () => new Response('', { status: 503 })

  try {
    const resultado = await ejecutarController(sincronizarProveedoresController, {
      prismaEmpresa: db,
      contextoEmpresa: { ...CONTEXTO, postgresDatabase: 'BD_SYNC_MANUAL' },
    })
    assert.match(resultado.error?.message, /HTTP 503/)
    assert.equal(resultado.res.body, undefined)
  } finally {
    globalThis.fetch = fetchAnterior
  }
})

test('aislamiento PostgreSQL real con escritura transitoria revertida', async () => {
  const prismaDescartable = obtenerPrismaEmpresa('ses_compras_baseline_test')
  const prismaCompras = obtenerPrismaEmpresa('compras_dev')
  const cantidadDescartableAntes = await prismaDescartable.compras_proveedores.count()
  const cantidadComprasAntes = await prismaCompras.compras_proveedores.count()
  const MARCA_ROLLBACK = 'ROLLBACK_AISLAMIENTO_PROVEEDORES'

  await assert.rejects(
    prismaDescartable.$transaction(async (tx) => {
      await tx.compras_proveedores.create({
        data: {
          hfsql_proveedores_id: -2147483000,
          razon_social: 'PRUEBA AISLAMIENTO TRANSITORIA',
        },
      })
      assert.equal(
        await tx.compras_proveedores.count(),
        cantidadDescartableAntes + 1,
      )
      assert.equal(await prismaCompras.compras_proveedores.count(), cantidadComprasAntes)
      throw new Error(MARCA_ROLLBACK)
    }),
    new RegExp(MARCA_ROLLBACK),
  )

  assert.equal(await prismaDescartable.compras_proveedores.count(), cantidadDescartableAntes)
  assert.equal(await prismaCompras.compras_proveedores.count(), cantidadComprasAntes)
})

test.after(async () => {
  await desconectarPrismasEmpresa()
})
