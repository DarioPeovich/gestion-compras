import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { evaluarRespuestaIntegral5 } from '../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'
import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { evaluarEjecucionIntegral5 } from '../src/services/laboratorioIaEvaluacionEconomicaService.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { DOCUMENTO_ID, contextoFactura, matchingFactura, respuestaCorrecta, respuestaCorrectaAnterior } from './helpers/laboratorioIaFactura.mjs'
import { entradaBebidas, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'
import { FILAS, componente, dato, entradaSintetica, operando, respuestaSintetica } from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — Etapa 2.3: evaluación económica INTEGRAL_5 al abrir el detalle de una ejecución guardada. Fixtures sintéticos
// existentes: sin IA, sin red; las condiciones JavaScript las ejecuta el evaluador existente en su proceso aislado.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const sha = (ruta) => createHash('sha256').update(readFileSync(ruta)).digest('hex')
const sinIA = () => { throw new Error('la IA no debe consultarse') }
const dbSoloLectura = () => new Proxy({}, { get: (_, tabla) => { throw new Error(`acceso no permitido: ${String(tabla)}`) } })
const parametros = (ejecucionId) => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, ejecucionId })
const caso = (evaluacion, ambito, destino) => evaluacion.casos.find((item) => item.ambito === ambito && item.destino === destino)

const preparar = () => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-eval5-'))
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const llamadas = []
  const servicio = crearLaboratorioIaInterpretacionService({
    contextoService: { obtenerContexto: async () => contextoFactura() },
    crearCliente: sinIA,
    obtenerConfig: sinIA,
    ejecuciones,
    evaluarIntegral5: async (parametrosEvaluacion) => { llamadas.push(1); return evaluarEjecucionIntegral5(parametrosEvaluacion) },
  })
  const guardar = async ({ entrada, respuesta, validacion = { valida: true, errores: [] }, versiones = {} }) => {
    const creada = await ejecuciones.crear({ empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: {}, versiones, entrada } })
    await ejecuciones.actualizar({
      empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: creada.ejecucionId,
      cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: { texto: JSON.stringify(respuesta), json: respuesta }, validacion, verificacion: null, metricas: null }),
    })
    return { ejecucionId: creada.ejecucionId, archivo: join(dir, EMPRESA, DOCUMENTO_ID, `${creada.ejecucionId}.json`), entrada, respuesta }
  }
  return { servicio, guardar, llamadas }
}
const guardarIntegral5 = (contexto, opciones = {}) => contexto.guardar({ entrada: entradaSintetica(), respuesta: respuestaSintetica(), ...opciones })

test('detalle de una ejecución INTEGRAL_5 guardada: se ejecutan las fórmulas originales y el resultado no se persiste', async () => {
  const contexto = preparar()
  const guardada = await guardarIntegral5(contexto)
  const antes = sha(guardada.archivo)
  const leida = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  const evaluacion = leida.evaluacionEconomica
  assert.equal(evaluacion.evaluada, true)
  assert.equal(evaluacion.version, 'LABORATORIO_IA_EVALUACION_INTEGRAL_5_1')
  assert.deepEqual(evaluacion.seleccion.SELECCION_CORRECTA, 9)
  assert.equal(evaluacion.matematica.resumen.exactas, 9)
  // Valores calculados por SES a partir de las fórmulas de la respuesta guardada (cantidad impresa × presentación, etc.).
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'cantidadFisica').valor), ['12', '12', '5'])
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'costoUnitarioFisico').valor), ['10', '12', '3.5'])
  assert.ok(evaluacion.casos.filter(({ ambito }) => ambito.startsWith('R')).every(({ valorReproducido, estado }) => valorReproducido === true && estado === 'APLICADA'))
  // Idéntico a invocar el evaluador existente: el servicio no agrega ni cambia economía.
  const directo = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta: respuestaSintetica() })
  const { diagnosticosDocumentales, comparacionesIa, ...resto } = evaluacion
  assert.deepEqual(resto, directo)
  assert.equal(Array.isArray(diagnosticosDocumentales), true)
  assert.ok(comparacionesIa.every(({ resultado }) => resultado === 'EXACTO'), 'con la respuesta coherente IA y SES coinciden de forma exacta')
  // Se devuelve sin persistir: el archivo del histórico no cambia y no contiene la evaluación.
  assert.equal(sha(guardada.archivo), antes)
  assert.equal(readFileSync(guardada.archivo, 'utf8').includes('evaluacionEconomica'), false)
  // Las fórmulas y condiciones originales siguen en la respuesta guardada, tal cual.
  assert.deepEqual(leida.respuesta, guardada.respuesta)
  assert.deepEqual(leida.entrada, guardada.entrada)
  assert.deepEqual(leida.contrato.soporte, {
    visualizacion: false, visualizacionIntegral5: true, derivaciones: false, reverificacion: false, decisiones: false, aprendizaje: false, validacionEstructural: true,
  })
  assert.equal(leida.derivaciones, null)
})

