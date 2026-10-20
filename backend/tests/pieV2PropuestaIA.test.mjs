import assert from 'node:assert/strict'
import test from 'node:test'

import { proyectarPreparacionPieV2 } from '../src/domain/interpretacionPie/preparacionPieV2.js'
import { decidirConsultaIAPieV2, evaluarPropuestaIAPieV2, residuoPieV2 } from '../src/domain/interpretacionPie/propuestaIAPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { generarEscenarioPie } from './helpers/generadorPieSintetico.mjs'
import { IMPORTES_PIE_COMBUSTIBLE, escenarioPieCombustible } from './helpers/pieCombustibleSintetico.mjs'
import { decimalDesde } from '../src/utils/decimalCompras.js'

// P7B-2 — residuo, decisión de consulta y evaluación pura de una propuesta de IA (sin IA real: la
// "respuesta" es la sintética del generador). La decisión del operador siempre prevalece.

const CAMPOS_DECISION = ['rol', 'concepto', 'incluye', 'alicuotaIva', 'identidadTributaria', 'operacion']
const sinIA = (entrada, operador = [], resoluciones = []) => ({
  ...structuredClone(entrada), decisiones: { ia: null, operador, resolucionesTributariasOperador: resoluciones },
})
const escenario = (opciones = {}, semilla = 7) => {
  const { entrada, ids } = generarEscenarioPie(opciones, semilla)
  return { entrada, ids, respuesta: structuredClone(entrada.decisiones.ia) }
}
const decisionIA = (respuesta, id) => {
  const { id: _id, explicacion: _explicacion, ...decision } = respuesta.observaciones.find((item) => item.id === id)
  return decision
}
const conDecision = (respuesta, id, cambios) => ({
  ...respuesta, observaciones: respuesta.observaciones.map((item) => (item.id === id ? { ...item, ...cambios } : item)),
})
// Evalúa la propuesta para una entrada sin IA, con la huella real de esos insumos (salvo que se indique otra).
const evaluar = ({ entrada, respuesta, huella = null }) => {
  const resultadoSinIA = verificarPieV2(entrada)
  return {
    resultadoSinIA,
    evaluacion: evaluarPropuestaIAPieV2({ entrada, resultadoSinIA, respuestaIA: respuesta, huellaRespuesta: huella ?? resultadoSinIA.huellaInsumos }),
  }
}
const idsPrecargados = (evaluacion) => evaluacion.decisionesPrecargables.map(({ id }) => id)

// ═══ Residuo y decisión de consulta ═══

test('residuo: excluye decisiones del operador, SES_ESTRUCTURAL y selecciones locales pendientes', () => {
  const { entrada, ids, respuesta } = escenario({ sinImporte: 2 })
  const tasa = { clase: 'TASA', impuesto: null, jurisdiccion: null }
  const idPercepcion = ids['percepcion:0']
  const operador = [
    { id: ids.neto, decision: decisionIA(respuesta, ids.neto) },
    // Tributo decidido por el operador con identidad que exige elección local: no es residuo.
    { id: idPercepcion, decision: { ...decisionIA(respuesta, idPercepcion), identidadTributaria: tasa } },
  ]
  const resultado = verificarPieV2(sinIA(entrada, operador))
  assert.ok(resultado.tributosGlobales.some(({ id, motivo }) => id === idPercepcion && motivo === 'IDENTIDAD_SUBESPECIFICADA'))
  const residuo = residuoPieV2(resultado)
  for (const id of [ids.neto, idPercepcion, ids['sinImporte:0'], ids['sinImporte:1']]) assert.equal(residuo.includes(id), false, id)
  assert.deepEqual(residuo, resultado.observaciones.filter(({ material, id }) => material && id !== ids.neto && id !== idPercepcion).map(({ id }) => id))
})

