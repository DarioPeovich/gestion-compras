import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { analizarDerivacionesLaboratorioIa, leerFormula } from '../src/domain/laboratorioIa/analizadorDerivaciones.js'
import { VERSION_RESPUESTA_LABORATORIO_IA, validarRespuestaLaboratorioIa } from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { INSTRUCCIONES_LABORATORIO_IA, crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import {
  CLAVES_BEBIDAS,
  aContratoConDerivaciones,
  condicion,
  derivacionRenglon,
  entradaBebidas,
  operando,
  respuestaBebidas,
  respuestaCorrectaConDerivaciones,
} from './helpers/laboratorioIaDerivaciones.mjs'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, matchingFactura, pdfFactura, respuestaCorrecta, respuestaCorrectaAnterior } from './helpers/laboratorioIaFactura.mjs'
import { entradaWinerod, respuestaWinerod } from './helpers/laboratorioIaWinerod.mjs'

const analizar = (respuesta = respuestaBebidas(), entrada = entradaBebidas()) => analizarDerivacionesLaboratorioIa({ entrada, respuesta })
const derivacion = (analisis, numeroLinea, componente, ordenDescuento = null) => analisis.renglones
  .find((renglon) => renglon.numeroLinea === numeroLinea).derivaciones
  .find(({ objetivo }) => objetivo.componente === componente && (ordenDescuento == null || objetivo.ordenDescuento === ordenDescuento))
const reemplazar = (respuesta, numeroLinea, componente, cambio) => {
  const renglon = respuesta.renglones.find((item) => item.numeroLinea === numeroLinea)
  renglon.derivaciones = renglon.derivaciones.map((item) => (item.componente === componente ? cambio(structuredClone(item)) : item))
  return respuesta
}
const entradaFactura = () => construirEntradaLaboratorioIa({
  contexto: contextoFactura(), matching: matchingFactura(), fichas: new Map(matchingFactura().filter(({ articuloId }) => articuloId).map(({ articuloId }) => [articuloId, fichaWinDev(articuloId)])),
})

// ── 1. Contrato ──

test('1. el contrato INTEGRAL_3 valida derivaciones estructuradas y conserva los valores económicos de INTEGRAL_2', () => {
  assert.equal(VERSION_RESPUESTA_LABORATORIO_IA, 'LABORATORIO_IA_INTEGRAL_3')
  assert.deepEqual(validarRespuestaLaboratorioIa(respuestaBebidas()), { valida: true, errores: [] })
  const sinDerivaciones = respuestaBebidas()
  delete sinDerivaciones.renglones[0].derivaciones
  assert.equal(validarRespuestaLaboratorioIa(sinDerivaciones).valida, false, 'INTEGRAL_3 exige derivaciones (aunque sean una lista vacía)')
  const reutilizacionInvalida = respuestaBebidas()
  reutilizacionInvalida.renglones[0].derivaciones[0].reutilizacion = 'APROBADA'
  assert.equal(validarRespuestaLaboratorioIa(reutilizacionInvalida).valida, false)
  const operandoIncompleto = respuestaBebidas()
  delete operandoIncompleto.pie.derivaciones[1].operandos[0].referencia.ordenAparicion
  assert.equal(validarRespuestaLaboratorioIa(operandoIncompleto).valida, false, 'la referencia exige todas sus claves (null si no aplica)')
  // Los componentes económicos tienen exactamente la forma de INTEGRAL_2.
  const renglon = respuestaBebidas().renglones[0]
  assert.deepEqual(Object.keys(renglon.cantidadSes), ['estado', 'valor', 'calculo'])
  // El prompt pide derivaciones sin nombrar proveedores ni importes.
  assert.match(INSTRUCCIONES_LABORATORIO_IA, /Derivaciones \(información adicional: no cambian ningún valor\)/)
  assert.doesNotMatch(INSTRUCCIONES_LABORATORIO_IA, /\d{4,}|Lincoln|Trafigura|WINEROD|BAI/)
})

// ── 2. Fórmulas con operandos referenciados ──