test('condiciones: se evalúan las condicionJs originales y quedan accesibles junto con sus datos', async () => {
  const contexto = preparar()
  const guardada = await guardarIntegral5(contexto)
  const { evaluacionEconomica: evaluacion } = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  assert.equal(evaluacion.condiciones.declaradas, 9)
  assert.equal(evaluacion.condiciones.ejecutables, 9)
  assert.deepEqual(evaluacion.condiciones.errores, [])
  assert.deepEqual(Object.keys(evaluacion.condiciones.evaluaciones).sort(), ['FALSA', 'VERDADERA'])
  const originales = guardada.respuesta.renglones.flatMap(({ derivaciones }) => derivaciones)
  const detalle = evaluacion.condiciones.detalle.find(({ derivacionId }) => derivacionId === 'R1.cantidadFisica')
  assert.equal(detalle.condicionJs, originales[0].condicionJs, 'texto original, sin reescribir')
  assert.deepEqual(caso(evaluacion, 'R1', 'cantidadFisica').condiciones, { 'R1.cantidadFisica': 'VERDADERA', 'R2.cantidadFisica': 'VERDADERA', 'R3.cantidadFisica': 'FALSA' })
})

test('contradicciones, pendientes y condiciones rechazadas se informan sin elegir ni corregir', async () => {
  const contexto = preparar()
  // Contradicción: la condición de la fórmula por unidad también vale en R1 y R2.
  const solapada = respuestaSintetica((respuesta) => {
    const cantidad = respuesta.renglones[2].derivaciones[0]
    cantidad.condicionJs = 'q !== null'
    cantidad.datosCondicion = [dato('q', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'NUMERO')]
  })
  const a = await guardarIntegral5(contexto, { respuesta: solapada })
  const contradiccion = (await contexto.servicio.obtenerEjecucion(parametros(a.ejecucionId))).evaluacionEconomica
  assert.equal(caso(contradiccion, 'R1', 'cantidadFisica').clasificacion, 'CONTRADICCION')
  assert.equal(caso(contradiccion, 'R1', 'cantidadFisica').estado, 'CONTRADICCION')
  assert.equal(caso(contradiccion, 'R1', 'cantidadFisica').valor, null)
  assert.equal(contradiccion.conversionSes.aplicados[0].cantidadSes.estado, 'NO_CONVERTIBLE')

  // Pendiente: sin presentación confirmada ninguna condición de R1 vale.
  const sinPresentacion = entradaSintetica()
  sinPresentacion.confirmadoPorOperador.renglones[0] = { numeroLinea: 1, articuloSesId: 101, modoFacturacion: null, unidadesPorPackConfirmadas: null }
  const b = await guardarIntegral5(contexto, { entrada: sinPresentacion })
  const pendiente = (await contexto.servicio.obtenerEjecucion(parametros(b.ejecucionId))).evaluacionEconomica
  assert.equal(caso(pendiente, 'R1', 'cantidadFisica').clasificacion, 'PENDIENTE')
  assert.equal(pendiente.conversionSes.conciliacion[0].resultado, 'NO_VERIFICABLE')

  // Condición que falla al evaluarse: queda como ERROR, la derivación no se aplica y el caso queda pendiente (no se inventa nada).
  const maliciosa = respuestaSintetica((respuesta) => { respuesta.renglones[2].derivaciones[0].condicionJs = "process.exit(1) || m === 'UNIDAD'" })
  const c = await guardarIntegral5(contexto, { respuesta: maliciosa })
  const rechazada = (await contexto.servicio.obtenerEjecucion(parametros(c.ejecucionId))).evaluacionEconomica
  assert.ok(rechazada.condiciones.errores.length > 0)
  assert.ok(rechazada.condiciones.errores.every(({ error }) => /ReferenceError/.test(error)))
  assert.equal(caso(rechazada, 'R3', 'cantidadFisica').estado, 'PENDIENTE')
  assert.equal(caso(rechazada, 'R3', 'cantidadFisica').condiciones['R3.cantidadFisica'], 'ERROR')
  assert.equal(caso(rechazada, 'R3', 'cantidadFisica').valor, null)
})

