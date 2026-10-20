import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'
import { catalogoSintetico } from './generadorPieSintetico.mjs'
import { CONTROL_REAL, IIBB_BUENOS_AIRES, SELECCION_IIBB } from './pieFacturaCombustibleReal.mjs'

// Entrada de P1 de una factura de combustible de TRES renglones con los importes REALES del caso que
// bloqueaba el paso «Totales del comprobante»: el control impreso de los tributos por renglón difiere en
// un centavo de la suma exacta de sus celdas (redondeo documental legítimo).
//
//   celdas reales (columnas 7 y 8, magnitud TOTAL_LINEA):
//     renglón 1: 5.276.393,03 + 323.214,06
//     renglón 2: 5.096.381,33 + 580.871,87
//     renglón 3: 2.322.479,81 + 264.710,02
//     suma exacta de las seis celdas: 13.864.050,12
//   control del pie (CONTROL TRIBUTO SUMA_COLUMNAS [7, 8]), impreso: 13.864.050,11
//     → v2 lo verifica DENTRO_DE_TOLERANCIA (diferencia 0,01; tolerancia 6 × 0,005 + 0,005 = 0,035)
//
// No estaban en el informe del caso (se fijan coherentes entre sí para que v2 verifique): neto, IVA,
// ingresos brutos y el total, y la agrupación de los cuatro conceptos OCR del desglose (dos por columna,
// que suman exactamente las celdas: 13.864.050,12). Las celdas y el control son los reales.
//
// Opciones: valorControl, decisionControl, columnas (magnitudes), celdas (reemplaza las del detalle),
// tributosLinea (reemplaza lo registrado), tributosGlobalesExtraidos / tributosTotalesExtraidos.

export const CELDAS_TRES_RENGLONES = Object.freeze([
  { numeroLinea: 1, columna7: ['5.276.393,03', '5276393.03'], columna8: ['323.214,06', '323214.06'] },
  { numeroLinea: 2, columna7: ['5.096.381,33', '5096381.33'], columna8: ['580.871,87', '580871.87'] },
  { numeroLinea: 3, columna7: ['2.322.479,81', '2322479.81'], columna8: ['264.710,02', '264710.02'] },
])
export const TOTALES_CELDAS_TRES_RENGLONES = Object.freeze({ columna7: '12695254.17', columna8: '1168795.95', total: '13864050.12' })
export const CONTROL_IMPRESO_TRES_RENGLONES = '13864050.11'
export const IMPORTES_TRES_RENGLONES = Object.freeze({
  neto: '50000000.00', iva: '10500000.00', otrasPercepciones: CONTROL_IMPRESO_TRES_RENGLONES, ingresosBrutos: '1000000.00',
  // Total impreso coherente con lo impreso del pie (neto + IVA + otras percepciones + ingresos brutos).
  total: '75364050.11',
})
// Desglose OCR legacy (tributosGlobalesExtraidos 0, 1, 3 y 4): dos importes por columna.
export const DESGLOSE_OCR_TRES_RENGLONES = Object.freeze(['904085.93', '10372774.36', '2322479.81', '264710.02'])

const impreso = (decimal) => {
  const [enteros, fraccion] = decimal.split('.')
  return `${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraccion}`
}
const seis = (decimal) => `${decimal}0000`
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
const ETIQUETAS = Object.freeze({
  neto: 'Importe total neto gravado', iva: 'IVA Resp. Inscrip.', otrasPercepciones: 'Importe total de otras percepciones',
  ingresosBrutos: 'Importe total de ingresos brutos', total: 'Importe total factura',
})

