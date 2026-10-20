import assert from 'node:assert/strict'
import test from 'node:test'

import { decidirAplicacionAutomaticaPieV2, verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conDecisionIA, conRespuesta, generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'

// Fusión de decisiones (operador → IA → SES_ESTRUCTURAL) y aplicación automática: sólo una
// propuesta de la IA totalmente verificada, para la huella vigente, sin pendientes ni
// contradicciones y sin reemplazar decisiones del operador.

const aplicar = (resultado, huella = resultado.huellaInsumos) => decidirAplicacionAutomaticaPieV2({ resultado, huellaPropuesta: huella })
const decisionDe = (resultado, id) => resultado.observaciones.find((item) => item.id === id).decision

test('propuesta verificada y vigente: aplicable', () => {
  const resultado = verificarPieV2(generarEscenarioPie({}, 71).entrada)
  assert.deepEqual(aplicar(resultado), { aplicable: true, motivos: [], compatibilidadV1Materializada: true })
  assert.ok(resultado.observaciones.filter(({ material }) => material).every(({ decision }) => decision.origen === 'IA'))
})

test('huella distinta: la propuesta se calculó para otros insumos y no se aplica', () => {
  const { entrada } = generarEscenarioPie({}, 72)
  const propuesta = verificarPieV2(entrada)
  const cambiado = structuredClone(entrada)
  cambiado.detalle.renglones[0].cantidadSes = '5.000000'
  const actual = verificarPieV2(cambiado)
  assert.ok(aplicar(actual, propuesta.huellaInsumos).motivos.includes('HUELLA_DISTINTA'))
  assert.ok(aplicar(propuesta, null).motivos.includes('HUELLA_DISTINTA'))
})

test('decisión del operador distinta: se conserva, se informa la contradicción y no hay aplicación automática', () => {
  const { entrada, ids } = generarEscenarioPie({}, 73)
  const conOperador = structuredClone(entrada)
  const informativo = entrada.decisiones.ia.observaciones.find((item) => item.id === ids['informativo:0'])
  const { id: _id, explicacion: _explicacion, ...decision } = informativo
  conOperador.decisiones.operador = [{ id: ids['informativo:0'], decision: { ...decision, rol: 'CONTROL', concepto: 'SUBTOTAL', operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.neto, sumandos: [], columnas: [] } } }]
  const resultado = verificarPieV2(conOperador)
  assert.equal(decisionDe(resultado, ids['informativo:0']).origen, 'OPERADOR')
  assert.equal(decisionDe(resultado, ids['informativo:0']).rol, 'CONTROL')
  assert.ok(codigos(resultado.verificacionV2.contradicciones).includes('PROPUESTA_DIFIERE_DE_OPERADOR'))
  assert.equal(aplicar(resultado).aplicable, false)
  assert.ok(aplicar(resultado).motivos.includes('CONTRADICCIONES'))
})

test('decisión del operador igual a la propuesta: sin contradicción, aplicable', () => {
  const { entrada, ids } = generarEscenarioPie({}, 74)
  const igual = structuredClone(entrada)
  const { id, explicacion: _explicacion, ...decision } = entrada.decisiones.ia.observaciones.find((item) => item.id === ids.total)
  igual.decisiones.operador = [{ id, decision }]
  const resultado = verificarPieV2(igual)
  assert.equal(resultado.verificacionV2.contradicciones.length, 0)
  assert.equal(decisionDe(resultado, ids.total).origen, 'OPERADOR')
  assert.equal(aplicar(resultado).aplicable, true)
})

test('pendiente (rol PENDIENTE, IA parcial o que requiere operador): no hay aplicación automática', () => {
  const { entrada, ids } = generarEscenarioPie({}, 75)
  const pendiente = conDecisionIA(entrada, ids['informativo:0'], { rol: 'PENDIENTE' })
  assert.equal(verificarPieV2(pendiente).verificacionV2.estado, 'CON_PENDIENTES')
  assert.equal(aplicar(verificarPieV2(pendiente)).aplicable, false)
  const parcial = conRespuesta(entrada, (ia) => ({ ...ia, estado: 'PARCIAL' }))
  assert.ok(codigos(verificarPieV2(parcial).verificacionV2.pendientes).includes('IA_RESPUESTA_PARCIAL'))
  const conOperador = conRespuesta(entrada, (ia) => ({ ...ia, requiereOperador: true }))
  assert.ok(codigos(verificarPieV2(conOperador).verificacionV2.pendientes).includes('IA_REQUIERE_OPERADOR'))
})

test('respuesta de IA incompleta, duplicada o con ids desconocidos: incoherencia', () => {
  const { entrada } = generarEscenarioPie({}, 76)
  const incompleta = conRespuesta(entrada, (ia) => ({ ...ia, observaciones: ia.observaciones.slice(1) }))
  assert.ok(codigos(verificarPieV2(incompleta).verificacionV2.incoherencias).includes('RESPUESTA_IA_INCOMPLETA'))
  const duplicada = conRespuesta(entrada, (ia) => ({ ...ia, observaciones: [...ia.observaciones, ia.observaciones[0]] }))
  assert.ok(codigos(verificarPieV2(duplicada).verificacionV2.incoherencias).includes('DECISION_IA_DUPLICADA'))
  const desconocida = conRespuesta(entrada, (ia) => ({ ...ia, observaciones: [...ia.observaciones, { ...ia.observaciones[0], id: 'obs:ffffffffffffffff' }] }))
  assert.ok(codigos(verificarPieV2(desconocida).verificacionV2.incoherencias).includes('DECISION_IA_ID_DESCONOCIDO'))
})