test('valor declarado por la IA distinto del calculado por SES: se informa la discrepancia y no se reemplaza', async () => {
  const contexto = preparar()
  const respuesta = respuestaSintetica((r) => { r.renglones[0].cantidadFisica = componente('99') })
  const guardada = await guardarIntegral5(contexto, { respuesta })
  const leida = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  const evaluacion = leida.evaluacionEconomica
  const r1 = caso(evaluacion, 'R1', 'cantidadFisica')
  assert.equal(r1.valor, '12', 'lo que calculan las fórmulas de la IA')
  assert.equal(r1.valorDeclaradoIa, '99', 'lo que la IA declaró')
  assert.deepEqual(evaluacion.comparacionesIa.find(({ ambito, destino }) => ambito === 'R1' && destino === 'cantidadFisica'), { ambito: 'R1', destino: 'cantidadFisica', valorSes: '12', valorIa: '99', resultado: 'DIFERENCIA', diferencia: '-87', tolerancia: '0.5' })
  assert.equal(evaluacion.comparacionesIa.find(({ ambito, destino }) => ambito === 'R2' && destino === 'cantidadFisica').resultado, 'EXACTO')
  assert.deepEqual(evaluacion.matematica.noExactas.map(({ clave, estado }) => [clave, estado]), [['renglón 1: cantidadFisica', 'DIFERENCIA']])
  assert.equal(leida.respuesta.renglones[0].cantidadFisica.valor, '99', 'la respuesta original no se corrige')
  // El resto de los renglones sigue coincidiendo.
  assert.equal(caso(evaluacion, 'R2', 'cantidadFisica').valorReproducido, true)
})

test('diagnósticos documentales por renglón: las comprobaciones del verificador SES, sin cambiar su lógica', async () => {
  const contexto = preparar()
  const guardada = await guardarIntegral5(contexto)
  const { evaluacionEconomica: evaluacion } = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  assert.deepEqual(evaluacion.diagnosticosDocumentales.map(({ numeroLinea }) => numeroLinea), [1, 2, 3])
  for (const { comprobaciones } of evaluacion.diagnosticosDocumentales) {
    assert.ok(comprobaciones.length > 0)
    for (const comprobacion of comprobaciones) {
      assert.deepEqual(Object.keys(comprobacion), ['codigo', 'resultado', 'detalle', 'esperado', 'informado', 'diferencia', 'tolerancia', 'criterio'])
    }
  }
  const neto = evaluacion.diagnosticosDocumentales[0].comprobaciones.find(({ codigo }) => codigo === 'NETO_DESDE_COSTO')
  assert.equal(neto.resultado, 'OK')
  assert.equal(evaluacion.conciliacion.estado, 'CON_DISCREPANCIAS', 'conciliación global tal como la informa el evaluador')
})