test('consulta: sin residuo NO_REQUERIDA; no apto NO_APLICABLE; incoherencia previa OMITIDA; si no, REQUERIDA', () => {
  const { entrada, ids, respuesta } = escenario()
  const todas = respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIA(respuesta, id) }))
  assert.deepEqual(decidirConsultaIAPieV2({ resultadoSinIA: verificarPieV2(sinIA(entrada, todas)) }), { estado: 'NO_REQUERIDA', residuo: [], motivos: [] })

  const duplicada = sinIA(entrada)
  duplicada.detalle.columnas.push({ ...duplicada.detalle.columnas[0] })
  const noApto = verificarPieV2(duplicada)
  assert.equal(noApto.apto, false)
  assert.equal(decidirConsultaIAPieV2({ resultadoSinIA: noApto }).estado, 'NO_APLICABLE')
  assert.equal(decidirConsultaIAPieV2({ construible: false, resultadoSinIA: null }).estado, 'NO_APLICABLE')

  const dosTotales = [{ id: ids.total, decision: decisionIA(respuesta, ids.total) }, { id: ids.neto, decision: decisionIA(respuesta, ids.total) }]
  const omitida = decidirConsultaIAPieV2({ resultadoSinIA: verificarPieV2(sinIA(entrada, dosTotales)) })
  assert.equal(omitida.estado, 'OMITIDA')
  assert.ok(omitida.motivos.includes('TOTAL_ANCLA'))

  const requerida = decidirConsultaIAPieV2({ resultadoSinIA: verificarPieV2(sinIA(entrada)) })
  assert.equal(requerida.estado, 'REQUERIDA')
  assert.equal(requerida.residuo.length, respuesta.observaciones.length)
})

// ═══ Evaluación de la propuesta ═══

test('respuesta fuera de esquema → IA_RESPUESTA_INVALIDA cerrado, sin detalles del validador ni precarga', () => {
  const { entrada, respuesta } = escenario()
  for (const invalida of [{ ...respuesta, extra: 1 }, { ...respuesta, observaciones: [{ ...respuesta.observaciones[0], tributoSesId: 5 }] }, null, 'texto']) {
    const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: invalida })
    assert.deepEqual(evaluacion, {
      estado: 'IA_RESPUESTA_INVALIDA', codigo: 'IA_RESPUESTA_INVALIDA', bloqueo: null,
      resultadoConIA: null, aplicacionAutomatica: null, decisionesPrecargables: [], resultadoAlAceptar: null, confirmableAlAceptar: false,
    })
  }
})

test('propuesta completa y verificada: todo el residuo precargable, aplicable y confirmable al aceptar sin rastro de IA', () => {
  const { entrada, respuesta } = escenario()
  const { resultadoSinIA, evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta })
  assert.equal(evaluacion.resultadoConIA.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(evaluacion.aplicacionAutomatica, { aplicable: true, motivos: [], compatibilidadV1Materializada: true })
  assert.equal(evaluacion.bloqueo, null)
  assert.deepEqual(idsPrecargados(evaluacion), residuoPieV2(resultadoSinIA))
  for (const { decision } of evaluacion.decisionesPrecargables) assert.deepEqual(Object.keys(decision), CAMPOS_DECISION)
  for (const observacion of evaluacion.resultadoAlAceptar.observaciones) {
    assert.notEqual(observacion.decision.origen, 'IA')
    assert.equal(observacion.explicacion, null)
  }
  assert.equal(evaluacion.resultadoAlAceptar.huellaInsumos, resultadoSinIA.huellaInsumos)
  assert.equal(evaluacion.confirmableAlAceptar, true)
})

test('la IA nunca reemplaza ni re-emite como precargable una decisión del operador', () => {
  const { entrada, ids, respuesta } = escenario()
  const operador = [ids.neto, ids.total].map((id) => ({ id, decision: decisionIA(respuesta, id) }))
  const { evaluacion } = evaluar({ entrada: sinIA(entrada, operador), respuesta })
  assert.equal(idsPrecargados(evaluacion).includes(ids.neto), false)
  assert.equal(idsPrecargados(evaluacion).includes(ids.total), false)
  assert.equal(evaluacion.confirmableAlAceptar, true)
})

