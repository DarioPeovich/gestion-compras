import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { VERSION_RESPUESTA_LABORATORIO_IA } from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import {
  ESTADOS_CONTRATO, VERSIONES_CONTRATO_RECONOCIDAS, contratoActivo, identificarContratoEjecucion,
} from '../src/domain/laboratorioIa/contratosLaboratorioIa.js'
import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { validarRespuestaPorContrato } from '../src/services/laboratorioIaContratosService.js'
import { VERSIONES_LABORATORIO_IA, crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { DOCUMENTO_ID, contextoFactura, matchingFactura, respuestaCorrecta, respuestaCorrectaAnterior } from './helpers/laboratorioIaFactura.mjs'
import { entradaBebidas, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'
import { entradaSintetica, respuestaSintetica } from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — Etapa 2.2: reconocimiento de contratos (INTEGRAL_1/2/3 históricos y vigente, INTEGRAL_5 experimental) al leer
// ejecuciones guardadas. Fixtures existentes, sin IA, sin red y sin ejecutar fórmulas ni condiciones.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const directorio = () => mkdtempSync(join(tmpdir(), 'lab-ia-contratos-'))
const sha = (ruta) => createHash('sha256').update(readFileSync(ruta)).digest('hex')
const sinIA = () => { throw new Error('la IA no debe consultarse') }
const dbSoloLectura = () => new Proxy({}, { get: (_, tabla) => { throw new Error(`acceso no permitido: ${String(tabla)}`) } })
const parametros = (ejecucionId) => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, ejecucionId })

const entradaEtapa2 = () => construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching: matchingFactura() })
const FIXTURES = {
  INTEGRAL_1: () => ({ entrada: entradaEtapa2(), respuesta: respuestaCorrectaAnterior() }),
  INTEGRAL_2: () => ({ entrada: entradaEtapa2(), respuesta: respuestaCorrecta() }),
  INTEGRAL_3: () => ({ entrada: entradaBebidas(), respuesta: respuestaBebidas() }),
  INTEGRAL_5: () => ({ entrada: entradaSintetica(), respuesta: respuestaSintetica() }),
}

const preparar = () => {
  const dir = directorio()
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const servicio = crearLaboratorioIaInterpretacionService({
    contextoService: { obtenerContexto: async () => contextoFactura() }, crearCliente: sinIA, obtenerConfig: sinIA, ejecuciones,
  })
  // Guarda una ejecución COMPLETADA como la dejaría la consulta de esa versión; la validación guardada es la de su contrato.
  const guardar = async (nombre, { respuesta = FIXTURES[nombre]().respuesta, entrada = FIXTURES[nombre]().entrada, validacion = { valida: true, errores: [] }, versiones = {} } = {}) => {
    const creada = await ejecuciones.crear({ empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: {}, versiones, entrada } })
    await ejecuciones.actualizar({
      empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: creada.ejecucionId,
      cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: { texto: JSON.stringify(respuesta), json: respuesta }, validacion, verificacion: null, metricas: null }),
    })
    return { ejecucionId: creada.ejecucionId, archivo: join(dir, EMPRESA, DOCUMENTO_ID, `${creada.ejecucionId}.json`), respuesta }
  }
  return { servicio, guardar, dir }
}

test('versiones reales del repositorio: INTEGRAL_1/2/3 y 5 reconocidas; la activa es la de «Nueva consulta»', () => {
  assert.deepEqual(VERSIONES_CONTRATO_RECONOCIDAS, ['LABORATORIO_IA_INTEGRAL_1', 'LABORATORIO_IA_INTEGRAL_2', 'LABORATORIO_IA_INTEGRAL_3', 'LABORATORIO_IA_INTEGRAL_5'])
  assert.equal(contratoActivo().version, 'LABORATORIO_IA_INTEGRAL_5', 'desde la Etapa 2.4 «Nueva consulta IA» usa INTEGRAL_5')
  assert.notEqual(contratoActivo().version, VERSIONES_LABORATORIO_IA.respuesta, 'INTEGRAL_3 queda como camino histórico')
  const estados = Object.fromEntries(VERSIONES_CONTRATO_RECONOCIDAS.map((version) => [version, identificarContratoEjecucion({ respuestaOriginal: { json: { version } } }).estado]))
  assert.deepEqual(estados, {
    LABORATORIO_IA_INTEGRAL_1: 'HISTORICO', LABORATORIO_IA_INTEGRAL_2: 'HISTORICO', LABORATORIO_IA_INTEGRAL_3: 'HISTORICO', LABORATORIO_IA_INTEGRAL_5: 'ACTIVO',
  })
})

