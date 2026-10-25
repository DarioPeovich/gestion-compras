import { aparicionPie, conceptoPie, pieVigente } from './laboratorioIaPieVigente.mjs'

// Laboratorio IA — factura sintética con la forma de un pie fiscal que el OCR entrega en DOS colecciones
// distintas: 5 tributos globales (conceptos por claveConcepto) y 3 totales impresos (también conceptos),
// frente a 7 apariciones impresas por orden. Un renglón con ICL (en dos conceptos), IDC, IVA y una
// percepción global. «Otras percepciones» es el resumen de ICL + IDC; «ingresos brutos» resume la percepción.
// Descripciones genéricas e importes inventados.
//
//   renglón: 1000 u × 100,00 = 100.000,00 neto; IVA 21.000,00; ICL 10.000,00; IDC 2.000,00
//   total: 100.000,00 + 21.000,00 + 10.000,00 + 2.000,00 + percepción 3.000,00 = 136.000,00

export const K = Object.freeze({
  icl1: 'tributosGlobalesExtraidos:0',
  icl2: 'tributosGlobalesExtraidos:1',
  idc: 'tributosGlobalesExtraidos:2',
  iva: 'tributosGlobalesExtraidos:3',
  percepcion: 'tributosGlobalesExtraidos:4',
  ivaTotal: 'totalesExtraidos.tributosTotalesExtraidos:0',
  otrasPercepciones: 'totalesExtraidos.tributosTotalesExtraidos:1',
  ingresosBrutosTotal: 'totalesExtraidos.tributosTotalesExtraidos:2',
})

const concepto = (claveConcepto, codigoImpreso, descripcionImpresa, importe) => ({ claveConcepto, codigoImpreso, descripcionImpresa, importe })
const aparicion = (orden, etiquetaImpresa, valorNumerico) => ({ orden, etiquetaImpresa, valorImpreso: valorNumerico, valorNumerico })

export const entradaPieFiscal = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: {
    comprobante: { tipo: 'FACTURA', letra: 'A', puntoVenta: 9, numero: 1, fechaEmision: '2026-10-19', moneda: 'ARS', proveedorImpreso: { razonSocial: 'COMBUSTIBLES EJEMPLO S.A.', cuit: '30000000007' } },
    columnas: [['CANT'], ['PRECIO'], ['ICL'], ['IDC']].map(([encabezadoImpreso], indice) => ({ ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: true })),
    renglones: [{
      numeroLinea: 1,
      descripcionImpresa: 'COMBUSTIBLE GENERICO',
      unidadImpresa: null,
      cantidadImpresa: '1000',
      celdas: [['1000', '1000'], ['100.00', '100.00'], ['10000.00', '10000.00'], ['2000.00', '2000.00']]
        .map(([valorImpreso, valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso, valorNumerico })),
      codigoImpreso: 'A1',
    }],
    pie: {
      totales: { netoGravado: '100000.00', netoNoGravado: '0.00', exento: '0.00', iva: '21000.00', total: '136000.00' },
      iva: [{ alicuota: '21', baseImponible: '100000.00', importe: '21000.00' }],
      conceptos: [
        concepto(K.icl1, 'ICL', 'Impuesto a los Combustibles Liquidos', '6000.00'),
        concepto(K.icl2, 'ICL', 'Impuesto a los Combustibles Liquidos', '4000.00'),
        concepto(K.idc, 'IDC', 'Impuesto al Dioxido de Carbono', '2000.00'),
        concepto(K.iva, 'IVA', 'Impuesto al Valor Agregado', '21000.00'),
        concepto(K.percepcion, 'PERC IIBB', 'Percepcion Ingresos Brutos', '3000.00'),
        concepto(K.ivaTotal, null, 'IVA Resp. Inscrip', '21000.00'),
        concepto(K.otrasPercepciones, null, 'Importe total de otras percepciones', '12000.00'),
        concepto(K.ingresosBrutosTotal, null, 'Importe total de ingresos brutos', '3000.00'),
      ],
      apariciones: [
        aparicion(1, 'Importe total neto gravado:', '100000.00'),
        aparicion(2, 'Importe total concepto no gravado:', '0.00'),
        aparicion(3, 'Importe de operaciones exentas:', '0.00'),
        aparicion(4, 'IVA Resp. Inscrip:', '21000.00'),
        aparicion(5, 'Importe total de otras percepciones:', '12000.00'),
        aparicion(6, 'Importe total de ingresos brutos:', '3000.00'),
        aparicion(7, 'Importe total factura:', '136000.00'),
      ],
    },
  },
  conocidoPorSes: { articulosPorRenglon: [{ numeroLinea: 1, articuloSesId: 5001, origenAsociacion: 'DOCUMENTO', maestro: { procedencia: 'MAESTRO_SES', disponible: false } }] },
})

