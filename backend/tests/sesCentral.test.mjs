// SES Central (documento 10, sección 20.6): qué atiende por sí mismo y qué delega en SES Compras. Sin base de datos.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import test from 'node:test'

import { crearAppCentral } from '../src/central/appCentral.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE, crearDelegacionCompras } from '../src/central/delegacionCompras.js'
import { crearDelegacionInstancias } from '../src/central/delegacionInstancias.js'
import { crearExigirEmpresaDeInstancia } from '../src/middleware/exigirEmpresaDeInstancia.js'
import { crearMiddlewareAutenticacion } from '../src/middleware/autenticarRequest.js'
import { crearExigirVersionFrontend } from '../src/middleware/exigirVersionFrontend.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverEmpresaSeleccionada } from '../src/middleware/resolverEmpresaSeleccionada.js'
import { crearServicioMantenimiento } from '../src/services/mantenimientoEmpresaService.js'
import { asignarInstanciaEmpresa } from '../src/services/instanciaEmpresaService.js'

const escuchar = (servidor) => new Promise((resolve) => servidor.listen(0, () => resolve(`http://127.0.0.1:${servidor.address().port}`)))
const env = { SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9' }
const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e', instanciaId: 'A', login: 'ana', usuarioId: 'u' }, operadorB: { rol: 'ADMIN_EMPRESA', empresaId: 'f', instanciaId: 'B', login: 'beto', usuarioId: 'v' } }
const autenticar = (req, res, next) => {
  req.auth = sesiones[req.headers.cookie]
  if (!req.auth) return res.status(401).json({ ok: false })
  next()
}

const central = async (t, { comprasUrl = env.SES_COMPRAS_URL, instanciaB, ...opciones }) => {
  const servidor = createServer(crearAppCentral({ env: { ...env, SES_COMPRAS_URL: comprasUrl, ...(instanciaB ? { SES_INSTANCIA_B_URL: instanciaB } : {}) }, autenticar, db: { $queryRaw: async () => [] }, directorioFrontend: 'no-existe', ...opciones }))
  t.after(() => servidor.close())
  return escuchar(servidor)
}

test('parámetros y mantenimiento se reenvían a SES Compras con la sesión, sin Origin y con su respuesta', async (t) => {
  const recibidas = []
  const compras = createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (parte) => { cuerpo += parte })
    req.on('end', () => {
      recibidas.push({ metodo: req.method, url: req.url, cookie: req.headers.cookie, origen: req.headers.origin, cuerpo })
      res.writeHead(req.url.endsWith('/confirmar') ? 409 : 200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ ok: !req.url.endsWith('/confirmar'), de: 'compras' }))
    })
  })
  t.after(() => compras.close())
  const base = await central(t, { delegar: crearDelegacionCompras({ comprasUrl: await escuchar(compras) }) })
  const pedir = (ruta, opciones = {}) => fetch(base + ruta, { ...opciones, headers: { cookie: 'supervisor', origin: 'http://localhost:4177', 'content-type': 'application/json' } })

  assert.equal((await (await pedir('/api/admin/mantenimiento')).json()).de, 'compras')
  assert.equal((await pedir('/api/admin/mantenimiento/e1', { method: 'POST', body: '{"avisoMinutos":5}' })).status, 200)
  assert.equal((await pedir('/api/admin/mantenimiento/e1/confirmar', { method: 'POST', body: '{}' })).status, 409)
  assert.equal((await pedir('/api/admin/empresas/e1/parametros/clave.x', { method: 'PUT', body: '{"valor":"1"}' })).status, 200)
  assert.deepEqual(recibidas.map((r) => `${r.metodo} ${r.url}`), [
    'GET /api/admin/mantenimiento', 'POST /api/admin/mantenimiento/e1', 'POST /api/admin/mantenimiento/e1/confirmar', 'PUT /api/admin/empresas/e1/parametros/clave.x',
  ])
  assert.ok(recibidas.every((r) => r.cookie === 'supervisor' && r.origen === undefined))
  assert.equal(recibidas[1].cuerpo, '{"avisoMinutos":5}')
})

