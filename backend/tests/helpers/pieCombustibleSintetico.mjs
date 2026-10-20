import { prepararObservacionesPieV2 } from '../../src/domain/interpretacionPie/observacionesPieV2.js'
import { generarEscenarioPie } from './generadorPieSintetico.mjs'

// Pie de una factura de combustible con los importes REALES del caso que motivó P7C-1F (la factura del
// proveedor de combustibles probada en Review). Cinco observaciones:
//   neto gravado 55.853.702,37 · IVA 11.729.277,50 · otras percepciones 14.094.074,58
//   · ingresos brutos 2.378.224,42 · total 84.055.278,87
// y la igualdad exacta neto + IVA + otras percepciones + ingresos brutos = total. Las "otras
// percepciones" coinciden con la suma de los tributos por renglón ICL + IDC del detalle (por eso su
// significado es dudoso: un resumen de esos tributos o un tributo global distinto).
// Con `tributosLineaRegistrados: false` el detalle no registra ICL/IDC por renglón (la ecuación del
// total sólo cierra si se decide la observación dudosa).

const IMPORTES = Object.freeze({
  neto: '55853702.37',
  iva: '11729277.50',
  otrasPercepciones: '14094074.58',
  ingresosBrutos: '2378224.42',
  total: '84055278.87',
})
const ICL = '12000000.00'
const IDC = '2094074.58'
const ETIQUETAS = Object.freeze({
  neto: 'Importe total neto gravado',
  iva: 'IVA Resp. Inscrip.',
  otrasPercepciones: 'Importe total de otras percepciones',
  ingresosBrutos: 'Importe total de ingresos brutos',
  total: 'Importe total factura',
})
const impreso = (decimal) => {
  const [enteros, fraccion] = decimal.split('.')
  return `${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraccion}`
}
const seis = (decimal) => `${decimal}0000`

export const IMPORTES_PIE_COMBUSTIBLE = IMPORTES

export const escenarioPieCombustible = ({ tributosLineaRegistrados = true } = {}) => {
  // Forma base del generador (un renglón, IVA sin alícuota, ICL/IDC por renglón, una percepción, sin
  // repeticiones ni informativos); los importes se reemplazan por los reales, coherentes entre sí.
  const tributosLinea = tributosLineaRegistrados ? ['ICL', 'IDC'] : []
  const { entrada: base } = generarEscenarioPie({
    renglones: 1, desgloseIva: false, tributosLinea, resumenTributos: false, percepciones: 1,
    repeticionesTotal: 0, informativos: 0, sinImporte: 0, legacyResumen: false, barajar: false,
  }, 31)
  const plan = [['neto', IMPORTES.neto], ['iva', IMPORTES.iva], ['otrasPercepciones', IMPORTES.otrasPercepciones],
    ['ingresosBrutos', IMPORTES.ingresosBrutos], ['total', IMPORTES.total]]
  const conceptosPieObservados = plan.map(([clave, valor], indice) => ({
    orden: indice + 1, etiquetaObservada: ETIQUETAS[clave], valorObservado: impreso(valor), valorDecimal: valor, semantica: null,
  }))
  const { observaciones } = prepararObservacionesPieV2(conceptosPieObservados)
  const ids = Object.fromEntries(plan.map(([clave], indice) => [clave, observaciones.find(({ orden }) => orden === indice + 1).id]))
  const columnaDe = { ICL: 10, IDC: 11 }
  const importeLinea = { ICL, IDC }
  // Sin tributos por renglón, el neto SES del detalle es el mismo neto (las otras percepciones no
  // tienen contraparte en el detalle).
  const entrada = {
    ...structuredClone(base),
    documento: {
      conceptosPieObservados,
      totalesExtraidos: { netoGravado: IMPORTES.neto, netoNoGravado: null, exento: null, iva: IMPORTES.iva, total: IMPORTES.total },
      ivaExtraido: [{ alicuota: '21.000000', baseImponible: IMPORTES.neto, importe: IMPORTES.iva }],
      tributosGlobalesExtraidos: [
        { codigoObservado: null, descripcionObservada: ETIQUETAS.otrasPercepciones, importe: IMPORTES.otrasPercepciones },
        { codigoObservado: null, descripcionObservada: ETIQUETAS.ingresosBrutos, importe: IMPORTES.ingresosBrutos },
      ],
    },
    detalle: {
      ...structuredClone(base.detalle),
      columnas: tributosLinea.map((destino) => ({ ordenColumna: columnaDe[destino], encabezado: destino === 'ICL' ? 'ITC' : 'IDC', magnitud: 'TOTAL_LINEA' })),
      renglones: [{
        numeroLinea: 1, cantidadDocumental: '1.000000', cantidadSes: '1.000000',
        celdas: tributosLinea.map((destino) => ({ ordenColumna: columnaDe[destino], valorImpreso: impreso(importeLinea[destino]), valorNumerico: importeLinea[destino] })),
      }],
      netoSes: { NETO_GRAVADO: seis(IMPORTES.neto), NETO_NO_GRAVADO: '0.000000', EXENTO: '0.000000' },
      ivaSes: [{ alicuota: '21.000000', importe: seis(IMPORTES.iva) }],
      tributosLinea: tributosLinea.map((destino) => ({ destino, importe: seis(importeLinea[destino]) })),
    },
    // Configuración de la empresa: percepción de IIBB de Buenos Aires → tributo local 100.
    configuracionTributos: [{
      identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' },
      tributoSesId: 100, tributosRolesID: 2, origenConfiguracion: { fuente: 'IDENTIDAD_EMPRESA', id: 100, updatedAt: null },
    }],
    decisiones: { ia: null, operador: [], resolucionesTributariasOperador: [] },
  }
  const decision = (campos) => ({ rol: 'COMPONENTE', concepto: null, incluye: [], alicuotaIva: null, identidadTributaria: null, operacion: null, explicacion: 'Relación aritmética del pie.', ...campos })
  // Respuesta PARCIAL de la IA: neto, IVA, ingresos brutos y total inequívocos; "otras percepciones"
  // queda PENDIENTE y señalada como ambigua.
  const respuestaParcial = {
    estado: 'PARCIAL',
    requiereOperador: true,
    observaciones: [
      { id: ids.neto, ...decision({ concepto: 'NETO_GRAVADO' }) },
      { id: ids.iva, ...decision({ concepto: 'IVA', alicuotaIva: '21.000000' }) },
      { id: ids.otrasPercepciones, ...decision({ rol: 'PENDIENTE' }) },
      { id: ids.ingresosBrutos, ...decision({ concepto: 'TRIBUTO', identidadTributaria: { clase: 'PERCEPCION', impuesto: 'IIBB', jurisdiccion: 'AR-B' } }) },
      { id: ids.total, ...decision({ rol: 'TOTAL', concepto: 'TOTAL_COMPROBANTE' }) },
    ],
    ambiguedades: [{ ids: [ids.otrasPercepciones], descripcion: 'Puede resumir los tributos por renglón o ser otro tributo.' }],
  }
  return { entrada, ids, respuestaParcial }
}