test('contradicción con el operador: prevalece el operador y no hay precarga', () => {
  const { entrada, ids, respuesta } = escenario()
  const idInformativo = ids['informativo:0']
  const operador = [{ id: idInformativo, decision: { ...decisionIA(respuesta, idInformativo), rol: 'PENDIENTE' } }]
  const { evaluacion } = evaluar({ entrada: sinIA(entrada, operador), respuesta })
  assert.ok(evaluacion.resultadoConIA.verificacionV2.contradicciones.some(({ codigo }) => codigo === 'PROPUESTA_DIFIERE_DE_OPERADOR'))
  const observacion = evaluacion.resultadoConIA.observaciones.find(({ id }) => id === idInformativo)
  assert.deepEqual([observacion.decision.origen, observacion.decision.rol], ['OPERADOR', 'PENDIENTE'])
  assert.deepEqual([evaluacion.bloqueo, evaluacion.decisionesPrecargables], ['CONTRADICCIONES', []])
  assert.equal(evaluacion.aplicacionAutomatica.aplicable, false)
})

test('ambigüedad sobre una observación: ésa no se precarga; las independientes sí', () => {
  const { entrada, ids, respuesta } = escenario()
  const idInformativo = ids['informativo:0']
  const ambigua = { ...respuesta, ambiguedades: [{ ids: [idInformativo], descripcion: 'puede ser un control o un informativo' }] }
  const { resultadoSinIA, evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: ambigua })
  assert.equal(evaluacion.bloqueo, null)
  assert.equal(idsPrecargados(evaluacion).includes(idInformativo), false)
  assert.deepEqual(idsPrecargados(evaluacion), residuoPieV2(resultadoSinIA).filter((id) => id !== idInformativo))
  assert.equal(evaluacion.aplicacionAutomatica.aplicable, false)
  assert.ok(evaluacion.aplicacionAutomatica.motivos.includes('AMBIGUEDADES'))
  assert.equal(evaluacion.confirmableAlAceptar, false, 'falta decidir la observación ambigua')
})

test('TASA e IIBB sin jurisdicción: la decisión semántica se precarga; la selección local sigue pendiente', () => {
  for (const identidad of [{ clase: 'TASA', impuesto: null, jurisdiccion: null }, { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: null }]) {
    const { entrada, ids, respuesta } = escenario()
    const idPercepcion = ids['percepcion:0']
    const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: conDecision(respuesta, idPercepcion, { identidadTributaria: identidad }) })
    assert.equal(evaluacion.bloqueo, null, JSON.stringify(identidad))
    const precargada = evaluacion.decisionesPrecargables.find(({ id }) => id === idPercepcion)
    assert.deepEqual(precargada?.decision.identidadTributaria, identidad)
    const tributo = evaluacion.resultadoAlAceptar.tributosGlobales.find(({ id }) => id === idPercepcion)
    assert.deepEqual([tributo.estado, tributo.motivo], ['PENDIENTE', 'IDENTIDAD_SUBESPECIFICADA'])
    assert.equal(evaluacion.confirmableAlAceptar, false)
  }
})

// P7C-1F: una respuesta PARCIAL es útil. Reemplaza «respuesta parcial o que requiere operador: ninguna
// precarga», que codificaba el bloqueo global excesivo.
const proyectar = ({ entrada, resultadoSinIA, evaluacion }) => proyectarPreparacionPieV2({
  documento: { id: '11111111-1111-4111-8111-111111111111', updatedAt: '2026-10-18T09:00:00.000Z' },
  construccion: { construible: true }, resultado: resultadoSinIA,
  ia: { estado: 'EJECUTADA', codigo: null, modelo: 'gpt-6-astra', duracionMs: 1 }, evaluacion,
})