test('sin SES Compras se informa su indisponibilidad', async (t) => {
  const cerrado = createServer()
  const url = await escuchar(cerrado)
  await new Promise((resolve) => cerrado.close(resolve))
  const base = await central(t, { delegar: crearDelegacionCompras({ comprasUrl: url, registrar: () => {} }) })
  for (const ruta of ['/api/admin/mantenimiento', '/api/admin/empresas/e1/parametros']) {
    const respuesta = await fetch(base + ruta, { headers: { cookie: 'supervisor' } })
    assert.equal(respuesta.status, 503)
    assert.equal((await respuesta.json()).code, CODIGO_COMPRAS_NO_DISPONIBLE)
  }
})

test('sólo el Supervisor administra; no hay rutas comerciales propias; el estado es propio', async (t) => {
  let delegadas = 0
  const base = await central(t, { delegar: (req, res) => { delegadas += 1; res.json({}) } })
  assert.equal((await fetch(`${base}/api/auth/me`, { headers: { cookie: 'operador' } })).status, 200, 'la sesión de empresa es válida en el ingreso único')
  for (const ruta of ['/api/admin/empresas', '/api/admin/mantenimiento']) {
    assert.equal((await fetch(base + ruta)).status, 401, ruta)
    assert.equal((await fetch(base + ruta, { headers: { cookie: 'operador' } })).status, 403, ruta)
  }
  assert.equal(delegadas, 0, 'nada se delega sin ser el Supervisor')
  assert.equal((await fetch(`${base}/api/comprobantes/tipos`, { headers: { cookie: 'supervisor' } })).status, 404)
  assert.equal((await (await fetch(`${base}/api/status`)).json()).servicio, 'SES Central API')
})

test('la dirección de SES Compras es obligatoria y sin ruta', () => {
  for (const comprasUrl of [undefined, '', 'ftp://x', 'http://x/api']) assert.throws(() => crearDelegacionCompras({ comprasUrl }), /SES_COMPRAS_URL/)
})

// SES Compras simulado para el enrutamiento (sección 20.7).
const comprasSimulado = async (t, manejar) => {
  const servidor = createServer(manejar)
  t.after(() => { servidor.closeAllConnections(); servidor.close() })
  return escuchar(servidor)
}
const autenticarToken = async (token) => {
  if (sesiones[token]) return sesiones[token]
  throw Object.assign(new Error('sin sesión'), { status: 401 })
}
const html = (cookie) => ({ headers: { accept: 'text/html', ...(cookie ? { cookie: `ses_session=${cookie}` } : {}) }, redirect: 'manual' })

