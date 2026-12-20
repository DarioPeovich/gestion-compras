// Respaldos desde SES Central (documento 10, sección 21.7, 6D.1): qué imagen y qué argumentos usa el ejecutor, cómo se superpone con las demás
// operaciones, y que Central sólo reenvía la acción fija. Docker se sustituye; el procedimiento real se prueba en respaldosCentral.test.mjs.
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { crearEjecutor, escuchar as escucharSocket, PROTOCOLO } from '../../despliegue/ejecutor/ejecutor.mjs'
import { crearControl } from '../../despliegue/ejecutor/operaciones.mjs'
import { crearRespaldos } from '../../despliegue/ejecutor/respaldos.mjs'
import { crearAppCentral } from '../src/central/appCentral.js'

const carpeta = mkdtempSync(join(tmpdir(), 'ses-ejecutor-resp-'))
after(() => rmSync(carpeta, { recursive: true, force: true }))
const archivoEnv = join(carpeta, '.env')
writeFileSync(archivoEnv, 'SES_CENTRAL_VERSION=central\nSES_A_VERSION=vA\nSES_B_VERSION=vB\n')

const ALFA = '11111111-1111-4111-8111-111111111111'
const BETA = '22222222-2222-4222-8222-222222222222'
const estado = { instancias: [], empresas: [{ id: ALFA, razonSocial: 'Alfa', activa: true, instanciaId: 'B', mantenimiento: 'LISTO' }, { id: BETA, razonSocial: 'Beta', activa: true, instanciaId: 'A', mantenimiento: 'LISTO' }] }

const montar = (responder = () => ({ archivo: 'x.dump' })) => {
  const llamadas = []
  const bloqueo = { enCurso: false }
  const directorioEstado = mkdtempSync(join(carpeta, 'estado-'))
  const cli = async (argumentos, variables, opciones) => {
    const i = argumentos.indexOf('node')
    const script = argumentos.slice(i + 1)
    llamadas.push({ imagen: variables.SES_A_VERSION, script, opciones })
    if (script[0].endsWith('distribucionVersiones.mjs')) return JSON.stringify(estado)
    return JSON.stringify(await responder(script))
  }
  const control = crearControl({ directorioEstado, nombreArchivo: 'respaldo.json', bloqueo, registrar: () => {} })
  const principal = crearControl({ directorioEstado, bloqueo, registrar: () => {} })
  return { llamadas, control, principal, directorioEstado, bloqueo, respaldos: crearRespaldos({ control, cli, archivoEnv }) }
}
const operar = async (m, pedido) => {
  m.respaldos.iniciar(pedido)
  await m.control.terminada
  return m.control.consultar()
}

test('una empresa se respalda con la imagen de Central, sin importar su instancia comercial, y sólo con su identificador', async () => {
  for (const [empresa, instancia] of [[ALFA, 'B'], [BETA, 'A']]) {
    const m = montar(() => ({ empresa: 'X', archivo: 'compras_x.dump' }))
    const op = await operar(m, { accion: 'respaldar', empresa })
    assert.equal(op.estado, 'COMPLETADA')
    const respaldo = m.llamadas.find((l) => l.script[0].endsWith('respaldarDesdeCentral.mjs'))
    assert.deepEqual([respaldo.imagen, respaldo.script.slice(1)], ['central', ['--empresa', empresa]])
    assert.equal(op.instancia, instancia)
    assert.equal(m.llamadas.some((l) => ['vA', 'vB'].includes(l.imagen)), false)
    assert.match(op.mensaje, /Respaldo de X completado/)
    assert.doesNotMatch(op.mensaje, /mantenimiento|habilitar/)
    assert.equal(op.tipo, 'respaldo')
  }
})

test('ses_global se respalda con la imagen de Central, sin consultar empresas', async () => {
  const m = montar()
  const op = await operar(m, { accion: 'respaldar', global: true })
  assert.deepEqual(m.llamadas.map((l) => [l.imagen, l.script]), [['central', ['scripts/respaldarDesdeCentral.mjs', '--global']]])
  assert.match(op.mensaje, /ses_global completado/)
  assert.doesNotMatch(op.mensaje, /habilitarla/)
})

