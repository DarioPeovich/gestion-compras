// Circuito de distribución en el ejecutor (documento 10, sección 21.5): qué imagen y qué argumentos usa cada acción, qué informa ante un fallo y
// que no se superpone con una instalación. Docker se sustituye; el script real se ejercita en distribucionVersionesPostgresReal.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'

import { crearDistribuidor } from '../../despliegue/ejecutor/distribucion.mjs'
import { crearControl } from '../../despliegue/ejecutor/operaciones.mjs'

const carpeta = mkdtempSync(join(tmpdir(), 'ses-ejecutor-dist-'))
after(() => rmSync(carpeta, { recursive: true, force: true }))
const archivoEnv = join(carpeta, '.env')
writeFileSync(archivoEnv, 'SES_CENTRAL_VERSION=central\nSES_A_VERSION=v1\nSES_B_VERSION=v2\n')

const ALFA = '11111111-1111-4111-8111-111111111111'
const BETA = '22222222-2222-4222-8222-222222222222'
const estado = () => ({
  instancias: [{ id: 'A', rol: 'ESTABLE', version: 'v1' }, { id: 'B', rol: 'PILOTO', version: 'v2' }],
  empresas: [
    { id: ALFA, razonSocial: 'Alfa', activa: true, instanciaId: 'B', mantenimiento: 'NINGUNO' },
    { id: BETA, razonSocial: 'Beta', activa: true, instanciaId: 'A', mantenimiento: 'LISTO' },
  ],
})

const montar = (responder) => {
  const llamadas = []
  let actual = estado()
  const cli = async (argumentos, variables, opciones) => {
    const script = argumentos.slice(argumentos.indexOf('scripts/distribucionVersiones.mjs') + 1)
    llamadas.push({ imagen: variables.SES_A_VERSION, script, opciones })
    if (script[0] === 'estado') return JSON.stringify(actual)
    return responder(script, (cambiar) => cambiar(actual))
  }
  const control = crearControl({ directorioEstado: mkdtempSync(join(carpeta, 'estado-')), registrar: () => {} })
  return { llamadas, control, distribuidor: crearDistribuidor({ control, cli, archivoEnv }) }
}
const operar = async (montaje, pedido) => {
  montaje.distribuidor.iniciar(pedido)
  await montaje.control.terminada
  return montaje.control.consultar()
}
const falla = (salida, errores) => Promise.reject(Object.assign(new Error('docker compose falló'), { salida, errores }))

test('cada acción usa su imagen y sólo sus argumentos', async () => {
  const informes = {
    piloto: { empresaPiloto: 'Beta' }, distribuir: { estado: 'COMPLETA', trasladadas: [{ empresa: 'Beta' }] },
    aprobar: { versionAprobada: 'v2' }, suspender: {}, promover: { estable: 'B', piloto: 'A', version: 'v2' },
  }
  const casos = [
    [{ accion: 'piloto', empresas: [BETA] }, 'central', ['piloto', '--empresa', BETA]],
    [{ accion: 'distribuir', empresas: [BETA, ALFA] }, 'v2', ['distribuir', '--empresa', BETA, '--empresa', ALFA]],
    [{ accion: 'distribuir', todas: true }, 'v2', ['distribuir', '--todas']],
    [{ accion: 'aprobar', version: 'v2' }, 'v2', ['aprobar', '--version', 'v2']],
    [{ accion: 'suspender' }, 'central', ['suspender']],
    [{ accion: 'promover' }, 'v2', ['promover']],
  ]
  for (const [pedido, imagen, argumentos] of casos) {
    const montaje = montar((script) => JSON.stringify(informes[script[0]]))
    const operacion = await operar(montaje, pedido)
    assert.equal(operacion.estado, 'COMPLETADA', operacion.mensaje)
    assert.deepEqual(montaje.llamadas.map((l) => [l.imagen, l.script]), [['central', ['estado']], [imagen, [...argumentos, '--execute']]])
    assert.deepEqual(montaje.llamadas[1].opciones, { timeout: 0 })
  }
})

