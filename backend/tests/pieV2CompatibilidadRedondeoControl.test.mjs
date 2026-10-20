import assert from 'node:assert/strict'
import test from 'node:test'

import { materializarCompatibilidadV1 } from '../src/domain/interpretacionPie/compatibilidadV1PieV2.js'
import { proyectarPreparacionPieV2 } from '../src/domain/interpretacionPie/preparacionPieV2.js'
import { decidirConsultaIAPieV2 } from '../src/domain/interpretacionPie/propuestaIAPieV2.js'
import { verificarPieV2 } from '../src/domain/interpretacionPie/verificadorPieV2.js'
import { decimalDesde } from '../src/utils/decimalCompras.js'
import { construirConceptosPieFactura, pieFacturaListoParaRegistrar } from '../src/utils/pieFacturaDocumentoCompras.js'
import { CONTROL_REAL } from './helpers/pieFacturaCombustibleReal.mjs'
import {
  CELDAS_TRES_RENGLONES,
  CONTROL_IMPRESO_TRES_RENGLONES,
  DESGLOSE_OCR_TRES_RENGLONES,
  IMPORTES_TRES_RENGLONES,
  TOTALES_CELDAS_TRES_RENGLONES,
  facturaCombustibleTresRenglones,
} from './helpers/pieFacturaCombustibleTresRenglones.mjs'

// Paso «Totales del comprobante» bloqueado: el control de los tributos por renglón está impreso con un
// centavo menos que la suma exacta de sus celdas (13.864.050,11 frente a 13.864.050,12). v2 lo verifica
// DENTRO_DE_TOLERANCIA y la interpretación queda VERIFICADA, pero la compatibilidad v1 exigía un control
// EXACTO para demostrar el desglose legacy. Un control DENTRO_DE_TOLERANCIA demuestra el desglose sólo si
// su diferencia es la incertidumbre de representación impresa de sus celdas y de su propio importe.

const GLOBAL = (indice) => `tributosGlobalesExtraidos:${indice}`
const DESGLOSE = [0, 1, 3, 4].map(GLOBAL)
const tributo = (descripcionObservada, importe) => ({ codigoObservado: null, descripcionObservada, importe })
const motivosPosicionales = (compatibilidad) => compatibilidad.motivos
  .filter(({ codigo }) => codigo === 'POSICIONAL_LEGACY_SIN_CORRESPONDENCIA_UNIVOCA').map(({ claveConcepto }) => claveConcepto)
const controlDe = (resultado, ids) => resultado.observaciones.find(({ id }) => id === ids.otrasPercepciones)

// Materializa directamente con observaciones alteradas (para probar la regla independientemente de la
// tolerancia con que v2 haya verificado el control).
const materializarCon = ({ entrada, resultado, alterar = (observaciones) => observaciones, detalle = entrada.detalle }) => {
  const observaciones = alterar(structuredClone(resultado.observaciones.filter(({ decisionValida }) => decisionValida)))
  return materializarCompatibilidadV1({
    documento: entrada.documento,
    estadoV2: 'VERIFICADA',
    observaciones,
    ancla: observaciones.find(({ decision }) => decision.rol === 'TOTAL'),
    tributosGlobales: resultado.tributosGlobales,
    detalle,
  })
}

test('caso real: el centavo documental del control queda cubierto y la compatibilidad v1 se materializa', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones()
  // Celdas reales: su suma exacta, sin modificar ni redondear importes.
  const suma = CELDAS_TRES_RENGLONES.flatMap(({ columna7, columna8 }) => [columna7[1], columna8[1]])
    .reduce((total, valor) => total.plus(valor), decimalDesde('0'))
  assert.equal(suma.toFixed(2), TOTALES_CELDAS_TRES_RENGLONES.total)
  assert.equal(decimalDesde(TOTALES_CELDAS_TRES_RENGLONES.total).minus(CONTROL_IMPRESO_TRES_RENGLONES).toFixed(2), '0.01')

  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(resultado.verificacionV2.pendientes, [])
  assert.deepEqual(resultado.verificacionV2.incoherencias, [])
  assert.deepEqual(controlDe(resultado, ids).verificacion, {
    resultado: 'DENTRO_DE_TOLERANCIA', valorCalculado: '13864050.120000', diferencia: '0.010000', tolerancia: '0.035000', motivo: null,
  })
  const { compatibilidadV1 } = resultado
  assert.equal(compatibilidadV1.materializada, true, JSON.stringify(compatibilidadV1.motivos))
  const porClave = new Map(compatibilidadV1.resolucionesPieFactura.map((item) => [item.claveConcepto, item]))
  for (const clave of DESGLOSE) assert.equal(porClave.get(clave).tipoResolucion, 'INFORMACION_ADICIONAL', clave)
  // Un único cargo tributario v1 (ingresos brutos, tributo y rol elegidos por el operador).
  assert.deepEqual(compatibilidadV1.resolucionesPieFactura.filter(({ tipoResolucion }) => tipoResolucion === 'TRIBUTO_SES')
    .map(({ claveConcepto, tributoSesId, tributosRolesID }) => [claveConcepto, tributoSesId, tributosRolesID]), [[GLOBAL(5), 55, 2]])
  assert.equal(pieFacturaListoParaRegistrar({ ...entrada.documento, resolucionesPieFactura: compatibilidadV1.resolucionesPieFactura }), true)
  // Los importes OCR se conservan tal cual (la diferencia documental queda como evidencia).
  const importes = new Map(construirConceptosPieFactura(entrada.documento).map(({ claveConcepto, importe }) => [claveConcepto, importe]))
  assert.deepEqual(DESGLOSE.map((clave) => importes.get(clave)), [...DESGLOSE_OCR_TRES_RENGLONES])
})