test('decisión incoherente con su rol: no participa de los cálculos y vuelve NO_APLICABLE', () => {
  const { entrada, ids } = generarEscenarioPie({}, 77)
  const casos = [
    { rol: 'COMPONENTE', concepto: 'SUBTOTAL' },
    { incluye: ['ICL'] },
    { alicuotaIva: '21.000000' },
    { identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } },
    { operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.neto, sumandos: [], columnas: [] } },
  ]
  for (const cambios of casos) {
    const resultado = verificarPieV2(conDecisionIA(entrada, ids['informativo:0'], cambios))
    assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE', JSON.stringify(cambios))
    assert.ok(codigos(resultado.verificacionV2.incoherencias).includes('DECISION_INCOHERENTE'))
  }
})

test('sin IA ni operador: lo que no resuelve SES queda pendiente (residuo para la IA)', () => {
  const { entrada } = generarEscenarioPie({}, 78)
  const sinDecisiones = structuredClone(entrada)
  sinDecisiones.decisiones.ia = null
  const resultado = verificarPieV2(sinDecisiones)
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  const materiales = resultado.observaciones.filter(({ material }) => material)
  assert.equal(codigos(resultado.verificacionV2.pendientes).filter((codigo) => codigo === 'OBSERVACION_SIN_DECISION').length, materiales.length)
  assert.ok(resultado.observaciones.filter(({ material }) => !material).every(({ decision }) => decision.origen === 'SES_ESTRUCTURAL'))
  assert.ok(codigos(resultado.verificacionV2.pendientes).includes('TOTAL_ANCLA_SIN_DECIDIR'))
  assert.equal(resultado.verificacionV2.incoherencias.length, 0)
})

test('decisiones parciales: una identidad que no cierra por falta de decisiones es pendiente, no incoherencia', () => {
  const { entrada, ids } = generarEscenarioPie({ percepciones: 2 }, 80)
  const parcial = conRespuesta(entrada, (ia) => ({
    ...ia,
    observaciones: ia.observaciones.map((item) => (item.id === ids['percepcion:1']
      ? { ...item, rol: 'PENDIENTE', concepto: null, identidadTributaria: null } : item)),
  }))
  const resultado = verificarPieV2(parcial)
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES', JSON.stringify(resultado.verificacionV2))
  assert.ok(codigos(resultado.verificacionV2.pendientes).includes('IDENTIDAD_INCOMPLETA'))
  // Resuelta la observación como componente, la misma identidad cierra.
  assert.equal(verificarPieV2(entrada).verificacionV2.estado, 'VERIFICADA')
})

test('todo decidido por el operador y verificado: VERIFICADA, pero no hay propuesta de IA que aplicar', () => {
  const { entrada } = generarEscenarioPie({}, 79)
  const deOperador = structuredClone(entrada)
  deOperador.decisiones.operador = entrada.decisiones.ia.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision }))
  deOperador.decisiones.ia = null
  const resultado = verificarPieV2(deOperador)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(aplicar(resultado).motivos, ['SIN_PROPUESTA_IA'])
})

// ── Ambigüedades (ajuste de seguridad) ──

test('regresión: RESUELTO + requiereOperador=false + una ambigüedad ya no queda VERIFICADA ni se aplica sola', () => {
  const { entrada, ids } = generarEscenarioPie({}, 81)
  const conAmbiguedad = conRespuesta(entrada, (ia) => ({
    ...ia, estado: 'RESUELTO', requiereOperador: false,
    ambiguedades: [{ ids: [ids.resumenTributos], descripcion: 'podría no incluir todos los renglones' }],
  }))
  const resultado = verificarPieV2(conAmbiguedad)
  assert.equal(resultado.verificacionV2.estado, 'CON_PENDIENTES')
  const ambiguedad = resultado.verificacionV2.pendientes.find(({ codigo }) => codigo === 'AMBIGUEDAD_IA')
  assert.deepEqual(ambiguedad.ids, [ids.resumenTributos], 'señala exactamente lo pendiente')
  const decision = aplicar(resultado)
  assert.equal(decision.aplicable, false)
  assert.ok(decision.motivos.includes('AMBIGUEDADES'))
  assert.ok(decision.motivos.includes('PENDIENTES'))
  // Sin la ambigüedad, la misma respuesta es aplicable.
  assert.equal(aplicar(verificarPieV2(entrada)).aplicable, true)
})

test('ambigüedad: exige al menos un id, existente, con importe y sin repetir', () => {
  const { entrada, ids } = generarEscenarioPie({}, 82)
  const conAmbiguedades = (lista) => verificarPieV2(conRespuesta(entrada, (ia) => ({ ...ia, ambiguedades: lista })))
  assert.ok(codigos(conAmbiguedades([{ ids: [], descripcion: 'x' }]).verificacionV2.incoherencias).includes('RESPUESTA_IA_INVALIDA'))
  assert.ok(codigos(conAmbiguedades([{ ids: ['obs:ffffffffffffffff'], descripcion: 'x' }]).verificacionV2.incoherencias).includes('AMBIGUEDAD_ID_DESCONOCIDO'))
  assert.ok(codigos(conAmbiguedades([{ ids: [ids['sinImporte:0']], descripcion: 'x' }]).verificacionV2.incoherencias).includes('AMBIGUEDAD_SOBRE_OBSERVACION_SIN_IMPORTE'))
  const repetida = conAmbiguedades([{ ids: [ids.neto, ids.neto], descripcion: 'x' }])
  assert.equal(repetida.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(codigos(repetida.verificacionV2.incoherencias).includes('AMBIGUEDAD_IDS_DUPLICADOS'))
})