test('2. fórmula con operandos referenciados: cada operando se contrasta con el dato al que remite', () => {
  // Costo neto del impuesto interno incluido en el precio: PRECIO − IMP_INT_UNITARIO, ambos de columnas del renglón.
  const analisis = analizar(respuestaCorrectaConDerivaciones(), entradaFactura())
  const costo = derivacion(analisis, 2, 'precioCostoUnitarioSes')
  assert.equal(costo.formula, 'PRECIO - IMP_INT_UNITARIO')
  assert.deepEqual(costo.operandos.map(({ identificador, magnitud, contraste }) => [identificador, magnitud, contraste.estado, contraste.valorFuente]),
    [['PRECIO', 'UNITARIO_DOCUMENTAL', 'COINCIDE', '4707.49'], ['IMP_INT_UNITARIO', 'UNITARIO_DOCUMENTAL', 'COINCIDE', '3666.62']])
  assert.deepEqual(costo.analisis, { estado: 'COMPLETA', observaciones: [], requiereInterpretacionHumana: false })
  assert.equal(costo.valorInterpretado, '1040.87')

  // Un operando que no coincide con su celda, un identificador sin declarar y un importe incrustado se informan.
  const alterada = reemplazar(respuestaBebidas(), 1, 'precioCostoUnitarioSes', (item) => {
    item.operandos.find(({ identificador }) => identificador === 'P_UNIT').valor = '6100.00'
    item.formula = 'redondear((BULTOS * P_UNIT - BONIF - 15.50) / CANTIDAD_SES * AJUSTE, 6)'
    return item
  })
  const observada = derivacion(analizar(alterada), 1, 'precioCostoUnitarioSes')
  assert.equal(observada.analisis.estado, 'CON_OBSERVACIONES')
  assert.deepEqual(observada.analisis.observaciones, [
    'El operando «P_UNIT» usa 6100.00, pero el dato referenciado vale 6000.00',
    'La fórmula usa identificadores no declarados: AJUSTE',
    'La fórmula incluye números fijos (15.50): deberían ser operandos',
  ])
  assert.deepEqual(leerFormula('redondear(A * B / CIEN, 2)'), { identificadores: ['A', 'B', 'CIEN'], numeros: [], funciones: ['redondear'] })
})

// ── 3. Valor documental directo ──

test('3. un valor documental directo es un único operando sin operaciones', () => {
  const analisis = analizar()
  const directa = derivacion(analisis, 1, 'cantidadDocumental')
  assert.deepEqual([directa.tipo, directa.formula, directa.analisis.estado], ['VALOR_DOCUMENTAL', 'CANTIDAD', 'COMPLETA'])
  assert.deepEqual(directa.operandos[0].contraste, { estado: 'COINCIDE', valorFuente: '1' })
  const impuesto = analisis.pie.derivaciones.find(({ objetivo }) => objetivo.claveConcepto === CLAVES_BEBIDAS.IMPUESTO_INTERNO)
  assert.deepEqual([impuesto.tipo, impuesto.analisis.estado, impuesto.operandos[0].contraste.estado], ['VALOR_DOCUMENTAL', 'COMPLETA', 'COINCIDE'])

  const conOperacion = reemplazar(respuestaBebidas(), 1, 'cantidadDocumental', (item) => ({ ...item, formula: 'CANTIDAD * CANTIDAD' }))
  assert.deepEqual(derivacion(analizar(conOperacion), 1, 'cantidadDocumental').analisis.observaciones,
    ['Un valor documental directo debe ser exactamente un operando, sin operaciones'])
  const otroValor = reemplazar(respuestaBebidas(), 1, 'cantidadDocumental', (item) => {
    item.operandos[0].valor = '2'
    return item
  })
  assert.deepEqual(derivacion(analizar(otroValor), 1, 'cantidadDocumental').analisis.observaciones, [
    'El operando «CANTIDAD» usa 2, pero el dato referenciado vale 1',
    'El valor documental (2) no es el valor interpretado (1)',
  ])
})

// ── 4. Conversión de presentación ──

test('4. cantidad SES con conversión de presentación: los operandos de la descripción se ubican por su texto impreso', () => {
  const analisis = analizar()
  const unidades = derivacion(analisis, 4, 'unidadesPorBulto')
  assert.equal(unidades.formula, 'PACKS * UNIDADES_POR_PACK')
  assert.deepEqual(unidades.operandos.map(({ valor, referencia, contraste }) => [valor, referencia.textoImpreso, contraste.estado]), [['4', '4X6', 'COINCIDE'], ['6', '4X6', 'COINCIDE']])
  const cantidad = derivacion(analisis, 4, 'cantidadSes')
  assert.deepEqual([cantidad.formula, cantidad.valorInterpretado, cantidad.analisis.estado], ['BULTOS * UXB', '24', 'COMPLETA'])
  // Del maestro: el dato existe y coincide.
  assert.deepEqual(derivacion(analisis, 1, 'unidadesPorBulto').operandos[0].contraste, { estado: 'COINCIDE', valorFuente: '6' })
  // La reutilización es la hipótesis de la IA: SES no la aprueba.
  assert.equal(cantidad.reutilizacionPropuesta, 'POTENCIALMENTE_REUTILIZABLE')
  assert.equal('aprobada' in cantidad.analisis, false)

  const textoAusente = reemplazar(respuestaBebidas(), 4, 'unidadesPorBulto', (item) => {
    item.operandos[0].referencia.textoImpreso = '5X6'
    return item
  })
  assert.equal(derivacion(analizar(textoAusente), 4, 'unidadesPorBulto').operandos[0].contraste.estado, 'REFERENCIA_INEXISTENTE')
})