test('sólo admite la acción fija con una empresa o ses_global', () => {
  const m = montar()
  for (const pedido of [null, {}, { accion: 'restaurar', empresa: ALFA }, { accion: 'respaldar' }, { accion: 'respaldar', empresa: ALFA, global: true },
    { accion: 'respaldar', empresa: 'no-es-uuid' }, { accion: 'respaldar', global: false }, { accion: 'respaldar', empresa: ALFA, base: 'otra' },
    { accion: 'respaldar', empresa: ALFA, comando: 'rm -rf /' }, [ALFA]]) {
    assert.throws(() => m.respaldos.iniciar(pedido), { status: 400, message: 'Pedido no válido.' })
  }
  assert.equal(m.llamadas.length, 0)
})

test('una empresa inexistente o un fallo del respaldo (p. ej. un PDF que falta) terminan FALLIDA y permiten reintentar', async () => {
  const m = montar(() => { throw Object.assign(new Error('docker'), { errores: 'El respaldo falló (documentos): falta documentos/2026/12/a.pdf' }) })
  const op = await operar(m, { accion: 'respaldar', empresa: BETA })
  assert.equal(op.estado, 'FALLIDA')
  assert.match(op.mensaje, /falta documentos/)
  assert.match(op.mensaje, /Se puede intentar de nuevo/)

  const inexistente = await operar(montar(), { accion: 'respaldar', empresa: '33333333-3333-4333-8333-333333333333' })
  assert.equal(inexistente.estado, 'FALLIDA')
  assert.match(inexistente.mensaje, /La empresa no existe/)
})

test('no se superpone con instalar o distribuir, y guarda su última operación aparte', async () => {
  let liberar
  const m = montar(() => new Promise((resolve) => { liberar = () => resolve({ archivo: 'x.dump' }) }))
  m.respaldos.iniciar({ accion: 'respaldar', global: true })
  assert.throws(() => m.principal.iniciar({ tipo: 'instalacion' }, async () => {}), { status: 409 })
  assert.throws(() => m.respaldos.iniciar({ accion: 'respaldar', global: true }), { status: 409 })
  while (!liberar) await new Promise((resolve) => setImmediate(resolve))
  liberar()
  await m.control.terminada
  assert.equal(m.bloqueo.enCurso, false)
  // La operación de instalación o distribución no se pisó: el asistente de actualización la sigue usando.
  assert.equal(m.principal.consultar(), null)
  assert.equal(existsSync(join(m.directorioEstado, 'operacion.json')), false)
  assert.equal(JSON.parse(readFileSync(join(m.directorioEstado, 'respaldo.json'), 'utf8')).estado, 'COMPLETADA')

  const otra = montar()
  otra.principal.iniciar({ tipo: 'instalacion' }, () => new Promise(() => {}))
  assert.throws(() => otra.respaldos.iniciar({ accion: 'respaldar', global: true }), { status: 409 })
})

test('si el ejecutor se reinicia a mitad de un respaldo, se informa sin repetirlo', async () => {
  let liberar
  const m = montar(() => new Promise((resolve) => { liberar = resolve }))
  m.respaldos.iniciar({ accion: 'respaldar', global: true })
  while (!liberar) await new Promise((resolve) => setImmediate(resolve))
  const tras = crearControl({ directorioEstado: m.directorioEstado, nombreArchivo: 'respaldo.json', registrar: () => {} }).consultar()
  assert.equal(tras.estado, 'REQUIERE_INTERVENCION')
  assert.match(tras.mensaje, /El respaldo se interrumpió.*archivo incompleto/)
  liberar({})
  await m.control.terminada
})

test('la lista se pide al script de sólo lectura con la imagen de Central', async () => {
  const m = montar(() => ({ respaldos: [], ilegibles: 0 }))
  assert.deepEqual(await m.respaldos.listar(), { respaldos: [], ilegibles: 0 })
  assert.deepEqual(m.llamadas.map((l) => [l.imagen, l.script]), [['central', ['scripts/listarRespaldos.mjs']]])
})

