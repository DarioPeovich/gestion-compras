import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { prepararObservacionesPieV2 } from '../src/domain/interpretacionPie/observacionesPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conRespuesta, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Observaciones del pie v2: identidad estable (no posicional), observaciones sin importe y huella
// de insumos.

const observado = (orden, etiqueta, valorObservado, valorDecimal) => ({ orden, etiquetaObservada: etiqueta, valorObservado, valorDecimal, semantica: null })

test('id: SHA-256 de la evidencia y su ocurrencia, con forma obs:<16 hex>', () => {
  const { observaciones } = prepararObservacionesPieV2([observado(1, 'Abc def', '1.234,50', '1234.50')])
  const esperado = createHash('sha256').update(JSON.stringify(['Abc def', '1.234,50', '1234.50', 1])).digest('hex').slice(0, 16)
  assert.equal(observaciones[0].id, `obs:${esperado}`)
  assert.equal(observaciones[0].valorNumerico, '1234.500000')
  assert.equal(observaciones[0].escala, 2)
  assert.equal(observaciones[0].material, true)
})

test('id estable: reordenar o agregar otras observaciones no lo cambia; corregir su evidencia sí', () => {
  const base = [observado(1, 'Uno', '10,00', '10.00'), observado(2, 'Dos', '20,00', '20.00'), observado(3, 'Tres', '30,00', '30.00')]
  const ids = (lista) => new Map(prepararObservacionesPieV2(lista).observaciones.map(({ etiquetaImpresa, id }) => [etiquetaImpresa, id]))
  const original = ids(base)
  const reordenada = ids([{ ...base[2], orden: 1 }, { ...base[0], orden: 2 }, { ...base[1], orden: 3 }])
  assert.deepEqual(reordenada, original)
  const ampliada = ids([observado(1, 'Nueva', '5,00', '5.00'), ...base.map((item) => ({ ...item, orden: item.orden + 1 }))])
  for (const [etiqueta, id] of original) assert.equal(ampliada.get(etiqueta), id)
  const corregida = ids([base[0], { ...base[1], valorObservado: '21,00', valorDecimal: '21.00' }, base[2]])
  assert.equal(corregida.get('Uno'), original.get('Uno'))
  assert.notEqual(corregida.get('Dos'), original.get('Dos'))
})

test('repeticiones exactas de la misma evidencia se distinguen por ocurrencia, no por posición', () => {
  const { apto, observaciones } = prepararObservacionesPieV2([observado(1, 'Igual', '7,00', '7.00'), observado(5, 'Igual', '7,00', '7.00')])
  assert.equal(apto, true)
  assert.equal(new Set(observaciones.map(({ id }) => id)).size, 2)
  const otraPosicion = prepararObservacionesPieV2([observado(2, 'Igual', '7,00', '7.00'), observado(9, 'Igual', '7,00', '7.00')]).observaciones
  assert.deepEqual(otraPosicion.map(({ id }) => id), observaciones.map(({ id }) => id))
})

test('sin observaciones el documento no es apto para v2', () => {
  assert.equal(prepararObservacionesPieV2([]).motivo, 'SIN_OBSERVACIONES')
  assert.equal(prepararObservacionesPieV2(null).apto, false)
  const { entrada } = generarEscenarioPie({}, 2)
  const sin = structuredClone(entrada)
  sin.documento.conceptosPieObservados = []
  assert.deepEqual([verificarPieV2(sin).apto, verificarPieV2(sin).motivoNoApto], [false, 'SIN_OBSERVACIONES'])
})

test('sin importe (sin número o en cero): se conserva, la clasifica SES y no requiere decisión de la IA', () => {
  const { entrada, ids } = generarEscenarioPie({ sinImporte: 2 }, 4)
  const conCero = structuredClone(entrada)
  conCero.documento.conceptosPieObservados.push(observado(99, 'Zz yy', '0,00', '0.00'))
  const resultado = verificarPieV2(conCero)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  const sinImporte = resultado.observaciones.filter(({ material }) => !material)
  assert.equal(sinImporte.length, 3)
  for (const observacion of sinImporte) {
    assert.deepEqual(observacion.decision, { rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, origen: 'SES_ESTRUCTURAL' })
    assert.equal(observacion.verificacion, null)
  }
  assert.equal(resultado.observaciones.length, conCero.documento.conceptosPieObservados.length, 'ninguna observación se pierde')
  assert.ok(resultado.observaciones.some(({ id }) => id === ids['sinImporte:0']))
  assert.ok(codigos(resultado.verificacionV2.advertencias).includes('OBSERVACION_TEXTO_NO_NUMERICO'))
})

test('sin importe: una decisión sobre ella es incoherente y no puede ser operando de un control', () => {
  const { entrada, ids } = generarEscenarioPie({}, 4)
  const decidida = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: [...ia.observaciones, { ...ia.observaciones.find(({ rol }) => rol === 'INFORMATIVO'), id: ids['sinImporte:0'] }],
  }))
  assert.ok(codigos(verificarPieV2(decidida).verificacionV2.incoherencias).includes('DECISION_SOBRE_OBSERVACION_SIN_IMPORTE'))
  const operando = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: ia.observaciones.map((item) => (item.id === ids.totalIva
      ? { ...item, operacion: { ...item.operacion, sumandos: [...item.operacion.sumandos, ids['sinImporte:0']] } } : item)),
  }))
  const resultado = verificarPieV2(operando)
  assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(codigos(resultado.verificacionV2.incoherencias).includes('OPERANDO_SIN_IMPORTE'))
})

test('huella de insumos: estable; cambia con la evidencia o el detalle, no con decisiones ni configuración', () => {
  const { entrada, ids } = generarEscenarioPie({}, 6)
  const huella = (variante) => verificarPieV2(variante).huellaInsumos
  const base = huella(entrada)
  assert.match(base, /^[0-9a-f]{64}$/)
  assert.equal(huella(structuredClone(entrada)), base)
  const otraDecision = conRespuesta(entrada, (ia) => ({ ...ia, ambiguedades: [{ ids: [ids.total], descripcion: 'x' }] }))
  assert.equal(huella(otraDecision), base)
  const otraConfiguracion = structuredClone(entrada)
  otraConfiguracion.configuracionTributos = []
  assert.equal(huella(otraConfiguracion), base)
  const otroDetalle = structuredClone(entrada)
  otroDetalle.detalle.renglones[0].cantidadSes = '2.000000'
  assert.notEqual(huella(otroDetalle), base)
  const otraEvidencia = structuredClone(entrada)
  otraEvidencia.documento.conceptosPieObservados[0].etiquetaObservada += ' corregida'
  assert.notEqual(huella(otraEvidencia), base)
})