test('caso real: la preparación queda LISTA_PARA_CONFIRMAR y confirmable, sin consultar a la IA', () => {
  const { entrada } = facturaCombustibleTresRenglones()
  const resultado = verificarPieV2(entrada)
  const consulta = decidirConsultaIAPieV2({ resultadoSinIA: resultado })
  const preparacion = proyectarPreparacionPieV2({
    documento: { id: '11111111-1111-4111-8111-111111111111', updatedAt: '2026-10-19T09:00:00.000Z' },
    construccion: { construible: true }, resultado, ia: { estado: consulta.estado, codigo: null, modelo: null, duracionMs: null },
  })
  assert.deepEqual([preparacion.estado, preparacion.confirmable, preparacion.ia.estado, preparacion.compatibilidadV1.materializada],
    ['LISTA_PARA_CONFIRMAR', true, 'NO_REQUERIDA', true])
})

test('un control DENTRO_DE_TOLERANCIA cuya diferencia excede la precisión impresa no demuestra el desglose', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones()
  const resultado = verificarPieV2(entrada)
  // Mismo control, pero su importe impreso a 0,05 de las celdas (> 6 × 0,005 + 0,005 = 0,035), aunque
  // la verificación diga DENTRO_DE_TOLERANCIA: la regla recalcula la incertidumbre, no confía en ella.
  const compatibilidad = materializarCon({
    entrada, resultado,
    alterar: (observaciones) => observaciones.map((observacion) => (observacion.id === ids.otrasPercepciones
      ? { ...observacion, valorNumerico: '13864050.070000', verificacion: { ...observacion.verificacion, diferencia: '0.050000', tolerancia: '0.060000' } }
      : observacion)),
  })
  assert.equal(compatibilidad.materializada, false)
  // Todo el desglose queda bloqueado (la proyección OCR del control alterado o duplicado, también).
  for (const clave of DESGLOSE) assert.ok(motivosPosicionales(compatibilidad).includes(clave), clave)
})

test('el control EXACTO sigue aceptándose', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones({ valorControl: TOTALES_CELDAS_TRES_RENGLONES.total })
  const resultado = verificarPieV2(entrada)
  assert.equal(controlDe(resultado, ids).verificacion.resultado, 'EXACTA')
  assert.equal(resultado.compatibilidadV1.materializada, true, JSON.stringify(resultado.compatibilidadV1.motivos))
})

test('una alteración OCR de +0,05 en un importe del desglose sigue bloqueando', () => {
  const { entrada } = facturaCombustibleTresRenglones({
    tributosGlobalesExtraidos: [
      tributo('IDC', '904085.98'), tributo('ITC', DESGLOSE_OCR_TRES_RENGLONES[1]), tributo('IVA', IMPORTES_TRES_RENGLONES.iva),
      tributo('ITC', DESGLOSE_OCR_TRES_RENGLONES[2]), tributo('IDC', DESGLOSE_OCR_TRES_RENGLONES[3]), tributo('IIBB', IMPORTES_TRES_RENGLONES.ingresosBrutos),
    ],
  })
  const resultado = verificarPieV2(entrada)
  assert.equal(resultado.verificacionV2.estado, 'VERIFICADA')
  assert.equal(resultado.compatibilidadV1.materializada, false)
  assert.deepEqual(motivosPosicionales(resultado.compatibilidadV1), DESGLOSE)
})

test('sin control, o con el control pendiente o NO_EVALUABLE, el desglose bloquea', () => {
  const informativo = { rol: 'INFORMATIVO', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null }
  const sinControl = verificarPieV2(facturaCombustibleTresRenglones({ decisionControl: informativo }).entrada)
  assert.equal(sinControl.verificacionV2.estado, 'VERIFICADA')
  assert.deepEqual(motivosPosicionales(sinControl.compatibilidadV1), DESGLOSE)
  const pendiente = { ...informativo, rol: 'PENDIENTE' }
  assert.equal(verificarPieV2(facturaCombustibleTresRenglones({ decisionControl: pendiente }).entrada).compatibilidadV1.materializada, false)
  const sinMagnitud = [{ ordenColumna: 7, encabezado: 'Columna 7', magnitud: null }, { ordenColumna: 8, encabezado: 'Columna 8', magnitud: null }]
  const noEvaluable = verificarPieV2(facturaCombustibleTresRenglones({ columnas: sinMagnitud }).entrada)
  assert.ok(noEvaluable.verificacionV2.pendientes.some(({ codigo }) => codigo === 'CONTROL_NO_EVALUABLE'))
  assert.equal(noEvaluable.compatibilidadV1.materializada, false)
})

