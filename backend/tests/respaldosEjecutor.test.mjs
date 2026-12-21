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

  assert.equal(PROTOCOLO, 6)
  const lista = await pedir(ruta, '/v1/respaldos')
  assert.deepEqual([lista.status, lista.cuerpo.protocolo, lista.cuerpo.respaldos[0].archivo], [200, 6, 'a.dump'])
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

// ───────────────────────── restauración de una empresa (6D.2, documento 10, sección 21.8) ─────────────────────────
const CATALOGO = [{ nombre: '20260101000000_a', checksum: 'a'.repeat(64) }, { nombre: '20260102000000_b', checksum: 'b'.repeat(64) }]
const CLAVE_ADMIN = 's3creta-Clave-9'
const CREDENCIAL = `postgresql://postgres:${CLAVE_ADMIN}@postgres:5432/postgres`
const ARCHIVO = 'compras_alfa_20261220T153450Z.dump'
const INFORME = { estado: 'RESTAURADA', empresa: 'Alfa', base: 'compras_alfa', instancia: 'B', archivo: ARCHIVO, basePrevia: 'compras_alfa_previa_20261220160000' }
let contador = 0

const montarRestauracion = ({ credencial = CREDENCIAL, exec, restaurarScript } = {}) => {
  const llamadas = []
  const bloqueo = { enCurso: false }
  const directorioEstado = mkdtempSync(join(carpeta, 'estado-rest-'))
  const archivoAdmin = join(carpeta, `admin-${contador += 1}.url`)
  if (credencial !== null) writeFileSync(archivoAdmin, `${credencial}\n`)
  const cli = async (argumentos, variables, opciones) => {
    llamadas.push({ argumentos, variables: { ...variables }, opciones })
    if (argumentos.includes('exec')) return exec ? exec(argumentos) : JSON.stringify(CATALOGO)
    if (argumentos.includes('scripts/distribucionVersiones.mjs')) return JSON.stringify(estado)
    if (argumentos.includes('scripts/restaurarDesdeCentral.mjs')) return restaurarScript ? restaurarScript(argumentos) : JSON.stringify(INFORME)
    throw new Error(`llamada inesperada: ${argumentos.join(' ')}`)
  }
  const control = crearControl({ directorioEstado, nombreArchivo: 'respaldo.json', bloqueo, registrar: () => {} })
  const principal = crearControl({ directorioEstado, bloqueo, registrar: () => {} })
  return { llamadas, control, principal, directorioEstado, bloqueo, respaldos: crearRespaldos({ control, cli, archivoEnv, archivoAdmin }) }
}
const llamadaRestauracion = (m) => m.llamadas.find((l) => l.argumentos.includes('scripts/restaurarDesdeCentral.mjs'))
const fallo = (informe) => () => { throw Object.assign(new Error('docker compose falló'), { salida: JSON.stringify({ ok: false, ...informe }), errores: '' }) }

test('restaurar: lee las migraciones de la instancia asignada y corre el script con la imagen de Central y la credencial sólo en su entorno', async () => {
  const m = montarRestauracion()
  const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.equal(op.estado, 'COMPLETADA')
  assert.deepEqual([op.tipo, op.accion, op.instancia, op.archivo, op.empresa.razonSocial], ['restauracion', 'restaurar', 'B', ARCHIVO, 'Alfa'])
  // El catálogo sale del contenedor en ejecución de la instancia de la empresa (Alfa está en B), con una acción fija.
  const exec = m.llamadas.find((l) => l.argumentos.includes('exec'))
  assert.deepEqual(exec.argumentos.slice(exec.argumentos.indexOf('exec')), ['exec', '-T', 'ses-b', 'node', '-e', exec.argumentos.at(-1)])
  assert.match(exec.argumentos.at(-1), /migration\.sql/)
  assert.equal(exec.variables.SES_PG_ADMIN_URL, undefined, 'la credencial no llega al contenedor de la instancia')
  const restauracion = llamadaRestauracion(m)
  assert.equal(restauracion.variables.SES_A_VERSION, 'central')
  assert.equal(restauracion.variables.SES_PG_ADMIN_URL, CREDENCIAL)
  const i = restauracion.argumentos.indexOf('node')
  // «-e NOMBRE» sin valor: Docker Compose la toma del entorno del proceso, no de un argumento.
  assert.deepEqual(restauracion.argumentos.slice(i - 3, i + 2), ['-e', 'SES_PG_ADMIN_URL', 'mantenimiento', 'node', 'scripts/restaurarDesdeCentral.mjs'])
  assert.deepEqual(restauracion.argumentos.slice(i + 2), ['--empresa', ALFA, '--respaldo', ARCHIVO, '--catalogo', JSON.stringify(CATALOGO)])
  assert.ok(restauracion.opciones.timeout > 4 * 60 * 60_000, 'sin cortar la transacción de la restauración')
  // Ni la credencial ni su clave figuran en ningún argumento, mensaje o registro de la operación.
  assert.equal(JSON.stringify(m.llamadas.map((l) => l.argumentos)).includes(CLAVE_ADMIN), false)
  assert.equal(JSON.stringify(m.control.consultar()).includes(CLAVE_ADMIN), false)
  assert.match(op.mensaje, /Restauración de Alfa completada.*compras_alfa_previa_20261220160000.*sigue en mantenimiento/)
  assert.equal(m.llamadas.some((l) => ['vA', 'vB'].includes(l.variables.SES_A_VERSION)), false)
})