export const facturaCombustibleTresRenglones = ({
  valorControl = CONTROL_IMPRESO_TRES_RENGLONES,
  decisionControl = CONTROL_REAL,
  columnas = [{ ordenColumna: 7, encabezado: 'Columna 7', magnitud: 'TOTAL_LINEA' }, { ordenColumna: 8, encabezado: 'Columna 8', magnitud: 'TOTAL_LINEA' }],
  celdas = CELDAS_TRES_RENGLONES,
  tributosLinea = [
    { destino: 'ICL', importe: seis(TOTALES_CELDAS_TRES_RENGLONES.columna7) },
    { destino: 'IDC', importe: seis(TOTALES_CELDAS_TRES_RENGLONES.columna8) },
  ],
  tributosGlobalesExtraidos = null,
  tributosTotalesExtraidos = null,
} = {}) => {
  const importes = { ...IMPORTES_TRES_RENGLONES, otrasPercepciones: valorControl }
  const plan = ['neto', 'iva', 'otrasPercepciones', 'ingresosBrutos', 'total']
  const conceptosPieObservados = plan.map((clave, indice) => ({
    orden: indice + 1, etiquetaObservada: ETIQUETAS[clave], valorObservado: impreso(importes[clave]), valorDecimal: importes[clave], semantica: null,
  }))
  const { observaciones } = prepararObservacionesPieV2(conceptosPieObservados)
  const ids = Object.fromEntries(plan.map((clave, indice) => [clave, observaciones.find(({ orden }) => orden === indice + 1).id]))
  const tributo = (descripcionObservada, importe) => ({ codigoObservado: null, descripcionObservada, importe })
  const [d0, d1, d3, d4] = DESGLOSE_OCR_TRES_RENGLONES
  const globales = tributosGlobalesExtraidos ?? [
    tributo('IDC', d0), tributo('ITC', d1), tributo('IVA', importes.iva), tributo('ITC', d3), tributo('IDC', d4), tributo('IIBB', importes.ingresosBrutos),
  ]
  const totales = tributosTotalesExtraidos ?? [
    tributo('IVA Resp. Inscrip.', importes.iva),
    tributo('Importe total de otras percepciones', importes.otrasPercepciones),
    tributo('Importe total de ingresos brutos', importes.ingresosBrutos),
  ]
  const entrada = {
    contexto: { documentoId: 'doc-combustible-3', versionDatos: '2026-10-19T09:00:00.000Z' },
    documento: {
      conceptosPieObservados,
      totalesExtraidos: {
        netoGravado: importes.neto, netoNoGravado: null, exento: null, iva: importes.iva, total: importes.total, tributosTotalesExtraidos: totales,
      },
      ivaExtraido: [{ alicuota: '21.000000', baseImponible: importes.neto, importe: importes.iva }],
      tributosGlobalesExtraidos: globales,
    },
    detalle: {
      columnas,
      renglones: celdas.map(({ numeroLinea, columna7, columna8 }) => ({
        numeroLinea, cantidadDocumental: '1.000000', cantidadSes: '1.000000',
        celdas: [
          { ordenColumna: 7, valorImpreso: columna7[0], valorNumerico: columna7[1] },
          { ordenColumna: 8, valorImpreso: columna8[0], valorNumerico: columna8[1] },
        ],
      })),
      netoSes: { NETO_GRAVADO: seis(importes.neto), NETO_NO_GRAVADO: '0.000000', EXENTO: '0.000000' },
      ivaSes: [{ alicuota: '21.000000', importe: seis(importes.iva) }],
      tributosLinea,
      // Tolerancia operativa de tres renglones (no interviene en la cobertura documental).
      tolerancias: { neto: '0.030000', iva: '0.030000', tributosLinea: '0.030000' },
    },
    configuracionTributos: [],
    catalogoTributario: catalogoSintetico(),
    decisiones: {
      ia: null,
      operador: [
        { id: ids.neto, decision: { ...DECISION, concepto: 'NETO_GRAVADO' } },
        { id: ids.iva, decision: { ...DECISION, concepto: 'IVA', alicuotaIva: '21.000000' } },
        { id: ids.otrasPercepciones, decision: structuredClone(decisionControl) },
        { id: ids.ingresosBrutos, decision: { ...DECISION, concepto: 'TRIBUTO', identidadTributaria: { ...IIBB_BUENOS_AIRES } } },
        { id: ids.total, decision: { ...DECISION, rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' } },
      ].sort((a, b) => (a.id < b.id ? -1 : 1)),
      resolucionesTributariasOperador: [{ id: ids.ingresosBrutos, ...SELECCION_IIBB }],
    },
  }
  return { entrada, ids }
}