test('respuesta parcial útil: lo coherente se precarga, la observación PENDIENTE no, y nada es confirmable', () => {
  const { entrada, ids, respuesta } = escenario()
  const idPendiente = ids['informativo:0']
  const parcial = { ...conDecision(respuesta, idPendiente, { rol: 'PENDIENTE', concepto: null }), estado: 'PARCIAL', requiereOperador: true }
  const { resultadoSinIA, evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: parcial })
  assert.equal(evaluacion.bloqueo, null)
  assert.deepEqual(idsPrecargados(evaluacion), residuoPieV2(resultadoSinIA).filter((id) => id !== idPendiente))
  // Los resúmenes siguen informados y la aplicación automática sigue bloqueada.
  const pendientes = evaluacion.resultadoConIA.verificacionV2.pendientes.map(({ codigo }) => codigo)
  for (const codigo of ['IA_RESPUESTA_PARCIAL', 'IA_REQUIERE_OPERADOR', 'OBSERVACION_PENDIENTE']) assert.ok(pendientes.includes(codigo), codigo)
  assert.equal(evaluacion.aplicacionAutomatica.aplicable, false)
  // Aceptar las precargas no resuelve la pendiente.
  assert.equal(evaluacion.confirmableAlAceptar, false)
  assert.ok(evaluacion.resultadoAlAceptar.verificacionV2.pendientes.some(({ codigo, ids: idsDiag }) => codigo === 'OBSERVACION_SIN_DECISION' && idsDiag.includes(idPendiente)))
  const preparacion = proyectar({ entrada, resultadoSinIA, evaluacion })
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.confirmableAlAceptar, preparacion.persistido], ['REQUIERE_OPERADOR', false, false, false])
  const atencion = preparacion.observaciones.filter(({ material, requiereAtencion }) => material && requiereAtencion).map(({ id }) => id)
  assert.deepEqual(atencion, [idPendiente], 'sólo la pendiente requiere atención')
})

test('regresión combustible (importes reales): neto, IVA, ingresos brutos y total se precargan; sólo la dudosa queda pendiente', () => {
  const { entrada, ids, respuestaParcial } = escenarioPieCombustible()
  const { resultadoSinIA, evaluacion } = evaluar({ entrada, respuesta: respuestaParcial })
  // La igualdad aritmética del pie es exacta.
  const { neto, iva, otrasPercepciones, ingresosBrutos, total } = IMPORTES_PIE_COMBUSTIBLE
  assert.ok(decimalDesde(neto).plus(iva).plus(otrasPercepciones).plus(ingresosBrutos).equals(decimalDesde(total)))
  assert.equal(evaluacion.resultadoConIA.identidad.e1.resultado, 'EXACTA')
  assert.equal(evaluacion.bloqueo, null)
  assert.deepEqual(idsPrecargados(evaluacion).sort(), [ids.neto, ids.iva, ids.ingresosBrutos, ids.total].sort())
  const iibb = evaluacion.decisionesPrecargables.find(({ id }) => id === ids.ingresosBrutos)
  assert.deepEqual(iibb.decision.identidadTributaria, { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
  const preparacion = proyectar({ entrada, resultadoSinIA, evaluacion })
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.confirmableAlAceptar, preparacion.persistido], ['REQUIERE_OPERADOR', false, false, false])
  const marcadas = preparacion.observaciones.filter(({ requiereAtencion }) => requiereAtencion).map(({ id }) => id)
  assert.deepEqual(marcadas, [ids.otrasPercepciones])
  assert.ok(preparacion.observaciones.find(({ id }) => id === ids.otrasPercepciones).motivos.includes('AMBIGUEDAD'))
  assert.equal(preparacion.aplicacionAutomatica.aplicable, false)
})

test('combustible sin tributos por renglón: la ecuación del total queda incompleta y se localiza en total e ingresos brutos', () => {
  const { entrada, ids, respuestaParcial } = escenarioPieCombustible({ tributosLineaRegistrados: false })
  const { evaluacion } = evaluar({ entrada, respuesta: respuestaParcial })
  const incompleta = evaluacion.resultadoConIA.verificacionV2.pendientes.find(({ codigo }) => codigo === 'IDENTIDAD_INCOMPLETA')
  assert.deepEqual([...incompleta.ids].sort(), [ids.total, ids.ingresosBrutos].sort(), 'participantes de E1')
  // Neto e IVA (verificados por su propia ecuación) siguen precargándose; nada se oculta ni se confirma.
  assert.equal(evaluacion.bloqueo, null)
  assert.deepEqual(idsPrecargados(evaluacion).sort(), [ids.neto, ids.iva].sort())
  assert.equal(evaluacion.confirmableAlAceptar, false)
})

