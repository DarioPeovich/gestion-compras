// Admisión de SES Central durante su actualización (documento 10, sección 21.9, 6D.3): el cierre ordenado, las peticiones en curso, lo que sigue disponible y
// la recuperación automática si el ejecutor se interrumpe. Sin Docker ni base de datos.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearAdmision as crearAdmisionEjecutor } from '../../despliegue/ejecutor/admision.mjs'
import { crearEjecutor, escuchar as escucharSocket } from '../../despliegue/ejecutor/ejecutor.mjs'
import { crearAdmision, esPeticionPermitida } from '../src/central/admision.js'
import { crearAppCentral } from '../src/central/appCentral.js'

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const escuchar = (servidor) => new Promise((resolve) => servidor.listen(0, () => resolve(`http://127.0.0.1:${servidor.address().port}`)))
const SUPERVISOR = { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }

// El ejecutor y Central hablan por pedir(): se conecta directo, sin socket.
const conEjecutor = (admisionEjecutor) => async (_socket, { cuerpo }) => ({ status: 200, datos: { ok: true, ...admisionEjecutor.consultar(cuerpo) } })

const armar = async (t, { admisionEjecutor = crearAdmisionEjecutor({ esperar: () => esperar(2) }), version = 'v-prueba', ahora } = {}) => {
  const admision = crearAdmision({ socketEjecutor: '/x', pedir: conEjecutor(admisionEjecutor), version, ahora, registrar: () => {} })
  const compras = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{"de":"compras"}')
  })
  const lentas = []
  const app = crearAppCentral({
    env: { SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9' },
    autenticar: (req, res, next) => { req.auth = SUPERVISOR; next() },
    autenticarToken: async () => ({ rol: 'ADMIN_EMPRESA', instanciaId: 'A' }),
    db: { $queryRaw: async () => [] }, directorioFrontend: 'no-existe', admision,
    versiones: {
      consultarCentral: (req, res) => res.json({ ok: true, operacion: null }), actualizarCentral: (req, res) => res.status(202).json({ ok: true }),
      consultarInstalacion: (req, res) => res.json({ ok: true }), versionesCentral: (req, res) => res.json({ ok: true }),
      // Una petición operativa lenta: queda abierta hasta que la prueba la termina.
      versiones: (req, res) => { lentas.push(res) }, instalar: (req, res) => res.json({ ok: true }),
      operarDistribucion: (req, res) => res.json({ ok: true }), listarRespaldos: (req, res) => res.json({ ok: true }), consultarRespaldo: (req, res) => res.json({ ok: true }),
      respaldar: (req, res) => res.json({ ok: true }), restaurar: (req, res) => res.json({ ok: true }),
    },
  })
  const servidor = createServer(app)
  t.after(() => { servidor.close(); servidor.closeAllConnections(); compras.close(); admision.detener() })
  const base = await escuchar(servidor)
  return { admision, admisionEjecutor, base, lentas }
}

const llamar = (base, ruta, { metodo = 'GET', accept = 'application/json' } = {}) => fetch(base + ruta, { method: metodo, headers: { accept, origin: 'http://localhost:4177' } })

test('qué sigue disponible con la admisión cerrada: pantalla, estado, sesión y consulta de la actualización; nada operativo', () => {
  const permitida = (metodo, path) => esPeticionPermitida({ method: metodo, path })
  for (const [metodo, ruta] of [['GET', '/'], ['GET', '/assets/central-abc.js'], ['GET', '/favicon.ico'], ['GET', '/api/status'], ['GET', '/api/auth/me'], ['GET', '/api/admin/central/operacion']]) {
    assert.equal(permitida(metodo, ruta), true, `${metodo} ${ruta}`)
  }
  for (const [metodo, ruta] of [
    ['POST', '/api/admin/central/actualizacion'], ['POST', '/api/admin/central/operacion'], ['POST', '/api/auth/login'], ['POST', '/api/auth/me'], ['GET', '/api/admin/infraestructura'],
    ['GET', '/api/admin/empresas'], ['POST', '/api/admin/instalacion'], ['GET', '/compras/'], ['POST', '/compras/api/comprobantes'], ['GET', '/COMPRAS/api/x'], ['GET', '/api/admin/centralx'],
  ]) {
    assert.equal(permitida(metodo, ruta), false, `${metodo} ${ruta}`)
  }
})

