import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'
import { catalogoSintetico } from './generadorPieSintetico.mjs'

// Entrada de P1 con los datos REALES de la factura de combustible que motivó P7C-1G, todo decidido
// por el operador (como al reabrir y confirmar). Representaciones paralelas del mismo pie:
//
//   pie impreso (conceptosPieObservados), verificado por v2:
//     neto gravado 55.853.702,37 · IVA 11.729.277,50 · otras percepciones 14.094.074,58 (resumen de
//     los tributos por renglón: CONTROL SUMA_COLUMNAS [7, 8]) · ingresos brutos 2.378.224,42
//     · total 84.055.278,87
//   tributosGlobalesExtraidos (OCR): cuatro importes de tributos por renglón (834.044,60 · 5.599.350,07 ·
//     7.317.682,60 · 342.997,32, que suman 14.094.074,59), IVA 11.729.277,50 e ingresos brutos 2.378.224,42
//   totalesExtraidos.tributosTotalesExtraidos (OCR): IVA 11.729.277,50 · un IVA en cero · otras
//     percepciones 14.094.074,58 · ingresos brutos 2.378.224,42
//
// Detalle REAL: cuatro renglones, columnas 7 y 8 (tributos por renglón, magnitud TOTAL_LINEA):
//   columna 7 = 12.917.032,67 · columna 8 = 1.177.041,91 · ambas = 14.094.074,58
// (un centavo menos que la proyección OCR: la diferencia documental se conserva tal cual). La tolerancia
// operativa del detalle es la real de cuatro renglones (0,04).
//
// Opciones (para las variantes de las pruebas):
//   etiquetas                 reemplaza TODOS los textos (nada debe depender de ellos)
//   valorControl              importe impreso de «otras percepciones» (y de su proyección OCR)
//   decisionControl           decisión del operador para «otras percepciones» (por defecto el CONTROL real)
//   columnas                  magnitudes de las columnas del detalle
//   tributosGlobalesExtraidos / tributosTotalesExtraidos   reemplazan las proyecciones OCR

