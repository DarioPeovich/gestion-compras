// Versiones por componente y canal (documento 10, sección 21.9, ajustes de cierre de 6D.3). Sin Docker ni GHCR reales: el registro responde con etiquetas
// simuladas y cualquier comando de Docker hace fallar la prueba cuando el pedido tiene que rechazarse.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearActualizadorCentral } from '../../despliegue/ejecutor/actualizacionCentral.mjs'
import { crearAdmision } from '../../despliegue/ejecutor/admision.mjs'
import { crearEjecutor, escuchar } from '../../despliegue/ejecutor/ejecutor.mjs'
import { crearRegistro } from '../../despliegue/ejecutor/ghcr.mjs'
import { crearInstalador } from '../../despliegue/ejecutor/instalacion.mjs'
import { crearControl, PROTOCOLO } from '../../despliegue/ejecutor/operaciones.mjs'
import { describirVersion, exigirVersionAdmitida, leerCanal, seleccionarPublicadas } from '../../despliegue/ejecutor/versiones.mjs'
import { esPeticionPermitida } from '../src/central/admision.js'
import { crearAppCentral } from '../src/central/appCentral.js'
import { pedirEjecutor } from '../src/central/infraestructura.js'

const DIGEST = `sha256:${'a'.repeat(64)}`
// Lo que hay hoy en el registro (etiquetas históricas incluidas) más publicaciones de la convención, desordenadas.
const ETIQUETAS = [
  'v1.1.0-prueba.2', 'central-v1.9.0', 'v1.1.0-prueba-central.1', 'latest', 'central-v1.10.0', 'v1.1.0', 'central-v1.10.0-prueba.2', 'v1.1.0-prueba.10',
  'central-v1.10.0-prueba.10', 'v1.0.9', 'central-v1.11.0-prueba.1', 'x-sin-commit', 'central-v2', 'v01.2.0', '1.3.0', 'central-v1.3.0-rc.1',
]
const elegidas = (componentes, canal) => seleccionarPublicadas(ETIQUETAS, componentes, canal)

test('cada etiqueta pertenece a lo sumo a un componente; las históricas de prueba de Compras siguen valiendo y la de Central de la validación no', () => {
  assert.deepEqual(describirVersion('central-v1.2.3-prueba.4'), { componente: 'central', numeros: [1, 2, 3], prueba: 4 })
  assert.deepEqual(describirVersion('v1.1.0-prueba.1'), { componente: 'compras', numeros: [1, 1, 0], prueba: 1 })
  for (const otra of ['v1.1.0-prueba-central.1', 'latest', 'central-v2', 'v01.2.0', '1.3.0', 'central-v1.3.0-rc.1', 'v1.2.3-sin-commit', 'V1.2.3', 'v1.2.3 ']) {
    assert.equal(describirVersion(otra), null, otra)
  }
})

test('el orden es por los números, no por texto, y la oficial es posterior a sus pruebas', () => {
  assert.deepEqual(elegidas(['central'], 'pruebas'), [
    'central-v1.11.0-prueba.1', 'central-v1.10.0', 'central-v1.10.0-prueba.10', 'central-v1.10.0-prueba.2', 'central-v1.9.0',
  ])
  assert.deepEqual(elegidas(['compras'], 'pruebas'), ['v1.1.0', 'v1.1.0-prueba.10', 'v1.1.0-prueba.2', 'v1.0.9'])
})

test('producción ofrece sólo las oficiales de cada componente', () => {
  assert.deepEqual(elegidas(['central'], 'produccion'), ['central-v1.10.0', 'central-v1.9.0'])
  assert.deepEqual(elegidas(['compras'], 'produccion'), ['v1.1.0', 'v1.0.9'])
})

