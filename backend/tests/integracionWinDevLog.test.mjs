import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { directorioLogs } from '../src/config/integracionLogConfig.js'
import { crearRegistroIntegracionWinDev, sanear } from '../src/services/integracionWinDevLog.js'
import { consultarOperacionWinDevParaReconciliacion, ejecutarOperacionWinDev } from '../src/services/windevClient.js'

const EMPRESA = { empresaId: 'aaaaaaaa-1111-4111-8111-111111111111', razonSocial: 'Empresa A', postgresDatabase: 'bd_a' }
const OPERACION = '11111111-1111-4111-8111-111111111111'
const silencio = () => { const avisos = []; return { avisos, warn: (t) => avisos.push(['warn', t]), error: (t) => avisos.push(['error', t]) } }
const temporal = () => mkdtemp(join(tmpdir(), 'ses-log-'))
const leerLineas = async (archivo) => (await readFile(archivo, 'utf8')).trim().split('\n').map((linea) => JSON.parse(linea))
const entrada = (extra = {}) => ({ empresa: EMPRESA, evento: 'INTEGRACION_PENDIENTE', operacionId: OPERACION, comprobante: { id: 15 }, ...extra })

test('ubicación: configurable, por omisión en el home, y nunca en el repositorio, el almacenamiento de documentos o un directorio público', () => {
  const repositorio = resolve(fileURLToPath(new URL('../..', import.meta.url)))
  assert.equal(directorioLogs({}), resolve(homedir(), '.ses-compras', 'logs'))
  assert.equal(directorioLogs({ SES_LOG_DIR: resolve(tmpdir(), 'ses-logs') }), resolve(tmpdir(), 'ses-logs'))
  for (const env of [
    { SES_LOG_DIR: 'relativa/logs' },
    { SES_LOG_DIR: join(repositorio, 'backend', 'logs') },
    { SES_LOG_DIR: join(repositorio, 'frontend', 'public') },
    { SES_LOG_DIR: resolve(tmpdir(), 'inetpub', 'wwwroot', 'logs') },
    { SES_LOG_DIR: resolve(tmpdir(), 'docs', 'logs'), SES_DOCUMENT_STORAGE_ROOT: resolve(tmpdir(), 'docs') },
  ]) assert.throws(() => directorioLogs(env), { code: 'CONFIGURACION_LOG_INVALIDA' }, env.SES_LOG_DIR)
})

test('rotación mensual, agregado sin sobrescribir y conservación tras reiniciar Node', async () => {
  const raiz = await temporal()
  try {
    let fecha = new Date(2026, 10, 30, 23, 59)
    const registro = crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, ahora: () => fecha, consola: silencio() })
    registro.registrar(entrada())
    fecha = new Date(2026, 11, 1, 0, 1)
    registro.registrar(entrada())
    const carpeta = join(raiz, 'integracion-windev', EMPRESA.empresaId)
    assert.deepEqual((await readdir(carpeta)).sort(), ['2026-11.jsonl', '2026-12.jsonl'])

    // «Reinicio»: otro proceso Node escribe en el mismo archivo y lo anterior sigue ahí.
    const modulo = pathToFileURL(fileURLToPath(new URL('../src/services/integracionWinDevLog.js', import.meta.url))).href
    execFileSync(process.execPath, ['--input-type=module', '-e', `
      const { crearRegistroIntegracionWinDev } = await import(${JSON.stringify(modulo)})
      crearRegistroIntegracionWinDev({ ahora: () => new Date(2026, 11, 2), consola: { warn() {}, error() {} } })
        .registrar(${JSON.stringify(entrada({ evento: 'DESDE_OTRO_PROCESO' }))})
    `], { env: { ...process.env, SES_LOG_DIR: raiz } })
    assert.deepEqual((await leerLineas(join(carpeta, '2026-12.jsonl'))).map((l) => l.evento), ['INTEGRACION_PENDIENTE', 'DESDE_OTRO_PROCESO'])
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
})

test('sin un empresaId válido no se escribe en ninguna carpeta (no hay recorrido de rutas)', async () => {
  const raiz = await temporal()
  try {
    const registro = crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, consola: silencio() })
    for (const empresaId of [undefined, '', '..', '../otra', 'empresa-a', `${EMPRESA.empresaId}/..`]) {
      assert.deepEqual(registro.registrar(entrada({ empresa: { empresaId } })), { guardado: false, archivo: null })
    }
    assert.deepEqual(await readdir(raiz), [])
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
})

test('un fallo del log nunca lanza; los incidentes críticos van a console.error con la identificación', async () => {
  const raiz = await temporal()
  try {
    const ocupado = join(raiz, 'archivo')
    await writeFile(ocupado, 'x')
    const casos = [
      { obtenerDirectorio: () => ocupado }, // no se puede crear la carpeta
      { obtenerDirectorio: () => { throw new Error('configuración inválida') } },
      { obtenerDirectorio: () => raiz, escribir: () => { throw Object.assign(new Error('lleno'), { code: 'ENOSPC' }) } },
    ]
    for (const caso of casos) {
      const consola = silencio()
      const resultado = crearRegistroIntegracionWinDev({ ...caso, consola }).registrar(entrada({ critico: true }))
      assert.equal(resultado.guardado, false)
      assert.ok(consola.avisos.every(([nivel]) => nivel === 'error'))
      assert.match(consola.avisos.at(-1)[1], new RegExp(OPERACION))
    }
    const rota = { warn: () => { throw new Error('sin consola') }, error: () => { throw new Error('sin consola') } }
    assert.doesNotThrow(() => crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, consola: rota }).registrar(entrada()))
    const circular = {}
    circular.yo = circular
    assert.doesNotThrow(() => crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, consola: silencio() }).registrar(entrada({ payload: circular })))
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
})

