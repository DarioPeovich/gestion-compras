import assert from 'node:assert/strict'
import test from 'node:test'

import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { codigos, conDecisionIA, decimal2, generarEscenarioPie, impreso2 } from './helpers/generadorPieSintetico.mjs'

// Controles del pie v2: una operación verificable por control, ancla única del total y sus
// repeticiones, grafo sin ciclos y diferencias de redondeo registradas.

const verificacion = (resultado, id) => resultado.observaciones.find((observacion) => observacion.id === id).verificacion
const incoherencias = (resultado) => codigos(resultado.verificacionV2.incoherencias)
const pendientes = (resultado) => codigos(resultado.verificacionV2.pendientes)

// Reemplaza el importe impreso de una observación (por id) conservando su etiqueta.
const conImporte = (escenario, clave, centavos) => {
  const entrada = structuredClone(escenario.entrada)
  const { observaciones } = verificarPieV2(entrada)
  const orden = observaciones.find(({ id }) => id === escenario.ids[clave]).orden
  const observado = entrada.documento.conceptosPieObservados.find((item) => item.orden === orden)
  observado.valorObservado = impreso2(centavos)
  observado.valorDecimal = decimal2(centavos)
  const nuevoId = verificarPieV2(entrada).observaciones.find((item) => item.orden === orden).id
  const reemplazar = (valor) => (valor === escenario.ids[clave] ? nuevoId : valor)
  entrada.decisiones.ia.observaciones = entrada.decisiones.ia.observaciones.map((item) => ({
    ...item,
    id: reemplazar(item.id),
    operacion: item.operacion == null ? null : { ...item.operacion, objetivo: reemplazar(item.operacion.objetivo), sumandos: item.operacion.sumandos.map(reemplazar) },
  }))
  return { entrada, id: nuevoId }
}

test('las tres operaciones cierran exactas en un escenario coherente', () => {
  const escenario = generarEscenarioPie({ alicuotas: ['21.000000', '10.500000'], repeticionesTotal: 2 }, 21)
  const resultado = verificarPieV2(escenario.entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  for (const clave of ['totalIva', 'resumenTributos', 'repeticionTotal:0', 'repeticionTotal:1']) {
    assert.equal(verificacion(resultado, escenario.ids[clave]).resultado, 'EXACTA', clave)
  }
})

test('redondeo legítimo: un centavo dentro de tolerancia queda VERIFICADA y la diferencia registrada', () => {
  const escenario = generarEscenarioPie({ renglones: 3 }, 22)
  const resumen = escenario.montos.tributoLineaTotal.ICL + escenario.montos.tributoLineaTotal.IDC
  const { entrada, id } = conImporte(escenario, 'resumenTributos', resumen + 1)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', JSON.stringify(resultado.verificacionV2))
  assert.deepEqual(
    (({ resultado: estado, diferencia }) => ({ estado, diferencia }))(verificacion(resultado, id)),
    { estado: 'DENTRO_DE_TOLERANCIA', diferencia: '0.010000' },
  )
  assert.equal(verificacion(resultado, id).tolerancia, '0.035000', '6 celdas × 0,005 + 0,005 del impreso')
})

test('fuera de tolerancia el control no cierra y la propuesta no es aplicable; el documento no se corrige', () => {
  const escenario = generarEscenarioPie({}, 23)
  const resumen = escenario.montos.tributoLineaTotal.ICL + escenario.montos.tributoLineaTotal.IDC
  const { entrada, id } = conImporte(escenario, 'resumenTributos', resumen + 100)
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'NO_APLICABLE')
  assert.ok(incoherencias(resultado).includes('CONTROL_NO_CIERRA'))
  assert.equal(resultado.observaciones.find((item) => item.id === id).valorNumerico, `${decimal2(resumen + 100)}0000`)
})

test('una repetición del total es igualdad exacta contra el ancla: un centavo de diferencia no cierra', () => {
  const escenario = generarEscenarioPie({}, 24)
  const { entrada } = conImporte(escenario, 'repeticionTotal:0', escenario.montos.total + 1)
  assert.ok(incoherencias(verificarPieV2(entrada)).includes('CONTROL_NO_CIERRA'))
})

