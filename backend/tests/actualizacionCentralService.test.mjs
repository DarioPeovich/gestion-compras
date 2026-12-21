// Prevalidación de una versión de SES Central y rutas de su actualización (documento 10, sección 21.9, 6D.3). Sin base de datos ni Docker.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { PROTOCOLO } from '../../despliegue/ejecutor/operaciones.mjs'
import { crearAppCentral } from '../src/central/appCentral.js'
import { compararHistorial, CONTRATO_ACTUALIZACION_CENTRAL, leerCatalogoGlobal, verificarCentral } from '../src/services/actualizacionCentralService.js'

const RAIZ = join(import.meta.dirname, '..')
const sha = (texto) => createHash('sha256').update(texto).digest('hex')
const fila = (nombre, checksum, extra = {}) => ({ migration_name: nombre, checksum, finished_at: new Date(), rolled_back_at: null, ...extra })
const CATALOGO = [{ nombre: '001_a', checksum: sha('a') }, { nombre: '002_b', checksum: sha('b') }, { nombre: '003_c', checksum: sha('c') }]
const completo = CATALOGO.map((m) => fila(m.nombre, m.checksum))

test('el contrato que declara la versión coincide con el protocolo del ejecutor', () => {
  assert.equal(CONTRATO_ACTUALIZACION_CENTRAL.contrato, 1)
  assert.deepEqual([...CONTRATO_ACTUALIZACION_CENTRAL.protocolosEjecutor], [PROTOCOLO], 'si el ejecutor cambia de protocolo, esta versión tiene que declararlo')
  assert.equal(CONTRATO_ACTUALIZACION_CENTRAL.consultaOperacion, true)
})

test('compararHistorial: igual, pendiente, desconocida, fallida, de otro contenido y con igual cantidad pero otro nombre', () => {
  assert.deepEqual(compararHistorial(completo, CATALOGO), { compatible: true, aplicadas: 3, catalogo: 3, pendientes: [], desconocidas: [], fallidas: [], distintas: [] })
  const pendiente = compararHistorial(completo.slice(0, 2), CATALOGO)
  assert.equal(pendiente.compatible, false)
  assert.deepEqual(pendiente.pendientes, ['003_c'])
  const desconocida = compararHistorial([...completo, fila('004_futura', sha('d'))], CATALOGO)
  assert.deepEqual([desconocida.compatible, desconocida.desconocidas], [false, ['004_futura']])
  // Igual cantidad de migraciones, un nombre distinto: no es compatible (no se confía en el recuento).
  const otroNombre = compararHistorial([completo[0], completo[1], fila('003_otra', sha('c'))], CATALOGO)
  assert.equal(otroNombre.aplicadas, otroNombre.catalogo)
  assert.deepEqual([otroNombre.compatible, otroNombre.pendientes, otroNombre.desconocidas], [false, ['003_c'], ['003_otra']])
  // El mismo nombre con otro contenido.
  const distinta = compararHistorial([completo[0], fila('002_b', sha('modificada')), completo[2]], CATALOGO)
  assert.deepEqual([distinta.compatible, distinta.distintas, distinta.pendientes, distinta.desconocidas], [false, ['002_b'], [], []])
  // Fallida sin resolver y revertida.
  const fallida = compararHistorial([...completo.slice(0, 2), fila('003_c', sha('c'), { finished_at: null })], CATALOGO)
  assert.deepEqual([fallida.compatible, fallida.fallidas, fallida.pendientes], [false, ['003_c'], ['003_c']])
  const revertida = compararHistorial([...completo.slice(0, 2), fila('003_c', sha('c'), { rolled_back_at: new Date(), finished_at: null })], CATALOGO)
  assert.deepEqual([revertida.fallidas, revertida.pendientes], [[], ['003_c']], 'una migración revertida cuenta como pendiente, no como fallida')
  assert.equal(compararHistorial([], []).compatible, false, 'sin catálogo no se puede afirmar nada')
})

test('el catálogo de ses_global sale de las migraciones reales del paquete, con el checksum de Prisma', () => {
  const catalogo = leerCatalogoGlobal(join(RAIZ, 'prisma', 'global', 'migrations'))
  assert.ok(catalogo.length > 0)
  assert.ok(catalogo.every((m) => /^[0-9A-Za-z_]+$/.test(m.nombre) && /^[0-9a-f]{64}$/.test(m.checksum)))
  assert.deepEqual(catalogo.map((m) => m.nombre), [...catalogo.map((m) => m.nombre)].sort())
})

