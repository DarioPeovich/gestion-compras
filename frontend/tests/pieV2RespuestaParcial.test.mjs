import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { escenarioPieCombustible } from '../../backend/tests/helpers/pieCombustibleSintetico.mjs'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import {
  FUENTES_DECISION_PIE_V2,
  MODOS_IA_PIE_V2,
  construirPayloadConfirmacionPieV2,
  decisionesVisiblesPieV2,
} from '../src/components/documentos/pieV2ReviewState.js'
import { decisionDesdeOpcionPieV2, filasPieV2, motivoOperativoPieV2, pendientesGlobalesPieV2 } from '../src/components/documentos/pieV2RevisionVista.js'
import { validarPreparacionPieV2 } from '../src/services/documentosComprasService.js'
import { DOCUMENTO_ID_PIE_V2, preparacionConIA, preparacionSinIA } from './helpers/preparacionPieV2Fixtures.mjs'

// P7C-1F — una respuesta PARCIAL de la IA es útil en Review: lo coherente se precarga (no rojo), sólo lo
// dudoso queda en rojo, los mensajes globales se muestran sin teñir las filas independientes y «Siguiente»
// reverifica todo y sólo avanza sin pendientes. Pie de combustible con los importes reales del caso que
// motivó la fase; las preparaciones salen del dominio real del backend.

const REVISION = Object.freeze({ updatedAt: '2026-10-18T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const PARECE_CODIGO = /[A-Z]{2,}_[A-Z]{2,}|obs:|\{|\}/

// Backend simulado: con SI_CORRESPONDE y residuo, la respuesta parcial de la IA; si no, determinístico.
const backend = () => {
  const { entrada, ids, respuestaParcial } = escenarioPieCombustible()
  const llamadas = []
  const preparar = async (solicitud) => {
    llamadas.push(structuredClone(solicitud))
    const operador = solicitud.decisiones
    const resoluciones = solicitud.resolucionesTributariasOperador
    const residuo = Object.values(ids).filter((id) => !operador.some((item) => item.id === id))
    if (solicitud.ia === MODOS_IA_PIE_V2.SI_CORRESPONDE && residuo.length > 0) return preparacionConIA({ entrada, respuesta: respuestaParcial, operador, resoluciones })
    return preparacionSinIA({ entrada, operador, resoluciones, ia: { estado: residuo.length === 0 ? 'NO_REQUERIDA' : 'NO_SOLICITADA', codigo: null, modelo: null, duracionMs: null } })
  }
  return { ids, llamadas, preparar, entrada, respuestaParcial }
}

test('la preparación parcial cumple el contrato público y precarga sólo lo seguro', async () => {
  const simulado = backend()
  const preparacion = await simulado.preparar({ revision: REVISION, decisiones: [], resolucionesTributariasOperador: [], ia: MODOS_IA_PIE_V2.SI_CORRESPONDE })
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  const { ids } = simulado
  assert.deepEqual([preparacion.estado, preparacion.ia.estado, preparacion.confirmable, preparacion.confirmableAlAceptar], ['REQUIERE_OPERADOR', 'EJECUTADA', false, false])
  assert.deepEqual(preparacion.decisionesPrecargables.map(({ id }) => id).sort(), [ids.neto, ids.iva, ids.ingresosBrutos, ids.total].sort())
})

test('UI: filas seguras visibles y no rojas, sólo la dudosa en rojo, mensajes globales presentes', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  await coordinador.asegurarPreparacion(REVISION)
  const { ids } = simulado
  const filas = new Map(filasPieV2(coordinador.estado()).map((fila) => [fila.id, fila]))
  for (const id of [ids.neto, ids.iva, ids.ingresosBrutos, ids.total]) {
    const fila = filas.get(id)
    assert.ok(fila.decision != null, fila.etiqueta)
    assert.deepEqual([fila.pendiente, fila.origen, fila.motivo], [false, 'SES', null], fila.etiqueta)
  }
  assert.deepEqual([filas.get(ids.neto).interpretacion, filas.get(ids.iva).interpretacion, filas.get(ids.total).interpretacion],
    ['Neto gravado', 'IVA 21 %', 'Total del comprobante'])
  assert.equal(filas.get(ids.ingresosBrutos).interpretacion, 'Percepción de Ingresos Brutos (Buenos Aires)')
  const dudosa = filas.get(ids.otrasPercepciones)
  assert.equal(dudosa.pendiente, true)
  assert.equal(dudosa.motivo, 'La interpretación es ambigua: elegí qué representa este importe.')
  assert.deepEqual([...filas.values()].filter(({ pendiente }) => pendiente).map(({ id }) => id), [ids.otrasPercepciones])
  // Precargas, no decisiones del operador.
  assert.ok(decisionesVisiblesPieV2(coordinador.estado()).every(({ fuente }) => fuente === FUENTES_DECISION_PIE_V2.PRECARGA))
  // Mensajes globales (resúmenes) visibles, en lenguaje operativo.
  const globales = pendientesGlobalesPieV2(coordinador.estado().preparacion)
  assert.ok(globales.includes('El análisis automático no pudo interpretar todo el pie.'))
  assert.ok(globales.includes('El análisis automático necesita tu decisión.'))
  for (const texto of [...globales, ...[...filas.values()].map(({ interpretacion, motivo }) => `${interpretacion} ${motivo ?? ''}`)]) {
    assert.doesNotMatch(texto, PARECE_CODIGO, texto)
  }
})

test('panel: rojo sólo para las filas pendientes; sin «Aplicar propuesta», JSON ni explicaciones', async () => {
  const panel = await readFile(new URL('../src/components/documentos/SESPieV2Revision.jsx', import.meta.url), 'utf8')
  assert.match(panel, /const enRojo = fila\.pendiente && /)
  assert.match(panel, /data-pendiente=\{enRojo \? 'true' : 'false'\}/)
  for (const prohibido of [/Aplicar propuesta/, /JSON\.stringify/, /explicacion/, /aplicacionAutomatica/]) assert.doesNotMatch(panel, prohibido)
})

test('«Siguiente»: acepta las precargas, reverifica sin IA y no avanza mientras la dudosa siga pendiente', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  await coordinador.asegurarPreparacion(REVISION)
  const { ids } = simulado
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  const reverificacion = simulado.llamadas.at(-1)
  assert.equal(reverificacion.ia, MODOS_IA_PIE_V2.NO_CONSULTAR)
  assert.deepEqual(reverificacion.decisiones.map(({ id }) => id).sort(), [ids.neto, ids.iva, ids.ingresosBrutos, ids.total].sort())
  assert.equal(coordinador.estado().preparacion.estado, 'REQUIERE_OPERADOR')
  assert.throws(() => construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION }))
  // El operador decide la dudosa (resume los tributos por renglón ICL + IDC): ahora sí queda lista.
  coordinador.editarDecision(ids.otrasPercepciones, {
    rol: 'CONTROL', concepto: 'TRIBUTO', incluye: [], alicuotaIva: null, identidadTributaria: null,
    operacion: { tipo: 'SUMA_COLUMNAS', objetivo: null, sumandos: [], columnas: [10, 11] },
  })
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(coordinador.estado().preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  const { pieV2 } = construirPayloadConfirmacionPieV2(coordinador.estado(), { revisionActual: REVISION })
  assert.equal(pieV2.decisiones.length, 5)
  assert.doesNotMatch(JSON.stringify(pieV2), /explicacion|procedencia|origen|precarg|quitad/i)
})

