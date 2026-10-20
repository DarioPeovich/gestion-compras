import assert from 'node:assert/strict'
import test from 'node:test'

import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import {
  MODOS_IA_PIE_V2,
  construirPayloadConfirmacionPieV2,
  crearEstadoPieV2,
  decisionQuitadaPieV2,
  decisionesOperadorPieV2,
  decisionesQuitadasPendientesPieV2,
  editarDecisionPieV2,
  evaluarConfirmacionPieV2,
  hidratarDecisionesPersistidasPieV2,
  iniciarPreparacionPieV2,
  quitarDecisionPieV2,
  registrarPreparacionPieV2,
  sincronizarInsumosPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import { decisionDesdeOpcionPieV2, efectoSelectorInterpretacionPieV2, filasPieV2 } from '../src/components/documentos/pieV2RevisionVista.js'
import { decisionIAPieV2, escenarioPieV2, preparacionConIA, preparacionSinIA } from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1D — borrado explícito y durable: una decisión vaciada por el operador queda marcada (estado
// transitorio del frontend), se muestra sin decisión y pendiente, nunca reactiva la decisión de la
// preparación que tenía detrás y bloquea «Siguiente» hasta volver a decidir.

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const OTRA_REVISION = Object.freeze({ ...REVISION, updatedAt: '2026-10-18T10:00:00.000Z' })
const NO_REQUERIDA = Object.freeze({ estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null })

const preparar = (estado, preparacion, revision = REVISION) => {
  const { estado: cargando, secuencia, solicitud } = iniciarPreparacionPieV2(estado, { revision })
  return { estado: registrarPreparacionPieV2(cargando, { secuencia, preparacion }), solicitud }
}

// Escenario EXACTO del defecto: preparación LISTA_PARA_CONFIRMAR con una observación con importe resuelta
// determinísticamente por SES (decisión presente, precargable: false) que NO estaba en la solicitud.
const escenarioDeterministico = () => {
  const { entrada, ids, respuesta } = escenarioPieV2()
  const id = ids.neto
  const todas = respuesta.observaciones.map(({ id: idObs }) => ({ id: idObs, decision: decisionIAPieV2(respuesta, idObs) }))
  let estado = crearEstadoPieV2()
  for (const item of todas.filter((item) => item.id !== id)) estado = editarDecisionPieV2(estado, item.id, item.decision)
  const preparacion = preparacionSinIA({ entrada, operador: todas, ia: NO_REQUERIDA })
  const observacion = preparacion.observaciones.find((item) => item.id === id)
  Object.assign(observacion, { procedencia: 'SES_ESTRUCTURAL', precargable: false, requiereAtencion: false, motivos: [] })
  const registrado = preparar(estado, preparacion)
  return { entrada, id, todas, decisionSes: structuredClone(observacion.decision), ...registrado }
}

test('regresión P7C-1D: una decisión SES determinística editada y luego vaciada no reaparece ni deja avanzar', async () => {
  const { entrada, id, decisionSes, estado, solicitud } = escenarioDeterministico()
  // Precondiciones exactas del defecto.
  const observacion = estado.preparacion.observaciones.find((item) => item.id === id)
  assert.equal(estado.preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  assert.deepEqual([observacion.material, observacion.precargable, observacion.procedencia], [true, false, 'SES_ESTRUCTURAL'])
  assert.notEqual(observacion.decision, null)
  assert.equal(solicitud.decisiones.some((item) => item.id === id), false)
  assert.equal(estado.solicitudPreparada.decisiones.some((item) => item.id === id), false)

  const llamadas = []
  const coordinador = crearCoordinadorPieV2({
    estadoInicial: estado,
    preparar: async (pedido) => {
      llamadas.push(structuredClone(pedido))
      return preparacionSinIA({ entrada, operador: pedido.decisiones, resoluciones: pedido.resolucionesTributariasOperador, ia: NO_REQUERIDA })
    },
  })
  const fila = () => filasPieV2(coordinador.estado()).find((item) => item.id === id)

  // 1. Inicialmente se muestra la decisión SES.
  assert.deepEqual([fila().decision, fila().origen, fila().pendiente], [decisionSes, 'SES', false])
  // 2. «Corregir»: otra decisión válida.
  const otra = decisionDesdeOpcionPieV2('NETO_NO_GRAVADO')
  coordinador.editarDecision(id, otra)
  assert.deepEqual([fila().decision, fila().origen], [otra, 'Operador'])
  // 3. Selector vaciado.
  const efecto = efectoSelectorInterpretacionPieV2('')
  assert.deepEqual(efecto, { accion: 'QUITAR' })
  coordinador.quitarDecision(id)
  // 4–5. Sin decisión, pendiente, y la decisión SES no reaparece.
  assert.deepEqual([fila().decision, fila().pendiente, fila().origen], [null, true, null])
  assert.notDeepEqual(fila().decision, decisionSes)
  assert.equal(fila().interpretacion, 'Sin interpretar')
  assert.equal(decisionQuitadaPieV2(coordinador.estado(), id), true)
  // 6. «Siguiente» devuelve false, sin una reverificación inútil.
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  assert.equal(llamadas.length, 0)
  // 7. No se enviaría ni la decisión anterior del operador ni la de SES.
  assert.equal(decisionesOperadorPieV2(coordinador.estado()).some((item) => item.id === id), false)
  // 8. El payload de confirmación no puede construirse.
  assert.equal(evaluarConfirmacionPieV2(coordinador.estado()).motivo, 'DECISIONES_QUITADAS')
  assert.throws(() => construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION }), /DECISIONES_QUITADAS/)
  // 9. Una opción completa otra vez.
  const elegida = efectoSelectorInterpretacionPieV2('NETO_GRAVADO')
  assert.equal(elegida.accion, 'EDITAR')
  coordinador.editarDecision(id, elegida.decision)
  // 10. La marca desaparece y el recorrido se reverifica normalmente.
  assert.equal(decisionQuitadaPieV2(coordinador.estado(), id), false)
  assert.deepEqual(coordinador.estado().decisionesQuitadas, [])
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
  assert.deepEqual(llamadas[0].decisiones.find((item) => item.id === id).decision, elegida.decision)
  const { pieV2 } = construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION })
  assert.deepEqual(pieV2.decisiones.find((item) => item.id === id).decision, elegida.decision)
})

