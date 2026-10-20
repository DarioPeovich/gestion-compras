import assert from 'node:assert/strict'
import test from 'node:test'

import { construirPerfilInterpretacionFacturaDesdeRevisionConfirmada } from '../src/domain/interpretacionFactura/aprendizaje.js'
import { ESTADOS_DECISION_CONFIRMADA, evaluarSnapshotColumnasConfirmado } from '../src/utils/decisionesInterpretacionRevision.js'
import { REGLAS_COMBUSTIBLE, primeraFacturaConfirmada } from './helpers/facturaCombustibleColumnasFixtures.mjs'
import {
  confirmar,
  confirmarConOperador,
  confirmarConPerfil,
  crearEmpresa,
  decisionesOperador,
  factura,
  preparar,
} from './helpers/revisionPieV2Flujo.mjs'

// Evidencia OCR de columnas vs. interpretación confirmada. `estructuraColumnasDetalle` y
// `estructuraColumnasEconomicas` son EVIDENCIA (lo que leyó el OCR, protegida e inmutable en el camino del
// pie v2); `interpretacionColumnasDetalleConfirmada` es la DECISIÓN aceptada (del operador o de un perfil
// local compatible). Que la decisión corrija o complete la semántica OCR no es obsolescencia.
// Regresión: A-01111-00203266 (columnas aplicadas desde el perfil, evidencia OCR conservada) respondía
// 400 «La interpretación confirmada de las columnas del detalle no coincide con la revisión».

const { VIGENTE, NO_VIGENTE } = ESTADOS_DECISION_CONFIRMADA

test('regresión: evidencia OCR persistida con otra semántica (o nula) y snapshot completo → preparación y confirmación exitosas', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, ocrDiferente: true })
  // La evidencia difiere de la decisión confirmada en varias columnas (nula, otra semántica).
  const semanticaOcr = new Map(datos.estructuraColumnasDetalle.map(({ ordenColumna, semantica }) => [ordenColumna, semantica]))
  const diferentes = datos.interpretacionColumnasDetalleConfirmada.columnas.filter(({ ordenColumna, semantica }) => (semanticaOcr.get(ordenColumna) ?? 'NO_APLICA') !== semantica)
  assert.ok(diferentes.length >= 3, JSON.stringify(diferentes))
  assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, VIGENTE, 'la decisión confirmada es la autoridad')
  const { preparacion, final, respuesta } = await confirmarConOperador({ datos })
  assert.equal(preparacion.estado, 'LISTA_PARA_CONFIRMAR')
  // La evidencia OCR llega y queda exactamente como se persistió; la decisión, también.
  assert.deepEqual(final.estructuraColumnasDetalle, datos.estructuraColumnasDetalle)
  assert.deepEqual(final.estructuraColumnasEconomicas, datos.estructuraColumnasEconomicas)
  assert.deepEqual(final.interpretacionColumnasDetalleConfirmada, datos.interpretacionColumnasDetalleConfirmada)
  assert.equal(respuesta.documento.listoParaRegistrar, true)
})

test('perfil local: columnas aplicadas desde el perfil con evidencia OCR distinta → confirmación desde el perfil sin IA', async () => {
  const empresa = crearEmpresa()
  await confirmarConOperador({ empresa, datos: await factura({ netos: [80750, 20000], percepcion: 1000, ocrDiferente: true }) })
  // Segunda factura: el OCR vuelve a leer las columnas distinto; el snapshot es el que materializa Review
  // desde el perfil (las mismas decisiones aprendidas).
  const segunda = await factura({ netos: [96900, 23500], percepcion: 1830.4, ocrDiferente: true })
  const { preparacion, final, ia } = await confirmarConPerfil({ empresa, datos: segunda })
  assert.equal(ia.llamadas.length, 0)
  assert.equal(preparacion.perfil.estado, 'APLICADO')
  assert.deepEqual(final.estructuraColumnasDetalle, segunda.estructuraColumnasDetalle, 'la evidencia OCR se conserva')
  assert.ok(final.interpretacionPieV2.vigente.resultado.observaciones.filter(({ material }) => material)
    .every(({ decision }) => decision.origen === 'PERFIL_LOCAL'))
})