test('columnas incorrectas, sin TOTAL_LINEA o celdas no numéricas no demuestran el desglose', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones()
  const resultado = verificarPieV2(entrada)
  const conControl = (cambios) => (observaciones) => observaciones.map((observacion) => (observacion.id === ids.otrasPercepciones
    ? { ...observacion, decision: { ...observacion.decision, operacion: { ...observacion.decision.operacion, ...cambios } } }
    : observacion))
  assert.equal(materializarCon({ entrada, resultado, alterar: conControl({ columnas: [7] }) }).materializada, false, 'otro conjunto de columnas')
  assert.equal(materializarCon({ entrada, resultado, alterar: conControl({ columnas: [7, 8, 7] }) }).materializada, false, 'columnas repetidas')
  const unitarias = { ...entrada.detalle, columnas: entrada.detalle.columnas.map((columna) => ({ ...columna, magnitud: 'UNITARIO_DOCUMENTAL' })) }
  assert.equal(materializarCon({ entrada, resultado, detalle: unitarias }).materializada, false, 'sin TOTAL_LINEA')
  const noNumerica = structuredClone(entrada.detalle)
  noNumerica.renglones[1].celdas[0] = { ...noNumerica.renglones[1].celdas[0], valorNumerico: null }
  assert.equal(materializarCon({ entrada, resultado, detalle: noNumerica }).materializada, false, 'celda no numérica')
})

test('un valorCalculado que no es la suma de las celdas, o lo registrado fuera de la reconstrucción unitaria, bloquea', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones()
  const resultado = verificarPieV2(entrada)
  const calculado = materializarCon({
    entrada, resultado,
    alterar: (observaciones) => observaciones.map((observacion) => (observacion.id === ids.otrasPercepciones
      ? { ...observacion, verificacion: { ...observacion.verificacion, valorCalculado: '13864050.110000', diferencia: '0.000000' } }
      : observacion)),
  })
  assert.equal(calculado.materializada, false, 'valorCalculado ≠ suma de celdas')
  const registrado = structuredClone(entrada.detalle)
  registrado.tributosLinea[0].importe = '12695254.180000' // un centavo más que las celdas (> 6 × 0,0000005)
  assert.equal(materializarCon({ entrada, resultado, detalle: registrado }).materializada, false, 'registrado fuera de la reconstrucción')
})

test('colección legacy parcial, con un cargo adicional o un cargo distinto dentro de la tolerancia operativa: bloquea', () => {
  const resto = [tributo('IVA', IMPORTES_TRES_RENGLONES.iva), tributo('IIBB', IMPORTES_TRES_RENGLONES.ingresosBrutos)]
  const [d0, d1, d3, d4] = DESGLOSE_OCR_TRES_RENGLONES
  const variantes = [
    ['parcial', [tributo('IDC', d0), tributo('ITC', d1), tributo('ITC', d3), ...resto]],
    ['cargo adicional', [tributo('IDC', d0), tributo('ITC', d1), tributo('ITC', d3), tributo('IDC', d4), tributo('Otro', '1500.00'), ...resto]],
    // Un único cargo a 0,02 del control: ≤ 0,03 de la tolerancia operativa, > 0,01 de su precisión impresa.
    ['cargo distinto', [tributo('Cargo', '13864050.13'), ...resto]],
  ]
  for (const [nombre, globales] of variantes) {
    const resultado = verificarPieV2(facturaCombustibleTresRenglones({ tributosGlobalesExtraidos: globales }).entrada)
    assert.equal(resultado.verificacionV2.estado, 'VERIFICADA', nombre)
    assert.equal(resultado.compatibilidadV1.materializada, false, nombre)
    assert.ok(motivosPosicionales(resultado.compatibilidadV1).length > 0, nombre)
  }
})

test('más de un control candidato: ninguno demuestra el desglose', () => {
  const { entrada, ids } = facturaCombustibleTresRenglones()
  const resultado = verificarPieV2(entrada)
  const compatibilidad = materializarCon({
    entrada, resultado,
    alterar: (observaciones) => {
      const control = observaciones.find(({ id }) => id === ids.otrasPercepciones)
      return [...observaciones, { ...structuredClone(control), id: 'obs:ffffffffffffffff', orden: 99 }]
    },
  })
  assert.equal(compatibilidad.materializada, false)
  // Todo el desglose queda bloqueado (la proyección OCR del control alterado o duplicado, también).
  for (const clave of DESGLOSE) assert.ok(motivosPosicionales(compatibilidad).includes(clave), clave)
  assert.deepEqual(CONTROL_REAL.operacion.columnas, [7, 8])
})
