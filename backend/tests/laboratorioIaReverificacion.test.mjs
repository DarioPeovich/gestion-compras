import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearLaboratorioIaController } from '../src/controllers/laboratorioIa.controller.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { DOCUMENTO_ID, contextoFactura } from './helpers/laboratorioIaFactura.mjs'
import { entradaWinerod, respuestaWinerod as respuestaWinerodVigente, respuestaWinerodAnterior as respuestaWinerod } from './helpers/laboratorioIaWinerod.mjs'

// Laboratorio IA — reverificación de ejecuciones guardadas con el verificador SES actual. Archivos en
// directorios temporales con la forma de una ejecución histórica (verificador versión 1). Ninguna
// llamada a la IA, a WinDev ni al almacenamiento de PDF.

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const EJECUCION = '44444444-4444-4444-8444-444444444444'
const DECISIONES = { 1: { netoLinea: { estado: 'ACEPTADO', valor: '52110.00', estadoComponente: 'DETERMINADO' } } }

const historica = (cambios = {}) => ({
  version: 'LABORATORIO_IA_EJECUCION_1',
  ejecucionId: EJECUCION,
  estado: 'REVISADA',
  creadaEn: '2026-10-24T17:00:00.000Z',
  actualizadaEn: '2026-10-24T17:09:00.000Z',
  empresaId: EMPRESA_A,
  usuarioId: 'usuario-1',
  documento: { id: DOCUMENTO_ID },
  modalidadEntrada: 'PDF_JSON',
  entrada: entradaWinerod(),
  respuestaOriginal: { texto: JSON.stringify(respuestaWinerod()), json: respuestaWinerod() },
  validacion: { valida: true, errores: [] },
  // Lo que había informado el verificador versión 1 en la ejecución real de WINEROD.
  verificacion: {
    version: 'LABORATORIO_IA_VERIFICACION_1', estado: 'CON_DISCREPANCIAS',
    resumen: { ok: 26, redondeo: 4, discrepancias: 21, noVerificables: 0, advertencias: 0 }, global: [], renglones: [],
  },
  metricas: { modelo: 'gpt-6-astra', tokens: null },
  error: null,
  decisiones: DECISIONES,
  revision: { usuarioId: 'usuario-1', fecha: '2026-10-24T17:09:00.000Z' },
  ...cambios,
})

const prohibido = (nombre, llamadas) => () => { llamadas.push(nombre); throw new Error(`${nombre} no debe usarse al reverificar`) }

const preparar = (registro = historica(), empresaId = EMPRESA_A) => {
  const directorio = mkdtempSync(join(tmpdir(), 'lab-ia-reverificacion-'))
  const carpeta = join(directorio, empresaId, DOCUMENTO_ID)
  mkdirSync(carpeta, { recursive: true })
  const archivo = join(carpeta, `${registro.ejecucionId}.json`)
  writeFileSync(archivo, `${JSON.stringify(registro, null, 2)}\n`)
  const llamadas = []
  const servicio = crearLaboratorioIaInterpretacionService({
    contextoService: { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: prohibido('leerPdfOriginal', llamadas) },
    obtenerConfig: prohibido('obtenerConfig', llamadas),
    crearCliente: prohibido('crearCliente', llamadas),
    fetchImpl: prohibido('fetchImpl', llamadas),
    consultaHabilitada: () => false,
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio }),
  })
  const huella = () => ({ sha256: createHash('sha256').update(readFileSync(archivo)).digest('hex'), mtimeMs: statSync(archivo).mtimeMs, archivos: readdirSync(carpeta) })
  return { directorio, archivo, servicio, llamadas, huella }
}
const db = () => new Proxy({}, { get: (_, tabla) => { throw new Error(`acceso no permitido: ${String(tabla)}`) } })
const parametros = (empresaId = EMPRESA_A, ejecucionId = EJECUCION) => ({ db: db(), id: DOCUMENTO_ID, empresaId, ejecucionId })

test('reverificación de una ejecución histórica: verificación nueva junto a la histórica, sin IA ni escritura', async () => {
  const { servicio, llamadas, huella } = preparar()
  const antes = huella()
  const resultado = await servicio.reverificarEjecucion(parametros())
  assert.deepEqual(llamadas, [], 'no consulta a la IA, no lee el PDF ni WinDev')
  assert.equal(resultado.persistida, false)
  assert.equal(resultado.contratoRespuesta, 'LABORATORIO_IA_INTEGRAL_1', 'se informa el contrato con que se guardó la respuesta')
  assert.equal(resultado.verificacion.lecturaPie.compatibilidad.adaptador, 'LECTURA_PIE_INTEGRAL_1')
  assert.equal(resultado.verificacion.version, 'LABORATORIO_IA_VERIFICACION_4')
  assert.deepEqual(resultado.comparacion, {
    historica: { version: 'LABORATORIO_IA_VERIFICACION_1', estado: 'CON_DISCREPANCIAS', resumen: { ok: 26, redondeo: 4, discrepancias: 21, noVerificables: 0, advertencias: 0 } },
    nueva: { version: 'LABORATORIO_IA_VERIFICACION_4', estado: 'SIN_DISCREPANCIAS', resumen: resultado.verificacion.resumen },
  })
  assert.equal(resultado.verificacion.resumen.discrepancias, 0)
  assert.equal(resultado.verificacionHistorica.version, 'LABORATORIO_IA_VERIFICACION_1')
  assert.deepEqual(huella(), antes, 'el archivo JSON no cambia (contenido, fecha ni archivos nuevos)')

  // Lo guardado sigue intacto: respuesta original, decisiones, estado y verificación histórica.
  const guardada = await servicio.obtenerEjecucion(parametros())
  assert.deepEqual([guardada.estadoEjecucion, guardada.decisiones, guardada.verificacion.version], ['REVISADA', DECISIONES, 'LABORATORIO_IA_VERIFICACION_1'])
  assert.deepEqual(guardada.respuesta, respuestaWinerod())
})

