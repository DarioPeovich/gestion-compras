import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import express from 'express'

import { CATALOGO_PARAMETROS, crearCatalogoParametros } from '../src/domain/parametros/catalogoParametros.js'
import { crearControladoresParametros, NIVELES_ADMIN_EMPRESA, NIVELES_ADMIN_SES } from '../src/controllers/parametros.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import requerirAdminEmpresa from '../src/middleware/requerirAdminEmpresa.js'
import requerirAdminSes from '../src/middleware/requerirAdminSes.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverEmpresaSeleccionada } from '../src/middleware/resolverEmpresaSeleccionada.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'
import { crearRouterAdminParametros } from '../src/routes/adminParametros.routes.js'
import { crearRouterParametros } from '../src/routes/parametros.routes.js'
import { AuthError } from '../src/services/authService.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Administración de parámetros (Etapa 2). Enrutamiento REAL (routers, middlewares y errorHandler del backend) sobre un servidor HTTP efímero,
// con la autenticación y las bases sustituidas por dobles en memoria. Parámetros FICTICIOS: el catálogo operativo está vacío.
// La verificación con PostgreSQL real está en parametrosAdministracionPostgresReal.test.mjs.

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const EMPRESA_INACTIVA = '33333333-3333-4333-8333-333333333333'
const base = { nombre: 'Parámetro ficticio', descripcion: 'Sólo para pruebas.', seccion: 'Pruebas' }
const catalogo = crearCatalogoParametros([
  { ...base, clave: 'prueba.empresa_activo', tipo: 'booleano', nivelAcceso: 'EMPRESA', valorPredeterminado: true },
  { ...base, clave: 'prueba.empresa_cantidad', tipo: 'entero', minimo: 1, maximo: 10, nivelAcceso: 'EMPRESA', valorPredeterminado: 3 },
  { ...base, clave: 'prueba.supervisor_tasa', tipo: 'decimal', decimales: 2, minimo: 0, maximo: 100, nivelAcceso: 'SUPERVISOR', valorPredeterminado: 21 },
  { ...base, clave: 'prueba.supervisor_modo', tipo: 'seleccion', opciones: ['A', 'B'], nivelAcceso: 'SUPERVISOR', valorPredeterminado: 'A', seccion: 'Otra sección' },
  { ...base, clave: 'prueba.empresa_texto', tipo: 'texto', longitudMaxima: 10, nivelAcceso: 'EMPRESA', valorPredeterminado: 'hola', seccion: 'Otra sección' },
])

const crearDbMemoria = () => {
  const filas = new Map()
  const copia = (fila) => ({ ...fila, valor: structuredClone(fila.valor) })
  return {
    filas,
    compras_parametros: {
      findMany: async () => [...filas.values()].sort((a, b) => a.clave.localeCompare(b.clave)).map(copia),
      findUnique: async ({ where }) => (filas.has(where.clave) ? copia(filas.get(where.clave)) : null),
      createMany: async ({ data }) => { for (const fila of data) if (!filas.has(fila.clave)) filas.set(fila.clave, structuredClone(fila)); return { count: data.length } },
      updateMany: async ({ where, data }) => {
        const fila = filas.get(where.clave)
        if (!fila || fila.updated_at.getTime() !== where.updated_at.getTime()) return { count: 0 }
        Object.assign(fila, data)
        return { count: 1 }
      },
    },
  }
}

const dbs = { bd_a: crearDbMemoria(), bd_b: crearDbMemoria() }
const empresas = new Map([
  [EMPRESA_A, { id: EMPRESA_A, razonSocial: 'Empresa A', cuit: '30000000001', postgresDatabase: 'bd_a', windevApiUrl: 'http://a.test', activa: true }],
  [EMPRESA_B, { id: EMPRESA_B, razonSocial: 'Empresa B', cuit: '30000000002', postgresDatabase: 'bd_b', windevApiUrl: 'http://b.test', activa: true }],
  [EMPRESA_INACTIVA, { id: EMPRESA_INACTIVA, razonSocial: 'Empresa C', cuit: '30000000003', postgresDatabase: 'bd_c', windevApiUrl: 'http://c.test', activa: false }],
])
const globalFalsa = { sesEmpresa: { findUnique: async ({ where }) => empresas.get(where.id) ?? null } }
const registro = []