// ── 5. Cantidad especial ──

test('5. cantidad en notación bultos.unidades: la condición distingue el caso y lo no demostrado queda como supuesto', () => {
  const analisis = analizar()
  const especial = derivacion(analisis, 3, 'cantidadSes')
  assert.deepEqual([especial.formula, especial.valorInterpretado, especial.analisis.estado], ['CANTIDAD * MIL', '18', 'COMPLETA'])
  assert.deepEqual(especial.operandos.map(({ origen, contraste }) => [origen, contraste.estado]), [['COLUMNA_DOCUMENTAL', 'COINCIDE'], ['CONSTANTE', 'CONSTANTE']])
  assert.deepEqual(especial.condiciones.map(({ tipo }) => tipo), ['ESTRUCTURAL', 'SEMANTICA', 'SUPUESTO'])
  assert.equal(especial.reutilizacionPropuesta, 'NO_DETERMINADA')
  assert.equal(especial.analisis.requiereInterpretacionHumana, true)
  // El factor no se extiende a los bultos completos del mismo artículo: cada renglón tiene su derivación.
  assert.equal(derivacion(analisis, 4, 'cantidadSes').formula, 'BULTOS * UXB')
  // Con el factor escrito en la fórmula, SES lo señala.
  const incrustado = reemplazar(respuestaBebidas(), 3, 'cantidadSes', (item) => ({ ...item, formula: 'CANTIDAD * 1000', operandos: item.operandos.slice(0, 1) }))
  assert.deepEqual(derivacion(analizar(incrustado), 3, 'cantidadSes').analisis.observaciones, ['La fórmula incluye números fijos (1000): deberían ser operandos'])
})

// ── 6. Bonificación total ──

test('6. bonificación del 100 %: costo cero derivado de sus operandos, sin anular la cantidad recibida', () => {
  const analisis = analizar()
  const costo = derivacion(analisis, 2, 'precioCostoUnitarioSes')
  assert.deepEqual([costo.valorInterpretado, costo.analisis.estado], ['0.000000', 'COMPLETA'])
  assert.deepEqual(costo.operandos.map(({ identificador, contraste }) => [identificador, contraste.estado, contraste.valorFuente]), [
    ['BULTOS', 'COINCIDE', '1'], ['P_UNIT', 'COINCIDE', '4800.00'], ['BONIF', 'COINCIDE', '4800.00'], ['CANTIDAD_SES', 'COINCIDE', '6'],
  ])
  assert.deepEqual(derivacion(analisis, 2, 'descuento', 1).operandos[0].contraste, { estado: 'COINCIDE', valorFuente: '4800.00' })
  assert.equal(derivacion(analisis, 2, 'cantidadSes').valorInterpretado, '6')
  assert.equal(derivacion(analisis, 2, 'netoLinea').valorInterpretado, '0.00')
})

// ── 7. Percepción global ──

test('7. la percepción global se deriva en el pie y no forma parte del costo del artículo', () => {
  const analisis = analizar()
  const percepcion = analisis.pie.derivaciones.find(({ objetivo }) => objetivo.claveConcepto === CLAVES_BEBIDAS.PERCEPCION)
  assert.deepEqual([percepcion.valorInterpretado, percepcion.analisis.estado, percepcion.reutilizacionPropuesta], ['1368.00', 'COMPLETA', 'SOLO_DOCUMENTO_ACTUAL'])
  assert.deepEqual(percepcion.operandos[0].contraste, { estado: 'COINCIDE', valorFuente: '45600.00' })
  assert.equal(percepcion.analisis.requiereInterpretacionHumana, true, 'la alícuota deducida es un supuesto')
  for (const renglon of analisis.renglones) {
    assert.ok(derivacion(analisis, renglon.numeroLinea, 'precioCostoUnitarioSes').operandos.every(({ origen }) => !['CONCEPTO_PIE', 'APARICION_PIE'].includes(origen)))
  }
  // Un costo que incorpora la percepción del pie se señala.
  const conPercepcion = reemplazar(respuestaBebidas(), 1, 'precioCostoUnitarioSes', (item) => ({
    ...item,
    formula: 'redondear((BULTOS * P_UNIT - BONIF + PERCEPCION) / CANTIDAD_SES, 6)',
    operandos: [...item.operandos, operando('PERCEPCION', 'CONCEPTO_PIE', { claveConcepto: CLAVES_BEBIDAS.PERCEPCION }, 'IMPORTE_PIE', '1368.00')],
  }))
  assert.deepEqual(derivacion(analizar(conPercepcion), 1, 'precioCostoUnitarioSes').analisis.observaciones,
    ['Usa un importe del pie fiscal: un cargo global del pie no es costo del artículo'])
})

