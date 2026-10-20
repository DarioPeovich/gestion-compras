import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { proyectarPreparacionPieV2 } from '../../backend/src/domain/interpretacionPie/preparacionPieV2.js'
import { verificarPieV2 } from '../../backend/src/domain/interpretacionPie/verificadorPieV2.js'
import {
  DESGLOSE_OCR_TRES_RENGLONES,
  IMPORTES_TRES_RENGLONES,
  facturaCombustibleTresRenglones,
} from '../../backend/tests/helpers/pieFacturaCombustibleTresRenglones.mjs'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import { ESTADOS_PIE_V2_REVIEW } from '../src/components/documentos/pieV2ReviewState.js'
import {
  MENSAJE_PROYECCION_V1_PIE_V2,
  TIPOS_PIE_V2_NO_LISTO,
  motivoPieV2NoListo,
} from '../src/components/documentos/pieV2RevisionVista.js'
import { validarPreparacionPieV2 } from '../src/services/documentosComprasService.js'
import { DOCUMENTO_ID_PIE_V2, decisionIAPieV2, escenarioPieV2, preparacionSinIA } from './helpers/preparacionPieV2Fixtures.mjs'

// «Siguiente» en «Totales del comprobante»: cuando el pie no queda listo, el mensaje distingue decisiones
// v2 pendientes, selección tributaria local pendiente e incompatibilidad de la proyección al formato de
// registración (v1), que NO es una decisión faltante del operador. Preparaciones del dominio real.

const REVISION = Object.freeze({ updatedAt: '2026-10-19T09:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const DOCUMENTO = Object.freeze({ id: DOCUMENTO_ID_PIE_V2, updatedAt: '2026-10-18T09:00:00.000Z' })
const SIN_IA = Object.freeze({ estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null })
const tributo = (descripcionObservada, importe) => ({ codigoObservado: null, descripcionObservada, importe })

// Factura de combustible de tres renglones, todo decidido por el operador. `alterada`: un importe OCR del
// desglose con +0,05 (la proyección v1 no puede demostrarse).
const preparacionCombustible = ({ alterada = false } = {}) => {
  const [, d1, d3, d4] = DESGLOSE_OCR_TRES_RENGLONES
  const { entrada } = facturaCombustibleTresRenglones(alterada ? {
    tributosGlobalesExtraidos: [
      tributo('IDC', '904085.98'), tributo('ITC', d1), tributo('IVA', IMPORTES_TRES_RENGLONES.iva),
      tributo('ITC', d3), tributo('IDC', d4), tributo('IIBB', IMPORTES_TRES_RENGLONES.ingresosBrutos),
    ],
  } : {})
  return proyectarPreparacionPieV2({ documento: DOCUMENTO, construccion: { construible: true }, resultado: verificarPieV2(entrada), ia: SIN_IA })
}
const coordinadorCon = (preparacion) => crearCoordinadorPieV2({ preparar: async () => structuredClone(preparacion) })

test('interpretación completa con proyección v1 incompatible: la v1 es sólo informativa, la preparación queda lista y avanza', async () => {
  // Antes la proyección V1 posicional bloqueaba un pie V2 VERIFICADO; la salida es ahora el DTO directo
  // desde el resultado V2, así que su diagnóstico queda sólo como información.
  const preparacion = preparacionCombustible({ alterada: true })
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  assert.deepEqual([preparacion.estado, preparacion.verificacion.estado, preparacion.compatibilidadV1.materializada, preparacion.confirmable],
    ['LISTA_PARA_CONFIRMAR', 'VERIFICADA', false, true])
  assert.deepEqual(preparacion.compatibilidadV1.motivos.map(({ codigo, claveConcepto }) => `${codigo} · ${claveConcepto}`),
    [0, 1, 3, 4].map((indice) => `POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA · tributosGlobalesExtraidos:${indice}`))
  const coordinador = coordinadorCon(preparacion)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true, 'avanza sin proyección v1')
  assert.equal(motivoPieV2NoListo(coordinador.estado()), null)
  // El mensaje de proyección v1 ya no se presenta para un pie listo.
  assert.notEqual(motivoPieV2NoListo(coordinador.estado())?.tipo, TIPOS_PIE_V2_NO_LISTO.PROYECCION_V1)
  assert.equal(typeof MENSAJE_PROYECCION_V1_PIE_V2, 'string')
})

test('caso real corregido: la preparación queda lista y no hay motivo de bloqueo', async () => {
  const preparacion = preparacionCombustible()
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.compatibilidadV1.materializada], ['LISTA_PARA_CONFIRMAR', true, true])
  const coordinador = coordinadorCon(preparacion)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(motivoPieV2NoListo(coordinador.estado()), null)
})