const autenticar = (req, res, next) => {
  const cabecera = req.headers['x-test-auth']
  if (!cabecera) return next(new AuthError('No autenticado', 401))
  req.auth = JSON.parse(cabecera)
  next()
}
const crearServicio = (db) => crearServicioParametros({ db, catalogo, registrar: (e) => registro.push(e) })
const obtenerPrisma = (nombre) => dbs[nombre]
const controlesEmpresa = crearControladoresParametros({ niveles: NIVELES_ADMIN_EMPRESA, crearServicio })
const controlesSes = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES, crearServicio })

let servidor
let url
before(async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/parametros', crearRouterParametros({
    autenticar,
    contexto: crearResolverContextoEmpresa({ db: globalFalsa }),
    exigirAdmin: requerirAdminEmpresa,
    prisma: crearResolverPrismaEmpresa({ obtenerPrisma }),
    listar: controlesEmpresa.listar,
    actualizar: controlesEmpresa.actualizar,
  }))
  app.use('/api/admin/empresas/:empresaId/parametros', crearRouterAdminParametros({
    autenticar,
    exigirAdmin: requerirAdminSes,
    empresa: crearResolverEmpresaSeleccionada({ db: globalFalsa, obtenerPrisma }),
    listar: controlesSes.listar,
    actualizar: controlesSes.actualizar,
  }))
  app.use(errorHandler)
  await new Promise((listo) => { servidor = app.listen(0, '127.0.0.1', listo) })
  url = `http://127.0.0.1:${servidor.address().port}`
})
after(async () => { await new Promise((listo) => servidor.close(listo)) })