// ── 8. No determinada / no reutilizable ──

test('8. una derivación no determinada se declara sin fórmula; un valor sin derivación se informa', () => {
  const respuesta = reemplazar(respuestaBebidas(), 3, 'unidadesPorBulto', (item) => ({
    ...item, tipo: 'NO_DETERMINADA', formula: null, operandos: [], condiciones: [condicion('SUPUESTO', 'la presentación impresa admite dos lecturas')],
    reutilizacion: 'NO_DETERMINADA', motivo: 'La descripción no permite asegurar las unidades por bulto.',
  }))
  respuesta.renglones[0].derivaciones = respuesta.renglones[0].derivaciones.filter(({ componente }) => componente !== 'ivaImporte')
  const analisis = analizar(respuesta)
  const noDeterminada = derivacion(analisis, 3, 'unidadesPorBulto')
  assert.deepEqual(noDeterminada.analisis, { estado: 'NO_DETERMINADA', observaciones: [], requiereInterpretacionHumana: true })
  assert.deepEqual(analisis.renglones[0].sinDerivacion, ['ivaImporte'])
  assert.deepEqual([analisis.resumen.noDeterminadas, analisis.resumen.valoresSinDerivacion, analisis.resumen.completas], [1, 1, 37])

  const conFormula = reemplazar(respuestaBebidas(), 3, 'unidadesPorBulto', (item) => ({ ...item, tipo: 'NO_DETERMINADA', motivo: ' ' }))
  assert.deepEqual(derivacion(analizar(conFormula), 3, 'unidadesPorBulto').analisis.observaciones,
    ['Declarada no determinada, pero incluye una fórmula', 'No explica por qué no pudo determinarse'])
  // SOLO_DOCUMENTO_ACTUAL se conserva como lo propuso la IA.
  assert.equal(analizar().resumen.reutilizablesSegunIa, 37)

  const duplicada = respuestaBebidas()
  duplicada.renglones[0].derivaciones.push(derivacionRenglon('netoLinea', { formula: 'NETO', operandos: [operando('NETO', 'COLUMNA_DOCUMENTAL', { ordenColumna: 7 }, 'TOTAL_LINEA', '6696.00')] }))
  assert.ok(analizar(duplicada).renglones[0].derivaciones.at(-1).analisis.observaciones.includes('Hay más de una derivación para este valor'))
})

// ── 9. Ejecuciones históricas ──

test('9. las respuestas de contratos anteriores no tienen derivaciones y se siguen validando y verificando', () => {
  assert.equal(analizar(respuestaCorrecta(), entradaFactura()), null)
  assert.equal(analizar(respuestaCorrectaAnterior(), entradaFactura()), null)
  assert.deepEqual(validarRespuestaLaboratorioIa(respuestaCorrecta()), { valida: true, errores: [] })
  assert.deepEqual(validarRespuestaLaboratorioIa(respuestaCorrectaAnterior()), { valida: true, errores: [] })
  // Una respuesta INTEGRAL_2 con derivaciones no cumple su propio contrato.
  const v2ConDerivaciones = { ...respuestaCorrectaConDerivaciones(), version: 'LABORATORIO_IA_INTEGRAL_2' }
  assert.equal(validarRespuestaLaboratorioIa(v2ConDerivaciones).valida, false)
})

// ── 10. Valores económicos y verificador intactos ──

const sinContrato = (verificacion) => ({ ...verificacion, lecturaPie: { ...verificacion.lecturaPie, contrato: null } })