const det = (valor, calculo = null) => ({ estado: 'DETERMINADO', valor, calculo })
const noAplica = () => ({ estado: 'NO_APLICA', valor: null, calculo: null })

export const pieCorrectoPieFiscal = () => pieVigente({
  conceptos: [
    conceptoPie(K.icl1, 'ICL — Impuesto a los Combustibles Liquidos', '6000.00', 'ICL', 'DISTRIBUIDO_EN_RENGLONES'),
    conceptoPie(K.icl2, 'ICL — Impuesto a los Combustibles Liquidos', '4000.00', 'ICL', 'DISTRIBUIDO_EN_RENGLONES'),
    conceptoPie(K.idc, 'IDC — Impuesto al Dioxido de Carbono', '2000.00', 'IDC', 'DISTRIBUIDO_EN_RENGLONES'),
    conceptoPie(K.iva, 'IVA — Impuesto al Valor Agregado', '21000.00', 'IVA', 'DISTRIBUIDO_EN_RENGLONES', { alicuotaIva: '21' }),
    conceptoPie(K.percepcion, 'PERC IIBB — Percepcion Ingresos Brutos', '3000.00', 'PERCEPCION', 'CARGO_INDEPENDIENTE'),
    conceptoPie(K.ivaTotal, 'IVA Resp. Inscrip', '21000.00', 'IVA', 'RESUMEN_DE_CONCEPTOS', { resumeConceptos: [K.iva] }),
    conceptoPie(K.otrasPercepciones, 'Importe total de otras percepciones', '12000.00', 'OTRO_TRIBUTO', 'RESUMEN_DE_CONCEPTOS', { resumeConceptos: [K.icl1, K.icl2, K.idc] }),
    conceptoPie(K.ingresosBrutosTotal, 'Importe total de ingresos brutos', '3000.00', 'PERCEPCION', 'RESUMEN_DE_CONCEPTOS', { resumeConceptos: [K.percepcion] }),
  ],
  apariciones: [
    aparicionPie(1, 'Importe total neto gravado:', '100000.00', 'NETO_GRAVADO', 'DISTRIBUIDO_EN_RENGLONES'),
    aparicionPie(2, 'Importe total concepto no gravado:', '0.00', 'NETO_NO_GRAVADO', 'DISTRIBUIDO_EN_RENGLONES'),
    aparicionPie(3, 'Importe de operaciones exentas:', '0.00', 'EXENTO', 'DISTRIBUIDO_EN_RENGLONES'),
    aparicionPie(4, 'IVA Resp. Inscrip:', '21000.00', 'IVA', 'REPRESENTA_CONCEPTO', K.ivaTotal),
    aparicionPie(5, 'Importe total de otras percepciones:', '12000.00', 'OTRO_TRIBUTO', 'REPRESENTA_CONCEPTO', K.otrasPercepciones),
    aparicionPie(6, 'Importe total de ingresos brutos:', '3000.00', 'PERCEPCION', 'REPRESENTA_CONCEPTO', K.ingresosBrutosTotal),
    aparicionPie(7, 'Importe total factura:', '136000.00', 'TOTAL', 'RESUMEN_DE_CONCEPTOS'),
  ],
})