const quien = {
  adminA: { usuarioId: 'u1', login: 'admin_a', rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_A },
  adminB: { usuarioId: 'u2', login: 'admin_b', rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_B },
  usuarioA: { usuarioId: 'u3', login: 'usuario_a', rol: 'USUARIO', empresaId: EMPRESA_A },
  supervisor: { usuarioId: 'u4', login: 'Supervisor', rol: 'ADMIN_SES', empresaId: null },
}
const pedir = async (metodo, ruta, auth, cuerpo) => {
  const respuesta = await fetch(`${url}${ruta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', ...(auth ? { 'x-test-auth': JSON.stringify(auth) } : {}) },
    ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
  })
  const texto = await respuesta.text()
  const esJson = String(respuesta.headers.get('content-type')).includes('json')
  return { status: respuesta.status, cuerpo: texto && esJson ? JSON.parse(texto) : null }
}
const inicializar = async () => {
  for (const db of Object.values(dbs)) { db.filas.clear(); await crearServicio(db).inicializar() }
}
const versionDe = (lista, clave) => lista.find((p) => p.clave === clave).version
const RUTA_A = `/api/admin/empresas/${EMPRESA_A}/parametros`
const RUTA_B = `/api/admin/empresas/${EMPRESA_B}/parametros`

test('el catálogo operativo permanece vacío y las rutas reales no listan nada', async () => {
  assert.equal(CATALOGO_PARAMETROS.definiciones.length, 0)
  const real = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES })
  let cuerpo
  await real.listar({ prismaEmpresa: dbs.bd_a }, { json: (valor) => { cuerpo = valor } }, (error) => { throw error })
  assert.deepEqual(cuerpo, { ok: true, parametros: [] })
})

test('sin sesión: 401; USUARIO: 403 en la administración de su empresa; los roles de empresa no entran a la ruta de ADMIN_SES', async () => {
  await inicializar()
  assert.equal((await pedir('GET', '/api/parametros')).status, 401)
  assert.equal((await pedir('GET', RUTA_A)).status, 401)
  assert.equal((await pedir('GET', '/api/parametros', quien.usuarioA)).status, 403)
  assert.equal((await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.usuarioA, { valor: 5, version: 'x' })).status, 403)
  assert.equal((await pedir('GET', RUTA_A, quien.usuarioA)).status, 403)
  assert.equal((await pedir('GET', RUTA_A, quien.adminA)).status, 403)
  assert.equal((await pedir('PUT', `${RUTA_A}/prueba.empresa_cantidad`, quien.adminA, { valor: 5, version: 'x' })).status, 403)
  assert.equal(dbs.bd_a.filas.get('prueba.empresa_cantidad').valor, 3, 'ningún intento rechazado modificó datos')
})

test('ADMIN_SES no accede por la ruta empresarial: carece de empresa propia', async () => {
  assert.equal((await pedir('GET', '/api/parametros', quien.supervisor)).status, 403)
})

test('ADMIN_EMPRESA sólo ve los parámetros de nivel EMPRESA de su propia empresa, agrupables por sección', async () => {
  await inicializar()
  const { status, cuerpo } = await pedir('GET', '/api/parametros', quien.adminA)
  assert.equal(status, 200)
  assert.deepEqual(cuerpo.parametros.map((p) => p.clave).sort(), ['prueba.empresa_activo', 'prueba.empresa_cantidad', 'prueba.empresa_texto'])
  assert.equal(cuerpo.parametros.every((p) => p.nivelAcceso === 'EMPRESA'), true)
  const cantidad = cuerpo.parametros.find((p) => p.clave === 'prueba.empresa_cantidad')
  assert.deepEqual([cantidad.tipo, cantidad.valor, cantidad.estado, cantidad.seccion], ['entero', 3, 'VALIDO', 'Pruebas'])
  assert.match(cantidad.version, /^\d{4}-\d{2}-\d{2}T/)
})

test('ADMIN_EMPRESA no puede ver ni modificar un parámetro exclusivo del Supervisor: se informa como inexistente', async () => {
  await inicializar()
  const intento = await pedir('PUT', '/api/parametros/prueba.supervisor_tasa', quien.adminA, { valor: 5, version: new Date().toISOString() })
  const inexistente = await pedir('PUT', '/api/parametros/prueba.no_existe', quien.adminA, { valor: 5, version: new Date().toISOString() })
  assert.equal(intento.status, 404)
  assert.equal(intento.cuerpo.code, 'PARAMETRO_DESCONOCIDO')
  assert.equal(inexistente.status, 404)
  assert.equal(inexistente.cuerpo.code, intento.cuerpo.code, 'no revela que el parámetro existe')
  assert.equal(dbs.bd_a.filas.get('prueba.supervisor_tasa').valor, 21)
})

test('ADMIN_EMPRESA modifica su parámetro con la versión leída; valor inválido, versión ausente y conflicto se informan', async () => {
  await inicializar()
  const lista = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  const version = versionDe(lista, 'prueba.empresa_cantidad')
  const invalido = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 99, version })
  assert.deepEqual([invalido.status, invalido.cuerpo.code], [422, 'PARAMETRO_VALOR_INVALIDO'])
  assert.match(invalido.cuerpo.error, /menor o igual a 10/)
  const sinVersion = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 5 })
  assert.deepEqual([sinVersion.status, sinVersion.cuerpo.code], [422, 'PARAMETRO_VERSION_REQUERIDA'])
  const sinValor = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { version })
  assert.equal(sinValor.status, 400)
  assert.equal(dbs.bd_a.filas.get('prueba.empresa_cantidad').valor, 3, 'los rechazos no escribieron')
  const bien = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 5, version })
  assert.equal(bien.status, 200)
  assert.equal(bien.cuerpo.parametro.valor, 5)
  assert.notEqual(bien.cuerpo.parametro.version, version)
  const conflicto = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 7, version })
  assert.deepEqual([conflicto.status, conflicto.cuerpo.code], [409, 'PARAMETRO_MODIFICADO'])
  assert.equal(dbs.bd_a.filas.get('prueba.empresa_cantidad').valor, 5, 'el conflicto no pisó el valor vigente')
})

test('ADMIN_SES ve todos los niveles de la empresa seleccionada y modifica los exclusivos del Supervisor', async () => {
  await inicializar()
  const lista = (await pedir('GET', RUTA_A, quien.supervisor))
  assert.equal(lista.status, 200)
  assert.equal(lista.cuerpo.parametros.length, 5)
  assert.deepEqual([...new Set(lista.cuerpo.parametros.map((p) => p.seccion))].sort(), ['Otra sección', 'Pruebas'])
  const version = versionDe(lista.cuerpo.parametros, 'prueba.supervisor_tasa')
  const ok = await pedir('PUT', `${RUTA_A}/prueba.supervisor_tasa`, quien.supervisor, { valor: 10.5, version })
  assert.equal(ok.status, 200)
  assert.equal(dbs.bd_a.filas.get('prueba.supervisor_tasa').valor, 10.5)
  const seleccion = await pedir('PUT', `${RUTA_A}/prueba.supervisor_modo`, quien.supervisor, { valor: 'C', version: versionDe(lista.cuerpo.parametros, 'prueba.supervisor_modo') })
  assert.deepEqual([seleccion.status, seleccion.cuerpo.code], [422, 'PARAMETRO_VALOR_INVALIDO'])
  const vistaEmpresa = (await pedir('GET', '/api/parametros', quien.adminA)).cuerpo.parametros
  assert.equal(vistaEmpresa.some((p) => p.clave === 'prueba.supervisor_tasa'), false, 'el valor del Supervisor no se filtra a ADMIN_EMPRESA')
})

test('aislamiento entre empresas: cada administración opera sólo sobre la base de su empresa y la petición no puede cambiar la empresa', async () => {
  await inicializar()
  const lista = (await pedir('GET', RUTA_A, quien.supervisor)).cuerpo.parametros
  await pedir('PUT', `${RUTA_A}/prueba.empresa_cantidad`, quien.supervisor, { valor: 9, version: versionDe(lista, 'prueba.empresa_cantidad') })
  assert.equal(dbs.bd_a.filas.get('prueba.empresa_cantidad').valor, 9)
  assert.equal(dbs.bd_b.filas.get('prueba.empresa_cantidad').valor, 3, 'B no cambió')
  assert.equal((await pedir('GET', RUTA_B, quien.supervisor)).cuerpo.parametros.find((p) => p.clave === 'prueba.empresa_cantidad').valor, 3)
  // ADMIN_EMPRESA de B intenta apuntar a A por la query, el cuerpo o la ruta: sólo ve y modifica la suya.
  const intento = await pedir('GET', `/api/parametros?empresaId=${EMPRESA_A}`, quien.adminB)
  assert.equal(intento.cuerpo.parametros.find((p) => p.clave === 'prueba.empresa_cantidad').valor, 3)
  const versionB = versionDe(intento.cuerpo.parametros, 'prueba.empresa_cantidad')
  await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminB, { valor: 6, version: versionB, empresaId: EMPRESA_A })
  assert.equal(dbs.bd_b.filas.get('prueba.empresa_cantidad').valor, 6)
  assert.equal(dbs.bd_a.filas.get('prueba.empresa_cantidad').valor, 9, 'A no cambió por una petición de B')
  // La ruta de ADMIN_SES no admite a un administrador de empresa, ni siquiera para su propia empresa.
  assert.equal((await pedir('GET', RUTA_B, quien.adminB)).status, 403)
})

test('empresa seleccionada inexistente, mal formada o inactiva: sin acceso a ninguna base', async () => {
  assert.equal((await pedir('GET', `/api/admin/empresas/${'4'.repeat(8)}-4444-4444-8444-${'4'.repeat(12)}/parametros`, quien.supervisor)).status, 404)
  assert.equal((await pedir('GET', '/api/admin/empresas/no-es-un-uuid/parametros', quien.supervisor)).status, 404)
  const inactiva = await pedir('GET', `/api/admin/empresas/${EMPRESA_INACTIVA}/parametros`, quien.supervisor)
  assert.equal(inactiva.status, 409)
  assert.match(inactiva.cuerpo.error, /inactiva/)
})

test('no se pueden crear ni eliminar parámetros desde la administración (ninguna ruta de alta o baja)', async () => {
  await inicializar()
  const antes = dbs.bd_a.filas.size
  const rutas = [['/api/parametros', quien.adminA], [`${RUTA_A}`, quien.supervisor]]
  for (const [ruta, auth] of rutas) {
    assert.equal((await pedir('POST', ruta, auth, { clave: 'prueba.nuevo', valor: 1 })).status, 404)
    assert.equal((await pedir('POST', `${ruta}/prueba.nuevo`, auth, { valor: 1 })).status, 404)
    assert.equal((await pedir('DELETE', `${ruta}/prueba.empresa_cantidad`, auth)).status, 404)
    assert.equal((await pedir('DELETE', ruta, auth)).status, 404)
    assert.equal((await pedir('PATCH', `${ruta}/prueba.empresa_cantidad`, auth, { valor: 1 })).status, 404)
  }
  const nuevo = await pedir('PUT', '/api/parametros/prueba.nuevo', quien.adminA, { valor: 1, version: new Date().toISOString() })
  assert.equal(nuevo.status, 404, 'un PUT sobre una clave fuera del catálogo no la crea')
  assert.equal(dbs.bd_a.filas.size, antes)
  assert.equal(dbs.bd_a.filas.has('prueba.nuevo'), false)
})

test('ParametrosError llega al cliente con su código también en 5xx (parámetro ausente o tabla no disponible)', async () => {
  dbs.bd_a.filas.clear()
  const lista = await pedir('GET', '/api/parametros', quien.adminA)
  assert.equal(lista.cuerpo.parametros.every((p) => p.estado === 'AUSENTE'), true, 'el listado marca los ausentes; no los inicializa')
  assert.equal(dbs.bd_a.filas.size, 0)
  const ausente = await pedir('PUT', '/api/parametros/prueba.empresa_cantidad', quien.adminA, { valor: 5, version: new Date().toISOString() })
  assert.deepEqual([ausente.status, ausente.cuerpo.code], [500, 'PARAMETRO_AUSENTE'])
  const original = dbs.bd_a.compras_parametros.findMany
  dbs.bd_a.compras_parametros.findMany = async () => { throw Object.assign(new Error('table does not exist'), { code: 'P2021' }) }
  const sinTabla = await pedir('GET', '/api/parametros', quien.adminA)
  dbs.bd_a.compras_parametros.findMany = original
  assert.deepEqual([sinTabla.status, sinTabla.cuerpo.code], [500, 'PARAMETROS_ALMACEN_NO_DISPONIBLE'])
  assert.doesNotMatch(JSON.stringify(sinTabla.cuerpo), /P2021|stack/)
})

test('el acceso empresarial de ADMIN_SES queda acotado: el middleware no completa el contexto empresarial y sólo lo usan las rutas de parámetros', async () => {
  const req = { auth: quien.supervisor, params: { empresaId: EMPRESA_A } }
  await new Promise((listo) => crearResolverEmpresaSeleccionada({ db: globalFalsa, obtenerPrisma })(req, {}, (e) => { assert.equal(e, undefined); listo() }))
  assert.equal(req.contextoEmpresa, undefined)
  assert.equal(req.empresaSeleccionada.empresaId, EMPRESA_A)
  for (const rol of ['ADMIN_EMPRESA', 'USUARIO']) {
    const error = await new Promise((listo) => crearResolverEmpresaSeleccionada({ db: globalFalsa, obtenerPrisma })({ auth: { rol, empresaId: EMPRESA_A }, params: { empresaId: EMPRESA_A } }, {}, listo))
    assert.equal(error.status, 403)
  }
  const raiz = join(import.meta.dirname, '..', 'src')
  const importadores = []
  for (const carpeta of ['routes', 'controllers', 'middleware', 'services']) {
    for (const archivo of readdirSync(join(raiz, carpeta))) {
      if (/resolverEmpresaSeleccionada/.test(readFileSync(join(raiz, carpeta, archivo), 'utf8')) && archivo !== 'resolverEmpresaSeleccionada.js') importadores.push(`${carpeta}/${archivo}`)
    }
  }
  assert.deepEqual(importadores, ['routes/adminParametros.routes.js'])
})

test('el montaje real: la ruta de ADMIN_SES queda detrás de autenticación y requerirAdminSes; la empresarial detrás de contexto, rol y Prisma de la empresa', () => {
  const adminRutas = readFileSync(join(import.meta.dirname, '..', 'src', 'routes', 'admin.routes.js'), 'utf8')
  assert.ok(adminRutas.indexOf('router.use(autenticarRequest, requerirAdminSes)') < adminRutas.indexOf("router.use('/empresas/:empresaId/parametros', adminParametrosRouter)"))
  const rutas = readFileSync(join(import.meta.dirname, '..', 'src', 'routes', 'parametros.routes.js'), 'utf8')
  assert.match(rutas, /router\.use\(autenticar, contexto, exigirAdmin, prisma\)/)
  assert.match(rutas, /autenticar = autenticarRequest,\s+contexto = resolverContextoEmpresa,\s+exigirAdmin = requerirAdminEmpresa,\s+prisma = resolverPrismaEmpresa/)
  const indice = readFileSync(join(import.meta.dirname, '..', 'index.js'), 'utf8')
  assert.match(indice, /app\.use\('\/api\/parametros', parametrosRouter\)/)
  const controlador = readFileSync(join(import.meta.dirname, '..', 'src', 'controllers', 'parametros.controller.js'), 'utf8')
  assert.doesNotMatch(controlador, /createMany|deleteMany|\.delete\(|\.create\(|inicializar/, 'la administración no crea ni elimina ni inicializa')
})