test('10. las derivaciones no cambian los valores económicos ni ningún resultado del verificador', () => {
  for (const [nombre, v2, v3, entrada] of [
    ['impuesto interno incluido', respuestaCorrecta(), respuestaCorrectaConDerivaciones(), entradaFactura()],
    ['bultos y unidades', respuestaWinerod(), aContratoConDerivaciones(respuestaWinerod()), entradaWinerod()],
  ]) {
    const original = verificarInterpretacionLaboratorioIa({ entrada, respuesta: v2 })
    const conDerivaciones = verificarInterpretacionLaboratorioIa({ entrada, respuesta: v3 })
    assert.deepEqual(sinContrato(conDerivaciones), sinContrato(original), nombre)
    assert.deepEqual([original.lecturaPie.contrato, conDerivaciones.lecturaPie.contrato], ['LABORATORIO_IA_INTEGRAL_2', 'LABORATORIO_IA_INTEGRAL_3'])
    assert.deepEqual(v3.renglones.map(({ derivaciones, ...resto }) => resto), v2.renglones, `${nombre}: valores idénticos`)
  }
  // Factura de bebidas: la verificación con o sin derivaciones es la misma.
  const bebidas = respuestaBebidas()
  const quitar = structuredClone(bebidas)
  for (const renglon of quitar.renglones) renglon.derivaciones = []
  quitar.pie.derivaciones = []
  assert.deepEqual(verificarInterpretacionLaboratorioIa({ entrada: entradaBebidas(), respuesta: bebidas }),
    verificarInterpretacionLaboratorioIa({ entrada: entradaBebidas(), respuesta: quitar }))
  // El análisis no modifica la respuesta ni la entrada.
  const entrada = entradaBebidas()
  analizar(bebidas, entrada)
  assert.deepEqual([bebidas, entrada], [respuestaBebidas(), entradaBebidas()])
})

// ── Servicio: la ejecución devuelve el análisis sin persistirlo ni alterar la verificación ──

const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
const clienteSimulado = (respuesta) => () => ({
  responses: {
    create: async () => ({
      status: 'completed', model: 'gpt-6-astra', _request_id: 'req_x',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuesta) }] }],
      usage: { input_tokens: 3000, output_tokens: 9000, total_tokens: 12000, output_tokens_details: { reasoning_tokens: 7000 } },
    }),
  },
  cerrar: async () => {},
})
const servicioCon = (respuesta, ejecuciones) => crearLaboratorioIaInterpretacionService({
  contextoService,
  obtenerConfig: () => ({ apiKey: 'sk-test', model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000, transporteTimeoutMs: 2000 }),
  crearCliente: clienteSimulado(respuesta),
  fetchImpl: async (url) => ({ ok: true, json: async () => [fichaWinDev(Number(String(url).split('/').pop()))] }),
  guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 }),
  registrarIA: () => {},
  consultaHabilitada: () => true,
  precios: () => null,
  ejecuciones,
})
const parametros = {
  db: { compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 555 }) } },
  id: DOCUMENTO_ID, cuerpo: { matching: matchingFactura() }, windevApiUrl: 'http://windev.test/base', empresaId: '55555555-5555-4555-8555-555555555555', usuarioId: 'usuario',
}

test('servicio: una ejecución INTEGRAL_3 trae el análisis de derivaciones al consultar, recuperar y reverificar', async () => {
  const directorio = mkdtempSync(join(tmpdir(), 'lab-ia-derivaciones-'))
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio })
  const servicio = servicioCon(respuestaCorrectaConDerivaciones(), ejecuciones)
  const resultado = await servicio.interpretarIntegral3(parametros)
  assert.equal(resultado.validacion.valida, true)
  assert.equal(resultado.derivaciones.version, 'LABORATORIO_IA_DERIVACIONES_1')
  assert.deepEqual(resultado.derivaciones.resumen, {
    derivaciones: 10, completas: 10, conObservaciones: 0, noDeterminadas: 0, requierenInterpretacionHumana: 0, reutilizablesSegunIa: 10, valoresSinDerivacion: 40,
  })
  assert.deepEqual(sinContrato(resultado.verificacion), sinContrato(verificarInterpretacionLaboratorioIa({ entrada: resultado.entrada, respuesta: respuestaCorrecta() })))
  // El análisis no se guarda: se recalcula al leer la ejecución.
  const guardada = await ejecuciones.obtener({ empresaId: parametros.empresaId, documentoId: DOCUMENTO_ID, ejecucionId: resultado.ejecucionId })
  assert.equal('derivaciones' in guardada, false)
  const recuperada = await servicio.obtenerEjecucion({ ...parametros, ejecucionId: resultado.ejecucionId })
  assert.deepEqual(recuperada.derivaciones, resultado.derivaciones)
  const reverificada = await servicio.reverificarEjecucion({ ...parametros, ejecucionId: resultado.ejecucionId })
  assert.equal(reverificada.contratoRespuesta, 'LABORATORIO_IA_INTEGRAL_3')
  assert.deepEqual(reverificada.verificacion, resultado.verificacion)
})