test('conversión a magnitudes SES con distintos PackVenta (null = 1; inválido no convierte)', async () => {
  const contexto = preparar()
  const filas = [[1, 'PACK', 6, '2', '60.00', '120.00', null], [2, 'PACK', 12, '1', '144.00', '144.00', '6'], [3, 'UNIDAD', null, '5', '3.50', '17.50', '12'], [4, 'UNIDAD', null, '1', '10.00', '10.00', '0']]
  const guardada = await contexto.guardar({ entrada: entradaSintetica(filas), respuesta: respuestaSintetica(undefined, filas) })
  const { evaluacionEconomica: evaluacion } = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  const [r1, r2, r3, r4] = evaluacion.conversionSes.aplicados
  assert.deepEqual([r1.packVentaEfectivo, r1.packVentaNullComoUno, r1.cantidadSes.valor, r1.precioCostoUnitarioSes.valor], ['1', true, '12', '10'])
  assert.deepEqual([r2.packVentaEfectivo, r2.cantidadSes.valor, r2.precioCostoUnitarioSes.valor], ['6', '2', '72'])
  assert.equal(r3.packVentaEfectivo, '12')
  assert.match(r3.cantidadSes.valor, /^0.41666/)
  assert.equal(r3.precioCostoUnitarioSes.valor, '42')
  assert.equal(r3.cantidadSes.estado, 'CONVERTIDO')
  assert.equal(r4.cantidadSes.estado, 'NO_CONVERTIBLE')
  assert.equal(r4.cantidadSes.motivo, 'PACK_VENTA_INVALIDO')
  assert.equal(evaluacion.conversionSes.conciliacion[3].resultado, 'NO_VERIFICABLE')
  // La conversión no usa PackCompra (99 en el maestro).
  assert.ok(evaluacion.conversionSes.aplicados.every(({ packVentaEfectivo }) => packVentaEfectivo !== '99'))
})

test('respuestas y entradas inválidas se rechazan antes de ejecutar nada', async () => {
  const contexto = preparar()
  // Respuesta estructuralmente inválida.
  const invalida = respuestaSintetica((r) => { r.renglones[0].numeroLinea = 'uno' })
  const a = await guardarIntegral5(contexto, { respuesta: invalida, validacion: { valida: false, errores: ['x'] } })
  const leidaInvalida = await contexto.servicio.obtenerEjecucion(parametros(a.ejecucionId))
  assert.deepEqual([leidaInvalida.evaluacionEconomica.evaluada, leidaInvalida.evaluacionEconomica.motivo], [false, 'RESPUESTA_INVALIDA'])
  assert.ok(leidaInvalida.evaluacionEconomica.errores.length > 0)
  assert.equal('casos' in leidaInvalida.evaluacionEconomica, false, 'no se ejecutó ninguna fórmula')
  assert.equal('condiciones' in leidaInvalida.evaluacionEconomica, false)
  // Entrada que no es ENTRADA_2 (la de la Etapa 2).
  const entradaEtapa2 = construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching: matchingFactura() })
  const b = await guardarIntegral5(contexto, { entrada: entradaEtapa2 })
  const leidaEntrada = await contexto.servicio.obtenerEjecucion(parametros(b.ejecucionId))
  assert.deepEqual([leidaEntrada.evaluacionEconomica.evaluada, leidaEntrada.evaluacionEconomica.motivo], [false, 'ENTRADA_NO_ES_ENTRADA_2'])
  assert.match(leidaEntrada.evaluacionEconomica.mensaje, /LABORATORIO_IA_ENTRADA_1/)
  assert.equal('casos' in leidaEntrada.evaluacionEconomica, false)
  // Servicio de evaluación directo: sin validación o con una inválida, tampoco.
  assert.equal((await evaluarEjecucionIntegral5({ entrada: entradaSintetica(), respuesta: respuestaSintetica(), validacion: null })).evaluada, false)
  // Una excepción del evaluador no deja un resultado parcial.
  const rota = await evaluarEjecucionIntegral5({ entrada: entradaSintetica(), respuesta: { ...respuestaSintetica(), renglones: [{ numeroLinea: 1 }] }, validacion: { valida: true, errores: [] } })
  assert.equal(rota.evaluada, false)
})