export const IMPORTES_FACTURA_COMBUSTIBLE = Object.freeze({
  neto: '55853702.37', iva: '11729277.50', otrasPercepciones: '14094074.58', ingresosBrutos: '2378224.42', total: '84055278.87',
})
export const DESGLOSE_OCR = Object.freeze(['834044.60', '5599350.07', '7317682.60', '342997.32'])
export const RENGLONES_REALES = Object.freeze([
  { numeroLinea: 1, columna7: ['5.461.458,95', '5461458.95'], columna8: ['622.478,53', '622478.53'] },
  { numeroLinea: 2, columna7: ['3.952.928,26', '3952928.26'], columna8: ['242.143,07', '242143.07'] },
  { numeroLinea: 3, columna7: ['1.856.223,65', '1856223.65'], columna8: ['211.566,06', '211566.06'] },
  { numeroLinea: 4, columna7: ['1.646.421,81', '1646421.81'], columna8: ['100.854,25', '100854.25'] },
])
// Totales SES registrados por destino (los de las columnas 7 y 8 con magnitud TOTAL_LINEA).
export const TRIBUTOS_LINEA_REALES = Object.freeze({ columna7: '12917032.67', columna8: '1177041.91', total: '14094074.58' })
export const CONTROL_REAL = Object.freeze({
  rol: 'CONTROL', concepto: 'TRIBUTO', incluye: [], alicuotaIva: null, identidadTributaria: null,
  operacion: Object.freeze({ tipo: 'SUMA_COLUMNAS', objetivo: null, sumandos: [], columnas: [7, 8] }),
})
const ETIQUETAS_REALES = Object.freeze({
  neto: 'Importe total neto gravado', iva: 'IVA Resp. Inscrip.', otrasPercepciones: 'Importe total de otras percepciones',
  ingresosBrutos: 'Importe total de ingresos brutos', total: 'Importe total factura',
  desglose: ['IDC', 'ITC', 'ITC', 'IDC'], ivaGlobal: 'IVA', iibbGlobal: 'IIBB',
  ivaTotales: 'IVA Resp. Inscrip.', ivaCero: 'IVA RG 2126', otrasTotales: 'Importe total de otras percepciones', iibbTotales: 'Importe total de ingresos brutos',
})
const impreso = (decimal) => {
  const [enteros, fraccion] = decimal.split('.')
  return `${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraccion}`
}
const seis = (decimal) => `${decimal}0000`
const DECISION = Object.freeze({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null })
export const IIBB_BUENOS_AIRES = Object.freeze({ clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' })
// Tributo local que eligió el operador para ingresos brutos (rol 2 = PERCEPCION en el catálogo sintético).
export const SELECCION_IIBB = Object.freeze({ tributoSesId: 55, tributosRolesID: 2 })

export const facturaCombustibleReal = ({
  etiquetas = ETIQUETAS_REALES,
  valorControl = IMPORTES_FACTURA_COMBUSTIBLE.otrasPercepciones,
  decisionControl = CONTROL_REAL,
  columnas = [{ ordenColumna: 7, encabezado: 'Columna 7', magnitud: 'TOTAL_LINEA' }, { ordenColumna: 8, encabezado: 'Columna 8', magnitud: 'TOTAL_LINEA' }],
  tributosGlobalesExtraidos = null,
  tributosTotalesExtraidos = null,
} = {}) => {
  const importes = { ...IMPORTES_FACTURA_COMBUSTIBLE, otrasPercepciones: valorControl }
  const plan = ['neto', 'iva', 'otrasPercepciones', 'ingresosBrutos', 'total']
  const conceptosPieObservados = plan.map((clave, indice) => ({
    orden: indice + 1, etiquetaObservada: etiquetas[clave], valorObservado: impreso(importes[clave]), valorDecimal: importes[clave], semantica: null,
  }))
  const { observaciones } = prepararObservacionesPieV2(conceptosPieObservados)
  const ids = Object.fromEntries(plan.map((clave, indice) => [clave, observaciones.find(({ orden }) => orden === indice + 1).id]))
  const tributo = (descripcionObservada, importe) => ({ codigoObservado: null, descripcionObservada, importe })
  const globales = tributosGlobalesExtraidos ?? [
    ...DESGLOSE_OCR.map((importe, indice) => tributo(etiquetas.desglose[indice], importe)),
    tributo(etiquetas.ivaGlobal, importes.iva),
    tributo(etiquetas.iibbGlobal, importes.ingresosBrutos),
  ]
  const totales = tributosTotalesExtraidos ?? [
    tributo(etiquetas.ivaTotales, importes.iva),
    tributo(etiquetas.ivaCero, '0.00'),
    tributo(etiquetas.otrasTotales, importes.otrasPercepciones),
    tributo(etiquetas.iibbTotales, importes.ingresosBrutos),
  ]
  const entrada = {
    contexto: { documentoId: 'doc-combustible', versionDatos: '2026-10-18T09:00:00.000Z' },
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
      renglones: RENGLONES_REALES.map(({ numeroLinea, columna7, columna8 }) => ({
        numeroLinea, cantidadDocumental: '1.000000', cantidadSes: '1.000000',
        celdas: [
          { ordenColumna: 7, valorImpreso: columna7[0], valorNumerico: columna7[1] },
          { ordenColumna: 8, valorImpreso: columna8[0], valorNumerico: columna8[1] },
        ],
      })),
      netoSes: { NETO_GRAVADO: seis(importes.neto), NETO_NO_GRAVADO: '0.000000', EXENTO: '0.000000' },
      ivaSes: [{ alicuota: '21.000000', importe: seis(importes.iva) }],
      tributosLinea: [
        { destino: 'ICL', importe: seis(TRIBUTOS_LINEA_REALES.columna7) },
        { destino: 'IDC', importe: seis(TRIBUTOS_LINEA_REALES.columna8) },
      ],
      // Tolerancia operativa REAL de cuatro renglones (no interviene en la cobertura documental).
      tolerancias: { neto: '0.040000', iva: '0.040000', tributosLinea: '0.040000' },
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
  return { entrada, ids, desgloseOcr: [...DESGLOSE_OCR] }
}