test('decisiones v2 realmente pendientes y selección tributaria pendiente se informan por separado', async () => {
  const { entrada, ids, respuesta } = escenarioPieV2()
  // Sin decisiones: pendientes reales.
  const pendientes = crearCoordinadorPieV2({ preparar: async () => preparacionSinIA({ entrada }) })
  await pendientes.asegurarPreparacion(REVISION)
  assert.deepEqual(
    [motivoPieV2NoListo(pendientes.estado()).tipo, motivoPieV2NoListo(pendientes.estado()).mensaje],
    [TIPOS_PIE_V2_NO_LISTO.DECISIONES_PENDIENTES, 'Quedan decisiones pendientes en el pie del comprobante.'],
  )
  // Todo decidido, pero un tributo sin tributo local unívoco (TASA): falta la selección local.
  const operador = respuesta.observaciones.map(({ id }) => ({ id, decision: decisionIAPieV2(respuesta, id) }))
  const conTasa = operador.map((item) => (item.id === ids['percepcion:0']
    ? { ...item, decision: { ...item.decision, identidadTributaria: { clase: 'TASA', impuesto: null, jurisdiccion: null } } }
    : item))
  const seleccion = crearCoordinadorPieV2({ preparar: async (solicitud) => preparacionSinIA({ entrada, operador: solicitud.decisiones }) })
  for (const { id, decision } of conTasa) seleccion.editarDecision(id, decision)
  await seleccion.asegurarPreparacion(REVISION)
  assert.ok(seleccion.estado().preparacion.resolucionesTributariasPendientes.length > 0)
  assert.equal(motivoPieV2NoListo(seleccion.estado()).tipo, TIPOS_PIE_V2_NO_LISTO.SELECCION_TRIBUTARIA)
})

test('error de transporte y conflicto de versión tienen su propio motivo', () => {
  assert.equal(motivoPieV2NoListo({ estado: ESTADOS_PIE_V2_REVIEW.ERROR, error: { mensaje: 'Sin conexión' }, preparacion: null }).mensaje, 'Sin conexión')
  assert.equal(motivoPieV2NoListo({ estado: ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION, error: null, preparacion: null }).tipo, TIPOS_PIE_V2_NO_LISTO.CONFLICTO_VERSION)
})

test('página y panel: el mensaje sale del motivo; la incompatibilidad v1 se muestra con su diagnóstico técnico aparte', async () => {
  const pagina = await readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8')
  const rama = pagina.slice(pagina.indexOf('const lista = await coordinadorPieV2.aceptarYReverificar'), pagina.indexOf('setPasoWizard((actual) => avanzarPasoWizard'))
  assert.match(rama, /const motivo = motivoPieV2NoListo\(coordinadorPieV2\.estado\(\)\)/)
  assert.match(rama, /type: motivo\?\.tipo === TIPOS_PIE_V2_NO_LISTO\.PROYECCION_V1 \? 'error' : 'warning'/)
  assert.match(rama, /message: motivo\?\.mensaje \?\?/)
  assert.match(rama, /if \(!lista\) \{[\s\S]*?return\s*\}/, 'sin proyección v1 válida no avanza')
  const panel = await readFile(new URL('../src/components/documentos/SESPieV2Revision.jsx', import.meta.url), 'utf8')
  assert.match(panel, /data-motivo="PROYECCION_V1"/)
  assert.match(panel, /<summary className="cursor-pointer">Diagnóstico técnico<\/summary>/)
})
