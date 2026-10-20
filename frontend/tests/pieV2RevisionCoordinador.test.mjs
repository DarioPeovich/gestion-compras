import assert from 'node:assert/strict'
import test from 'node:test'

import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import {
  ESTADOS_PIE_V2_REVIEW,
  FUENTES_DECISION_PIE_V2,
  MODOS_IA_PIE_V2,
  construirPayloadConfirmacionPieV2,
  decisionesVisiblesPieV2,
  evaluarConfirmacionPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import {
  decisionIAPieV2,
  escenarioPieV2,
  preparacionConIA,
  preparacionFallida,
  preparacionSinIA,
} from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1 — ciclo de vida del pie v2 en Review: preparación automática única por insumos, aceptación con
// «Siguiente» (reverificación sin IA), fallas, reintento explícito, concurrencia y reapertura. El
// «backend» simulado responde con preparaciones REALES del dominio según la solicitud recibida.

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const OTRA_REVISION = Object.freeze({ ...REVISION, updatedAt: '2026-10-18T10:00:00.000Z' })

// Backend simulado: IA sólo con SI_CORRESPONDE y residuo (como P7B-3); si no, preparación determinística.
const backendSimulado = ({ respuesta: respuestaIA = null, fallas = [] } = {}) => {
  const { entrada, ids, respuesta } = escenarioPieV2()
  const ia = respuestaIA ?? respuesta
  const materiales = respuesta.observaciones.map(({ id }) => id)
  const llamadas = []
  const preparar = async (solicitud) => {
    llamadas.push(structuredClone(solicitud))
    const falla = fallas[llamadas.length - 1]
    if (falla === 'IA_FALLIDA') return preparacionFallida({ entrada })
    if (falla) throw falla
    const operador = solicitud.decisiones
    const resoluciones = solicitud.resolucionesTributariasOperador
    const residuo = materiales.filter((id) => !operador.some((item) => item.id === id))
    if (solicitud.ia === MODOS_IA_PIE_V2.SI_CORRESPONDE && residuo.length > 0) return preparacionConIA({ entrada, respuesta: ia, operador, resoluciones })
    const estadoIA = residuo.length === 0 ? 'NO_REQUERIDA' : 'NO_SOLICITADA'
    return preparacionSinIA({ entrada, operador, resoluciones, ia: { estado: estadoIA, codigo: null, modelo: null, duracionMs: null } })
  }
  return { llamadas, preparar, ids, respuesta }
}
const crear = (backend, extra = {}) => {
  const cambios = []
  const coordinador = crearCoordinadorPieV2({ preparar: backend.preparar, alCambiar: (estado) => cambios.push(estado.estado), ...extra })
  return { coordinador, cambios }
}
const conDecision = (respuesta, id, cambios) => ({
  ...respuesta, observaciones: respuesta.observaciones.map((item) => (item.id === id ? { ...item, ...cambios } : item)),
})

test('al entrar al paso: una sola preparación por insumos en el mismo coordinador (re-render y doble efecto no duplican) con SI_CORRESPONDE', async () => {
  const backend = backendSimulado()
  const { coordinador } = crear(backend)
  const primera = coordinador.asegurarPreparacion(REVISION)
  // Doble invocación del efecto y re-render inmediato sobre la MISMA instancia: misma petición en curso.
  // (Montajes independientes: deduplicación de transporte, ver pieV2RevisionCorrigendum.)
  assert.equal(coordinador.asegurarPreparacion(structuredClone(REVISION)), primera)
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.CARGANDO)
  await primera
  assert.equal(coordinador.asegurarPreparacion(REVISION), null, 'preparación vigente: no se vuelve a pedir')
  assert.equal(backend.llamadas.length, 1)
  assert.equal(backend.llamadas[0].ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  assert.deepEqual(backend.llamadas[0].decisiones, [])
  assert.equal(coordinador.estado().preparacion.estado, 'PROPUESTA_VERIFICADA')
})

test('«Siguiente»: las precargas pasan a OPERADOR, se reverifica con NO_CONSULTAR y sólo avanza con LISTA_PARA_CONFIRMAR', async () => {
  const backend = backendSimulado()
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  const precargadas = decisionesVisiblesPieV2(coordinador.estado())
  assert.ok(precargadas.length > 0 && precargadas.every(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.PRECARGA))
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(backend.llamadas.length, 2, 'una sola reverificación')
  const [, segunda] = backend.llamadas
  assert.equal(segunda.ia, MODOS_IA_PIE_V2.NO_CONSULTAR, 'la segunda preparación no consulta a la IA')
  assert.deepEqual(segunda.decisiones.map(({ id }) => id).sort(), precargadas.map(({ id }) => id).sort())
  assert.ok(decisionesVisiblesPieV2(coordinador.estado()).every(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.OPERADOR))
  assert.equal(coordinador.estado().preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  // Ya lista y sin ediciones: «Siguiente» no vuelve a pedir nada.
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(backend.llamadas.length, 2)
  // La confirmación R2 sale de la última preparación y de la misma revisión.
  const payload = construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION })
  assert.equal(payload.pieV2.huellaInsumos, coordinador.estado().preparacion.huellaInsumos)
})