test('con la admisión abierta todo pasa; el ejecutor la cierra y las peticiones operativas nuevas reciben 503 con aviso', async (t) => {
  const { admision, admisionEjecutor, base } = await armar(t)
  assert.equal((await llamar(base, '/api/admin/respaldos')).status, 200)
  admisionEjecutor.cerrar('op-1')
  await admision.consultar()
  assert.equal(admision.cerrada(), true)
  const rechazada = await llamar(base, '/api/admin/respaldos')
  assert.equal(rechazada.status, 503)
  assert.equal(rechazada.headers.get('retry-after'), '30')
  assert.deepEqual(await rechazada.json(), { ok: false, error: 'SES Central se está actualizando. Volvé a intentar en unos minutos.', code: 'CENTRAL_ACTUALIZANDO' })
  assert.equal((await llamar(base, '/api/admin/central/actualizacion', { metodo: 'POST' })).status, 503, 'nadie puede iniciar otra actualización durante ésta')
  assert.equal((await llamar(base, '/compras/api/comprobantes')).status, 503)
  const pantalla = await llamar(base, '/compras/captura', { accept: 'text/html' })
  assert.equal(pantalla.status, 503)
  assert.match(await pantalla.text(), /SES se está actualizando/)
  // Sigue disponible lo necesario para ver el estado y el progreso.
  assert.equal((await llamar(base, '/api/status')).status, 200)
  assert.equal((await llamar(base, '/api/admin/central/operacion')).status, 200)
  // Sin abrir otra vez el control, el ejecutor decide: al abrir, Central lo sabe en su próxima consulta.
  admisionEjecutor.abrir()
  await admision.consultar()
  assert.equal((await llamar(base, '/api/admin/respaldos')).status, 200)
})

test('/api/status informa la versión que ejecuta Central', async (t) => {
  const { base } = await armar(t)
  const estado = await (await llamar(base, '/api/status')).json()
  assert.equal(estado.ok, true)
  assert.equal(typeof estado.version, 'string')
  assert.ok(estado.version.length > 0)
})

test('las peticiones ya admitidas terminan, se cuentan hasta entonces y el ejecutor espera el drenaje', async (t) => {
  const { admision, admisionEjecutor, base, lentas } = await armar(t)
  const pendiente = llamar(base, '/api/admin/versiones')
  while (lentas.length === 0) await esperar(5)
  assert.equal(admision.enCurso(), 1)
  admisionEjecutor.cerrar('op-2')
  await admision.consultar()
  await admision.consultar()
  assert.equal(admision.cerrada(), true)
  assert.equal(admision.enCurso(), 1, 'la petición admitida sigue contada')
  let drenado = false
  const espera = admisionEjecutor.esperarDrenaje({ plazoMs: 2000 }).then((valor) => { drenado = valor })
  await esperar(40)
  await admision.consultar()
  assert.equal(drenado, false, 'con una petición en curso no hay drenaje')
  // La petición ya admitida termina normalmente, pese al cierre.
  lentas[0].json({ ok: true, fin: true })
  assert.deepEqual(await (await pendiente).json(), { ok: true, fin: true })
  await esperar(10)
  assert.equal(admision.enCurso(), 0)
  await admision.consultar()
  await espera
  assert.equal(drenado, true)
})

test('una petición abortada por el cliente deja de contarse', async (t) => {
  const { admision, base, lentas } = await armar(t)
  const control = new AbortController()
  const abortada = fetch(`${base}/api/admin/versiones`, { signal: control.signal }).catch(() => 'abortada')
  while (lentas.length === 0) await esperar(5)
  assert.equal(admision.enCurso(), 1)
  control.abort()
  assert.equal(await abortada, 'abortada')
  for (let i = 0; i < 50 && admision.enCurso() > 0; i += 1) await esperar(5)
  assert.equal(admision.enCurso(), 0)
})

test('si el drenaje no se confirma, el ejecutor lo informa (la operación se aborta) y puede restablecer la admisión', async (t) => {
  const { admision, admisionEjecutor, base, lentas } = await armar(t)
  const pendiente = llamar(base, '/api/admin/versiones').catch(() => null)
  while (lentas.length === 0) await esperar(5)
  admisionEjecutor.cerrar('op-3')
  await admision.consultar()
  await admision.consultar()
  assert.equal(await admisionEjecutor.esperarDrenaje({ plazoMs: 60 }), false)
  admisionEjecutor.abrir()
  await admision.consultar()
  assert.equal(admision.cerrada(), false)
  lentas[0].json({ ok: true })
  await pendiente
})

test('si el ejecutor se interrumpe durante la preparación, la admisión se restablece sola al vencer la vigencia', async (t) => {
  let reloj = 1_000_000
  const admisionEjecutor = crearAdmisionEjecutor({ ahora: () => reloj, vigenciaMs: 5_000 })
  const admision = crearAdmision({ socketEjecutor: '/x', pedir: conEjecutor(admisionEjecutor), ahora: () => reloj, registrar: () => {} })
  admisionEjecutor.cerrar('op-4')
  await admision.consultar()
  assert.equal(admision.cerrada(), true)
  // El ejecutor deja de responder (se interrumpió): las consultas fallan y nadie renueva la vigencia.
  const sinEjecutor = crearAdmision({ socketEjecutor: '/x', pedir: async () => { throw new Error('ECONNREFUSED') }, ahora: () => reloj, registrar: () => {} })
  assert.equal(sinEjecutor.cerrada(), false)
  const caida = crearAdmision({ socketEjecutor: '/x', pedir: async () => { throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) }, ahora: () => reloj, registrar: () => {} })
  reloj += 4_000
  assert.equal(admision.cerrada(), true, 'dentro de la vigencia')
  reloj += 2_000
  assert.equal(admision.cerrada(), false, 'vencida: vuelve a admitir sin ningún paso manual')
  await caida.consultar()
  assert.equal(caida.cerrada(), false)
})

