import test from 'node:test'
import assert from 'node:assert/strict'

import { adaptarParaEjecucionIntegral5, evaluarRespuestaIntegral5, informeIntegral5 } from '../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'
import {
  columna, dato, derivacion, entradaSintetica, modo, operando, respuestaSintetica,
} from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — INTEGRAL_5: ejecución, condiciones, selección y conversión a magnitudes SES sobre una factura SINTÉTICA
// (tests/helpers/laboratorioIaIntegral5Sintetica.mjs). Las fórmulas y condiciones son FIXTURES TÉCNICOS: prueban las
// conexiones (origen PRESENTACION_CONFIRMADA, selección y conversión); no demuestran ninguna capacidad de la IA ni éxito
// económico alguno, y no corresponden a ninguna factura ni proveedor reales.

const caso = (evaluacion, ambito, destino) => evaluacion.casos.find((item) => item.ambito === ambito && item.destino === destino)

test('la presentación confirmada llega al maestro de la copia de ejecución, sin mezclarse con PackVenta ni PackCompra', () => {
  const entrada = entradaSintetica()
  const original = structuredClone(entrada)
  const { entradaEjecucion, respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta: respuestaSintetica() })
  assert.deepEqual(entrada, original, 'la entrada recibida no se modifica')
  const maestros = entradaEjecucion.conocidoPorSes.articulosPorRenglon.map(({ maestro }) => maestro)
  assert.deepEqual(maestros.map((m) => [m.modoFacturacion, m.unidadesPorPackConfirmadas]), [['PACK', 6], ['PACK', 12], ['UNIDAD', null]])
  assert.deepEqual(maestros.map((m) => [m.unidadesPorPackVenta, m.unidadesPorPackCompra]), [[null, '99'], ['6', '99'], ['1', '99']])
  const operandoU = respuestaEjecucion.renglones[0].derivaciones[0].operandos[1]
  assert.deepEqual([operandoU.origen, operandoU.referencia.campoMaestro, 'campoPresentacion' in operandoU.referencia], ['DATO_MAESTRO_SES', 'unidadesPorPackConfirmadas', false])
  assert.ok('cantidadSes' in respuestaEjecucion.renglones[0] && !('cantidadFisica' in respuestaEjecucion.renglones[0]))
  // Una confirmación de otro artículo SES no se usa.
  entrada.confirmadoPorOperador.renglones[0].articuloSesId = 999
  assert.equal(adaptarParaEjecucionIntegral5({ entrada, respuesta: respuestaSintetica() }).entradaEjecucion.conocidoPorSes.articulosPorRenglon[0].maestro.modoFacturacion, null)
})

test('fórmulas y condiciones con la presentación confirmada: una sola fórmula por renglón y valores reproducidos', () => {
  const entrada = entradaSintetica()
  const respuesta = respuestaSintetica()
  const copiaEntrada = structuredClone(entrada)
  const evaluacion = evaluarRespuestaIntegral5({ entrada, respuesta })
  assert.equal(evaluacion.evaluada, true, JSON.stringify(evaluacion.contrato))
  assert.equal(evaluacion.entradasIntactas, true)
  assert.deepEqual(entrada, copiaEntrada)
  assert.equal(evaluacion.condiciones.errores.length, 0, JSON.stringify(evaluacion.condiciones.errores))
  assert.equal(evaluacion.condiciones.rechazadas.length, 0)
  // Cantidad y costo físicos se seleccionan, con la misma fórmula (reutilizada) en los dos renglones por pack.
  for (const ambito of ['R1', 'R2', 'R3']) {
    for (const destino of ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea']) {
      const c = caso(evaluacion, ambito, destino)
      assert.equal(c.clasificacion, 'SELECCION_CORRECTA', `${ambito} ${destino}: ${c.motivo}`)
      assert.equal(c.valorReproducido, true, `${ambito} ${destino}`)
    }
  }
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'cantidadFisica').valor), ['12', '12', '5'])
  assert.deepEqual(['R1', 'R2', 'R3'].map((ambito) => caso(evaluacion, ambito, 'costoUnitarioFisico').valor), ['10', '12', '3.5'])
  assert.equal(caso(evaluacion, 'R1', 'cantidadFisica').derivacionAplicada, 'R1.cantidadFisica')
  assert.equal(caso(evaluacion, 'R2', 'cantidadFisica').derivacionAplicada, 'R1.cantidadFisica', 'la fórmula de R1 se reutiliza en R2 con su propia presentación')
  assert.equal(evaluacion.seleccion.CONTRADICCION, 0)
  assert.equal(evaluacion.seleccion.SELECCION_INCORRECTA, 0)
  assert.equal(evaluacion.presentacion.derivacionesQueUsanLaPresentacion, 6, 'cantidad y costo de cada renglón leen la presentación en la fórmula o en la condición')
  assert.deepEqual(evaluacion.presentacion.presentacionComoConstante, [])
})

