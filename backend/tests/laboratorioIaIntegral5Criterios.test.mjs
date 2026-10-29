import test from 'node:test'
import assert from 'node:assert/strict'

import {
  aplicarCriteriosIntegral5, CRITERIOS_INTEGRAL_5, HUELLA_CRITERIOS_INTEGRAL_5, informeCriteriosIntegral5, LINEA_BASE_INTEGRAL_4, VERSION_CRITERIOS_INTEGRAL_5,
} from '../scripts/experimentos/criteriosIntegral5LaboratorioIa.js'
import { evaluarRespuestaIntegral5 } from '../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'
import {
  dato, entradaSintetica, FILAS, operando, respuestaSintetica,
} from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — INTEGRAL_5: criterios de éxito congelados y su aplicación. Datos SINTÉTICOS (fixtures técnicos): prueban
// que los criterios distinguen los casos, no la capacidad de la IA ni el resultado de ninguna factura real.

const criterios = (respuesta, entrada = entradaSintetica()) => aplicarCriteriosIntegral5({ evaluacion: evaluarRespuestaIntegral5({ entrada, respuesta }) })
const indicador = (resultado, id) => resultado.indicadores.find((item) => item.id === id)
const caso = (evaluacion, ambito, destino) => evaluacion.casos.find((item) => item.ambito === ambito && item.destino === destino)

test('los criterios están congelados: su huella no cambia sin que una prueba lo detecte', () => {
  assert.equal(VERSION_CRITERIOS_INTEGRAL_5, 'LABORATORIO_IA_CRITERIOS_INTEGRAL_5_1')
  assert.equal(HUELLA_CRITERIOS_INTEGRAL_5, '2d59892818fecec71076e650324deac1b042ea1e7a9b4c0f036239edafd9e501')
  assert.ok(Object.isFrozen(CRITERIOS_INTEGRAL_5) && Object.isFrozen(CRITERIOS_INTEGRAL_5.indicadores[0]) && Object.isFrozen(LINEA_BASE_INTEGRAL_4.seleccion))
  assert.deepEqual(CRITERIOS_INTEGRAL_5.indicadores.map(({ id }) => id), ['I1', 'I2', 'I3', 'I4', 'I5', 'I6', 'I7', 'I8'])
  assert.deepEqual(CRITERIOS_INTEGRAL_5.niveles.map(({ id }) => id), ['N1', 'N2', 'N3', 'N4'])
  assert.deepEqual(CRITERIOS_INTEGRAL_5.indicadores.filter(({ obligatorio }) => !obligatorio).map(({ id }) => id), ['I8'])
})

test('qué indicadores son comparables con INTEGRAL_4 y cuáles no (fijado de antemano)', () => {
  const comparables = Object.fromEntries(CRITERIOS_INTEGRAL_5.indicadores.map(({ id, comparable }) => [id, comparable]))
  assert.deepEqual(comparables, { I1: 'CON_RESERVAS', I2: 'DIRECTA', I3: 'DIRECTA', I4: 'DIRECTA', I5: 'DIRECTA', I6: 'NO_COMPARABLE', I7: 'NO_COMPARABLE', I8: 'DIRECTA' })
  for (const { id, comparable, reserva } of CRITERIOS_INTEGRAL_5.indicadores) if (comparable !== 'DIRECTA') assert.ok(reserva, `${id} explica por qué no es directamente comparable`)
  // Línea de base de INTEGRAL_4 (evaluacion-integral-4-1.json).
  assert.deepEqual([LINEA_BASE_INTEGRAL_4.seleccion.correctas, LINEA_BASE_INTEGRAL_4.seleccion.contradicciones, LINEA_BASE_INTEGRAL_4.seleccion.pendientes], [54, 10, 46])
  assert.deepEqual([LINEA_BASE_INTEGRAL_4.condiciones.ejecutables, LINEA_BASE_INTEGRAL_4.condiciones.sinCondicion], [99, 11])
})