test('restaurar: la instancia asignada es la de la empresa (A para Beta)', async () => {
  const m = montarRestauracion()
  await operar(m, { accion: 'restaurar', empresa: BETA, archivo: ARCHIVO })
  assert.ok(m.llamadas.find((l) => l.argumentos.includes('exec')).argumentos.includes('ses-a'))
})

test('restaurar: sólo admite la acción fija con una empresa y el nombre de un respaldo', () => {
  const m = montarRestauracion()
  for (const pedido of [
    { accion: 'restaurar' }, { accion: 'restaurar', empresa: ALFA }, { accion: 'restaurar', archivo: ARCHIVO },
    { accion: 'restaurar', global: true, archivo: ARCHIVO }, { accion: 'restaurar', empresa: ALFA, global: true, archivo: ARCHIVO },
    { accion: 'restaurar', empresa: 'no-es-uuid', archivo: ARCHIVO }, { accion: 'restaurar', empresa: ALFA, archivo: '../x.dump' },
    { accion: 'restaurar', empresa: ALFA, archivo: 'a/b.dump' }, { accion: 'restaurar', empresa: ALFA, archivo: 'x.sql' },
    { accion: 'restaurar', empresa: ALFA, archivo: 'C:\\x.dump' }, { accion: 'restaurar', empresa: ALFA, archivo: 7 },
    { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO, base: 'otra' }, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO, comando: 'rm -rf /' },
    { accion: 'respaldar', empresa: ALFA, archivo: ARCHIVO },
  ]) {
    assert.throws(() => m.respaldos.iniciar(pedido), { status: 400, message: 'Pedido no válido.' }, JSON.stringify(pedido))
  }
  assert.equal(m.llamadas.length, 0)
})

test('restaurar: sin credencial administrativa o con una mal formada no se hace nada', async () => {
  for (const credencial of [null, 'no-es-una-url', 'postgresql://con espacios']) {
    const m = montarRestauracion({ credencial })
    const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
    assert.equal(op.estado, 'FALLIDA')
    assert.match(op.mensaje, /credencial administrativa de PostgreSQL/)
    assert.match(op.mensaje, /No se modificó nada/)
    assert.equal(m.llamadas.length, 0, 'no se consultó ni se ejecutó nada')
  }
})

test('restaurar: sin la instancia en ejecución o con un catálogo inválido no se corre la restauración', async () => {
  for (const exec of [() => { throw Object.assign(new Error('docker'), { errores: `service "ses-b" is not running ${CREDENCIAL}` }) }, () => 'no es json', () => '[]',
    () => JSON.stringify([{ nombre: 'x; rm', checksum: 'a'.repeat(64) }]), () => JSON.stringify([{ nombre: 'ok', checksum: 'corto' }])]) {
    const m = montarRestauracion({ exec })
    const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
    assert.equal(op.estado, 'FALLIDA')
    assert.match(op.mensaje, /instancia B/)
    assert.equal(llamadaRestauracion(m), undefined)
    assert.equal(op.mensaje.includes(CLAVE_ADMIN), false)
  }
})

test('restaurar: un fallo antes de retirar la confirmación es FALLIDA y la empresa sigue confirmada', async () => {
  const m = montarRestauracion({ restaurarScript: fallo({ error: 'El respaldo está alterado o incompleto.', confirmacionRetirada: false, intercambiada: false }) })
  const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.equal(op.estado, 'FALLIDA')
  assert.match(op.mensaje, /alterado o incompleto/)
  assert.match(op.mensaje, /No se modificó nada: la empresa sigue en mantenimiento confirmado/)
})