test('una ambigüedad impide avanzar: no se autoacepta y queda pendiente', async () => {
  const base = escenarioPieV2()
  const idAmbiguo = base.ids['informativo:0']
  const backend = backendSimulado({ respuesta: { ...base.respuesta, ambiguedades: [{ ids: [idAmbiguo], descripcion: 'dos lecturas' }] } })
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(coordinador.estado().preparacion.estado, 'REQUIERE_OPERADOR')
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  assert.equal(backend.llamadas[1].decisiones.some(({ id }) => id === idAmbiguo), false, 'la observación ambigua no se envía como del operador')
  assert.equal(evaluarConfirmacionPieV2(coordinador.estado()).puede, false)
})

test('un pendiente tributario exige selección local; elegida, la reverificación queda lista', async () => {
  const base = escenarioPieV2()
  const idPercepcion = base.ids['percepcion:0']
  const backend = backendSimulado({ respuesta: conDecision(base.respuesta, idPercepcion, { identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } }) })
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  assert.deepEqual(coordinador.estado().preparacion.resolucionesTributariasPendientes.map(({ id }) => id), [idPercepcion])
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false, 'sin elegir el tributo local no avanza')
  coordinador.elegirSeleccionTributaria(idPercepcion, { tributoSesId: 77, tributosRolesID: 1 })
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.deepEqual(backend.llamadas.at(-1).resolucionesTributariasOperador, [{ id: idPercepcion, tributoSesId: 77, tributosRolesID: 1 }])
})

test('una coincidencia local inequívoca no requiere selección: avanza sin elegir tributo', async () => {
  const backend = backendSimulado()
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  const { preparacion } = coordinador.estado()
  assert.equal(preparacion.seleccionesTributariasSugeridas.length, 1)
  assert.deepEqual(preparacion.resolucionesTributariasPendientes, [])
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.deepEqual(backend.llamadas.at(-1).resolucionesTributariasOperador, [], 'no se inventa ni persiste una selección')
})

test('una edición posterior invalida la preparación anterior hasta reverificar', async () => {
  const backend = backendSimulado()
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  await coordinador.aceptarYReverificar(REVISION)
  const id = backend.ids.neto
  coordinador.editarDecision(id, { ...decisionIAPieV2(backend.respuesta, id), concepto: 'NETO_NO_GRAVADO' })
  assert.equal(evaluarConfirmacionPieV2(coordinador.estado()).motivo, 'REQUIERE_REVERIFICACION')
  assert.throws(() => construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION }))
  await coordinador.aceptarYReverificar(REVISION)
  assert.equal(backend.llamadas.at(-1).ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
  assert.equal(backend.llamadas.at(-1).decisiones.find((item) => item.id === id).decision.concepto, 'NETO_NO_GRAVADO')
  // Cambio de insumos anteriores del Wizard: la preparación deja de valer y se vuelve a preparar.
  coordinador.sincronizar(OTRA_REVISION)
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
  await coordinador.asegurarPreparacion(OTRA_REVISION)
  assert.equal(backend.llamadas.at(-1).ia, MODOS_IA_PIE_V2.SI_CORRESPONDE, 'insumos nuevos')
})

test('409 de concurrencia: CONFLICTO_VERSION, sin reintento automático y sin poder confirmar', async () => {
  const conflicto = Object.assign(new Error('El documento fue modificado. Volvé a cargar la revisión.'), { status: 409, code: 'PIE_V2_CONCURRENCIA' })
  const backend = backendSimulado({ fallas: [conflicto] })
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION)
  assert.equal(coordinador.asegurarPreparacion(REVISION), null)
  assert.equal(backend.llamadas.length, 1)
  assert.equal(evaluarConfirmacionPieV2(coordinador.estado()).puede, false)
  // Recargar la revisión reinicia el estado (lo hace la página con el resultado de GET /revision).
  coordinador.reiniciar(null)
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
})