test('se excluyen credenciales y tokens, sin tocar los datos del envío', async () => {
  const raiz = await temporal()
  try {
    const registro = crearRegistroIntegracionWinDev({ obtenerDirectorio: () => raiz, consola: silencio() })
    const { archivo } = registro.registrar(entrada({
      payload: { usuarioNombre: 'Operador', password: 'S3creta!', items: [{ articulosID: 526, codigoProveedor: '030644', token: 'tkn-privado' }] },
      errorPostgresql: { mensaje: 'no conecta postgresql://admin:clave123@host:5432/bd' },
      diagnostico: {
        envio: { httpStatus: 500, cuerpo: '{"ok":false,"authorization":"Bearer abcdefghij123456","error":"falló"}' },
        consultas: [{ intento: 1, httpStatus: 500, cuerpo: 'error: password=hunter2; Bearer zzzzzzzzzzzz' }],
      },
    }))
    const texto = await readFile(archivo, 'utf8')
    for (const secreto of ['S3creta!', 'tkn-privado', 'clave123', 'abcdefghij123456', 'hunter2', 'zzzzzzzzzzzz']) assert.equal(texto.includes(secreto), false, secreto)
    const [linea] = await leerLineas(archivo)
    assert.equal(linea.payload.usuarioNombre, 'Operador')
    assert.equal(linea.payload.items[0].codigoProveedor, '030644')
    assert.equal(linea.diagnostico.envio.cuerpo.error, 'falló')
    assert.equal(sanear({ claveConcepto: 'labo2:fiscal-percepcion-1' }).claveConcepto, 'labo2:fiscal-percepcion-1')
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
})

// ── El cliente WinDev conserva lo recibido sin cambiar cómo clasifica ───────────────────────────────────────────────────────────────────
const conWinDevSimulado = async (responder, accion) => {
  const fetchAnterior = globalThis.fetch
  const esperaAnterior = globalThis.setTimeout
  globalThis.fetch = async (url, options) => responder(String(url), options)
  globalThis.setTimeout = (callback) => { callback(); return 1 }
  try { return await accion() } finally { globalThis.fetch = fetchAnterior; globalThis.setTimeout = esperaAnterior }
}
const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const enviar = () => ejecutarOperacionWinDev({ windevUrl: 'http://windev.test', endpoint: '/x', operacionId: OPERACION, payload: {} })
const noEncontrada = () => json({ ok: false, encontrada: false, estado: 'NO_ENCONTRADA', operacionID: OPERACION })

test('cliente: rechazo con HTTP 200 sin estado, cuerpo no JSON, HTTP 500 y error de red conservan respuesta y código', async () => {
  const casos = [
    [() => json({ ok: false, error: 'un solo artículo' }), 200, /un solo artículo/, null],
    [() => new Response('<html>Fault de WebDev</html>', { status: 200 }), 200, /Fault de WebDev/, /JSON inválido/],
    [() => new Response('', { status: 500 }), 500, /^$/, /cuerpo vacío/],
    [() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }) }, null, null, /fetch failed/],
  ]
  for (const [post, httpStatus, cuerpo, error] of casos) {
    const resultado = await conWinDevSimulado((url, options) => (options?.method === 'POST' ? post() : noEncontrada()), enviar)
    assert.equal(resultado.estado, 'INCIERTA')
    assert.equal(resultado.diagnostico.envio.httpStatus, httpStatus)
    if (cuerpo) assert.match(resultado.diagnostico.envio.cuerpo, cuerpo)
    if (error) assert.match(resultado.diagnostico.envio.error.mensaje, error)
    assert.equal(resultado.diagnostico.consultas.length, 5)
    assert.equal(resultado.diagnostico.consultas[0].httpStatus, 200)
  }
})

test('cliente: APLICADA y ERROR se clasifican igual que antes; las consultas fallidas quedan descritas', async () => {
  const aplicada = await conWinDevSimulado(() => json({ ok: true, estado: 'APLICADA' }), enviar)
  assert.deepEqual([aplicada.estado, aplicada.diagnostico.consultas.length], ['APLICADA', 0])
  const rechazada = await conWinDevSimulado(() => json({ ok: false, estado: 'ERROR', mensajeError: 'sin depósito' }, 422), enviar)
  assert.deepEqual([rechazada.estado, rechazada.error, rechazada.diagnostico.envio.httpStatus], ['ERROR', 'sin depósito', 422])
  const caida = await conWinDevSimulado(() => { throw new TypeError('ECONNRESET') }, () => consultarOperacionWinDevParaReconciliacion('http://windev.test', OPERACION))
  assert.equal(caida.estado, 'INCIERTA')
  assert.equal(caida.diagnostico.consultas.length, 5)
  assert.match(caida.diagnostico.consultas[4].error.mensaje, /ECONNRESET/)
})