test('las marcas de borrado nunca viajan: ni en la solicitud, ni en resoluciones, ni en R2', () => {
  const { id, estado } = escenarioDeterministico()
  const quitado = quitarDecisionPieV2(estado, id)
  const { solicitud } = iniciarPreparacionPieV2(quitado, { revision: REVISION })
  assert.deepEqual(Object.keys(solicitud).sort(), ['decisiones', 'ia', 'resolucionesTributariasOperador', 'revision'])
  assert.doesNotMatch(JSON.stringify(solicitud), /quitad/i)
  assert.equal(solicitud.decisiones.some((item) => item.id === id), false)
  // Re-decidida, el bloque R2 tampoco lleva marcas.
  const { estado: listo } = preparar(editarDecisionPieV2(quitado, id, decisionDesdeOpcionPieV2('NETO_GRAVADO')),
    preparacionSinIA({ entrada: escenarioPieV2().entrada, operador: decisionesOperadorPieV2(editarDecisionPieV2(quitado, id, decisionDesdeOpcionPieV2('NETO_GRAVADO'))), ia: NO_REQUERIDA }))
  const payload = construirPayloadConfirmacionPieV2(listo, { revisionActual: REVISION })
  assert.deepEqual(Object.keys(payload.pieV2).sort(), ['decisiones', 'huellaInsumos', 'perfil', 'resolucionesTributariasOperador'])
  assert.doesNotMatch(JSON.stringify(payload), /quitad/i)
})

