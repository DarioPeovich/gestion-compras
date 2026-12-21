// Ejecutor restringido y consulta de infraestructura (documento 10, sección 21.3, 6A). Sin base de datos ni Docker: el ejecutor real escucha en un
// socket local (tubería con nombre en Windows) y la respuesta de Docker se simula.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearEjecutor, escuchar as escucharSocket } from '../../despliegue/ejecutor/ejecutor.mjs'
import { crearAppCentral } from '../src/central/appCentral.js'
import { consultarEjecutor } from '../src/central/infraestructura.js'

const socket = (nombre) => (process.platform === 'win32' ? `\\\\.\\pipe\\ses-${nombre}-${process.pid}` : join(tmpdir(), `ses-${nombre}-${process.pid}.sock`))
const contenedor = (servicio, imagen, extra = {}) => ({ Image: imagen, State: 'running', Status: 'Up 2 hours (healthy)', Labels: { 'com.docker.compose.service': servicio }, Command: 'secreto', Mounts: ['secreto'], ...extra })
const DOCKER = [
  contenedor('ses-a', 'ses-compras:v2'),
  contenedor('ses-b', 'ses-compras:v1', { State: 'exited', Status: 'Exited (0)' }),
  contenedor('ses-central', 'ses-compras:v1'),
  contenedor('postgres', 'postgres:17.12-bookworm'),
  contenedor('cloudflared', 'cloudflare/cloudflared'),
]

const pedir = (socketPath, path, method = 'GET') => new Promise((resolve, reject) => {
  const peticion = request({ socketPath, path, method }, (respuesta) => {
    let cuerpo = ''
    respuesta.on('data', (parte) => { cuerpo += parte })
    respuesta.on('end', () => resolve({ status: respuesta.statusCode, cuerpo: JSON.parse(cuerpo) }))
  })
  peticion.on('error', reject)
  peticion.end()
})

const iniciarEjecutor = async (t, socketPath, docker = async () => DOCKER) => {
  const servidor = crearEjecutor({ docker, registrar: () => {} })
  await escucharSocket(servidor, socketPath)
  t.after(() => servidor.close())
  return servidor
}

test('el ejecutor sólo admite la consulta de estado y no expone datos de los contenedores', async (t) => {
  const ruta = socket('ops')
  let consultas = 0
  await iniciarEjecutor(t, ruta, async () => { consultas += 1; return DOCKER })

  const estado = await pedir(ruta, '/v1/estado')
  assert.equal(estado.status, 200)
  assert.deepEqual(estado.cuerpo.servicios.map((s) => [s.servicio, s.estado]), [['ses-a', 'running'], ['ses-b', 'exited'], ['ses-central', 'running'], ['postgres', 'running']])
  assert.ok(!JSON.stringify(estado.cuerpo).includes('secreto'))

  for (const [path, method, status] of [
    ['/v1/estado', 'POST', 405], ['/v1/estado', 'DELETE', 405], ['/v1/estado?cmd=ls', 'GET', 404], ['/v1/ejecutar', 'POST', 404],
    ['/containers/json', 'GET', 404], ['/constructor', 'GET', 404], ['/', 'GET', 404],
  ]) assert.equal((await pedir(ruta, path, method)).status, status, `${method} ${path}`)
  assert.equal(consultas, 1, 'lo no autorizado no llega a Docker')
})

test('sin Docker el ejecutor informa que no pudo consultar', async (t) => {
  const ruta = socket('sindocker')
  await iniciarEjecutor(t, ruta, async () => { throw new Error('EACCES') })
  assert.equal((await pedir(ruta, '/v1/estado')).status, 503)
  await assert.rejects(consultarEjecutor(ruta), /No se pudo consultar Docker/)
})

const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e' } }
const autenticar = (req, res, next) => {
  req.auth = sesiones[req.headers.cookie]
  if (!req.auth) return res.status(401).json({ ok: false })
  next()
}
const db = {
  $queryRaw: async () => [],
  sesInstancia: { findMany: async () => [{ id: 'A', rol: 'ESTABLE', version: 'v1', versionAprobada: null }, { id: 'B', rol: 'PILOTO', version: 'v1', versionAprobada: 'v1' }] },
  sesEmpresa: {
    findMany: async () => [
      { id: '1', razonSocial: 'Uno', activa: true, instanciaId: 'A', postgresDatabase: 'uno' },
      { id: '2', razonSocial: 'Dos', activa: false, instanciaId: 'A', postgresDatabase: 'dos' },
    ],
  },
}

test('SES Central informa las versiones, restringe la consulta al Supervisor y se recupera cuando vuelve el ejecutor', async (t) => {
  const instancia = (id, version) => {
    const servidor = createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, instancia: id, version })) })
    t.after(() => servidor.close())
    return new Promise((resolve) => servidor.listen(0, () => resolve(`http://127.0.0.1:${servidor.address().port}`)))
  }
  const ruta = socket('central')
  const env = {
    SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_INSTANCIA_A_URL: await instancia('A', 'v2'), SES_INSTANCIA_B_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: ruta,
  }
  const app = createServer(crearAppCentral({ env, db, autenticar, directorioFrontend: 'no-existe' }))
  await new Promise((resolve) => app.listen(0, resolve))
  t.after(() => app.close())
  const url = `http://127.0.0.1:${app.address().port}/api/admin/infraestructura`
  const consultar = async () => (await fetch(url, { headers: { cookie: 'supervisor' } })).json()

  assert.equal((await fetch(url)).status, 401)
  assert.equal((await fetch(url, { headers: { cookie: 'operador' } })).status, 403)
  assert.equal((await fetch(url, { method: 'POST', headers: { cookie: 'supervisor' } })).status, 404)

  const sinEjecutor = await consultar()
  assert.deepEqual(sinEjecutor.ejecutor, { configurado: true, disponible: false, protocolo: null })
  assert.deepEqual(sinEjecutor.instancias.map((i) => [i.id, i.rol, i.versionRegistrada, i.versionEnEjecucion, i.responde, i.empresas, i.empresasActivas, i.contenedor]), [
    ['A', 'ESTABLE', 'v1', 'v2', true, 2, 1, null],
    ['B', 'PILOTO', 'v1', null, false, 0, 0, null],
  ])

  const servidor = await iniciarEjecutor(t, ruta)
  const conEjecutor = await consultar()
  assert.equal(conEjecutor.ejecutor.disponible, true)
  assert.equal(conEjecutor.instancias[0].contenedor.imagen, 'ses-compras:v2')
  assert.equal(conEjecutor.central.contenedor.estado, 'running')

  await new Promise((resolve) => { servidor.close(resolve); servidor.closeAllConnections() })
  assert.equal((await consultar()).ejecutor.disponible, false)
  await iniciarEjecutor(t, ruta)
  assert.equal((await consultar()).ejecutor.disponible, true)
})