test('una decisión semánticamente incoherente se localiza: no se precarga; las independientes sí', () => {
  const { entrada, ids, respuesta } = escenario()
  const idIncoherente = ids['informativo:0']
  for (const cambios of [{ concepto: 'IVA' }, { alicuotaIva: '21.000000' }, { operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.total, sumandos: [], columnas: [] } }]) {
    const { resultadoSinIA, evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: conDecision(respuesta, idIncoherente, cambios) })
    const incoherencias = evaluacion.resultadoConIA.verificacionV2.incoherencias
    assert.deepEqual(incoherencias.map(({ codigo, ids: idsDiag }) => [codigo, idsDiag]), [['DECISION_INCOHERENTE', [idIncoherente]]], JSON.stringify(cambios))
    assert.equal(evaluacion.bloqueo, null)
    assert.deepEqual(idsPrecargados(evaluacion), residuoPieV2(resultadoSinIA).filter((id) => id !== idIncoherente))
    assert.equal(evaluacion.confirmableAlAceptar, false)
    assert.equal(proyectar({ entrada, resultadoSinIA, evaluacion }).confirmable, false)
  }
})

test('seguridad global: id desconocido, duplicado, sobre una observación sin importe, omitido o ambigüedad mal formada → ninguna precarga', () => {
  const { entrada, ids, respuesta } = escenario({ sinImporte: 1 })
  const [primera] = respuesta.observaciones
  const variantes = [
    ['id desconocido', { ...respuesta, observaciones: [...respuesta.observaciones, { ...primera, id: 'obs:0000000000000000' }] }],
    ['id duplicado', { ...respuesta, observaciones: [...respuesta.observaciones, { ...primera }] }],
    ['observación sin importe', { ...respuesta, observaciones: [...respuesta.observaciones, { ...primera, id: ids['sinImporte:0'] }] }],
    ['id del residuo omitido', { ...respuesta, observaciones: respuesta.observaciones.slice(1) }],
    ['ambigüedad con id desconocido', { ...respuesta, ambiguedades: [{ ids: ['obs:0000000000000000'], descripcion: 'x' }] }],
    ['ambigüedad sobre observación sin importe', { ...respuesta, ambiguedades: [{ ids: [ids['sinImporte:0']], descripcion: 'x' }] }],
  ]
  for (const [nombre, variante] of variantes) {
    const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: variante })
    assert.equal(evaluacion.estado, 'EVALUADA', nombre)
    assert.equal(evaluacion.bloqueo, 'INCOHERENCIAS', nombre)
    assert.deepEqual(evaluacion.decisionesPrecargables, [], nombre)
    assert.equal(evaluacion.confirmableAlAceptar, false, nombre)
  }
})

test('seguridad global: una incoherencia que no puede localizarse (sin total con todo decidido) bloquea toda precarga', () => {
  const { entrada, ids, respuesta } = escenario({ repeticionesTotal: 0 })
  const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: conDecision(respuesta, ids.total, { rol: 'COMPONENTE', concepto: 'IVA' }) })
  assert.ok(evaluacion.resultadoConIA.verificacionV2.incoherencias.some(({ codigo, ids: idsDiag }) => codigo === 'TOTAL_ANCLA' && idsDiag.length === 0))
  assert.deepEqual([evaluacion.bloqueo, evaluacion.decisionesPrecargables], ['INCOHERENCIAS', []])
})

test('respuesta inválida y huella distinta siguen sin precarga aunque la respuesta sea parcial', () => {
  const { entrada, respuesta } = escenario()
  const parcial = { ...respuesta, estado: 'PARCIAL', requiereOperador: true }
  assert.deepEqual(evaluar({ entrada: sinIA(entrada), respuesta: { ...parcial, observaciones: 'x' } }).evaluacion.decisionesPrecargables, [])
  const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta: parcial, huella: 'f'.repeat(64) })
  assert.deepEqual([evaluacion.bloqueo, evaluacion.decisionesPrecargables], ['HUELLA_DISTINTA', []])
})