test('la entrada y la respuesta originales no se modifican al evaluar', async () => {
  const entrada = entradaSintetica()
  const respuesta = respuestaSintetica()
  const copiaEntrada = structuredClone(entrada)
  const copiaRespuesta = structuredClone(respuesta)
  const evaluacion = await evaluarEjecucionIntegral5({ entrada, respuesta, validacion: { valida: true, errores: [] } })
  assert.equal(evaluacion.evaluada, true)
  assert.equal(evaluacion.entradasIntactas, true)
  assert.deepEqual(entrada, copiaEntrada)
  assert.deepEqual(respuesta, copiaRespuesta)
})

test('la evaluación ocurre sólo al abrir el detalle INTEGRAL_5: nunca al listar y nunca para INTEGRAL_1/2/3', async () => {
  const contexto = preparar()
  const v5 = await guardarIntegral5(contexto)
  const entradaEtapa2 = construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching: matchingFactura() })
  const historicas = [
    await contexto.guardar({ entrada: entradaEtapa2, respuesta: respuestaCorrectaAnterior() }),
    await contexto.guardar({ entrada: entradaEtapa2, respuesta: respuestaCorrecta() }),
    await contexto.guardar({ entrada: entradaBebidas(), respuesta: respuestaBebidas() }),
  ]
  const lista = await contexto.servicio.listarEjecuciones({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA })
  assert.equal(lista.length, 4)
  assert.equal(contexto.llamadas.length, 0, 'listar no evalúa')
  assert.ok(lista.every((item) => !('evaluacionEconomica' in item)))
  for (const historica of historicas) {
    const antes = sha(historica.archivo)
    const leida = await contexto.servicio.obtenerEjecucion(parametros(historica.ejecucionId))
    assert.equal('evaluacionEconomica' in leida, false)
    assert.equal(sha(historica.archivo), antes)
  }
  assert.equal(contexto.llamadas.length, 0, 'abrir una ejecución histórica no evalúa')
  await contexto.servicio.obtenerEjecucion(parametros(v5.ejecucionId))
  assert.equal(contexto.llamadas.length, 1, 'abrir el detalle INTEGRAL_5 evalúa una vez')
  // Reverificación histórica y decisiones siguen deshabilitadas para INTEGRAL_5.
  await assert.rejects(contexto.servicio.reverificarEjecucion(parametros(v5.ejecucionId)), (error) => error.status === 422)
  await assert.rejects(contexto.servicio.guardarDecisiones({ ...parametros(v5.ejecucionId), usuarioId: 'u', cuerpo: { decisiones: {} } }), (error) => error.status === 409)
})