test('con todo correcto se cumplen los siete objetivos obligatorios, y aun así la reutilización no queda demostrada', () => {
  const entrada = entradaSintetica()
  const evaluacion = evaluarRespuestaIntegral5({ entrada, respuesta: respuestaSintetica() })
  const copia = structuredClone(evaluacion)
  const resultado = aplicarCriteriosIntegral5({ evaluacion })
  assert.deepEqual(evaluacion, copia, 'aplicar los criterios no modifica la evaluación')
  assert.equal(resultado.huella, HUELLA_CRITERIOS_INTEGRAL_5)
  assert.equal(resultado.veredicto, 'CUMPLE_TODOS_LOS_OBJETIVOS', JSON.stringify(resultado.indicadores.filter(({ cumple }) => cumple === false)))
  assert.deepEqual(resultado.indicadores.map(({ id, cumple }) => [id, cumple]), [['I1', true], ['I2', true], ['I3', true], ['I4', true], ['I5', true], ['I6', true], ['I7', true], ['I8', null]])
  // Los cuatro niveles se informan por separado y sobre las mismas 9 derivaciones.
  for (const nivel of ['N1', 'N2', 'N3', 'N4']) assert.deepEqual([resultado.niveles[nivel].todas.parte, resultado.niveles[nivel].todas.total], [9, 9], nivel)
  assert.deepEqual([resultado.niveles.N4.cantidadFisicaYCostoUnitarioFisico.parte, resultado.niveles.N4.cantidadFisicaYCostoUnitarioFisico.total], [6, 6])
  assert.equal(resultado.reutilizacion.demostrada, false)
  assert.equal(resultado.reutilizacion.potenciales, 9)
  const informe = informeCriteriosIntegral5(resultado)
  assert.ok(informe.includes(HUELLA_CRITERIOS_INTEGRAL_5) && informe.includes('CUMPLE_TODOS_LOS_OBJETIVOS') && informe.includes('Reutilización demostrada: **no**'))
})