test('rechaza pedidos ajenos al circuito sin ejecutar nada', () => {
  const montaje = montar(() => assert.fail('no debe ejecutarse'))
  const rechazados = [
    null, {}, { accion: 'registrar' }, { accion: 'estado' }, { accion: 'distribuir' }, { accion: 'distribuir', todas: true, empresas: [BETA] },
    { accion: 'distribuir', empresas: ['--todas'] }, { accion: 'distribuir', empresas: [BETA, BETA] }, { accion: 'piloto', empresas: [ALFA, BETA] },
    { accion: 'aprobar', version: '--execute' }, { accion: 'promover', version: 'v2' }, { accion: 'suspender', extra: 1 },
  ]
  for (const pedido of rechazados) assert.throws(() => montaje.distribuidor.iniciar(pedido), { status: 400 }, JSON.stringify(pedido))
  assert.equal(montaje.llamadas.length, 0)
})

test('distribución interrumpida: conserva el informe del script y pide intervención', async () => {
  const informe = {
    estado: 'INTERRUMPIDA', trasladadas: [{ empresa: 'Alfa' }], pendientes: ['Zeta'], distribucionSuspendida: true,
    fallida: { empresa: 'Beta', error: 'falló la migración', respaldo: '/datos/respaldos/beta' },
  }
  const operacion = await operar(montar(() => falla(JSON.stringify(informe), '')), { accion: 'distribuir', todas: true })
  assert.equal(operacion.estado, 'REQUIERE_INTERVENCION')
  assert.deepEqual(operacion.informe, informe)
  assert.match(operacion.mensaje, /Beta: falló la migración[\s\S]*suspendida/)
  assert.deepEqual(operacion.empresas, [{ id: BETA, razonSocial: 'Beta' }])
})

test('un rechazo sin cambios es «no se realizó»; con cambios, o sin poder comprobarlo, requiere intervención', async () => {
  const rechazo = await operar(montar(() => falla('', ' Container ses-mantenimiento  Creating\nBeta: no está confirmada para mantenimiento')), { accion: 'distribuir', todas: true })
  assert.equal(rechazo.estado, 'FALLIDA')
  assert.equal(rechazo.mensaje, 'Beta: no está confirmada para mantenimiento\nNo se modificó ninguna empresa ni la distribución.')

  const cambiando = montar((script, modificar) => {
    modificar((e) => { e.empresas[1].mantenimiento = 'BLOQUEADO' })
    return falla('', 'se cortó')
  })
  assert.equal((await operar(cambiando, { accion: 'distribuir', todas: true })).estado, 'REQUIERE_INTERVENCION')

  let consultas = 0
  const control = crearControl({ directorioEstado: mkdtempSync(join(carpeta, 'estado-')), registrar: () => {} })
  const cli = async (argumentos) => {
    if (argumentos.at(-1) === 'estado' && (consultas += 1) === 1) return JSON.stringify(estado())
    return falla('', 'sin base')
  }
  crearDistribuidor({ control, cli, archivoEnv }).iniciar({ accion: 'promover' })
  await control.terminada
  assert.equal(control.consultar().estado, 'REQUIERE_INTERVENCION')
  assert.match(control.consultar().mensaje, /No se pudo comprobar/)
})

test('una operación por vez, y la que queda a medias al reiniciar se informa', async () => {
  let liberar
  const directorioEstado = mkdtempSync(join(carpeta, 'estado-'))
  const control = crearControl({ directorioEstado, registrar: () => {} })
  const cli = (argumentos) => (argumentos.at(-1) === 'estado' ? JSON.stringify(estado()) : new Promise((resolve) => { liberar = resolve }))
  const distribuidor = crearDistribuidor({ control, cli, archivoEnv })
  distribuidor.iniciar({ accion: 'promover' })
  // Una instalación usa el mismo control.
  assert.throws(() => control.iniciar({ tipo: 'instalacion' }, async () => {}), { status: 409 })
  assert.throws(() => distribuidor.iniciar({ accion: 'suspender' }), { status: 409 })
  while (!liberar) await new Promise((resolve) => setImmediate(resolve))

  const trasReinicio = crearControl({ directorioEstado, registrar: () => {} }).consultar()
  assert.equal(trasReinicio.estado, 'REQUIERE_INTERVENCION')
  assert.match(trasReinicio.mensaje, /Revisar el estado de las empresas/)
  assert.equal(JSON.parse(readFileSync(join(directorioEstado, 'operacion.json'), 'utf8')).estado, 'REQUIERE_INTERVENCION')

  liberar(JSON.stringify({ estable: 'B', piloto: 'A', version: 'v2' }))
  await control.terminada
})