test('SES ejecuta literalmente la fórmula de la IA: una fórmula distinta da otro valor (diferencia) y una no ejecutable queda pendiente, sin corregirlas', async () => {
  const contexto = preparar()
  const q = operando('q', 'COLUMNA_DOCUMENTAL', { numeroLinea: 3, ordenColumna: 2 }, 'CANTIDAD_DOCUMENTAL', '5')
  const duplicada = respuestaSintetica((r) => { r.renglones[2].derivaciones[0].formula = 'q + q'; r.renglones[2].derivaciones[0].operandos = [q] })
  const a = await guardarIntegral5(contexto, { respuesta: duplicada })
  const { evaluacionEconomica: distinta } = await contexto.servicio.obtenerEjecucion(parametros(a.ejecucionId))
  const r3 = caso(distinta, 'R3', 'cantidadFisica')
  assert.equal(r3.valor, '10', 'la fórmula de la IA dice q + q')
  assert.equal(r3.valorDeclaradoIa, '5')
  assert.equal(distinta.comparacionesIa.find(({ ambito, destino }) => ambito === 'R3' && destino === 'cantidadFisica').resultado, 'DIFERENCIA')

  const conLiteral = respuestaSintetica((r) => { r.renglones[2].derivaciones[0].formula = 'q * 2'; r.renglones[2].derivaciones[0].operandos = [q] })
  const b = await guardarIntegral5(contexto, { respuesta: conLiteral })
  const { evaluacionEconomica: noEjecutable } = await contexto.servicio.obtenerEjecucion(parametros(b.ejecucionId))
  const pendiente = caso(noEjecutable, 'R3', 'cantidadFisica')
  assert.equal(pendiente.estado, 'PENDIENTE')
  assert.equal(pendiente.valor, null)
  assert.match(pendiente.motivo, /EXPRESION_NO_ADMITIDA/)
  assert.equal(noEjecutable.comparacionesIa.find(({ ambito, destino }) => ambito === 'R3' && destino === 'cantidadFisica').resultado, 'NO_COMPARABLE')
  assert.deepEqual(noEjecutable.matematica.noExactas.map(({ estado }) => estado), ['NO_REPRODUCIBLE'])
})

test('los datos de FILAS del fixture siguen siendo los de la prueba existente', () => {
  assert.equal(FILAS.length, 3)
})

test('comparación IA/SES con el veredicto original del ejecutor: 100 / 6 declarado como 16.67 es POR_REDONDEO, no una discrepancia', async () => {
  const contexto = preparar()
  const dividida = respuestaSintetica((r) => {
    const cantidad = r.renglones[2].derivaciones[0]
    cantidad.formula = 'a / b'
    cantidad.operandos = [operando('a', 'CONSTANTE', {}, 'FACTOR', '100'), operando('b', 'CONSTANTE', {}, 'FACTOR', '6')]
    r.renglones[2].cantidadFisica = componente('16.67')
  })
  const guardada = await guardarIntegral5(contexto, { respuesta: dividida })
  const { evaluacionEconomica: evaluacion } = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  const r3 = caso(evaluacion, 'R3', 'cantidadFisica')
  assert.match(r3.valor, /^16\.6666666666/, 'SES ejecuta 100 / 6 con la precisión del ejecutor')
  assert.equal(r3.valorDeclaradoIa, '16.67')
  const comparacion = evaluacion.comparacionesIa.find(({ ambito, destino }) => ambito === 'R3' && destino === 'cantidadFisica')
  assert.equal(comparacion.resultado, 'POR_REDONDEO', 'el veredicto del ejecutor, sin reinterpretarlo')
  assert.equal(comparacion.tolerancia, '0.005', 'media unidad del último decimal declarado (política existente)')
  assert.match(comparacion.diferencia, /^-0\.0033/)
  assert.equal(evaluacion.matematica.resumen.porRedondeo, 1, 'coincide con el resumen del evaluador')
  assert.deepEqual(evaluacion.matematica.noExactas, [], 'el redondeo no es una discrepancia')
  assert.equal(evaluacion.comparacionesIa.filter(({ resultado }) => resultado === 'DIFERENCIA').length, 0)
})