test('las precargas siguen siendo editables y eliminables (P7C-1D): una quitada no vuelve con otra respuesta de la IA', async () => {
  const simulado = backend()
  const coordinador = crearCoordinadorPieV2({ preparar: simulado.preparar })
  await coordinador.asegurarPreparacion(REVISION)
  const { ids } = simulado
  coordinador.quitarDecision(ids.ingresosBrutos)
  coordinador.editarDecision(ids.neto, decisionDesdeOpcionPieV2('NETO_NO_GRAVADO'))
  await coordinador.reintentar(REVISION)
  assert.equal(simulado.llamadas.at(-1).ia, MODOS_IA_PIE_V2.SI_CORRESPONDE)
  const estado = coordinador.estado()
  assert.equal(Object.hasOwn(estado.decisiones, ids.ingresosBrutos), false, 'la quitada no se vuelve a precargar')
  assert.equal(filasPieV2(estado).find(({ id }) => id === ids.ingresosBrutos).pendiente, true)
  assert.deepEqual(estado.decisiones[ids.neto], { fuente: FUENTES_DECISION_PIE_V2.OPERADOR, decision: decisionDesdeOpcionPieV2('NETO_NO_GRAVADO') }, 'la del operador prevalece')
})

test('motivos operativos para las ecuaciones económicas localizadas', () => {
  for (const codigo of ['IDENTIDAD_INCOMPLETA', 'IDENTIDAD_NO_CIERRA', 'COMPONENTE_NO_EXPLICADO', 'PROYECCION_DISCREPANTE']) {
    assert.equal(motivoOperativoPieV2([codigo]), 'Este importe todavía no cierra con el resto del pie: revisá qué representa.', codigo)
  }
})