test('operador: prevalece sobre una propuesta parcial y nunca vuelve como precarga', () => {
  const { entrada, ids, respuesta } = escenario()
  const operador = [{ id: ids.neto, decision: decisionIA(respuesta, ids.neto) }]
  const parcial = { ...conDecision(respuesta, ids['informativo:0'], { rol: 'PENDIENTE', concepto: null }), estado: 'PARCIAL', requiereOperador: true }
  const { evaluacion } = evaluar({ entrada: sinIA(entrada, operador), respuesta: { ...parcial, observaciones: parcial.observaciones.filter(({ id }) => id !== ids.neto) } })
  assert.equal(evaluacion.bloqueo, null)
  assert.equal(idsPrecargados(evaluacion).includes(ids.neto), false)
  assert.equal(evaluacion.resultadoConIA.observaciones.find(({ id }) => id === ids.neto).decision.origen, 'OPERADOR')
  // Si la propuesta parcial además contradice al operador, no se precarga nada.
  const { evaluacion: contradicha } = evaluar({ entrada: sinIA(entrada, operador), respuesta: conDecision(parcial, ids.neto, { concepto: 'EXENTO' }) })
  assert.deepEqual([contradicha.bloqueo, contradicha.decisionesPrecargables], ['CONTRADICCIONES', []])
  assert.equal(contradicha.resultadoConIA.observaciones.find(({ id }) => id === ids.neto).decision.origen, 'OPERADOR')
})

test('huella diferente: ninguna precarga y la aplicación automática lo informa', () => {
  const { entrada, respuesta } = escenario()
  const { evaluacion } = evaluar({ entrada: sinIA(entrada), respuesta, huella: 'f'.repeat(64) })
  assert.deepEqual([evaluacion.bloqueo, evaluacion.decisionesPrecargables], ['HUELLA_DISTINTA', []])
  assert.ok(evaluacion.aplicacionAutomatica.motivos.includes('HUELLA_DISTINTA'))
  const sinHuella = evaluarPropuestaIAPieV2({ entrada: sinIA(entrada), resultadoSinIA: verificarPieV2(sinIA(entrada)), respuestaIA: respuesta, huellaRespuesta: null })
  assert.equal(sinHuella.bloqueo, 'HUELLA_DISTINTA')
})

test('conserva las selecciones tributarias locales del operador al simular la aceptación', () => {
  const { entrada, ids, respuesta } = escenario()
  const idPercepcion = ids['percepcion:0']
  const resoluciones = [{ id: idPercepcion, tributoSesId: 321, tributosRolesID: 2 }]
  const { evaluacion } = evaluar({ entrada: sinIA(entrada, [], resoluciones), respuesta })
  const tributo = evaluacion.resultadoAlAceptar.tributosGlobales.find(({ id }) => id === idPercepcion)
  assert.deepEqual([tributo.fuente, tributo.tributoSesId], ['OPERADOR', 321])
  assert.deepEqual(evaluacion.resultadoAlAceptar.seleccionesTributarias, [{ ...resoluciones[0], estado: 'APLICADA' }])
  assert.equal(evaluacion.confirmableAlAceptar, true)
})

test('pura: no muta la entrada, el resultado ni la respuesta', () => {
  const { entrada, respuesta } = escenario()
  const base = sinIA(entrada)
  const resultadoSinIA = verificarPieV2(base)
  const copias = structuredClone([base, resultadoSinIA, respuesta])
  const primera = evaluarPropuestaIAPieV2({ entrada: base, resultadoSinIA, respuestaIA: respuesta, huellaRespuesta: resultadoSinIA.huellaInsumos })
  const segunda = evaluarPropuestaIAPieV2({ entrada: base, resultadoSinIA, respuestaIA: respuesta, huellaRespuesta: resultadoSinIA.huellaInsumos })
  assert.deepEqual([base, resultadoSinIA, respuesta], copias)
  assert.deepEqual(primera, segunda)
})