test('fallo de IA: se conserva la parte determinística y se resuelve manualmente sin otra consulta', async () => {
  const backend = backendSimulado({ fallas: ['IA_FALLIDA'] })
  const { coordinador } = crear(backend)
  await coordinador.asegurarPreparacion(REVISION)
  const { preparacion } = coordinador.estado()
  assert.deepEqual([preparacion.ia.estado, preparacion.estado], ['FALLIDA', 'REQUIERE_OPERADOR'])
  assert.ok(preparacion.huellaInsumos && preparacion.observaciones.length > 0, 'resultado determinístico intacto')
  for (const { id } of backend.respuesta.observaciones) coordinador.editarDecision(id, decisionIAPieV2(backend.respuesta, id))
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(backend.llamadas.at(-1).ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
})

test('reintento explícito: SI_CORRESPONDE con reintentarIA; un error de transporte no pierde decisiones manuales', async () => {
  const transporte = Object.assign(new Error('Failed to fetch'), { status: null })
  const backend = backendSimulado({ fallas: [transporte] })
  const { coordinador } = crear(backend)
  const id = backend.ids.total
  coordinador.editarDecision(id, decisionIAPieV2(backend.respuesta, id))
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.ERROR)
  assert.equal(coordinador.asegurarPreparacion(REVISION), null, 'tras una falla no reintenta solo')
  assert.equal(decisionesVisiblesPieV2(coordinador.estado()).length, 1, 'la decisión manual se conserva')
  // Sin reintento explícito, la misma combinación de insumos no vuelve a consultar a la IA…
  const sinReintento = backendSimulado()
  const otro = crear(sinReintento).coordinador
  await otro.asegurarPreparacion(REVISION)
  await otro.aceptarYReverificar(REVISION)
  assert.ok(sinReintento.llamadas.slice(1).every(({ ia }) => ia === MODOS_IA_PIE_V2.NO_CONSULTAR))
  // …el reintento explícito sí (SI_CORRESPONDE), y dos clics seguidos no duplican la petición.
  const reintento = coordinador.reintentar(REVISION)
  assert.equal(coordinador.reintentar(REVISION), reintento)
  await reintento
  assert.equal(backend.llamadas.length, 2)
  assert.equal(backend.llamadas[1].ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  assert.deepEqual(backend.llamadas[1].decisiones.map(({ id: idDecision }) => idDecision), [id])
})

test('reapertura: las decisiones persistidas se hidratan como OPERADOR y la huella antigua no se reutiliza', async () => {
  const backend = backendSimulado()
  const decisionesOperador = backend.respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(backend.respuesta, id) }))
  const persistido = {
    vigente: true, confirmadaEn: '2026-10-17T12:00:00.000Z', confirmadaPorUsuarioId: '22222222-2222-4222-8222-222222222222',
    decisiones: { huellaInsumos: 'a'.repeat(64), decisionesOperador, resolucionesTributariasOperador: [] },
  }
  const { coordinador } = crear(backend)
  coordinador.reiniciar(persistido)
  assert.ok(decisionesVisiblesPieV2(coordinador.estado()).every(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.OPERADOR))
  assert.equal(evaluarConfirmacionPieV2(coordinador.estado()).motivo, 'SIN_PREPARACION', 'sin preparar no se confirma')
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(backend.llamadas.length, 1, 'siempre se prepara para obtener la huella actual')
  assert.equal(backend.llamadas[0].decisiones.length, decisionesOperador.length)
  assert.equal(coordinador.estado().preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  const { pieV2 } = construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION })
  assert.notEqual(pieV2.huellaInsumos, 'a'.repeat(64))
  assert.equal(pieV2.huellaInsumos, coordinador.estado().preparacion.huellaInsumos)
  // Sin vigente: nada que hidratar.
  assert.deepEqual(crear(backend).coordinador.reiniciar({ ...persistido, vigente: false }).decisiones, {})
})

test('una respuesta de insumos anteriores se ignora si la revisión cambió mientras se preparaba', async () => {
  let liberar
  const lenta = { llamadas: [], preparar: (solicitud) => new Promise((resolver) => { lenta.llamadas.push(solicitud); liberar = resolver }) }
  const { coordinador } = crear(lenta)
  const pedido = coordinador.asegurarPreparacion(REVISION)
  coordinador.sincronizar(OTRA_REVISION)
  const { entrada } = escenarioPieV2()
  liberar(preparacionSinIA({ entrada }))
  await pedido
  assert.equal(coordinador.estado().estado, ESTADOS_PIE_V2_REVIEW.INACTIVA)
  assert.equal(coordinador.estado().preparacion, null)
})