test('identificación: manda la versión de la respuesta; sin respuesta, la registrada; desconocida o ausente no se adivina', () => {
  const declarada = identificarContratoEjecucion({ respuestaOriginal: { json: { version: 'LABORATORIO_IA_INTEGRAL_1' } }, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_3' } })
  assert.deepEqual([declarada.nombre, declarada.origen], ['INTEGRAL_1', 'RESPUESTA'])
  const registrada = identificarContratoEjecucion({ respuestaOriginal: null, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_3' } })
  assert.deepEqual([registrada.nombre, registrada.origen, registrada.estado], ['INTEGRAL_3', 'VERSIONES_GUARDADAS', 'HISTORICO'])
  const desconocida = identificarContratoEjecucion({ respuestaOriginal: { json: { version: 'LABORATORIO_IA_INTEGRAL_9' } } })
  assert.deepEqual([desconocida.version, desconocida.estado], ['LABORATORIO_IA_INTEGRAL_9', ESTADOS_CONTRATO.NO_ADMITIDO])
  assert.ok(Object.values(desconocida.soporte).every((valor) => valor === false))
  for (const registro of [{}, null, { respuestaOriginal: { json: {} } }]) assert.equal(identificarContratoEjecucion(registro).estado, ESTADOS_CONTRATO.SIN_VERSION)
  // El INTEGRAL_4 experimental no se guarda en el laboratorio: no se reconoce ni se asume.
  assert.equal(identificarContratoEjecucion({ respuestaOriginal: { json: { version: 'LABORATORIO_IA_INTEGRAL_4' } } }).estado, ESTADOS_CONTRATO.NO_ADMITIDO)
})

test('lectura histórica de cada versión: se identifica, conserva su resultado, no se reinterpreta y el archivo no cambia', async () => {
  const { servicio, guardar } = preparar()
  const esperadas = { INTEGRAL_1: 'HISTORICO', INTEGRAL_2: 'HISTORICO', INTEGRAL_3: 'HISTORICO' }
  for (const [nombre, estado] of Object.entries(esperadas)) {
    const guardada = await guardar(nombre)
    const antes = sha(guardada.archivo)
    const leida = await servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
    assert.equal(leida.contrato.nombre, nombre)
    assert.equal(leida.contrato.estado, estado)
    assert.equal(leida.contrato.soporte.visualizacion, true)
    assert.deepEqual(leida.contrato.validacionEstructural, { valida: true, errores: [] })
    assert.deepEqual(leida.respuesta, guardada.respuesta, `${nombre}: la respuesta se devuelve tal como se guardó`)
    assert.deepEqual(leida.validacion, { valida: true, errores: [] })
    assert.equal(sha(guardada.archivo), antes, `${nombre}: el archivo no se modificó`)
  }
  // Sólo INTEGRAL_3 trae derivaciones que el análisis conoce.
  const tercera = await guardar('INTEGRAL_3')
  assert.notEqual((await servicio.obtenerEjecucion(parametros(tercera.ejecucionId))).derivaciones, null)
  const primera = await guardar('INTEGRAL_1')
  assert.equal((await servicio.obtenerEjecucion(parametros(primera.ejecucionId))).derivaciones, null)
  // La reverificación y las decisiones siguen funcionando en el circuito actual.
  const reverificada = await servicio.reverificarEjecucion(parametros(tercera.ejecucionId))
  assert.equal(reverificada.contratoRespuesta, 'LABORATORIO_IA_INTEGRAL_3')
  assert.equal(reverificada.persistida, false)
  const lista = await servicio.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA })
  assert.deepEqual(lista.map(({ contrato }) => contrato.nombre).sort(), ['INTEGRAL_1', 'INTEGRAL_1', 'INTEGRAL_2', 'INTEGRAL_3', 'INTEGRAL_3'])
})

test('respuesta INTEGRAL_5 válida: se reconoce, se valida su estructura con el contrato existente y no se reinterpreta como INTEGRAL_3', async () => {
  const { servicio, guardar } = preparar()
  const guardada = await guardar('INTEGRAL_5', { versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_5' } })
  const antes = sha(guardada.archivo)
  const original = structuredClone(guardada.respuesta)
  const leida = await servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  assert.deepEqual([leida.contrato.nombre, leida.contrato.estado, leida.contrato.entrada], ['INTEGRAL_5', 'ACTIVO', 'LABORATORIO_IA_ENTRADA_2'])
  assert.deepEqual(leida.contrato.soporte, {
    visualizacion: false, visualizacionIntegral5: true, derivaciones: false, reverificacion: false, decisiones: false, aprendizaje: false, validacionEstructural: true,
  })
  assert.deepEqual(leida.contrato.validacionEstructural, { valida: true, errores: [] })
  assert.equal(leida.derivaciones, null, 'el análisis de derivaciones de INTEGRAL_3 no se aplica a INTEGRAL_5')
  assert.deepEqual(leida.respuesta, original, 'la respuesta de la IA se devuelve sin tocar')
  assert.equal(sha(guardada.archivo), antes)
  // Reverificar y registrar decisiones con el circuito de INTEGRAL_3 no corresponde.
  await assert.rejects(servicio.reverificarEjecucion(parametros(guardada.ejecucionId)), (error) => error.status === 422 && /INTEGRAL_5/.test(error.message))
  await assert.rejects(
    servicio.guardarDecisiones({ ...parametros(guardada.ejecucionId), usuarioId: 'u', cuerpo: { decisiones: {} } }),
    (error) => error.status === 409 && /INTEGRAL_5/.test(error.message),
  )
  assert.equal(sha(guardada.archivo), antes, 'los intentos rechazados no escriben')
})

test('respuestas INTEGRAL_5 estructuralmente inválidas: se informan los errores y la respuesta queda tal cual', async () => {
  const { servicio } = preparar()
  const sinRenglones = (() => { const r = respuestaSintetica(); delete r.renglones; return r })()
  const tipoErroneo = (() => { const r = respuestaSintetica(); r.renglones[0].numeroLinea = 'uno'; return r })()
  const propiedadExtra = (() => { const r = respuestaSintetica(); r.renglones[0].campoInventado = true; return r })()
  const versionIntegral3 = { ...respuestaSintetica(), version: 'LABORATORIO_IA_INTEGRAL_3' }
  const integral3Etiquetada5 = { ...respuestaBebidas(), version: 'LABORATORIO_IA_INTEGRAL_5' }
  for (const [nombre, respuesta] of Object.entries({ sinRenglones, tipoErroneo, propiedadExtra, integral3Etiquetada5 })) {
    const copia = structuredClone(respuesta)
    const resultado = await validarRespuestaPorContrato(respuesta)
    assert.equal(resultado.valida, false, nombre)
    assert.ok(resultado.errores.length > 0 && resultado.errores.every((e) => typeof e === 'string'), nombre)
    assert.deepEqual(respuesta, copia, `${nombre}: no se corrige ni se normaliza`)
  }
  // La misma estructura de INTEGRAL_5 declarada como INTEGRAL_3 se valida con el esquema de INTEGRAL_3 (y no pasa): sin cruces.
  assert.equal((await validarRespuestaPorContrato(versionIntegral3)).valida, false)
  // Una ejecución guardada con una respuesta INTEGRAL_5 inválida se lee con el error estructural y la respuesta original.
  const base = preparar()
  const guardada = await base.guardar('INTEGRAL_5', { respuesta: tipoErroneo, validacion: { valida: false, errores: ['/renglones/0/numeroLinea debe ser entero'] } })
  const leida = await base.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  assert.equal(leida.contrato.validacionEstructural.valida, false)
  assert.ok(leida.contrato.validacionEstructural.errores.some((error) => error.includes('numeroLinea')))
  assert.deepEqual(leida.respuesta, tipoErroneo)
})

test('versión desconocida, respuesta ausente o no objeto: error de contrato, sin excepciones', async () => {
  assert.deepEqual(await validarRespuestaPorContrato({ version: 'LABORATORIO_IA_INTEGRAL_9' }), { valida: false, errores: ['/version versión de contrato no admitida'] })
  for (const nada of [null, undefined, 'texto', 7]) {
    const resultado = await validarRespuestaPorContrato(nada)
    assert.equal(resultado.valida, false)
  }
  // INTEGRAL_1/2/3 siguen validándose con su propio esquema.
  for (const nombre of ['INTEGRAL_1', 'INTEGRAL_2', 'INTEGRAL_3']) assert.equal((await validarRespuestaPorContrato(FIXTURES[nombre]().respuesta)).valida, true, nombre)
  assert.equal((await validarRespuestaPorContrato(FIXTURES.INTEGRAL_5().respuesta)).valida, true)
})

test('ejecución sin respuesta JSON (fallida): se identifica por la versión registrada y no se valida', async () => {
  const { servicio, dir } = preparar()
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const creada = await ejecuciones.crear({ empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: {}, versiones: VERSIONES_LABORATORIO_IA, entrada: entradaEtapa2() } })
  const leida = await servicio.obtenerEjecucion(parametros(creada.ejecucionId))
  assert.deepEqual([leida.contrato.nombre, leida.contrato.origen], ['INTEGRAL_3', 'VERSIONES_GUARDADAS'])
  assert.equal('validacionEstructural' in leida.contrato, false)
})

test('sin efectos sobre el circuito actual: el contrato activo no cambió y el código nuevo no consulta a la IA ni ejecuta fórmulas', async () => {
  const fuentes = (await Promise.all([
    readFile(new URL('../src/domain/laboratorioIa/contratosLaboratorioIa.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/laboratorioIaContratosService.js', import.meta.url), 'utf8'),
  ])).map((fuente) => fuente.replace(/^\s*\/\/.*$/gm, '')).join('\n')
  assert.doesNotMatch(fuentes, /openai|crearCliente|responses\.create|writeFile|ejecutarDerivaciones|crearEjecutorDerivaciones|prepararCondicionesJs|node:vm|compras_/i)
  // El camino histórico de INTEGRAL_3 conserva sus versiones; la consulta vigente es INTEGRAL_5 (Etapa 2.4).
  assert.equal(VERSIONES_LABORATORIO_IA.respuesta, 'LABORATORIO_IA_INTEGRAL_3')
  assert.equal(VERSIONES_LABORATORIO_IA.entrada, 'LABORATORIO_IA_ENTRADA_1')
  assert.equal(identificarContratoEjecucion({ versiones: VERSIONES_LABORATORIO_IA }).estado, 'HISTORICO')
})

test('resolución de versión: con respuesta JSON manda sólo lo que declara; la registrada es fallback únicamente sin respuesta', () => {
  const registrada = { respuesta: 'LABORATORIO_IA_INTEGRAL_3' }
  const sinCapacidades = (contrato) => Object.values(contrato.soporte).every((valor) => valor === false)

  // El escenario reproducido: JSON {} con versión registrada INTEGRAL_3 no se identifica como INTEGRAL_3.
  const vacio = identificarContratoEjecucion({ respuestaOriginal: { json: {} }, versiones: registrada })
  assert.equal(vacio.estado, ESTADOS_CONTRATO.SIN_VERSION)
  assert.equal(vacio.version, null)
  assert.ok(sinCapacidades(vacio), 'ni visualización, ni derivaciones, ni reverificación, ni decisiones, ni validación')
  // Otras respuestas sin versión textual válida: lo registrado no se usa.
  for (const json of [{ version: null }, { version: 3 }, { version: '' }, { version: '   ' }, { version: {} }, [], 'texto', 7, false]) {
    const contrato = identificarContratoEjecucion({ respuestaOriginal: { json }, versiones: registrada })
    assert.equal(contrato.estado, ESTADOS_CONTRATO.SIN_VERSION, JSON.stringify(json))
    assert.ok(sinCapacidades(contrato), JSON.stringify(json))
  }

  // Sin respuesta JSON se conserva el fallback registrado.
  for (const respuestaOriginal of [undefined, null, { texto: 'no es JSON', json: null }, { texto: null }]) {
    const contrato = identificarContratoEjecucion({ respuestaOriginal, versiones: registrada })
    assert.deepEqual([contrato.nombre, contrato.estado, contrato.origen], ['INTEGRAL_3', ESTADOS_CONTRATO.HISTORICO, 'VERSIONES_GUARDADAS'])
  }
  assert.equal(identificarContratoEjecucion({ respuestaOriginal: null }).estado, ESTADOS_CONTRATO.SIN_VERSION)
  assert.equal(identificarContratoEjecucion({ respuestaOriginal: null, versiones: { respuesta: '' } }).estado, ESTADOS_CONTRATO.SIN_VERSION)

  // Versión válida declarada: conserva su comportamiento y tiene prioridad sobre la registrada.
  for (const nombre of ['INTEGRAL_1', 'INTEGRAL_2', 'INTEGRAL_3', 'INTEGRAL_5']) {
    const version = `LABORATORIO_IA_${nombre}`
    const contrato = identificarContratoEjecucion({ respuestaOriginal: { json: { version } }, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_9' } })
    assert.deepEqual([contrato.nombre, contrato.origen], [nombre, 'RESPUESTA'])
  }
  assert.equal(identificarContratoEjecucion({ respuestaOriginal: { json: { version: 'LABORATORIO_IA_INTEGRAL_1' } }, versiones: registrada }).nombre, 'INTEGRAL_1')

  // Versión textual desconocida: NO_ADMITIDO (aunque la registrada sea válida), sin capacidades.
  const desconocida = identificarContratoEjecucion({ respuestaOriginal: { json: { version: 'LABORATORIO_IA_INTEGRAL_9' } }, versiones: registrada })
  assert.deepEqual([desconocida.estado, desconocida.version, desconocida.origen], [ESTADOS_CONTRATO.NO_ADMITIDO, 'LABORATORIO_IA_INTEGRAL_9', 'RESPUESTA'])
  assert.ok(sinCapacidades(desconocida))
})

test('una respuesta sin versión no habilita visualización, derivaciones, reverificación ni decisiones en el servicio', async () => {
  const { servicio, guardar } = preparar()
  // Respuesta de INTEGRAL_3 completa en todo menos en su versión, con la versión INTEGRAL_3 registrada y una validación guardada "válida".
  const { version: _version, ...sinVersion } = FIXTURES.INTEGRAL_3().respuesta
  const guardada = await guardar('INTEGRAL_3', { respuesta: sinVersion, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_3' } })
  const antes = sha(guardada.archivo)
  const leida = await servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  assert.deepEqual([leida.contrato.estado, leida.contrato.version], ['SIN_VERSION', null])
  assert.ok(Object.values(leida.contrato.soporte).every((valor) => valor === false))
  assert.equal(leida.derivaciones, null, 'sin versión no se aplica el análisis de INTEGRAL_3')
  assert.equal(leida.contrato.validacionEstructural.valida, false, 'sin versión la estructura no es válida para ningún contrato')
  assert.deepEqual(leida.respuesta, sinVersion, 'la respuesta se devuelve sin tocar')
  await assert.rejects(servicio.reverificarEjecucion(parametros(guardada.ejecucionId)), (error) => error.status === 422)
  await assert.rejects(servicio.guardarDecisiones({ ...parametros(guardada.ejecucionId), usuarioId: 'u', cuerpo: { decisiones: {} } }), (error) => error.status === 409)
  const lista = await servicio.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA })
  assert.deepEqual(lista[0].contrato, { version: null, nombre: null, estado: 'SIN_VERSION' })
  assert.equal(sha(guardada.archivo), antes, 'ninguna de las operaciones modifica el archivo')

  // JSON vacío {} con la versión INTEGRAL_3 registrada (el caso de la auditoría).
  const vacia = await guardar('INTEGRAL_3', { respuesta: {}, validacion: { valida: true, errores: [] }, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_3' } })
  const leidaVacia = await servicio.obtenerEjecucion(parametros(vacia.ejecucionId))
  assert.equal(leidaVacia.contrato.estado, 'SIN_VERSION')
  assert.equal(leidaVacia.derivaciones, null)
  await assert.rejects(servicio.reverificarEjecucion(parametros(vacia.ejecucionId)), (error) => error.status === 422)
  await assert.rejects(servicio.guardarDecisiones({ ...parametros(vacia.ejecucionId), usuarioId: 'u', cuerpo: { decisiones: {} } }), (error) => error.status === 409)
})