test('muchas versiones de prueba más nuevas no dejan afuera a la última oficial', () => {
  const muchas = ['central-v1.0.0', ...Array.from({ length: 80 }, (_, i) => `central-v2.0.0-prueba.${i + 1}`)]
  const lista = seleccionarPublicadas(muchas, ['central'], 'pruebas')
  assert.equal(lista.length, 31)
  assert.deepEqual([lista[0], lista.at(-1)], ['central-v2.0.0-prueba.80', 'central-v1.0.0'])
})

test('el canal es producción si no se define, y un valor desconocido se rechaza', () => {
  assert.deepEqual([leerCanal(undefined), leerCanal(''), leerCanal('  '), leerCanal('pruebas'), leerCanal('produccion')], ['produccion', 'produccion', 'produccion', 'pruebas', 'produccion'])
  for (const malo of ['prueba', 'producción', 'PRUEBAS', 'dev']) assert.throws(() => leerCanal(malo), /SES_CANAL_VERSIONES tiene un valor no válido/, malo)
})

test('un pedido se valida por componente y canal', () => {
  exigirVersionAdmitida('central-v1.0.0', 'central', 'produccion')
  exigirVersionAdmitida('v1.0.0', 'compras', 'produccion')
  exigirVersionAdmitida('central-v1.0.0-prueba.1', 'central', 'pruebas')
  // La imagen oficial se valida en pruebas con el mismo nombre con el que luego va a producción.
  exigirVersionAdmitida('central-v1.0.0', 'central', 'pruebas')
  assert.throws(() => exigirVersionAdmitida('v1.0.0', 'central', 'pruebas'), /es de SES Compras, no de SES Central/)
  assert.throws(() => exigirVersionAdmitida('central-v1.0.0', 'compras', 'pruebas'), /es de SES Central, no de SES Compras/)
  assert.throws(() => exigirVersionAdmitida('central-v1.0.0-prueba.1', 'central', 'produccion'), /es de prueba y esta instalación está en el canal de producción/)
  assert.throws(() => exigirVersionAdmitida('v1.1.0-prueba-central.1', 'central', 'pruebas'), /no es una publicación válida de SES Central/)
})

const rutaSocket = (nombre) => (process.platform === 'win32' ? `\\\\.\\pipe\\ses-ver-${nombre}-${process.pid}` : join(tmpdir(), `ses-ver-${nombre}-${process.pid}.sock`))

const carpeta = (t) => {
  const directorio = mkdtempSync(join(tmpdir(), 'ses-versiones-'))
  t.after(() => rmSync(directorio, { recursive: true, force: true }))
  return directorio
}

// Ejecutor real con el instalador y el actualizador reales; Docker nunca debe usarse en estas pruebas.
const ejecutorReal = async (t, nombre, canal) => {
  const directorio = carpeta(t)
  const archivoEnv = join(directorio, '.env')
  const contenido = 'SES_A_VERSION=v1.1.0-prueba.2\nSES_B_VERSION=v1.1.0-prueba.1\nSES_CENTRAL_VERSION=v1.1.0-prueba-central.1\n'
  writeFileSync(archivoEnv, contenido)
  const archivoCredencial = join(directorio, 'ghcr.token')
  writeFileSync(archivoCredencial, 'usuario:token')
  const consultados = []
  const registro = crearRegistro({
    archivoCredencial,
    fetchImpl: async (url) => {
      if (url.includes('/token?')) return Response.json({ token: 't' })
      if (url.includes('tags/list')) return Response.json({ tags: ETIQUETAS })
      consultados.push(url.split('/manifests/')[1])
      return new Response(null, { headers: { 'docker-content-digest': DIGEST } })
    },
  })
  const comandos = []
  const cli = async (args) => { comandos.push(args.join(' ')); throw new Error('no debía usar Docker') }
  const bloqueo = { enCurso: false }
  const comunes = { registro, cli, archivoEnv, directorioEstado: directorio, canal }
  const instalador = crearInstalador({ ...comunes, descargar: async () => {}, control: crearControl({ directorioEstado: directorio, bloqueo, registrar: () => {} }) })
  const actualizadorCentral = crearActualizadorCentral({ ...comunes, control: crearControl({ directorioEstado: directorio, nombreArchivo: 'central.json', bloqueo, registrar: () => {} }), admision: crearAdmision() })
  const servidor = crearEjecutor({ registro, instalador, actualizadorCentral, canal, registrar: () => {} })
  const ruta = rutaSocket(nombre)
  await escuchar(servidor, ruta)
  t.after(() => servidor.close())
  const pedir = async (path, cuerpo) => await pedirEjecutor(ruta, cuerpo ? { method: 'POST', path, cuerpo } : { path })
  const nombres = async (path) => (await pedir(path)).datos.versiones.map((v) => v.version)
  return { pedir, nombres, consultados, comandos, instalador, actualizadorCentral, ruta, intacto: () => assert.equal(readFileSync(archivoEnv, 'utf8'), contenido) }
}