test('/compras/ se reenvía en flujo: ruta, cookie, cuerpo binario y respuesta, sin Origin', async (t) => {
  let recibida
  const comprasUrl = await comprasSimulado(t, (req, res) => {
    const partes = []
    req.on('data', (p) => partes.push(p))
    req.on('end', () => {
      recibida = { url: req.url, origen: req.headers.origin, cookie: req.headers.cookie, cuerpo: Buffer.concat(partes) }
      res.writeHead(201, { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="f.pdf"' })
      res.write(Buffer.alloc(3_000_000, 1))
      setTimeout(() => res.end('fin'), 300)
    })
  })
  const base = await central(t, { comprasUrl, autenticarToken })
  const cuerpo = Buffer.alloc(5_000_000, 7)
  const r = await fetch(`${base}/compras/api/documentos-compras?x=1%202`, { method: 'POST', headers: { cookie: 'ses_session=operador', origin: 'http://localhost:4177', 'content-type': 'multipart/form-data; boundary=a' }, body: cuerpo })
  assert.equal(r.status, 201)
  assert.equal(r.headers.get('content-type'), 'application/pdf')
  assert.equal(r.headers.get('access-control-allow-origin'), 'http://localhost:4177')
  assert.equal((await r.arrayBuffer()).byteLength, 3_000_003)
  assert.deepEqual([recibida.url, recibida.origen, recibida.cookie], ['/compras/api/documentos-compras?x=1%202', undefined, 'ses_session=operador'])
  assert.ok(recibida.cuerpo.equals(cuerpo))

  recibida = null
  const ajeno = await fetch(`${base}/compras/api/comprobantes`, { method: 'POST', headers: { origin: 'https://ajeno.example' } })
  assert.equal(ajeno.status, 500)
  assert.equal(recibida, null, 'un origen ajeno no llega a Compras')
})

test('abrir una pantalla sin sesión o como Supervisor vuelve al ingreso único, conservando el destino', async (t) => {
  const comprasUrl = await comprasSimulado(t, (req, res) => res.end(req.url))
  const base = await central(t, { comprasUrl, autenticarToken })
  const sin = await fetch(`${base}/compras/captura?a=1`, html())
  assert.equal(sin.headers.get('location'), '/?destino=%2Fcompras%2Fcaptura%3Fa%3D1')
  assert.equal((await fetch(`${base}/compras/proveedores`, html('supervisor'))).headers.get('location'), '/')
  assert.equal(await (await fetch(`${base}/compras/proveedores`, html('operador'))).text(), '/compras/proveedores')
  assert.equal(await (await fetch(`${base}/compras/assets/app.js`, html('operador'))).text(), '/compras/assets/app.js')
  assert.equal((await fetch(`${base}/compras/assets/app.js`)).status, 401, 'los archivos también salen de la instancia de la empresa: sin sesión no hay instancia')
  assert.equal((await fetch(`${base}/captura`, html())).headers.get('location'), '/compras/captura')
})

test('con Compras detenido se informa, como página o como respuesta de la API', async (t) => {
  const cerrado = createServer()
  const comprasUrl = await escuchar(cerrado)
  await new Promise((resolve) => cerrado.close(resolve))
  const original = console.error
  console.error = () => {}
  t.after(() => { console.error = original })
  const base = await central(t, { comprasUrl, autenticarToken })
  const pagina = await fetch(`${base}/compras/`, html('operador'))
  assert.equal(pagina.status, 503)
  assert.match(await pagina.text(), /SES Compras no está disponible/)
  const api = await fetch(`${base}/compras/api/status`, { headers: { cookie: 'ses_session=operador' } })
  assert.equal(api.status, 503)
  assert.equal((await api.json()).code, CODIGO_COMPRAS_NO_DISPONIBLE)
})

test('si el navegador abandona una petición prolongada, se corta también hacia Compras', async (t) => {
  let cortada
  const cerrada = new Promise((resolve) => { cortada = resolve })
  const comprasUrl = await comprasSimulado(t, (req, res) => { res.on('close', () => cortada(!res.writableFinished)) })
  const base = await central(t, { comprasUrl, autenticarToken })
  const control = new AbortController()
  const pedido = fetch(`${base}/compras/api/lento`, { signal: control.signal, headers: { cookie: 'ses_session=operador' } }).catch(() => 'abortada')
  setTimeout(() => control.abort(), 200)
  assert.equal(await pedido, 'abortada')
  assert.equal(await cerrada, true)
})

// Instancias A y B (sección 20.8).
const instanciaSimulada = async (t, nombre, registro = []) => comprasSimulado(t, (req, res) => {
  registro.push(`${nombre} ${req.method} ${req.url}`)
  res.end(nombre)
})

test('cada empresa llega a su instancia; si una cae, la otra y Central siguen', async (t) => {
  const vistas = []
  const urlA = await instanciaSimulada(t, 'A', vistas)
  const cerrada = createServer()
  const urlB = await escuchar(cerrada)
  await new Promise((resolve) => cerrada.close(resolve))
  const original = console.error
  console.error = () => {}
  t.after(() => { console.error = original })
  const base = await central(t, { comprasUrl: urlA, instanciaB: urlB, autenticarToken })
  const pedir = (ruta, cookie) => fetch(`${base}/compras${ruta}`, { headers: { cookie: `ses_session=${cookie}` } })

  assert.equal(await (await pedir('/api/status', 'operador')).text(), 'A')
  const caida = await pedir('/api/status', 'operadorB')
  assert.equal(caida.status, 503, 'la instancia B no responde')
  assert.equal(await (await pedir('/api/status', 'operador')).text(), 'A', 'A no se afecta')
  assert.equal((await fetch(`${base}/api/status`)).status, 200, 'Central tampoco')
  assert.equal((await fetch(`${base}/compras/api/status`)).status, 401, 'sin sesión no se enruta')
  assert.equal((await pedir('/api/status', 'supervisor')).status, 403)
  assert.deepEqual(vistas, ['A GET /compras/api/status', 'A GET /compras/api/status'])
})

test('una empresa asignada a B va a B, y sin B configurada se informa', async (t) => {
  const vistas = []
  const urlA = await instanciaSimulada(t, 'A', vistas)
  const urlB = await instanciaSimulada(t, 'B', vistas)
  const conB = await central(t, { comprasUrl: urlA, instanciaB: urlB, autenticarToken })
  const sinB = await central(t, { comprasUrl: urlA, autenticarToken })
  const como = (base, cookie) => fetch(`${base}/compras/api/x`, { headers: { cookie: `ses_session=${cookie}` } })
  assert.equal(await (await como(conB, 'operadorB')).text(), 'B')
  assert.equal(await (await como(conB, 'operador')).text(), 'A')
  assert.equal((await como(sinB, 'operadorB')).status, 503)
  assert.deepEqual(vistas, ['B GET /compras/api/x', 'A GET /compras/api/x'])
})

test('parámetros y mantenimiento se resuelven en la instancia de cada empresa', async (t) => {
  const E = { a: '11111111-1111-4111-8111-111111111111', b: '22222222-2222-4222-8222-222222222222' }
  const empresas = [{ id: E.a, razonSocial: 'Aa', activa: true, instanciaId: 'A' }, { id: E.b, razonSocial: 'Bb', activa: true, instanciaId: 'B' }]
  const db = { sesEmpresa: { findMany: async () => empresas, findUnique: async ({ where }) => empresas.find((e) => e.id === where.id) ?? null } }
  const vistas = []
  const instancia = (nombre) => comprasSimulado(t, (req, res) => {
    vistas.push(`${nombre} ${req.method} ${req.url}`)
    res.writeHead(200, { 'content-type': 'application/json' })
    const fila = (e) => ({ empresaId: e.id, razonSocial: e.razonSocial, activa: true, estado: 'BLOQUEADO', segundosRestantes: 0, listoEn: null, peticiones: [{ login: nombre }] })
    res.end(JSON.stringify({ ok: true, de: nombre, anunciadas: 2, empresas: empresas.map(fila) }))
  })
  const urlA = await instancia('A')
  const urlB = await instancia('B')
  const base = await central(t, { comprasUrl: urlA, instanciaB: urlB, db: { $queryRaw: async () => [] }, delegar: crearDelegacionInstancias({ direcciones: { A: urlA, B: urlB }, db, registrar: () => {} }) })
  const pedir = (ruta, opciones = {}) => fetch(base + ruta, { ...opciones, headers: { cookie: 'supervisor', 'content-type': 'application/json' } })

  assert.equal((await (await pedir(`/api/admin/mantenimiento/${E.b}/confirmar`, { method: 'POST', body: '{}' })).json()).de, 'B')
  assert.equal((await (await pedir(`/api/admin/empresas/${E.a}/parametros`)).json()).de, 'A')
  assert.equal((await pedir('/api/admin/mantenimiento/no-es-un-id', { method: 'DELETE' })).status, 404)
  // Cada fila viene de la instancia de su empresa (el registro de peticiones en curso es de cada proceso).
  const lista = (await (await pedir('/api/admin/mantenimiento')).json()).empresas
  assert.deepEqual(lista.map((e) => [e.razonSocial, e.peticiones[0].login, e.instanciaId]), [['Aa', 'A', 'A'], ['Bb', 'B', 'B']])
  const todas = await (await pedir('/api/admin/mantenimiento', { method: 'POST', body: '{"avisoMinutos":5}' })).json()
  assert.equal(todas.anunciadas, 2)
  assert.equal(todas.empresas.length, 2)
  assert.deepEqual(vistas.filter((v) => v.startsWith('A')).length > 0 && vistas.filter((v) => v.startsWith('B')).length > 0, true)
})

test('con una instancia caída sus empresas figuran no disponibles y las demás se administran', async (t) => {
  const E = { a: '11111111-1111-4111-8111-111111111111', b: '22222222-2222-4222-8222-222222222222' }
  const empresas = [{ id: E.a, razonSocial: 'Aa', activa: true, instanciaId: 'A' }, { id: E.b, razonSocial: 'Bb', activa: true, instanciaId: 'B' }]
  const db = { sesEmpresa: { findMany: async () => empresas, findUnique: async ({ where }) => empresas.find((e) => e.id === where.id) ?? null } }
  const urlA = await comprasSimulado(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, empresas: [{ empresaId: E.a, razonSocial: 'Aa', activa: true, estado: 'NINGUNO', segundosRestantes: null, listoEn: null, peticiones: [] }] }))
  })
  const cerrada = createServer()
  const urlB = await escuchar(cerrada)
  await new Promise((resolve) => cerrada.close(resolve))
  const delegar = crearDelegacionInstancias({ direcciones: { A: urlA, B: urlB }, db, registrar: () => {} })
  const base = await central(t, { comprasUrl: urlA, db: { $queryRaw: async () => [] }, delegar })
  const lista = (await (await fetch(`${base}/api/admin/mantenimiento`, { headers: { cookie: 'supervisor' } })).json()).empresas
  assert.deepEqual(lista.map((e) => [e.razonSocial, e.estado]), [['Aa', 'NINGUNO'], ['Bb', 'NO_DISPONIBLE']])
  assert.equal((await fetch(`${base}/api/admin/mantenimiento/${E.b}`, { method: 'DELETE', headers: { cookie: 'supervisor' } })).status, 503)
  assert.equal((await fetch(`${base}/api/admin/mantenimiento/${E.a}`, { method: 'DELETE', headers: { cookie: 'supervisor' } })).status, 200)
})