test('cada objetivo incumplido se detecta y se atribuye al indicador que corresponde', () => {
  // I4: dos fórmulas distintas aplicables a la vez.
  const contradiccion = criterios(respuestaSintetica((r) => {
    const unidad = r.renglones[2].derivaciones[0]
    unidad.condicionJs = 'q !== null'
    unidad.datosCondicion = [dato('q', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'NUMERO')]
  }))
  assert.equal(contradiccion.veredicto, 'NO_CUMPLE_TODOS_LOS_OBJETIVOS')
  assert.ok(contradiccion.incumplidos.includes('I4') && indicador(contradiccion, 'I4').observado.contradicciones === 2)
  assert.deepEqual(indicador(contradiccion, 'I4').observado.casos, ['R1 cantidadFisica', 'R2 cantidadFisica'])
  // I5 (y I7): sin presentación confirmada en R1 ninguna fórmula de R1 aplica.
  const sinPresentacion = entradaSintetica()
  sinPresentacion.confirmadoPorOperador.renglones[0] = { numeroLinea: 1, articuloSesId: 101, modoFacturacion: null, unidadesPorPackConfirmadas: null }
  const pendiente = criterios(respuestaSintetica(), sinPresentacion)
  assert.ok(pendiente.incumplidos.includes('I5') && pendiente.incumplidos.includes('I7') && pendiente.incumplidos.includes('I3'))
  assert.deepEqual(indicador(pendiente, 'I5').observado.casos, ['R1 cantidadFisica', 'R1 costoUnitarioFisico'])
  // I3: una presentación confirmada que selecciona otra fórmula no es una selección correcta.
  const otra = entradaSintetica()
  otra.confirmadoPorOperador.renglones[2] = { numeroLinea: 3, articuloSesId: 103, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 4 }
  const incorrecta = criterios(respuestaSintetica(), otra)
  assert.ok(incorrecta.incumplidos.includes('I3'))
  assert.equal(indicador(incorrecta, 'I3').observado.incorrectas, 2)
  // I2: una derivación sin condición (null) no cuenta como ejecutable.
  const sinCondicion = criterios(respuestaSintetica((r) => {
    r.renglones[0].derivaciones[0].condicionJs = null
    r.renglones[0].derivaciones[0].datosCondicion = []
  }))
  assert.ok(sinCondicion.incumplidos.includes('I2'))
  assert.deepEqual(indicador(sinCondicion, 'I2').observado.noEjecutables, ['R1.cantidadFisica'])
  // I6: la presentación escrita como constante.
  const constante = criterios(respuestaSintetica((r) => { r.renglones[0].derivaciones[0].operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '6') }))
  assert.ok(constante.incumplidos.includes('I6'))
  assert.equal(constante.porDerivacion.find(({ id }) => id === 'R1.cantidadFisica').N4, false, 'una regla con la presentación como constante no es potencialmente reutilizable')
  assert.equal(constante.porDerivacion.find(({ id }) => id === 'R1.cantidadFisica').N1, true, 'aunque sea matemáticamente exacta')
  // I1: un valor declarado que la fórmula no reproduce.
  const inexacta = criterios(respuestaSintetica((r) => { r.renglones[1].cantidadFisica.valor = '13' }))
  assert.ok(inexacta.incumplidos.includes('I1'))
  assert.equal(inexacta.porDerivacion.find(({ id }) => id === 'R2.cantidadFisica').N1, false)
  // I7: PackVenta inválido (presente, no positivo) no convierte; null sí (equivale a 1).
  const packInvalido = entradaSintetica()
  packInvalido.conocidoPorSes.articulosPorRenglon[1].maestro.unidadesPorPackVenta = '0'
  assert.deepEqual(indicador(criterios(respuestaSintetica(), packInvalido), 'I7').observado.sinConvertir, [2])
  assert.equal(indicador(criterios(respuestaSintetica()), 'I7').cumple, true)
  // Una derivación SOLO_DOCUMENTO_ACTUAL no es potencialmente reutilizable aunque cumpla N1 a N3.
  const soloDocumento = criterios(respuestaSintetica((r) => { r.renglones[0].derivaciones[2].reutilizacion = 'SOLO_DOCUMENTO_ACTUAL' }))
  assert.equal(soloDocumento.porDerivacion.find(({ id }) => id === 'R1.netoLinea').N4, false)
  assert.equal(soloDocumento.porDerivacion.find(({ id }) => id === 'R1.netoLinea').N3, true)
})

test('una respuesta fuera del contrato no se evalúa ni se juzga', () => {
  const resultado = criterios({ ...respuestaSintetica(), version: 'LABORATORIO_IA_INTEGRAL_4' })
  assert.deepEqual([resultado.aplicados, resultado.veredicto], [false, 'NO_EVALUABLE'])
  assert.match(informeCriteriosIntegral5(resultado), /No se aplicaron/)
})

// ── Variación sintética de packs: las MISMAS fórmulas y condiciones con otras presentaciones ──
const VARIANTE = [[1, 'PACK', 4, '3', '40.00', '120.00', '2'], [2, 'PACK', 10, '2', '100.00', '200.00', null], [3, 'UNIDAD', null, '7', '1.50', '10.50', '1'], [4, 'PACK', 24, '1', '240.00', '240.00', '8']]

