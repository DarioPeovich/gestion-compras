// SES Central (documento 10, sección 20.6): qué atiende por sí mismo y qué delega en SES Compras. Sin base de datos.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'

import { crearAppCentral } from '../src/central/appCentral.js'
import { CODIGO_COMPRAS_NO_DISPONIBLE, crearDelegacionCompras } from '../src/central/delegacionCompras.js'

const escuchar = (servidor) => new Promise((resolve) => servidor.listen(0, () => resolve(`http://127.0.0.1:${servidor.address().port}`)))
const env = { SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_CENTRAL_ORIGINS: 'http://localhost:4177' }
const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e', login: 'ana', usuarioId: 'u' } }
const autenticar = (req, res, next) => {
  req.auth = sesiones[req.headers.cookie]
  if (!req.auth) return res.status(401).json({ ok: false })
  next()
}

const central = async (t, opciones) => {
  const servidor = createServer(crearAppCentral({ env, autenticar, db: { $queryRaw: async () => [] }, directorioFrontend: 'no-existe', ...opciones }))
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

test('sólo el Supervisor administra; no hay rutas comerciales; el estado es propio', async (t) => {
  let delegadas = 0
  const base = await central(t, { delegar: (req, res) => { delegadas += 1; res.json({}) } })
  for (const ruta of ['/api/admin/empresas', '/api/admin/mantenimiento', '/api/auth/me']) {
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