test('el backend sólo atiende a su instancia y a su propio frontend', async () => {
  const pedir = async (middleware, req) => new Promise((resolve) => {
    const res = { status(codigo) { this.codigo = codigo; return this }, json(cuerpo) { resolve({ codigo: this.codigo, cuerpo }) } }
    middleware(req, res, () => resolve({ siguiente: true }))
  })
  const autenticacion = crearMiddlewareAutenticacion({ env: { SES_INSTANCIA_ID: 'B' }, autenticar: async () => ({ empresaId: 'e', instanciaId: 'A' }) })
  const incorrecta = await pedir(autenticacion, { headers: {} })
  assert.deepEqual([incorrecta.codigo, incorrecta.cuerpo.code], [403, 'INSTANCIA_INCORRECTA'])
  assert.ok((await pedir(crearMiddlewareAutenticacion({ env: { SES_INSTANCIA_ID: 'A' }, autenticar: async () => ({ empresaId: 'e', instanciaId: 'A' }) }), { headers: {} })).siguiente)
  assert.ok((await pedir(crearMiddlewareAutenticacion({ env: { SES_INSTANCIA_ID: 'B' }, autenticar: async () => ({ empresaId: null, instanciaId: null }) }), { headers: {} })).siguiente, 'el Supervisor no se limita')
  assert.ok((await pedir(crearMiddlewareAutenticacion({ env: {}, autenticar: async () => ({ empresaId: 'e', instanciaId: 'A' }) }), { headers: {} })).siguiente, 'sin instancia configurada no cambia nada')

  const version = crearExigirVersionFrontend({ env: { SES_INSTANCIA_ID: 'A' }, version: 'v2' })
  const llamar = (path, cabecera) => pedir(version, { path, headers: cabecera ? { 'x-ses-version': cabecera } : {} })
  assert.equal((await llamar('/api/comprobantes')).cuerpo.code, 'FRONTEND_INCOMPATIBLE', 'sin versión')
  assert.equal((await llamar('/api/comprobantes', 'v1')).codigo, 409, 'pestaña antigua')
  assert.ok((await llamar('/api/comprobantes', 'v2')).siguiente)
  assert.ok((await llamar('/api/status')).siguiente && (await llamar('/api/admin/mantenimiento')).siguiente && (await llamar('/assets/x.js')).siguiente)
  assert.ok((await pedir(crearExigirVersionFrontend({ env: {}, version: 'v2' }), { path: '/api/comprobantes', headers: {} })).siguiente, 'sin instancia configurada no exige')
})