test('reverificación: aislamiento multiempresa e identificadores inválidos', async () => {
  const { servicio, huella } = preparar()
  const antes = huella()
  await assert.rejects(servicio.reverificarEjecucion(parametros(EMPRESA_B)), { status: 404 })
  await assert.rejects(servicio.reverificarEjecucion(parametros(EMPRESA_A, '55555555-5555-4555-8555-555555555555')), { status: 404 })
  for (const invalido of ['../../etc/passwd', `${EJECUCION}.json`, 'abc']) {
    await assert.rejects(servicio.reverificarEjecucion(parametros(EMPRESA_A, invalido)), { status: 400 })
  }
  assert.deepEqual(huella(), antes)

  // Un archivo de A copiado en la carpeta de B no se reverifica para B: su contenido es de A.
  const copia = preparar(historica(), EMPRESA_B)
  await assert.rejects(copia.servicio.reverificarEjecucion(parametros(EMPRESA_B)), { status: 404 })

  // El controlador usa la empresa autenticada y el ID de la URL, nunca datos del cuerpo.
  const recibidos = []
  const controller = crearLaboratorioIaController({ interpretacionService: { reverificarEjecucion: async (argumentos) => { recibidos.push(argumentos); return { persistida: false } } } })
  const res = { cuerpo: null, json(cuerpo) { this.cuerpo = cuerpo } }
  const dbEmpresa = db()
  await controller.reverificarEjecucion({
    prismaEmpresa: dbEmpresa, params: { id: DOCUMENTO_ID, ejecucionId: EJECUCION }, contextoEmpresa: { empresaId: EMPRESA_A }, body: { empresaId: EMPRESA_B },
  }, res, assert.fail)
  assert.deepEqual(recibidos, [{ db: dbEmpresa, id: DOCUMENTO_ID, empresaId: EMPRESA_A, ejecucionId: EJECUCION }])
  assert.deepEqual(res.cuerpo, { ok: true, persistida: false })
})

test('reverificación: sólo ejecuciones completadas, con entrada vigente y respuesta dentro del contrato', async () => {
  for (const [registro, status] of [
    [historica({ estado: 'FALLIDA', respuestaOriginal: null, verificacion: null }), 409],
    [historica({ estado: 'INICIADA', respuestaOriginal: null }), 409],
    [historica({ entrada: { ...entradaWinerod(), version: 'OTRA_ENTRADA' } }), 422],
    [historica({ respuestaOriginal: { texto: '{}', json: { ...respuestaWinerod(), estado: 'INVENTADO' } } }), 422],
  ]) {
    const { servicio, llamadas, huella } = preparar(registro)
    const antes = huella()
    await assert.rejects(servicio.reverificarEjecucion(parametros()), { status })
    assert.deepEqual([llamadas, huella()], [[], antes])
  }
})

test('reverificación de una ejecución con el contrato vigente: sin escritura, sin IA y aislada por empresa', async () => {
  const registro = historica({
    respuestaOriginal: { texto: JSON.stringify(respuestaWinerodVigente()), json: respuestaWinerodVigente() },
    verificacion: { version: 'LABORATORIO_IA_VERIFICACION_3', estado: 'SIN_DISCREPANCIAS', resumen: { ok: 1, redondeo: 0, discrepancias: 0, noVerificables: 0, advertencias: 0 }, global: [], renglones: [] },
  })
  const { servicio, llamadas, huella } = preparar(registro)
  const antes = huella()
  const resultado = await servicio.reverificarEjecucion(parametros())
  assert.deepEqual(llamadas, [])
  assert.equal(resultado.contratoRespuesta, 'LABORATORIO_IA_INTEGRAL_2')
  assert.equal(resultado.verificacion.lecturaPie.compatibilidad, null)
  assert.equal(resultado.verificacion.resumen.discrepancias, 0)
  assert.deepEqual(huella(), antes)
  const otra = preparar(registro, EMPRESA_B)
  await assert.rejects(otra.servicio.reverificarEjecucion(parametros(EMPRESA_B)), { status: 404 })
})

test('reverificación: la respuesta guardada no se reinterpreta ni se modifica con el contrato nuevo', async () => {
  const { servicio, huella } = preparar()
  const antes = huella()
  const resultado = await servicio.reverificarEjecucion(parametros())
  const guardada = await servicio.obtenerEjecucion(parametros())
  assert.deepEqual(guardada.respuesta, respuestaWinerod(), 'la respuesta original conserva su contrato y su pie')
  assert.equal(guardada.respuesta.version, 'LABORATORIO_IA_INTEGRAL_1')
  assert.equal(resultado.verificacionHistorica.version, 'LABORATORIO_IA_VERIFICACION_1')
  assert.deepEqual(huella(), antes)
})