test('canal de producción (sin definir): se listan sólo oficiales y el pedido directo de una prueba o de otro componente se rechaza sin tocar nada', async (t) => {
  const caso = await ejecutorReal(t, 'prod', undefined)
  const compras = await caso.pedir('/v1/compras/versiones')
  assert.deepEqual([compras.status, compras.datos.protocolo, compras.datos.canal], [200, 6, 'produccion'])
  assert.deepEqual(compras.datos.versiones, ['v1.1.0', 'v1.0.9'].map((version) => ({ version, digest: DIGEST, tipo: 'oficial' })))
  assert.deepEqual(await caso.nombres('/v1/central/versiones'), ['central-v1.10.0', 'central-v1.9.0'])
  // Sólo se pide el digest de lo que se ofrece.
  assert.deepEqual([...caso.consultados].sort(), ['central-v1.10.0', 'central-v1.9.0', 'v1.0.9', 'v1.1.0'])

  for (const [path, version, motivo] of [
    ['/v1/instalar', 'v1.1.0-prueba.2', /de prueba y esta instalación está en el canal de producción/],
    ['/v1/instalar', 'central-v1.10.0', /es de SES Central, no de SES Compras/],
    ['/v1/instalar', 'v1.1.0-prueba-central.1', /no es una publicación válida de SES Compras/],
    ['/v1/central/actualizar', 'central-v1.10.0-prueba.2', /de prueba y esta instalación está en el canal de producción/],
    ['/v1/central/actualizar', 'v1.1.0', /es de SES Compras, no de SES Central/],
    ['/v1/central/actualizar', 'v1.1.0-prueba-central.1', /no es una publicación válida de SES Central/],
  ]) {
    const respuesta = await caso.pedir(path, { version, digest: DIGEST })
    assert.equal(respuesta.status, 400, version)
    assert.match(respuesta.datos.error, motivo)
  }
  assert.equal(caso.instalador.consultar(), null)
  assert.equal(caso.actualizadorCentral.consultar(), null)
  assert.deepEqual(caso.comandos, [])
  caso.intacto()
})

test('canal de pruebas: admite oficiales y de prueba de cada componente, y sigue rechazando el componente equivocado', async (t) => {
  const caso = await ejecutorReal(t, 'pruebas', 'pruebas')
  const central = (await caso.pedir('/v1/central/versiones')).datos
  assert.equal(central.canal, 'pruebas')
  assert.deepEqual(central.versiones.slice(0, 2).map((v) => [v.version, v.tipo]), [['central-v1.11.0-prueba.1', 'prueba'], ['central-v1.10.0', 'oficial']])
  assert.deepEqual(await caso.nombres('/v1/compras/versiones'), ['v1.1.0', 'v1.1.0-prueba.10', 'v1.1.0-prueba.2', 'v1.0.9'])
  assert.match((await caso.pedir('/v1/instalar', { version: 'central-v1.11.0-prueba.1', digest: DIGEST })).datos.error, /es de SES Central/)
  assert.match((await caso.pedir('/v1/central/actualizar', { version: 'v1.1.0-prueba.2', digest: DIGEST })).datos.error, /es de SES Compras/)
  assert.deepEqual(caso.comandos, [])
  // Un pedido admitido sí comienza (acá termina fallida porque Docker está simulado para fallar).
  assert.equal((await caso.pedir('/v1/central/actualizar', { version: 'central-v1.11.0-prueba.1', digest: DIGEST })).status, 202)
  await caso.actualizadorCentral.terminada
  assert.equal(caso.actualizadorCentral.consultar().estado, 'FALLIDA')
  caso.intacto()
})