test('ancla: exactamente un TOTAL; una repetición contra otra observación es inválida', () => {
  const { entrada, ids } = generarEscenarioPie({ repeticionesTotal: 1 }, 25)
  const dosTotales = conDecisionIA(entrada, ids['repeticionTotal:0'], { rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE', operacion: null })
  assert.ok(incoherencias(verificarPieV2(dosTotales)).includes('TOTAL_ANCLA'))
  const sinTotal = conDecisionIA(entrada, ids.total, { rol: 'COMPONENTE', concepto: 'NETO_NO_GRAVADO' })
  assert.ok(incoherencias(verificarPieV2(sinTotal)).includes('TOTAL_ANCLA'))
  const contraOtra = conDecisionIA(entrada, ids['repeticionTotal:0'], {
    operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.neto, sumandos: [], columnas: [] },
  })
  assert.ok(incoherencias(verificarPieV2(contraOtra)).includes('REPETICION_TOTAL_INVALIDA'))
})

test('operación mal formada, autorreferencia, operando inexistente o no económico: incoherencias', () => {
  const { entrada, ids } = generarEscenarioPie({}, 26)
  const mal = conDecisionIA(entrada, ids.totalIva, { operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: null, sumandos: [ids['iva:21.000000']], columnas: [] } })
  assert.ok(incoherencias(verificarPieV2(mal)).includes('OPERACION_MAL_FORMADA'))
  const propia = conDecisionIA(entrada, ids.totalIva, { operacion: { tipo: 'SUMA_OBSERVACIONES', objetivo: null, sumandos: [ids.totalIva], columnas: [] } })
  assert.ok(incoherencias(verificarPieV2(propia)).includes('AUTORREFERENCIA'))
  const inexistente = conDecisionIA(entrada, ids.totalIva, { operacion: { tipo: 'SUMA_OBSERVACIONES', objetivo: null, sumandos: ['obs:0000000000000000'], columnas: [] } })
  assert.ok(incoherencias(verificarPieV2(inexistente)).includes('OPERANDO_INEXISTENTE'))
  const informativo = conDecisionIA(entrada, ids.totalIva, { operacion: { tipo: 'SUMA_OBSERVACIONES', objetivo: null, sumandos: [ids['informativo:0']], columnas: [] } })
  assert.ok(incoherencias(verificarPieV2(informativo)).includes('OPERANDO_NO_ECONOMICO'))
})

test('los controles no pueden formar ciclos', () => {
  const { entrada, ids } = generarEscenarioPie({ repeticionesTotal: 0 }, 27)
  const a = conDecisionIA(entrada, ids.totalIva, { operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.resumenTributos, sumandos: [], columnas: [] } })
  const ciclo = conDecisionIA(a, ids.resumenTributos, { operacion: { tipo: 'IGUAL_A_OBSERVACION', objetivo: ids.totalIva, sumandos: [], columnas: [] } })
  assert.ok(incoherencias(verificarPieV2(ciclo)).includes('CICLO_DE_CONTROLES'))
})

test('SUMA_COLUMNAS: sólo columnas confirmadas; magnitud o cantidad faltante queda pendiente; unitaria × cantidad', () => {
  const escenario = generarEscenarioPie({ renglones: 2 }, 28)
  const { entrada, ids, columnaDe } = escenario
  const noConfirmada = conDecisionIA(entrada, ids.resumenTributos, { operacion: { tipo: 'SUMA_COLUMNAS', objetivo: null, sumandos: [], columnas: [99] } })
  assert.ok(incoherencias(verificarPieV2(noConfirmada)).includes('COLUMNA_NO_CONFIRMADA'))

  const sinMagnitud = structuredClone(entrada)
  sinMagnitud.detalle.columnas[0].magnitud = 'PENDIENTE_CONVERSION'
  const pendiente = verificarPieV2(sinMagnitud)
  assert.equal(pendiente.verificacionV2.estado, 'CON_PENDIENTES')
  assert.ok(pendientes(pendiente).includes('CONTROL_NO_EVALUABLE'))

  // Magnitud unitaria: cada celda por la cantidad documental. 2 renglones × 2 columnas con 1.000,00
  // por unidad y cantidad 3 → 12.000,00.
  const { entrada: conResumen, id } = conImporte(escenario, 'resumenTributos', 1_200_000)
  const unitaria = structuredClone(conResumen)
  unitaria.detalle.columnas = unitaria.detalle.columnas.map((columna) => ({ ...columna, magnitud: 'UNITARIO_DOCUMENTAL' }))
  unitaria.detalle.renglones = unitaria.detalle.renglones.map((renglon) => ({
    ...renglon,
    cantidadDocumental: '3.000000',
    celdas: renglon.celdas.map((celda) => ({ ...celda, valorImpreso: '1.000,00', valorNumerico: '1000.00' })),
  }))
  assert.deepEqual(
    (({ resultado, valorCalculado, tolerancia }) => ({ resultado, valorCalculado, tolerancia }))(verificacion(verificarPieV2(unitaria), id)),
    { resultado: 'EXACTA', valorCalculado: '12000.000000', tolerancia: '0.065000' },
    'tolerancia: 4 celdas × 0,005 × 3 + 0,005 del impreso',
  )
  const sesUnitaria = structuredClone(unitaria)
  sesUnitaria.detalle.columnas = sesUnitaria.detalle.columnas.map((columna) => ({ ...columna, magnitud: 'UNITARIO_SES' }))
  sesUnitaria.detalle.renglones = sesUnitaria.detalle.renglones.map((renglon) => ({ ...renglon, cantidadDocumental: null, cantidadSes: '3.000000' }))
  assert.equal(verificacion(verificarPieV2(sesUnitaria), id).resultado, 'EXACTA')

  const sinCantidad = structuredClone(unitaria)
  sinCantidad.detalle.renglones[0].cantidadDocumental = null
  assert.equal(verificacion(verificarPieV2(sinCantidad), id).motivo, 'CANTIDAD_NO_DISPONIBLE')
  assert.ok(columnaDe.ICL > 0)
})