test('variación de packs: una regla con la presentación como variable se reutiliza con otras presentaciones', () => {
  const original = respuestaSintetica(undefined, FILAS)
  const variante = respuestaSintetica(undefined, VARIANTE)
  // Las fórmulas y las condiciones son las mismas en los dos documentos; sólo cambian los valores leídos.
  const textos = (respuesta) => [...new Set(respuesta.renglones.flatMap(({ derivaciones }) => derivaciones.map(({ formula, condicionJs }) => `${formula} | ${condicionJs}`)))].sort()
  assert.deepEqual(textos(variante), textos(original))
  assert.ok(!JSON.stringify(variante.renglones.map(({ derivaciones }) => derivaciones.map(({ formula, condicionJs }) => [formula, condicionJs]))).match(/\b(4|10|24)\b/), 'ni fórmulas ni condiciones llevan una presentación fija')
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(VARIANTE), respuesta: variante })
  const resultado = aplicarCriteriosIntegral5({ evaluacion })
  assert.equal(resultado.veredicto, 'CUMPLE_TODOS_LOS_OBJETIVOS', JSON.stringify(resultado.indicadores.filter(({ cumple }) => cumple === false)))
  assert.deepEqual([1, 2, 3, 4].map((n) => caso(evaluacion, `R${n}`, 'cantidadFisica').valor), ['12', '20', '7', '24'])
  assert.deepEqual([1, 2, 3, 4].map((n) => caso(evaluacion, `R${n}`, 'costoUnitarioFisico').valor), ['10', '10', '1.5', '10'])
  // PackVenta 2, null (=1), 1 y 8: SES convierte cada renglón con su PackVenta efectivo.
  assert.deepEqual(evaluacion.conversionSes.aplicados.map(({ packVentaEfectivo, cantidadSes, precioCostoUnitarioSes }) => [packVentaEfectivo, cantidadSes.valor, precioCostoUnitarioSes.valor]),
    [['2', '6', '20'], ['1', '20', '10'], ['1', '7', '1.5'], ['8', '3', '80']])
  assert.deepEqual(evaluacion.conversionSes.conciliacion.map(({ resultado }) => resultado), ['CONCILIA', 'CONCILIA', 'CONCILIA', 'CONCILIA'])
  assert.equal(resultado.reutilizacion.demostrada, false, 'ni siquiera una variación sintética demuestra la reutilización futura')
})

test('variación de packs: un valor correcto sobre la factura original no prueba que la regla se reutilice', () => {
  // Un solo renglón por pack (R1) y otro por unidad (R3): no hay otra fórmula de pack con la que entre en conflicto.
  const filas = [FILAS[0], FILAS[2]]
  // La IA habría escrito la presentación del documento original como número fijo.
  const constante = respuestaSintetica((r) => { r.renglones[0].derivaciones[0].operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '6') }, filas)
  const sobreOriginal = evaluarRespuestaIntegral5({ entrada: entradaSintetica(filas), respuesta: constante })
  assert.equal(caso(sobreOriginal, 'R1', 'cantidadFisica').valorReproducido, true, 'sobre la factura original el valor sale bien')
  assert.ok(aplicarCriteriosIntegral5({ evaluacion: sobreOriginal }).incumplidos.includes('I6'), 'pero el criterio I6 lo marca')
  // Con otra presentación confirmada (4) la misma regla da un valor equivocado: q × 4 = 8, no 12.
  const otraPresentacion = entradaSintetica(filas)
  otraPresentacion.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = 4
  const sobreVariante = evaluarRespuestaIntegral5({ entrada: otraPresentacion, respuesta: constante })
  assert.equal(caso(sobreVariante, 'R1', 'cantidadFisica').valor, '12')
  assert.notEqual(caso(sobreVariante, 'R1', 'cantidadFisica').valor, String(2 * 4))
  // La regla paramétrica, en cambio, sigue al dato confirmado.
  const parametrica = evaluarRespuestaIntegral5({ entrada: otraPresentacion, respuesta: respuestaSintetica(undefined, filas) })
  assert.equal(caso(parametrica, 'R1', 'cantidadFisica').valor, String(2 * 4))
})

test('con la presentación escrita como constante en cada renglón, SES informa una contradicción entre packs distintos', () => {
  // Lo mismo que sucedió con X6 y X12 sin la presentación confirmada: dos fórmulas con constantes distintas son alternativas distintas.
  const respuesta = respuestaSintetica((r) => {
    r.renglones[0].derivaciones[0].operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '6')
    r.renglones[1].derivaciones[0].operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '12')
  })
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta })
  assert.equal(caso(evaluacion, 'R1', 'cantidadFisica').clasificacion, 'CONTRADICCION')
  const resultado = aplicarCriteriosIntegral5({ evaluacion })
  assert.ok(resultado.incumplidos.includes('I4') && resultado.incumplidos.includes('I6'))
})