test('verificarCentral lee el historial (sólo SELECT), declara el contrato y no escribe', async (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'ses-cat-'))
  t.after(() => rmSync(carpeta, { recursive: true, force: true }))
  for (const [nombre, contenido] of [['001_a', 'a'], ['002_b', 'b'], ['003_c', 'c']]) {
    mkdirSync(join(carpeta, nombre))
    writeFileSync(join(carpeta, nombre, 'migration.sql'), contenido)
  }
  const consultas = []
  const db = { $queryRawUnsafe: async (sql) => { consultas.push(sql); return completo } }
  const informe = await verificarCentral({ db, carpetaMigraciones: carpeta, version: 'v9' })
  assert.deepEqual(consultas, ['SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations'])
  assert.deepEqual({ ...informe, migraciones: undefined }, { ok: true, contrato: 1, protocolosEjecutor: [PROTOCOLO], consultaOperacion: true, version: 'v9', migraciones: undefined })
  assert.equal(informe.migraciones.compatible, true)
  await assert.rejects(verificarCentral({ db: { $queryRawUnsafe: async () => { throw new Error('relation does not exist') } }, carpetaMigraciones: carpeta, version: 'v9' }), /historial de migraciones/)
})

test('Central reenvía la actualización con sólo versión y digest, y sólo el Supervisor la pide', async (t) => {
  const recibidos = []
  const ejecutor = createServer(async (req, res) => {
    let texto = ''
    for await (const parte of req) texto += parte
    recibidos.push([req.method, req.url, texto ? JSON.parse(texto) : null])
    res.writeHead(202, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true, protocolo: PROTOCOLO, operacion: { id: 'op', tipo: 'central', estado: 'EN_CURSO' } }))
  })
  const socket = process.platform === 'win32' ? `\\\\.\\pipe\\ses-central6d3-${process.pid}` : join(tmpdir(), `ses-central6d3-${process.pid}.sock`)
  await new Promise((resolve) => ejecutor.listen(socket, resolve))
  let sesion = { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }
  const central = createServer(crearAppCentral({
    env: { SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: socket },
    autenticar: (req, res, next) => { req.auth = sesion; next() }, db: { $queryRaw: async () => [] }, directorioFrontend: 'no-existe',
  }))
  await new Promise((resolve) => central.listen(0, resolve))
  t.after(() => { central.close(); ejecutor.close() })
  const base = `http://127.0.0.1:${central.address().port}`
  const enviar = (ruta, metodo = 'POST', cuerpo = {}) => fetch(base + ruta, { method: metodo, headers: { 'content-type': 'application/json', origin: 'http://localhost:4177' }, ...(metodo === 'POST' ? { body: JSON.stringify(cuerpo) } : {}) })

  const iniciada = await enviar('/api/admin/central/actualizacion', 'POST', { version: 'v2', digest: `sha256:${'a'.repeat(64)}`, accion: 'x', ruta: '/etc', comando: 'rm' })
  assert.equal(iniciada.status, 202)
  assert.equal((await iniciada.json()).protocolo, undefined, 'el protocolo del ejecutor no se muestra')
  assert.equal((await enviar('/api/admin/central/operacion', 'GET')).status, 202)
  assert.deepEqual(recibidos, [
    ['POST', '/v1/central/actualizar', { version: 'v2', digest: `sha256:${'a'.repeat(64)}` }],
    ['GET', '/v1/central/operacion', null],
  ])
  // Un usuario de empresa no llega a ninguna de las dos rutas.
  sesion = { rol: 'ADMIN_EMPRESA', empresaId: 'e', instanciaId: 'A', login: 'ana', usuarioId: 'u' }
  assert.equal((await enviar('/api/admin/central/actualizacion', 'POST', { version: 'v2', digest: `sha256:${'a'.repeat(64)}` })).status, 403)
  assert.equal((await enviar('/api/admin/central/operacion', 'GET')).status, 403)
  assert.equal(recibidos.length, 2)
})
