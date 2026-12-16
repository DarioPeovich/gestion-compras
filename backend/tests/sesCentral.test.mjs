// SES Central (documento 10, sección 20.6): qué atiende por sí mismo y qué delega en SES Compras. Sin base de datos.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { crearAppCentral } from '../src/central/appCentral.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE, crearDelegacionCompras } from '../src/central/delegacionCompras.js'

const escuchar = (servidor) => new Promise((resolve) => servidor.listen(0, () => resolve(`http://127.0.0.1:${servidor.address().port}`)))
const env = { SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9' }
const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e', login: 'ana', usuarioId: 'u' } }
const autenticar = (req, res, next) => {
  req.auth = sesiones[req.headers.cookie]
  if (!req.auth) return res.status(401).json({ ok: false })
  next()
}

const central = async (t, { comprasUrl = env.SES_COMPRAS_URL, ...opciones }) => {
  const servidor = createServer(crearAppCentral({ env: { ...env, SES_COMPRAS_URL: comprasUrl }, autenticar, db: { $queryRaw: async () => [] }, directorioFrontend: 'no-existe', ...opciones }))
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
  assert.equal(await (await fetch(`${base}/compras/assets/app.js`)).text(), '/compras/assets/app.js', 'los archivos no exigen sesión')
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
  const api = await fetch(`${base}/compras/api/status`)
  assert.equal(api.status, 503)
  assert.equal((await api.json()).code, CODIGO_COMPRAS_NO_DISPONIBLE)
})

test('si el navegador abandona una petición prolongada, se corta también hacia Compras', async (t) => {
  let cortada
  const cerrada = new Promise((resolve) => { cortada = resolve })
  const comprasUrl = await comprasSimulado(t, (req, res) => { res.on('close', () => cortada(!res.writableFinished)) })
  const base = await central(t, { comprasUrl, autenticarToken })
  const control = new AbortController()
  const pedido = fetch(`${base}/compras/api/lento`, { signal: control.signal }).catch(() => 'abortada')
  setTimeout(() => control.abort(), 200)
  assert.equal(await pedido, 'abortada')
  assert.equal(await cerrada, true)
})
