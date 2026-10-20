import assert from 'node:assert/strict'
import test from 'node:test'

import { validarDecisionPieV2 } from '../../backend/src/domain/interpretacionPie/contratoPieV2.js'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import {
  JURISDICCIONES_PIE_V2,
  OPCIONES_INTERPRETACION_PIE_V2,
  decisionDesdeOpcionPieV2,
  describirDecisionPieV2,
  filasPieV2,
  motivoOperativoPieV2,
  objetivoTotalPieV2,
  opcionDeDecisionPieV2,
  pendientesGlobalesPieV2,
  presentarFallaIAPieV2,
  presentarMotivosNoAplicablePieV2,
  resumenPieV2,
} from '../src/components/documentos/pieV2RevisionVista.js'
import { decisionIAPieV2, escenarioPieV2, preparacionConIA, preparacionSinIA } from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1 — vista pura del panel del pie v2: decisiones del contrato real, textos operativos (sin códigos)
// y marcado de pendientes (en rojo sólo lo no resuelto).

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const OBJETIVO = 'obs:0123456789abcdef'
const PARECE_CODIGO = /[A-Z]{2,}_[A-Z]{2,}|obs:|\{|\}/

const conPreparacion = async (fabricar) => {
  const escenario = escenarioPieV2()
  const coordinador = crearCoordinadorPieV2({ preparar: async (solicitud) => fabricar(escenario, solicitud) })
  await coordinador.asegurarPreparacion(REVISION)
  return { coordinador, ...escenario }
}

test('cada opción produce una decisión válida para el contrato del backend y se reconoce de vuelta', () => {
  for (const opcion of OPCIONES_INTERPRETACION_PIE_V2) {
    const decision = decisionDesdeOpcionPieV2(opcion.clave, { jurisdiccion: 'AR-B', objetivoTotal: OBJETIVO })
    assert.deepEqual(validarDecisionPieV2(decision), { valida: true, errores: [] }, opcion.clave)
    assert.equal(opcionDeDecisionPieV2(decision).clave, opcion.clave)
  }
  assert.equal(decisionDesdeOpcionPieV2('PERCEPCION_IIBB', {}), null, 'sin provincia no hay decisión')
  assert.equal(decisionDesdeOpcionPieV2('PERCEPCION_IIBB', { jurisdiccion: 'XX' }), null)
  assert.equal(decisionDesdeOpcionPieV2('REPITE_TOTAL', {}), null, 'sin total decidido no hay control')
  assert.equal(decisionDesdeOpcionPieV2('DESCONOCIDA'), null)
  assert.equal(opcionDeDecisionPieV2(decisionDesdeOpcionPieV2('PERCEPCION_IIBB', { jurisdiccion: 'AR-X' })).jurisdiccion, 'AR-X')
  assert.ok(JURISDICCIONES_PIE_V2.every(({ codigo }) => decisionDesdeOpcionPieV2('PERCEPCION_IIBB', { jurisdiccion: codigo }) != null))
})

test('los textos para el operador no exponen códigos internos, ids ni JSON', () => {
  const textos = [
    ...OPCIONES_INTERPRETACION_PIE_V2.map(({ etiqueta }) => etiqueta),
    ...OPCIONES_INTERPRETACION_PIE_V2.map(({ clave }) => describirDecisionPieV2(decisionDesdeOpcionPieV2(clave, { jurisdiccion: 'AR-S', objetivoTotal: OBJETIVO }))),
    describirDecisionPieV2(null),
    ...['AMBIGUEDAD_IA', 'OBSERVACION_SIN_DECISION', 'PROPUESTA_DIFIERE_DE_OPERADOR', 'TRIBUTO_SIN_CONFIGURACION', 'TOTAL_ANCLA',
      'CONTROL_FUERA_DE_TOLERANCIA', 'CODIGO_NUEVO_DESCONOCIDO'].map((codigo) => motivoOperativoPieV2([codigo])),
  ]
  for (const texto of textos) assert.doesNotMatch(texto, PARECE_CODIGO, texto)
  const conGlobales = { verificacion: { incoherencias: [{ codigo: 'TOTAL_ANCLA', ids: [] }], pendientes: [{ codigo: 'OTRO_DESCONOCIDO', ids: [] }, { codigo: 'X', ids: [OBJETIVO] }] } }
  const globales = pendientesGlobalesPieV2(conGlobales)
  assert.equal(globales.length, 2, 'sólo los pendientes sin observación propia')
  for (const texto of globales) assert.doesNotMatch(texto, PARECE_CODIGO, texto)
  assert.deepEqual(pendientesGlobalesPieV2(null), [])
})