test('las comparaciones reutilizan la clasificación del ejecutor: sus conteos coinciden con el resumen del evaluador y distinguen exacto, redondeo, discrepancia y no comparable', async () => {
  const contexto = preparar()
  const mezcla = respuestaSintetica((r) => {
    const q = operando('q', 'COLUMNA_DOCUMENTAL', { numeroLinea: 3, ordenColumna: 2 }, 'CANTIDAD_DOCUMENTAL', '5')
    const cantidad = r.renglones[2].derivaciones[0]
    cantidad.formula = 'a / b'
    cantidad.operandos = [operando('a', 'CONSTANTE', {}, 'FACTOR', '100'), operando('b', 'CONSTANTE', {}, 'FACTOR', '6')]
    r.renglones[2].cantidadFisica = componente('16.67')
    r.renglones[0].cantidadFisica = componente('99')
    const costo = r.renglones[2].derivaciones[1]
    costo.formula = 'q * 2'
    costo.operandos = [q]
  })
  const guardada = await guardarIntegral5(contexto, { respuesta: mezcla })
  const { evaluacionEconomica: evaluacion } = await contexto.servicio.obtenerEjecucion(parametros(guardada.ejecucionId))
  const cuenta = (resultado) => evaluacion.comparacionesIa.filter((item) => item.resultado === resultado).length
  const resumen = evaluacion.matematica.resumen
  assert.equal(cuenta('POR_REDONDEO'), resumen.porRedondeo)
  assert.equal(cuenta('PRECISION_INTERMEDIA'), resumen.precisionIntermedia)
  assert.equal(cuenta('DIFERENCIA'), resumen.DIFERENCIA)
  assert.equal(cuenta('EXACTO'), resumen.exactas)
  assert.equal(cuenta('NO_COMPARABLE'), resumen.NO_REPRODUCIBLE, 'la no reproducible es no comparable; las demás tienen veredicto')
  assert.deepEqual([cuenta('EXACTO'), cuenta('POR_REDONDEO'), cuenta('DIFERENCIA'), cuenta('NO_COMPARABLE')], [resumen.exactas, 1, 1, 1])
  assert.equal(evaluacion.comparacionesIa.length, evaluacion.casos.length)
})

test('derivaciones del pie: se ejecutan las fórmulas originales y su comparación usa el veredicto del ejecutor (exacto o por redondeo)', async () => {
  const { entradaConPie, respuestaConPie } = await import('./helpers/laboratorioIaIntegral5Pie.mjs')
  const contexto = preparar()
  const exacta = await contexto.guardar({ entrada: entradaConPie(), respuesta: respuestaConPie() })
  const { evaluacionEconomica: a } = await contexto.servicio.obtenerEjecucion(parametros(exacta.ejecucionId))
  const pie = a.casos.filter(({ ambito }) => ambito === 'PIE')
  assert.deepEqual(pie.map(({ destino, estado, valor, valorDeclaradoIa }) => [destino, estado, valor, valorDeclaradoIa]), [
    ['PIE.tributosGlobalesExtraidos:0', 'APLICADA', '2100', '2100.00'],
    ['PIE.tributosGlobalesExtraidos:1', 'APLICADA', '28.15', '28.15'],
  ])
  assert.deepEqual(a.comparacionesIa.filter(({ ambito }) => ambito === 'PIE').map(({ resultado }) => resultado), ['EXACTO', 'EXACTO'])
  // La fórmula del pie sigue en la respuesta guardada, tal cual.
  const guardadas = exacta.respuesta.pie.derivaciones.map(({ formula }) => formula)
  assert.deepEqual(guardadas, ['IMP_INT_PIE', 'redondear(SUBTOTAL * ALICUOTA / CIEN, 2)'])

  const redondeada = await contexto.guardar({ entrada: entradaConPie(), respuesta: respuestaConPie({ percepcionDeclarada: '28.2' }) })
  const { evaluacionEconomica: b } = await contexto.servicio.obtenerEjecucion(parametros(redondeada.ejecucionId))
  const percepcion = b.comparacionesIa.find(({ ambito, destino }) => ambito === 'PIE' && destino === 'PIE.tributosGlobalesExtraidos:1')
  assert.equal(percepcion.resultado, 'POR_REDONDEO')
  assert.equal(percepcion.valorSes, '28.15')
  assert.equal(percepcion.valorIa, '28.2')

  const distinta = await contexto.guardar({ entrada: entradaConPie(), respuesta: respuestaConPie({ percepcionDeclarada: '30.00' }) })
  const { evaluacionEconomica: c } = await contexto.servicio.obtenerEjecucion(parametros(distinta.ejecucionId))
  assert.equal(c.comparacionesIa.find(({ ambito, destino }) => ambito === 'PIE' && destino === 'PIE.tributosGlobalesExtraidos:1').resultado, 'DIFERENCIA')
})