// El ejecutor real, por su socket, y Central reenviando.
const socket = (nombre) => (process.platform === 'win32' ? `\\\\.\\pipe\\ses-${nombre}-${process.pid}` : join(tmpdir(), `ses-${nombre}-${process.pid}.sock`))
const pedir = (socketPath, path, method = 'GET', cuerpo) => new Promise((resolve, reject) => {
  const peticion = request({ socketPath, path, method, headers: { 'content-type': 'application/json' } }, (respuesta) => {
    let texto = ''
    respuesta.on('data', (parte) => { texto += parte })
    respuesta.on('end', () => resolve({ status: respuesta.statusCode, cuerpo: JSON.parse(texto) }))
  })
  peticion.on('error', reject)
  peticion.end(cuerpo === undefined ? undefined : JSON.stringify(cuerpo))
})

test('el ejecutor expone sólo la lista, la última operación y el pedido de respaldo', async (t) => {
  const m = montar(() => ({ respaldos: [{ archivo: 'a.dump' }], ilegibles: 0, archivo: 'a.dump' }))
  const servidor = crearEjecutor({ respaldos: m.respaldos, registrar: () => {} })
  const ruta = socket('resp')
  await escucharSocket(servidor, ruta)
  t.after(() => servidor.close())

  assert.equal(PROTOCOLO, 4)
  const lista = await pedir(ruta, '/v1/respaldos')
  assert.deepEqual([lista.status, lista.cuerpo.protocolo, lista.cuerpo.respaldos[0].archivo], [200, 4, 'a.dump'])
  assert.equal((await pedir(ruta, '/v1/respaldos/operacion')).cuerpo.operacion, null)
  assert.equal((await pedir(ruta, '/v1/respaldos', 'POST', { accion: 'respaldar', global: true })).status, 405)
  assert.equal((await pedir(ruta, '/v1/respaldos/pedido')).status, 405)
  assert.equal((await pedir(ruta, '/v1/respaldos/pedido', 'POST', { accion: 'restaurar', empresa: ALFA })).status, 400)
  const iniciado = await pedir(ruta, '/v1/respaldos/pedido', 'POST', { accion: 'respaldar', global: true })
  assert.deepEqual([iniciado.status, iniciado.cuerpo.operacion.tipo, iniciado.cuerpo.operacion.estado], [202, 'respaldo', 'EN_CURSO'])
  await m.control.terminada
  assert.equal((await pedir(ruta, '/v1/respaldos/operacion')).cuerpo.operacion.estado, 'COMPLETADA')
  assert.equal((await pedir(ruta, '/v1/respaldos/borrar', 'POST', {})).status, 404)
})

test('Central reenvía sólo la acción fija con la empresa o global, y la lista y la operación', async (t) => {
  const recibidos = []
  const ejecutor = createServer(async (req, res) => {
    let texto = ''
    for await (const parte of req) texto += parte
    recibidos.push([req.method, req.url, texto ? JSON.parse(texto) : null])
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, protocolo: 4, respaldos: [], operacion: null }))
  })
  const destino = socket('central-resp')
  await escucharSocket(ejecutor, destino)
  const central = createServer(crearAppCentral({
    env: { SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: destino },
    autenticar: (req, res, next) => { req.auth = { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }; next() },
    db: { $queryRaw: async () => [] },
    directorioFrontend: 'no-existe',
  }))
  await new Promise((resolve) => central.listen(0, resolve))
  t.after(() => { central.close(); ejecutor.close() })
  const base = `http://127.0.0.1:${central.address().port}`
  const enviar = (ruta, metodo = 'GET', cuerpo) => fetch(base + ruta, { method: metodo, headers: { 'content-type': 'application/json', origin: 'http://localhost:4177' }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) })

  assert.equal((await enviar('/api/admin/respaldos')).status, 200)
  assert.equal((await enviar('/api/admin/respaldos/operacion')).status, 200)
  await enviar('/api/admin/respaldos', 'POST', { empresa: ALFA, accion: 'restaurar', archivo: '../../etc/passwd', comando: 'x' })
  await enviar('/api/admin/respaldos', 'POST', { global: true, base: 'otra' })
  assert.deepEqual(recibidos, [
    ['GET', '/v1/respaldos', null],
    ['GET', '/v1/respaldos/operacion', null],
    ['POST', '/v1/respaldos/pedido', { accion: 'respaldar', empresa: ALFA }],
    ['POST', '/v1/respaldos/pedido', { accion: 'respaldar', global: true }],
  ])
})