test('restaurar: un fallo con la confirmación ya retirada requiere intervención y la empresa queda bloqueada', async () => {
  const m = montarRestauracion({ restaurarScript: fallo({ error: `La base del respaldo no es compatible con la instancia asignada. No se sustituyó la base. ${CREDENCIAL}`, confirmacionRetirada: true, intercambiada: false }) })
  const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.equal(op.estado, 'REQUIERE_INTERVENCION')
  assert.match(op.mensaje, /no es compatible con la instancia asignada/)
  assert.match(op.mensaje, /La base original no se modificó. La empresa quedó bloqueada: confirmá de nuevo el mantenimiento/)
  assert.equal(op.mensaje.includes(CLAVE_ADMIN), false)
  assert.equal(op.mensaje.includes(CREDENCIAL), false)
  assert.match(op.mensaje, /\*\*\*/)
})

test('restaurar: si la base ya se había intercambiado, el mensaje lo dice y exige confirmar de nuevo', async () => {
  const m = montarRestauracion({ restaurarScript: fallo({ error: 'La empresa cambió durante la restauración.', confirmacionRetirada: true, intercambiada: true }) })
  const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.equal(op.estado, 'REQUIERE_INTERVENCION')
  assert.match(op.mensaje, /ya reemplazó a la anterior/)
})