test('la asignación de instancia es controlada: sólo empresas inactivas y sólo con --execute', async () => {
  const empresa = { id: '11111111-1111-4111-8111-111111111111', razonSocial: 'X', activa: false, instanciaId: 'A' }
  const actualizaciones = []
  const db = {
    sesInstancia: { findUnique: async ({ where }) => (['A', 'B'].includes(where.id) ? { id: where.id } : null) },
    sesEmpresa: { findUnique: async () => empresa, updateMany: async (a) => { actualizaciones.push(a); return { count: 1 } } },
  }
  assert.equal((await asignarInstanciaEmpresa({ empresaId: empresa.id, instanciaId: 'b' }, { db })).ejecutado, false)
  assert.equal(actualizaciones.length, 0, 'sin --execute sólo informa')
  assert.equal((await asignarInstanciaEmpresa({ empresaId: empresa.id, instanciaId: 'B', ejecutar: true }, { db })).ejecutado, true)
  assert.deepEqual(actualizaciones[0].where, { id: empresa.id, activa: false })
  await assert.rejects(asignarInstanciaEmpresa({ empresaId: empresa.id, instanciaId: 'C' }, { db }), /A o B/)
  await assert.rejects(asignarInstanciaEmpresa({ empresaId: 'x', instanciaId: 'A' }, { db }), /--empresa/)
  empresa.activa = true
  await assert.rejects(asignarInstanciaEmpresa({ empresaId: empresa.id, instanciaId: 'B', ejecutar: true }, { db }), /activa/)
})