test('la consulta compartida del protocolo 5 se conserva: la Central anterior ve las publicaciones de ambos componentes admitidas por el canal', async (t) => {
  assert.equal(PROTOCOLO, 6)
  const produccion = await ejecutorReal(t, 'compartida-prod', 'produccion')
  assert.deepEqual(await produccion.nombres('/v1/versiones'), ['central-v1.10.0', 'central-v1.9.0', 'v1.1.0', 'v1.0.9'])
  const pruebas = await ejecutorReal(t, 'compartida-pruebas', 'pruebas')
  const nombres = await pruebas.nombres('/v1/versiones')
  assert.ok(nombres.includes('central-v1.11.0-prueba.1') && nombres.includes('v1.1.0-prueba.2'))
  assert.ok(!nombres.includes('v1.1.0-prueba-central.1'))
})

test('con un canal no válido no se lista ni se instala, y el resto del ejecutor sigue respondiendo', async (t) => {
  const caso = await ejecutorReal(t, 'invalido', 'prueba')
  for (const path of ['/v1/versiones', '/v1/compras/versiones', '/v1/central/versiones']) {
    const respuesta = await caso.pedir(path)
    assert.equal(respuesta.status, 409, path)
    assert.match(respuesta.datos.error, /SES_CANAL_VERSIONES/)
  }
  for (const path of ['/v1/instalar', '/v1/central/actualizar']) assert.match((await caso.pedir(path, { version: 'v1.1.0', digest: DIGEST })).datos.error, /SES_CANAL_VERSIONES/)
  assert.equal((await caso.pedir('/v1/central/operacion')).status, 200)
  assert.deepEqual(caso.comandos, [])
  caso.intacto()
})

test('SES Central consulta cada componente por su ruta, sólo para el Supervisor, y ninguna queda disponible con la admisión cerrada', async (t) => {
  const caso = await ejecutorReal(t, 'central-http', 'pruebas')
  const sesiones = { supervisor: { rol: 'ADMIN_SES', empresaId: null }, operador: { rol: 'ADMIN_EMPRESA', empresaId: 'e' } }
  const autenticar = (req, res, next) => {
    req.auth = sesiones[req.headers.cookie]
    if (!req.auth) return res.status(401).json({ ok: false })
    next()
  }
  const env = { SES_FRONTEND_ORIGINS: 'http://localhost:4174', SES_INSTANCIA_A_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: caso.ruta }
  const app = createServer(crearAppCentral({ env, db: {}, autenticar, directorioFrontend: 'no-existe' }))
  await new Promise((resolve) => app.listen(0, resolve))
  t.after(() => app.close())
  const consultar = (ruta, cookie) => fetch(`http://127.0.0.1:${app.address().port}/api/admin/${ruta}`, { headers: { cookie } })

  for (const [ruta, componente] of [['versiones', /^v/], ['versiones/central', /^central-v/]]) {
    assert.equal((await consultar(ruta, '')).status, 401)
    assert.equal((await consultar(ruta, 'operador')).status, 403)
    const datos = await (await consultar(ruta, 'supervisor')).json()
    assert.equal(datos.canal, 'pruebas')
    assert.equal(datos.protocolo, undefined)
    assert.ok(datos.versiones.length > 0 && datos.versiones.every((v) => componente.test(v.version)), ruta)
    assert.equal(esPeticionPermitida({ method: 'GET', path: `/api/admin/${ruta}` }), false)
  }
})