test('restaurar: un resultado desconocido (sin informe válido del script) requiere intervención, nunca FALLIDA, y no revela la credencial', async () => {
  const sinInforme = [
    ['salida vacía y error de docker', () => { throw Object.assign(new Error('docker compose falló'), { salida: '', errores: `Error: no se pudo conectar a ${CREDENCIAL}` }) }],
    ['plazo vencido', () => { throw Object.assign(new Error('timeout'), { salida: '', errores: 'Command timed out' }) }],
    ['salida ilegible con error', () => { throw Object.assign(new Error('docker compose falló'), { salida: 'no es json', errores: '' }) }],
    ['un JSON que no es un informe de fallo', () => { throw Object.assign(new Error('docker compose falló'), { salida: JSON.stringify({ ok: true }), errores: '' }) }],
    ['un informe de fallo sin mensaje', () => { throw Object.assign(new Error('docker compose falló'), { salida: JSON.stringify({ ok: false }), errores: '' }) }],
    ['código 0 con salida ilegible', () => 'no es json'],
    ['código 0 con un JSON que no es el informe de la restauración', () => JSON.stringify({ ok: true })],
    ['código 0 con un informe sin la base previa', () => JSON.stringify({ estado: 'RESTAURADA' })],
  ]
  for (const [caso, restaurarScript] of sinInforme) {
    const m = montarRestauracion({ restaurarScript })
    const op = await operar(m, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
    assert.equal(op.estado, 'REQUIERE_INTERVENCION', caso)
    assert.match(op.mensaje, /No se sabe si la restauración se hizo, quedó a medias o no llegó a empezar/, caso)
    assert.match(op.mensaje, /verificá en PostgreSQL las bases de la empresa.*contenedor de mantenimiento/, caso)
    assert.match(op.mensaje, /no la habilites hasta verificarlo/, caso)
    assert.equal(op.mensaje.includes('No se modificó nada'), false, `${caso}: no afirma que no se modificó nada`)
    assert.deepEqual(op.informe, { confirmacionRetirada: null, intercambiada: null, resultadoDesconocido: true }, caso)
    assert.equal(op.mensaje.includes(CLAVE_ADMIN), false, caso)
    assert.equal(op.mensaje.includes(CREDENCIAL), false, caso)
    assert.equal(JSON.stringify(m.control.consultar()).includes(CLAVE_ADMIN), false, caso)
  }
})

test('restaurar: un fallo informado por el script sigue distinguiéndose del resultado desconocido', async () => {
  // Con informe válido, el estado depende de lo que el propio script declara: ni siquiera un código de error genérico lo convierte en «desconocido».
  const confirmado = montarRestauracion({ restaurarScript: fallo({ error: 'El respaldo está alterado o incompleto.' }) })
  const op = await operar(confirmado, { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.equal(op.estado, 'FALLIDA')
  assert.equal(op.mensaje.includes('No se sabe si la restauración'), false)
})

test('restaurar: comparte la operación única y no pisa la última operación del asistente de actualización', async () => {
  let liberar
  const m = montarRestauracion({ restaurarScript: () => new Promise((resolve) => { liberar = () => resolve(JSON.stringify(INFORME)) }) })
  m.respaldos.iniciar({ accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.throws(() => m.principal.iniciar({ tipo: 'instalacion' }, async () => {}), { status: 409 })
  assert.throws(() => m.respaldos.iniciar({ accion: 'respaldar', global: true }), { status: 409 })
  assert.throws(() => m.respaldos.iniciar({ accion: 'restaurar', empresa: BETA, archivo: ARCHIVO }), { status: 409 })
  while (!liberar) await new Promise((resolve) => setImmediate(resolve))
  assert.equal(JSON.parse(readFileSync(join(m.directorioEstado, 'respaldo.json'), 'utf8')).estado, 'EN_CURSO')
  liberar()
  await m.control.terminada
  assert.equal(m.bloqueo.enCurso, false)
  assert.equal(m.principal.consultar(), null)
  assert.equal(existsSync(join(m.directorioEstado, 'operacion.json')), false, 'el estado del asistente no se toca')
  const guardada = JSON.parse(readFileSync(join(m.directorioEstado, 'respaldo.json'), 'utf8'))
  assert.deepEqual([guardada.tipo, guardada.estado], ['restauracion', 'COMPLETADA'])
})

test('restaurar: si el ejecutor se reinicia a mitad de una restauración, se informa sin repetirla ni habilitar nada', async () => {
  let liberar
  const m = montarRestauracion({ restaurarScript: () => new Promise((resolve) => { liberar = resolve }) })
  m.respaldos.iniciar({ accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  while (!liberar) await new Promise((resolve) => setImmediate(resolve))
  const tras = crearControl({ directorioEstado: m.directorioEstado, nombreArchivo: 'respaldo.json', registrar: () => {} }).consultar()
  assert.equal(tras.estado, 'REQUIERE_INTERVENCION')
  assert.match(tras.mensaje, /La restauración se interrumpió en «Restaurando Alfa».*«_nueva_».*«_previa_».*no se habilita sola/s)
  liberar(JSON.stringify(INFORME))
  await m.control.terminada
})

test('el ejecutor acepta la restauración por su socket sólo con empresa y nombre de respaldo', async (t) => {
  const m = montarRestauracion()
  const servidor = crearEjecutor({ respaldos: m.respaldos, registrar: () => {} })
  const ruta = socket('rest')
  await escucharSocket(servidor, ruta)
  t.after(() => servidor.close())
  for (const cuerpo of [{ accion: 'restaurar', empresa: ALFA }, { accion: 'restaurar', global: true, archivo: ARCHIVO }, { accion: 'restaurar', empresa: ALFA, archivo: '../x.dump' }]) {
    assert.equal((await pedir(ruta, '/v1/respaldos/pedido', 'POST', cuerpo)).status, 400, JSON.stringify(cuerpo))
  }
  const iniciado = await pedir(ruta, '/v1/respaldos/pedido', 'POST', { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO })
  assert.deepEqual([iniciado.status, iniciado.cuerpo.operacion.tipo, iniciado.cuerpo.operacion.estado, iniciado.cuerpo.protocolo], [202, 'restauracion', 'EN_CURSO', 6])
  await m.control.terminada
  assert.equal((await pedir(ruta, '/v1/respaldos/operacion')).cuerpo.operacion.estado, 'COMPLETADA')
})

test('Central reenvía la restauración con sólo la acción fija, la empresa y el nombre del respaldo', async (t) => {
  const recibidos = []
  const ejecutor = createServer(async (req, res) => {
    let texto = ''
    for await (const parte of req) texto += parte
    recibidos.push([req.method, req.url, texto ? JSON.parse(texto) : null])
    res.writeHead(202, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, protocolo: 4, operacion: null }))
  })
  const destino = socket('central-rest')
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
  const enviar = (ruta, cuerpo) => fetch(base + ruta, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4177' }, body: JSON.stringify(cuerpo) })

  await enviar('/api/admin/respaldos/restauracion', { empresa: ALFA, archivo: ARCHIVO, global: true, accion: 'respaldar', comando: 'x', ruta: '/etc' })
  await enviar('/api/admin/respaldos', { empresa: ALFA, accion: 'restaurar', archivo: ARCHIVO })
  assert.deepEqual(recibidos, [
    ['POST', '/v1/respaldos/pedido', { accion: 'restaurar', empresa: ALFA, archivo: ARCHIVO }],
    ['POST', '/v1/respaldos/pedido', { accion: 'respaldar', empresa: ALFA }],
  ])
})