// Correcciones de la auditoría (sección 20.8).
test('hallazgo 1: parámetros y mantenimiento de una empresa los atiende sólo su instancia, antes de abrir su base o registrar la petición', async () => {
  const E = '11111111-1111-4111-8111-111111111111'
  const consultas = []
  const db = { sesEmpresa: { findUnique: async ({ where }) => { consultas.push(where.id); return where.id === E ? { instanciaId: 'B' } : null } } }
  const correr = (env, empresaId) => new Promise((resolve) => {
    const res = { status(c) { this.codigo = c; return this }, json(cuerpo) { resolve({ codigo: this.codigo, cuerpo }) } }
    crearExigirEmpresaDeInstancia({ db, env })({ params: { empresaId } }, res, (error) => resolve({ siguiente: true, error }))
  })
  const ajena = await correr({ SES_INSTANCIA_ID: 'A' }, E)
  assert.deepEqual([ajena.codigo, ajena.cuerpo.code], [403, 'INSTANCIA_INCORRECTA'])
  assert.ok((await correr({ SES_INSTANCIA_ID: 'B' }, E)).siguiente)
  assert.ok((await correr({ SES_INSTANCIA_ID: 'A' }, '22222222-2222-4222-8222-222222222222')).siguiente, 'una empresa inexistente sigue su camino (404)')
  assert.ok((await correr({ SES_INSTANCIA_ID: 'A' }, 'no-es-un-id')).siguiente)
  const antes = consultas.length
  assert.ok((await correr({}, E)).siguiente)
  assert.equal(consultas.length, antes, 'sin SES_INSTANCIA_ID no hace nada')

  // Montaje real: la comprobación precede a los routers que registran la petición y abren la base de la empresa.
  const rutas = readFileSync(new URL('../src/routes/admin.routes.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const guardaParametros = rutas.indexOf("router.use('/empresas/:empresaId/parametros', exigirEmpresaDeInstancia)")
  assert.ok(guardaParametros > 0 && guardaParametros < rutas.indexOf("router.use('/empresas/:empresaId/parametros', adminParametrosRouter)"))
  const guardaMantenimiento = rutas.indexOf("router.use('/mantenimiento/:empresaId', exigirEmpresaDeInstancia)")
  assert.ok(guardaMantenimiento > 0 && guardaMantenimiento < rutas.indexOf("router.post('/mantenimiento/:empresaId'"))
  assert.ok(guardaMantenimiento < rutas.indexOf("router.post('/mantenimiento/:empresaId/confirmar'"))
})

test('hallazgo 2: una instancia que responde 503 no afecta el listado ni las operaciones de la sana', async (t) => {
  const E = { a: '11111111-1111-4111-8111-111111111111', b: '22222222-2222-4222-8222-222222222222' }
  const empresas = [{ id: E.a, razonSocial: 'Aa', activa: true, instanciaId: 'A' }, { id: E.b, razonSocial: 'Bb', activa: true, instanciaId: 'B' }]
  const db = { sesEmpresa: { findMany: async () => empresas, findUnique: async ({ where }) => empresas.find((e) => e.id === where.id) ?? null } }
  const urlA = await comprasSimulado(t, (req, res) => {
    res.writeHead(503, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: false, error: 'Error de la instancia A' }))
  })
  const urlB = await comprasSimulado(t, (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, anunciadas: 1, empresas: [{ empresaId: E.b, razonSocial: 'Bb', activa: true, estado: 'NINGUNO', segundosRestantes: null, listoEn: null, peticiones: [] }] }))
  })
  const base = await central(t, { comprasUrl: urlA, db: { $queryRaw: async () => [] }, delegar: crearDelegacionInstancias({ direcciones: { A: urlA, B: urlB }, db, registrar: () => {} }) })
  const pedir = (ruta, metodo = 'GET') => fetch(base + ruta, { method: metodo, headers: { cookie: 'supervisor', 'content-type': 'application/json' }, body: metodo === 'POST' ? '{"avisoMinutos":5}' : undefined })
  const lista = await pedir('/api/admin/mantenimiento')
  assert.equal(lista.status, 200)
  assert.deepEqual((await lista.json()).empresas.map((e) => [e.razonSocial, e.estado]), [['Aa', 'NO_DISPONIBLE'], ['Bb', 'NINGUNO']])
  const todas = await pedir('/api/admin/mantenimiento', 'POST')
  assert.equal(todas.status, 200, 'el anuncio general pasa a la instancia sana')
  assert.equal((await todas.json()).anunciadas, 1)
  assert.equal((await pedir(`/api/admin/mantenimiento/${E.b}`, 'DELETE')).status, 200)
  assert.equal((await pedir(`/api/admin/mantenimiento/${E.a}`, 'DELETE')).status, 503, 'la empresa de la instancia con falla informa su error')
  // Un rechazo de la sesión (401/403) sigue valiendo para todo el listado.
  const rechazo = await comprasSimulado(t, (req, res) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"ok":false}') })
  const conRechazo = await central(t, { comprasUrl: rechazo, db: { $queryRaw: async () => [] }, delegar: crearDelegacionInstancias({ direcciones: { A: rechazo, B: urlB }, db, registrar: () => {} }) })
  assert.equal((await fetch(`${conRechazo}/api/admin/mantenimiento`, { headers: { cookie: 'supervisor' } })).status, 401)
})