test('una respuesta de IA no vuelve a precargar una observación vaciada explícitamente', () => {
  const { entrada, ids, respuesta } = escenarioPieV2()
  const { estado: conPrecargas } = preparar(crearEstadoPieV2(), preparacionConIA({ entrada, respuesta }))
  const id = ids['percepcion:0']
  const quitado = quitarDecisionPieV2(conPrecargas, id)
  // Reintento explícito con IA (misma clave): la propuesta vuelve a traer esa observación como precargable.
  const { estado: cargando, secuencia } = iniciarPreparacionPieV2(quitado, { revision: REVISION, reintentarIA: true })
  const propuesta = preparacionConIA({ entrada, respuesta })
  assert.ok(propuesta.decisionesPrecargables.some((item) => item.id === id))
  const registrado = registrarPreparacionPieV2(cargando, { secuencia, preparacion: propuesta })
  assert.equal(Object.hasOwn(registrado.decisiones, id), false)
  assert.equal(decisionQuitadaPieV2(registrado, id), true)
  assert.equal(filasPieV2(registrado).find((item) => item.id === id).decision, null)
})

test('ciclo de vida: reiniciar limpia las marcas; con insumos nuevos valen mientras el id exista', () => {
  const { entrada, id, estado } = escenarioDeterministico()
  const quitado = quitarDecisionPieV2(estado, id)
  // Recarga desde el servidor: estado nuevo, sin marcas.
  const coordinador = crearCoordinadorPieV2({ preparar: async () => { throw new Error('no se usa') }, estadoInicial: quitado })
  assert.deepEqual(coordinador.reiniciar(null).decisionesQuitadas, [])
  // Cambio de insumos: la marca se conserva (intervención del operador sobre el mismo id)…
  const invalidado = sincronizarInsumosPieV2(quitado, OTRA_REVISION)
  assert.equal(invalidado.preparacion, null)
  assert.deepEqual(invalidado.decisionesQuitadas, [id])
  assert.deepEqual(decisionesQuitadasPendientesPieV2(invalidado), [id], 'sin preparación no se descarta')
  // …y sigue vigente si la nueva preparación tiene esa observación,
  const { estado: conId } = preparar(invalidado, preparacionSinIA({ entrada, ia: NO_REQUERIDA }), OTRA_REVISION)
  assert.deepEqual(conId.decisionesQuitadas, [id])
  assert.equal(filasPieV2(conId).find((item) => item.id === id).decision, null)
  // …pero se descarta si el id ya no existe (otra observación, otro contenido).
  const sinObservacion = preparacionSinIA({ entrada, ia: NO_REQUERIDA })
  sinObservacion.observaciones = sinObservacion.observaciones.filter((item) => item.id !== id)
  const { estado: sinId } = preparar(invalidado, sinObservacion, OTRA_REVISION)
  assert.deepEqual(sinId.decisionesQuitadas, [])
})

test('reapertura: un pie v2 vigente se hidrata sin marcas y no pisa un vaciado del operador', () => {
  const { respuesta, ids } = escenarioPieV2()
  const persistido = {
    vigente: true, confirmadaEn: '2026-10-17T12:00:00.000Z', confirmadaPorUsuarioId: '22222222-2222-4222-8222-222222222222',
    decisiones: {
      huellaInsumos: 'a'.repeat(64),
      decisionesOperador: respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) })),
      resolucionesTributariasOperador: [],
    },
  }
  const hidratado = hidratarDecisionesPersistidasPieV2(crearEstadoPieV2(), persistido)
  assert.deepEqual(hidratado.decisionesQuitadas, [])
  assert.equal(Object.keys(hidratado.decisiones).length, respuesta.observaciones.length)
  const vaciado = hidratarDecisionesPersistidasPieV2(quitarDecisionPieV2(crearEstadoPieV2(), ids.neto), persistido)
  assert.equal(Object.hasOwn(vaciado.decisiones, ids.neto), false)
  assert.equal(decisionQuitadaPieV2(vaciado, ids.neto), true)
})