test('SES convierte a magnitudes SES con PackVenta (null = 1) y concilia el neto', () => {
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta: respuestaSintetica() })
  const [r1, r2, r3] = evaluacion.conversionSes.aplicados
  assert.deepEqual([r1.packVentaEfectivo, r1.packVentaNullComoUno, r1.cantidadSes.valor, r1.precioCostoUnitarioSes.valor], ['1', true, '12', '10'])
  assert.deepEqual([r2.packVentaEfectivo, r2.packVentaNullComoUno, r2.cantidadSes.valor, r2.precioCostoUnitarioSes.valor], ['6', false, '2', '72'])
  assert.deepEqual([r3.packVentaEfectivo, r3.cantidadSes.valor, r3.precioCostoUnitarioSes.valor], ['1', '5', '3.5'])
  assert.deepEqual(evaluacion.conversionSes.conciliacion.map(({ resultado }) => resultado), ['CONCILIA', 'CONCILIA', 'CONCILIA'])
  // PackCompra (99 en el maestro) no interviene en ninguna conversión.
  assert.ok(evaluacion.conversionSes.aplicados.every(({ packVentaEfectivo }) => packVentaEfectivo !== '99'))
  assert.deepEqual(evaluacion.conversionSes.declarados.map(({ cantidadSes }) => cantidadSes.valor), ['12', '2', '5'])
  const informe = informeIntegral5(evaluacion, { respuesta: 'sintetica.json' })
  assert.match(informe, /^# Evaluación del experimento INTEGRAL_5/)
  assert.ok(!informe.includes('INTEGRAL_4'))
  assert.match(informe, /## Conversión a magnitudes SES/)
  assert.match(informe, /PackVenta null tratado como 1 \(regla de SES\) en 1/)
})

test('detecta condiciones simultáneamente aplicables y sin coincidencias', () => {
  // La condición de la fórmula por unidad (R3) se vuelve verdadera en todos los renglones: en R1 y R2 valen a la vez dos
  // fórmulas distintas y SES informa la contradicción sin elegir una.
  const solapada = respuestaSintetica((respuesta) => {
    const cantidad = respuesta.renglones[2].derivaciones[0]
    cantidad.condicionJs = 'q !== null'
    cantidad.datosCondicion = [dato('q', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'NUMERO')]
  })
  const contradiccion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta: solapada })
  assert.equal(contradiccion.evaluada, true, JSON.stringify([contradiccion.contrato, contradiccion.catalogo]))
  for (const ambito of ['R1', 'R2']) {
    assert.equal(caso(contradiccion, ambito, 'cantidadFisica').clasificacion, 'CONTRADICCION')
    assert.equal(caso(contradiccion, ambito, 'cantidadFisica').valor, null)
  }
  assert.equal(caso(contradiccion, 'R3', 'cantidadFisica').clasificacion, 'SELECCION_CORRECTA')
  assert.equal(contradiccion.conversionSes.aplicados[0].cantidadSes.estado, 'NO_CONVERTIBLE')
  // Sin presentación confirmada en R1 ninguna condición de R1 vale: queda pendiente (no se inventa una fórmula).
  const sinPresentacion = entradaSintetica()
  sinPresentacion.confirmadoPorOperador.renglones[0] = { numeroLinea: 1, articuloSesId: 101, modoFacturacion: null, unidadesPorPackConfirmadas: null }
  const pendiente = evaluarRespuestaIntegral5({ entrada: sinPresentacion, respuesta: respuestaSintetica() })
  assert.equal(caso(pendiente, 'R1', 'cantidadFisica').clasificacion, 'PENDIENTE')
  assert.equal(pendiente.conversionSes.aplicados[0].cantidadSes.motivo, 'VALOR_FISICO_NO_DISPONIBLE')
  assert.equal(pendiente.conversionSes.conciliacion[0].resultado, 'NO_VERIFICABLE')
  // Una presentación confirmada distinta selecciona otra fórmula (la de PACK en lugar de la de UNIDAD): se informa, no se corrige.
  const otraPresentacion = entradaSintetica()
  otraPresentacion.confirmadoPorOperador.renglones[2] = { numeroLinea: 3, articuloSesId: 103, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 4 }
  const incorrecta = evaluarRespuestaIntegral5({ entrada: otraPresentacion, respuesta: respuestaSintetica() })
  assert.equal(caso(incorrecta, 'R3', 'cantidadFisica').clasificacion, 'SELECCION_INCORRECTA')
  assert.equal(caso(incorrecta, 'R3', 'cantidadFisica').valor, '20')
})

test('informa, sin corregir, una presentación escrita como constante', () => {
  const respuesta = respuestaSintetica((r) => {
    const fisica = r.renglones[0].derivaciones[0]
    fisica.operandos[1] = operando('u', 'CONSTANTE', {}, 'FACTOR', '6')
  })
  const evaluacion = evaluarRespuestaIntegral5({ entrada: entradaSintetica(), respuesta })
  assert.deepEqual(evaluacion.presentacion.presentacionComoConstante, [{ renglon: 1, componente: 'cantidadFisica', identificador: 'u', valor: '6' }])
  assert.match(informeIntegral5(evaluacion), /R1 cantidadFisica u=6/)
})

test('una respuesta fuera del contrato no se evalúa', () => {
  const entrada = entradaSintetica()
  for (const respuesta of [null, { ...respuestaSintetica(), version: 'LABORATORIO_IA_INTEGRAL_4' }]) {
    const evaluacion = evaluarRespuestaIntegral5({ entrada, respuesta })
    assert.equal(evaluacion.evaluada, false)
    assert.match(informeIntegral5(evaluacion), /No se pudo evaluar/)
  }
})