test('saldo de IA agotado: muestra un aviso específico y evita un reintento inútil', () => {
  const saldo = presentarFallaIAPieV2({ estado: 'FALLIDA', codigo: 'IA_SALDO_AGOTADO' })
  assert.equal(saldo.reintentable, false)
  assert.match(saldo.mensaje, /saldo del servicio de IA está agotado/i)
  assert.match(saldo.mensaje, /resolver manualmente/i)
  assert.doesNotMatch(saldo.mensaje, /IA_SALDO_AGOTADO|credit_balance_exhausted|openai|sk-/i)

  const generica = presentarFallaIAPieV2({ estado: 'FALLIDA', codigo: 'IA_NO_DISPONIBLE' })
  assert.equal(generica.reintentable, true)
  assert.match(generica.mensaje, /No se pudo completar el análisis automático/)
  assert.equal(presentarFallaIAPieV2({ estado: 'EJECUTADA', codigo: null }), null)
})

test('entrada no aplicable: explica que la IA no se ejecutó y dirige la duplicidad tributaria al detalle', () => {
  const motivos = presentarMotivosNoAplicablePieV2({
    estado: 'NO_APLICABLE',
    motivosNoAplicable: [
      { codigo: 'COLUMNA_CON_DOS_TRIBUTOS', numeroLinea: null },
      { codigo: 'COLUMNA_CON_DOS_TRIBUTOS', numeroLinea: null },
    ],
  })
  assert.deepEqual(motivos, [{
    mensaje: 'Una misma columna del detalle quedó asignada a dos tributos. Elegí un único tributo para cada columna.',
    revisarDetalle: true,
  }])
  assert.deepEqual(presentarMotivosNoAplicablePieV2({ estado: 'LISTA_PARA_CONFIRMAR' }), [])
})

test('sin decisiones: las observaciones con importe quedan pendientes, con motivo operativo', async () => {
  const { coordinador } = await conPreparacion(({ entrada }) => preparacionSinIA({ entrada }))
  const filas = filasPieV2(coordinador.estado()).filter(({ material }) => material)
  assert.ok(filas.length > 0 && filas.every(({ pendiente, motivo }) => pendiente && typeof motivo === 'string'))
  for (const { motivo, interpretacion } of filas) assert.doesNotMatch(`${motivo} ${interpretacion}`, PARECE_CODIGO)
})

test('propuesta verificada: lo precargado no se marca en rojo y el origen es SES', async () => {
  const { coordinador } = await conPreparacion(({ entrada, respuesta }) => preparacionConIA({ entrada, respuesta }))
  const filas = filasPieV2(coordinador.estado()).filter(({ material }) => material)
  assert.ok(filas.length > 0)
  assert.ok(filas.every(({ pendiente, motivo, origen }) => !pendiente && motivo == null && origen === 'SES'))
  const total = filas.find(({ decision }) => decision?.rol === 'TOTAL')
  assert.equal(objetivoTotalPieV2(filas, 'otra'), total.id)
  assert.equal(objetivoTotalPieV2(filas, total.id), null, 'una observación no repite su propio total')
})

test('una fila pendiente que el operador decide después deja de estar en rojo hasta reverificar', async () => {
  const { coordinador, respuesta } = await conPreparacion(({ entrada }) => preparacionSinIA({ entrada }))
  const [primera] = filasPieV2(coordinador.estado()).filter(({ pendiente }) => pendiente)
  coordinador.editarDecision(primera.id, decisionIAPieV2(respuesta, primera.id))
  const editada = filasPieV2(coordinador.estado()).find(({ id }) => id === primera.id)
  assert.deepEqual([editada.pendiente, editada.origen, editada.motivo], [false, 'Operador', null])
  assert.ok(filasPieV2(coordinador.estado()).some(({ id, pendiente }) => id !== primera.id && pendiente), 'el resto sigue pendiente')
})

test('resumen: sólo importes, con su interpretación final y sin campos técnicos', async () => {
  const { coordinador } = await conPreparacion(({ entrada, respuesta }) => preparacionConIA({ entrada, respuesta }))
  const resumen = resumenPieV2(coordinador.estado())
  assert.equal(resumen.length, filasPieV2(coordinador.estado()).filter(({ material }) => material).length)
  for (const fila of resumen) {
    assert.deepEqual(Object.keys(fila).sort(), ['etiqueta', 'id', 'importe', 'interpretacion'])
    assert.doesNotMatch(fila.interpretacion, PARECE_CODIGO)
  }
  assert.deepEqual(resumenPieV2({ preparacion: null }), [])
})
