import assert from 'node:assert/strict'
import test from 'node:test'

import { comprobarTotalesImpresosPieV2, construirEntradaPieV2 } from '../../backend/src/domain/interpretacionPie/entrada/entradaPieV2.js'
import { proyectarPreparacionPieV2 } from '../../backend/src/domain/interpretacionPie/preparacionPieV2.js'
import { verificarPieV2 } from '../../backend/src/domain/interpretacionPie/verificadorPieV2.js'
import { generarDocumentoPieV2 } from '../../backend/tests/helpers/generadorDocumentoPieV2.mjs'
import { decimal2 } from '../../backend/tests/helpers/generadorPieSintetico.mjs'
import { aplicarPropuestaEconomia, resultadoEtapaAplicable } from '../src/components/documentos/iaEtapasEstado.js'
import { crearCoordinadorPieV2 } from '../src/components/documentos/pieV2RevisionCoordinador.js'
import { TIPOS_PIE_V2_NO_LISTO, motivoPieV2NoListo, pendientesGlobalesPieV2 } from '../src/components/documentos/pieV2RevisionVista.js'
import { aplicarEvaluacionEconomicaRevision, precioCostoPuedeAvanzar } from '../src/components/documentos/revisionDocumentoComprasState.js'
import { validarPreparacionPieV2 } from '../src/services/documentosComprasService.js'
import { DOCUMENTO_ID_PIE_V2 } from './helpers/preparacionPieV2Fixtures.mjs'

// Review V3, Paso 5: la comprobación de los totales impresos que ECONOMIA difiere al pie no impide
// avanzar desde ECONOMIA, y con el pie resuelto se ejecuta: una diferencia real deja el pie sin
// confirmar, con un diagnóstico comprensible. Respuestas simuladas; documentos sintéticos.

const REGLA_PRECIO = Object.freeze({ version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_DOCUMENTAL' }] })

test('ECONOMIA con la comprobación diferida al pie: la propuesta se aplica y el paso permite avanzar', () => {
  const estado = {
    datosDraft: {
      schemaVersion: 'compras_documento_v2',
      lineas: [1, 2].map((numeroLinea) => ({ numeroLinea, tipoLinea: 'ARTICULO', extraido: { cantidad: '6' } })),
    },
    lineas: {},
    reglasEconomicasProveedor: {}, reglasEconomicasHistoricas: {}, reglasEconomicasDocumentales: {},
    reglasEconomicasTransitorias: {}, reglasEconomicas: {}, propuestasEconomicas: [],
  }
  // Resultado de ECONOMIA (V3) cuyo único pendiente es la comprobación diferida al pie.
  const resultado = {
    etapa: 'ECONOMIA', estado: 'CON_PENDIENTES',
    propuesta: { reglasEconomicas: { PRECIO_COSTO: REGLA_PRECIO }, agrupaciones: null, roles: [] },
    pendientes: [{ ambito: 'ECONOMIA', codigo: 'TOTALES_IMPRESOS_DEPENDEN_DEL_PIE', mensaje: 'x', renglones: [], columnas: [] }],
    incoherencias: [], contradicciones: [], explicaciones: [], ambiguedades: [],
  }
  assert.equal(resultadoEtapaAplicable({ resultado }), true)
  const { estado: aplicado, omitidas } = aplicarPropuestaEconomia(estado, resultado)
  assert.deepEqual(omitidas, [])
  // SES evalúa el costo de cada renglón; la conciliación no interviene en el avance del paso.
  const evaluado = aplicarEvaluacionEconomicaRevision(aplicado, {
    reglasEconomicasTransitorias: aplicado.reglasEconomicasTransitorias,
    propuestasEconomicas: [1, 2].map((numeroLinea) => ({
      numeroLinea, estado: 'PROPUESTA',
      resolucionEconomica: { precioCosto: { estado: 'PROPUESTA', valorUnitarioSesPropuesto: '100.000000' } },
    })),
  })
  assert.equal(evaluado.conciliacionEconomica, null)
  assert.equal(precioCostoPuedeAvanzar(evaluado), true)
})

// Preparación real del pie v2 (dominio del backend) con totales impresos de renglón.
const preparacionPie = (diferenciaCentavos) => {
  const generado = generarDocumentoPieV2({}, 501)
  const { lineas } = generado.datos
  const otros = lineas.slice(1).reduce((total, linea) => total + Math.round(Number(linea.extraido.netoLinea) * 100), 0)
  const suma = generado.centavos.total - generado.centavos.montoPercepcion + diferenciaCentavos
  lineas.forEach((linea, indice) => { linea.extraido.importeTotalLinea = indice === 0 ? decimal2(suma - otros) : linea.extraido.netoLinea })
  const construccion = construirEntradaPieV2({
    datos: generado.datos, maestros: generado.maestros, configuracionTributos: generado.configuracionTributos,
    catalogoTributario: generado.catalogoTributario, contexto: { documentoId: DOCUMENTO_ID_PIE_V2, versionDatos: '1' },
    decisionesOperador: generado.respuestaIA.observaciones.map(({ id, explicacion: _explicacion, ...decision }) => ({ id, decision })),
  })
  return proyectarPreparacionPieV2({
    documento: { id: DOCUMENTO_ID_PIE_V2, updatedAt: '2026-10-23T12:00:00.000Z' },
    construccion,
    resultado: verificarPieV2(construccion.entrada),
    comprobarTotalesImpresos: (mostrado) => comprobarTotalesImpresosPieV2({ datos: generado.datos, maestros: generado.maestros, resultado: mostrado }),
  })
}
const REVISION = Object.freeze({ updatedAt: '2026-10-23T12:00:00.000Z', datos: { schemaVersion: 'compras_documento_v2' } })
const coordinadorCon = (preparacion) => crearCoordinadorPieV2({ preparar: async () => structuredClone(preparacion) })

test('PIE con la percepción resuelta: los totales impresos concilian y el operador avanza', async () => {
  const preparacion = preparacionPie(0)
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true)
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  const coordinador = coordinadorCon(preparacion)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(await coordinador.aceptarYReverificar(REVISION), true)
  assert.equal(motivoPieV2NoListo(coordinador.estado()), null)
})

test('PIE con una diferencia real en los totales impresos: no avanza y el operador ve por qué', async () => {
  const preparacion = preparacionPie(5_000)
  assert.equal(validarPreparacionPieV2(preparacion, DOCUMENTO_ID_PIE_V2), true, 'el contrato público no cambia')
  assert.deepEqual([preparacion.estado, preparacion.confirmable], ['REQUIERE_OPERADOR', false])
  assert.deepEqual(pendientesGlobalesPieV2(preparacion), [
    'La suma de los totales impresos de los renglones no coincide con el total del comprobante menos las percepciones del pie: revisá los conceptos del pie o los totales de los renglones.',
  ])
  const coordinador = coordinadorCon(preparacion)
  await coordinador.asegurarPreparacion(REVISION)
  assert.equal(await coordinador.aceptarYReverificar(REVISION), false)
  assert.equal(motivoPieV2NoListo(coordinador.estado()).tipo, TIPOS_PIE_V2_NO_LISTO.DECISIONES_PENDIENTES)
})