test('hallazgo 3: Compose permite usar sólo A, sin SES_B_VERSION', () => {
  const compose = readFileSync(new URL('../../despliegue/compose.yaml', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const servicio = (nombre) => new RegExp(`^  ${nombre}:\\n([\\s\\S]*?)(?=^  \\S|^\\S)`, 'm').exec(compose)?.[1] ?? ''
  const b = servicio('ses-b')
  assert.match(b, /profiles: \["instancia-b"\]/)
  assert.match(b, /image: ses-compras:\$\{SES_B_VERSION:-[^}:?]+\}/, 'sin valor obligatorio: Compose evalúa también los servicios de perfiles inactivos')
  assert.doesNotMatch(b, /SES_B_VERSION:\?/)
  assert.doesNotMatch(compose, /\$\{SES_B_VERSION:\?/)
  for (const nombre of ['ses-a', 'ses-central', 'mantenimiento']) assert.doesNotMatch(servicio(nombre), /SES_B_VERSION/, nombre)
  assert.match(servicio('ses-central'), /SES_INSTANCIA_B_URL: http:\/\/ses-b:3001/, 'Central tolera una B sin ejecutar')
  const ejemplo = readFileSync(new URL('../../despliegue/compose.ejemplo.env', import.meta.url), 'utf8')
  assert.match(ejemplo, /^SES_B_VERSION=$/m)
  assert.match(ejemplo, /sólo A, dejar SES_B_VERSION vacía/)
})

// Actualización individual y traslado (sección 20.9).
test('tras un traslado la instancia anterior no llega a la base de la empresa, aunque la petición ya estuviera autenticada', async () => {
  const id = '11111111-1111-4111-8111-111111111111'
  // La empresa ya está en B y habilitada; la petición llegó a A con la autenticación hecha antes del traslado.
  const db = { sesEmpresa: { findUnique: async () => ({ id, postgresDatabase: 'compras_x', activa: true, instanciaId: 'B', mantenimientoBloqueoDesde: null, mantenimientoListoEn: null }) } }
  const registro = { registrar: () => () => {} }
  const abiertas = []
  const pedir = (middleware, req) => new Promise((resolve) => {
    const res = { status(codigo) { this.codigo = codigo; return this }, json(cuerpo) { resolve({ codigo: this.codigo, cuerpo }) } }
    middleware(req, res, (error) => resolve({ siguiente: !error }))
  })
  const operador = () => ({ auth: { empresaId: id, instanciaId: 'A' }, params: {} })
  const supervisor = () => ({ auth: { rol: 'ADMIN_SES', empresaId: null }, params: { empresaId: id } })
  for (const [middleware, req] of [
    [crearResolverContextoEmpresa({ db, registro, env: { SES_INSTANCIA_ID: 'A' } }), operador()],
    [crearResolverContextoEmpresa({ db, registro, env: { SES_INSTANCIA_ID: 'A' }, permitirBloqueada: true }), operador()],
    [crearResolverEmpresaSeleccionada({ db, registro, env: { SES_INSTANCIA_ID: 'A' }, obtenerPrisma: (base) => abiertas.push(base) }), supervisor()],
  ]) {
    const r = await pedir(middleware, req)
    assert.deepEqual([r.codigo, r.cuerpo?.code], [403, 'INSTANCIA_INCORRECTA'])
  }
  assert.equal(abiertas.length, 0)
  assert.ok((await pedir(crearResolverContextoEmpresa({ db, registro, env: { SES_INSTANCIA_ID: 'B' } }), operador())).siguiente)
  assert.ok((await pedir(crearResolverContextoEmpresa({ db, registro, env: {} }), operador())).siguiente, 'sin instancia configurada no cambia nada')
})

test('una instancia no habilita una base que su versión no puede atender, y la deja sin conexiones', async () => {
  const empresa = { id: '11111111-1111-4111-8111-111111111111', postgresDatabase: 'compras_x', instanciaId: 'A', activa: true, mantenimientoBloqueoDesde: new Date(0), mantenimientoListoEn: new Date(1) }
  const pasos = []
  const desconectadas = []
  const tx = {
    sesEmpresa: { updateMany: async () => { pasos.push('tomar'); return { count: 1 } } },
    sesSesion: { updateMany: async () => ({ count: 0 }) },
  }
  const db = {
    sesEmpresa: { findUnique: async () => ({ ...empresa }) },
    $transaction: async (procedimiento) => { const resultado = await procedimiento(tx); pasos.push('confirmar'); return resultado },
  }
  const base = { $queryRaw: async () => [{ corte: new Date() }], compras_reservas_documento: { deleteMany: async () => ({ count: 0 }) } }
  const servicio = (env) => crearServicioMantenimiento({
    db, env, obtenerPrisma: () => base, desconectar: async (nombre) => desconectadas.push(nombre), registro: { listar: () => [], contar: () => 0 },
    verificarEsquema: async () => { pasos.push('verificar'); throw new Error('La base es más nueva que el paquete.') },
  })
  await assert.rejects(servicio({ SES_INSTANCIA_ID: 'A' }).habilitar(empresa.id), (e) => e.status === 409 && e.code === 'BASE_NO_ACTUALIZADA' && /más nueva/.test(e.message))
  assert.deepEqual([pasos, desconectadas], [['tomar', 'verificar'], ['compras_x']], 'comprueba con la fila tomada y no confirma')
  pasos.length = 0
  await servicio({}).habilitar(empresa.id)
  assert.deepEqual(pasos, ['tomar', 'confirmar'], 'sin instancia configurada se conserva el procedimiento anterior')
})