test('sin socket del ejecutor no consulta nada ni arranca temporizadores', async () => {
  let llamadas = 0
  const admision = crearAdmision({ socketEjecutor: null, pedir: async () => { llamadas += 1 }, registrar: () => {} })
  admision.iniciar()
  await admision.consultar()
  assert.equal(llamadas, 0)
  assert.equal(admision.cerrada(), false)
  admision.detener()
})

test('Central informa al ejecutor sólo lo que aplicó, sus peticiones en curso y su versión; una respuesta no válida no la cierra', async () => {
  const enviados = []
  const admision = crearAdmision({ socketEjecutor: '/x', version: 'v-9', pedir: async (_s, p) => { enviados.push(p); return { status: 404, datos: { ok: false } } }, registrar: () => {} })
  await admision.consultar()
  assert.deepEqual(enviados[0].cuerpo, { id: null, cerrada: false, enCurso: 0, version: 'v-9' })
  assert.deepEqual([enviados[0].method, enviados[0].path], ['POST', '/v1/central/admision'])
  assert.equal(admision.cerrada(), false, 'un ejecutor viejo o una respuesta de error nunca la cierran')
})

test('el ejecutor valida la consulta de admisión y sólo informa: no se puede cerrar desde ella', async (t) => {
  const admisionEjecutor = crearAdmisionEjecutor()
  const servidor = crearEjecutor({ admision: admisionEjecutor, registrar: () => {} })
  // En Windows, una tubería con nombre (como las demás pruebas del ejecutor).
  const socketPath = process.platform === 'win32' ? `\\\\.\\pipe\\ses-admision-${process.pid}` : join(tmpdir(), `ses-admision-${process.pid}.sock`)
  await escucharSocket(servidor, socketPath)
  t.after(() => servidor.close())
  const pedir = (ruta, metodo, cuerpo) => new Promise((resolve, reject) => {
    const texto = cuerpo === undefined ? null : JSON.stringify(cuerpo)
    const peticion = request({ socketPath, method: metodo, path: ruta, headers: texto ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(texto) } : {} }, (respuesta) => {
      let recibido = ''
      respuesta.on('data', (parte) => { recibido += parte })
      respuesta.on('end', () => resolve({ status: respuesta.statusCode, cuerpo: JSON.parse(recibido) }))
    })
    peticion.on('error', reject)
    peticion.end(texto ?? undefined)
  })
  const valido = { id: null, cerrada: false, enCurso: 0, version: 'v1' }
  const aceptada = await pedir('/v1/central/admision', 'POST', valido)
  assert.deepEqual([aceptada.status, aceptada.cuerpo.cerrada, aceptada.cuerpo.protocolo], [200, false, 6])
  // Nada de lo que informe Central cierra la admisión.
  const intento = await pedir('/v1/central/admision', 'POST', { ...valido, cerrada: true, id: 'quiero-cerrar' })
  assert.equal(intento.cuerpo.cerrada, false)
  for (const malo of [{}, { ...valido, extra: 1 }, { ...valido, enCurso: -1 }, { ...valido, enCurso: 1.5 }, { ...valido, cerrada: 'si' }, { ...valido, id: 'x'.repeat(65) }, { ...valido, id: 5 }, { ...valido, version: '../x' }, { ...valido, version: 7 }, { id: null, cerrada: false, enCurso: 0 }]) {
    assert.equal((await pedir('/v1/central/admision', 'POST', malo)).status, 400, JSON.stringify(malo))
  }
  assert.equal((await pedir('/v1/central/admision', 'GET')).status, 405)
  assert.equal((await pedir('/v1/central/cerrar', 'POST', {})).status, 404)
  assert.equal((await pedir('/v1/central/actualizar', 'POST', { version: 'v2' })).status, 400)
  assert.equal((await pedir('/v1/central/actualizar', 'POST', { version: 'v2', digest: `sha256:${'a'.repeat(64)}`, comando: 'x' })).status, 400)
  // Sólo el ejecutor, en su propia operación, la cierra.
  admisionEjecutor.cerrar('op-5')
  assert.deepEqual((await pedir('/v1/central/admision', 'POST', valido)).cuerpo, { protocolo: 6, ok: true, cerrada: true, id: 'op-5', vigenciaMs: 15000 })
})