test('siguen rechazándose: columna inexistente, orden duplicado, columna sin decisión, semántica inválida y forma inválida', async () => {
  const datos = await factura({ netos: [80750, 20000], percepcion: 1000, ocrDiferente: true })
  const casos = [
    ['COLUMNA_INEXISTENTE', (columnas) => [...columnas, { ordenColumna: 99, semantica: 'NO_APLICA' }]],
    ['ORDEN_DUPLICADO', (columnas) => [...columnas, { ...columnas[0] }]],
    ['COLUMNA_SIN_DECISION', (columnas) => columnas.slice(1)],
    ['SEMANTICA_INVALIDA', (columnas) => columnas.map((columna, indice) => (indice === 0 ? { ...columna, semantica: 'OTRA' } : columna))],
    ['FORMA_INVALIDA', (columnas) => columnas.map((columna, indice) => (indice === 0 ? { ...columna, ordenColumna: 0 } : columna))],
  ]
  for (const [motivo, alterar] of casos) {
    const alterado = structuredClone(datos)
    alterado.interpretacionColumnasDetalleConfirmada.columnas = alterar(alterado.interpretacionColumnasDetalleConfirmada.columnas)
    const evaluacion = evaluarSnapshotColumnasConfirmado(alterado)
    assert.deepEqual([evaluacion.estado, evaluacion.motivo], [NO_VIGENTE, motivo], motivo)
  }
  const sinForma = { ...structuredClone(datos), interpretacionColumnasDetalleConfirmada: { version: 1, columnas: 'x' } }
  assert.equal(evaluarSnapshotColumnasConfirmado(sinForma).motivo, 'FORMA_INVALIDA')
  // La confirmación rechaza un snapshot no vigente (columna identificable sin decisión).
  const parcial = structuredClone(datos)
  parcial.interpretacionColumnasDetalleConfirmada.columnas = parcial.interpretacionColumnasDetalleConfirmada.columnas.slice(1)
  const empresa = crearEmpresa()
  const decisiones = decisionesOperador(parcial)
  const { preparacion } = await preparar({ empresa, datos: parcial, decisiones, modo: 'NO_CONSULTAR' })
  await assert.rejects(confirmar({
    empresa, datos: parcial, pieV2: { huellaInsumos: preparacion.huellaInsumos ?? 'a'.repeat(64), decisiones, resolucionesTributariasOperador: [] },
  }), (error) => error.status === 400 || error.code === 'PIE_V2_NO_CONFIRMABLE')
})

test('la evidencia OCR modificada por el cliente se sigue rechazando (nunca se "corrige" la estructura)', async () => {
  const persistidos = await factura({ netos: [80750, 20000], percepcion: 1000, ocrDiferente: true })
  const empresa = crearEmpresa()
  const decisiones = decisionesOperador(persistidos)
  const { preparacion } = await preparar({ empresa, datos: persistidos, decisiones, modo: 'NO_CONSULTAR' })
  // El cliente intenta "alinear" la estructura OCR con su decisión.
  const alineados = structuredClone(persistidos)
  alineados.estructuraColumnasDetalle = alineados.estructuraColumnasDetalle.map((columna) => ({
    ...columna, semantica: alineados.interpretacionColumnasDetalleConfirmada.columnas.find(({ ordenColumna }) => ordenColumna === columna.ordenColumna).semantica,
  }))
  await assert.rejects(confirmar({
    empresa, datos: alineados, persistidos,
    pieV2: { huellaInsumos: preparacion.huellaInsumos, decisiones, resolucionesTributariasOperador: [] },
  }), (error) => error.code === 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA')
})

test('TRIBUTO_LINEA aprendidas con sus reglas económicas: evidencia OCR nula, snapshot vigente y perfil aprendible', async () => {
  const confirmada = primeraFacturaConfirmada()
  // La evidencia OCR no identificó ninguna columna (todas nulas); la decisión confirmada sí, incluidas ITC
  // e IDC como TRIBUTO_LINEA con sus reglas ICL/IDC por el total de la línea.
  const datos = {
    ...confirmada,
    estructuraColumnasDetalle: confirmada.estructuraColumnasDetalle.map((columna) => ({ ...columna, semantica: null })),
  }
  const tributarias = datos.interpretacionColumnasDetalleConfirmada.columnas.filter(({ semantica }) => semantica === 'TRIBUTO_LINEA')
  assert.equal(tributarias.length, 2)
  assert.equal(evaluarSnapshotColumnasConfirmado(datos).estado, VIGENTE)
  const construccion = await construirPerfilInterpretacionFacturaDesdeRevisionConfirmada({ datos, reglasEconomicas: structuredClone(REGLAS_COMBUSTIBLE) })
  assert.equal(construccion.estado, 'APRENDIBLE', JSON.stringify(construccion.motivos))
  assert.deepEqual(construccion.perfil.columnas.filter(({ semantica }) => semantica === 'TRIBUTO_LINEA').map(({ encabezado }) => encabezado).sort(), ['IDC', 'ITC'])
  assert.deepEqual([construccion.perfil.reglas.ICL.encabezado, construccion.perfil.reglas.IDC.encabezado], ['ITC', 'IDC'])
})