export const respuestaPieFiscal = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_2',
  estado: 'COMPLETA',
  interpretacionGeneral: {
    modalidadFacturacion: 'Cantidad por precio unitario; ICL e IDC por renglón como importe total',
    columnas: [
      ['CANTIDAD', 'CANTIDAD'], ['PRECIO_UNITARIO', 'UNITARIO'], ['ICL', 'TOTAL_LINEA'], ['IDC', 'TOTAL_LINEA'],
    ].map(([semantica, magnitud], indice) => ({ ordenColumna: indice + 1, semantica, magnitud, incluye: [], descripcion: 'sintético' })),
    ambiguedades: [],
  },
  renglones: [{
    numeroLinea: 1,
    rol: 'ARTICULO',
    articuloSesId: 5001,
    renglonesRelacionados: [],
    semanticaCantidadDocumental: 'UNIDADES',
    cantidadDocumental: det('1000'),
    unidadesPorBulto: noAplica(),
    cantidadSes: det('1000'),
    magnitudPrecioDocumental: 'UNITARIO',
    precioDocumentalIncluye: [],
    precioDocumental: det('100.00'),
    descuentos: [],
    precioCostoUnitarioSes: det('100.00'),
    netoLinea: det('100000.00', '1000 × 100.00'),
    ivaAlicuota: det('21'),
    ivaImporte: det('21000.00', '100000.00 × 21 / 100'),
    impuestoInterno: noAplica(),
    icl: det('10000.00'),
    idc: det('2000.00'),
    calculos: [],
    evidencia: [{ ordenColumna: 2, valorImpreso: '100.00', interpretacion: 'precio unitario neto' }],
    discrepanciasConMaestro: [],
    estadoRenglon: 'COMPLETO',
    incertidumbres: [],
  }],
  pie: pieCorrectoPieFiscal(),
  conciliacion: {
    sumaNetoRenglones: '100000.00', sumaIvaRenglones: '21000.00', sumaImpuestoInternoRenglones: '0', sumaIclRenglones: '10000.00', sumaIdcRenglones: '2000.00',
    conceptosGlobalesNoDistribuidos: '3000.00', totalCalculado: '136000.00', totalDocumental: '136000.00', diferencia: '0.00', explicacion: 'sintético', hipotesis: [],
  },
})

// La misma interpretación en el contrato anterior (INTEGRAL_1): UNA lista por «orden» que mezcla los conceptos
// (primero, tal como la IA los numeró) con las apariciones impresas. Es la ambigüedad que produjo falsas
// discrepancias: el orden 1 se refería a un concepto y el verificador lo comparaba con la aparición 1.
export const respuestaPieFiscalAnterior = () => {
  const vigente = respuestaPieFiscal()
  const lista = [
    ...vigente.pie.conceptos.slice(0, 5).map((item) => [item.etiquetaImpresa, item.importe, item.clasificacion, item.tratamiento === 'DISTRIBUIDO_EN_RENGLONES']),
    ['Importe total neto gravado:', '100000.00', 'NETO_GRAVADO', true],
    ['Importe total concepto no gravado:', '0.00', 'NETO_NO_GRAVADO', false],
    ['Importe de operaciones exentas:', '0.00', 'EXENTO', false],
    ['IVA Resp. Inscrip:', '21000.00', 'IVA', false],
    ['Importe total de otras percepciones:', '12000.00', 'OTRO_TRIBUTO', false],
    ['Importe total de ingresos brutos:', '3000.00', 'PERCEPCION', false],
    ['Importe total factura:', '136000.00', 'TOTAL', false],
    ['Leyenda impresa sólo en el PDF', null, 'INFORMATIVO', false],
  ]
  return {
    ...vigente,
    version: 'LABORATORIO_IA_INTEGRAL_1',
    pie: {
      conceptos: lista.map(([etiquetaImpresa, importe, clasificacion, distribuidoEnRenglones], indice) => ({
        orden: indice + 1, etiquetaImpresa, importe, clasificacion, alicuotaIva: null, distribuidoEnRenglones, explicacion: 'sintético',
      })),
    },
  }
}
