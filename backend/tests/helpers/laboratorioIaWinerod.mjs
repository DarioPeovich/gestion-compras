// Laboratorio IA — factura con la forma y los importes de la factura real WINEROD A 0014-00097245 (OCR V2):
// columnas BULT, UxB, UND, PRECIO (unitario, con DTO ya aplicado), IVA (unitario), DTO, IMP INT (total
// del renglón) y SUBTOTAL (con IVA e impuesto interno); percepción de IVA global en el pie.
// Descripciones genéricas. `entradaWinerod()` tiene la forma de construirEntradaLaboratorioIa y
// `respuestaWinerod()` es la interpretación que propuso la IA en la ejecución real (renglón 1 = HEINEKEN,
// 2 = VILLAVICENCIO 500 ml, 10 = FULL SPORT).

import { pieImpuestoInterno } from './laboratorioIaPieVigente.mjs'

const COLUMNAS = [
  ['Codigo', 'CODIGO', 'TEXTO', []],
  ['DESCRIPCION', 'DESCRIPCION', 'TEXTO', []],
  ['BULT', 'BULTOS', 'CANTIDAD', []],
  ['UxB', 'UNIDADES_POR_BULTO', 'CANTIDAD', []],
  ['UND', 'UNIDADES', 'CANTIDAD', []],
  ['PRECIO', 'PRECIO_UNITARIO', 'UNITARIO', ['DESCUENTO']],
  ['IVA', 'IVA_IMPORTE', 'UNITARIO', ['IVA']],
  ['DTO', 'DESCUENTO_PORCENTAJE', 'PORCENTAJE', []],
  ['IMP INT', 'IMPUESTO_INTERNO', 'TOTAL_LINEA', ['IMPUESTO_INTERNO']],
  ['SUBTOTAL', 'TOTAL_LINEA', 'TOTAL_LINEA', ['IVA', 'IMPUESTO_INTERNO', 'DESCUENTO']],
]

// numeroLinea, descripción, bultos, unidades por bulto, precio, IVA unitario, DTO %, imp. int. total, subtotal
export const RENGLONES_WINEROD = [
  [1, 'CERVEZA LATA 473CC 4X6', '1', '24', '2171.25', '455.96', '6.00', '6134.68', '69187.79'],
  [2, 'AGUA PET 500CC X12', '4', '12', '936.11', '196.58', '5.00', '0.00', '54369.23'],
  [3, 'AGUA PET 1500CC X6', '4', '6', '1389.07', '291.70', '5.00', '0.00', '40338.46'],
  [4, 'AGUA BIDON 6,2 LTS X2', '2', '2', '2657.34', '558.04', '5.00', '0.00', '12861.54'],
  [5, 'AGUA SABOR 500CC X6 A', '1', '6', '1268.28', '266.34', '5.00', '0.00', '9207.69'],
  [6, 'AGUA SABOR 500CC X6 B', '1', '6', '1268.28', '266.34', '5.00', '0.00', '9207.69'],
  [7, 'AGUA SABOR 1500CC X6 A', '1', '6', '1842.02', '386.82', '5.00', '0.00', '13373.08'],
  [8, 'AGUA SABOR 1500CC X6 B', '1', '6', '1842.02', '386.82', '5.00', '0.00', '13373.08'],
  [9, 'AGUA GAS 500CC X12', '1', '12', '936.11', '196.58', '5.00', '0.00', '13592.31'],
  [10, 'BEBIDA DEPORTIVA 0.5L X6 A', '1', '6', '839.16', '176.22', '20.00', '0.00', '6092.31'],
  [11, 'BEBIDA DEPORTIVA 0.5L X6 B', '1', '6', '839.16', '176.22', '20.00', '0.00', '6092.31'],
]

const PIE = [
  ['SUBTOTAL', '199637.01', 'NETO_GRAVADO', true],
  ['Perc.IIBB', '0.00', 'PERCEPCION', false],
  ['Perc.IVA', '5687.01', 'PERCEPCION', false],
  ['Imp. Int.', '6134.68', 'IMPUESTO_INTERNO', true],
  ['IVA 21%', '41923.77', 'IVA', true],
  ['TOTAL', '253382.47', 'TOTAL', false],
]

const articuloDe = (numeroLinea) => 9000 + numeroLinea

export const entradaWinerod = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: {
    comprobante: {
      tipo: 'FACTURA', letra: 'A', puntoVenta: 14, numero: 97245, fechaEmision: '2026-10-20', moneda: 'ARS',
      proveedorImpreso: { razonSocial: 'DISTRIBUIDORA DE BEBIDAS EJEMPLO', cuit: '30000000007' },
    },
    columnas: COLUMNAS.map(([encabezadoImpreso], indice) => ({
      ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: indice >= 5,
    })),
    renglones: RENGLONES_WINEROD.map(([numeroLinea, descripcion, bultos, porBulto, precio, iva, dto, impInt, subtotal]) => ({
      numeroLinea,
      descripcionImpresa: descripcion,
      unidadImpresa: null,
      cantidadImpresa: bultos,
      celdas: [
        [String(23164 + numeroLinea), String(23164 + numeroLinea)], [descripcion, null], [bultos, bultos], [`x${porBulto}`, porBulto], ['0', '0'],
        [precio, precio], [iva, iva], [`${dto}%`, dto], [impInt, impInt], [subtotal, subtotal],
      ].map(([valorImpreso, valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso, valorNumerico })),
      codigoImpreso: String(23164 + numeroLinea),
    })),
    pie: {
      totales: { netoGravado: '199637.01', netoNoGravado: null, exento: null, iva: '41923.77', total: '253382.47' },
      iva: [{ alicuota: '21', baseImponible: '199637.01', importe: '41923.77' }],
      conceptos: [
        { claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'Perc.IIBB', importe: '0.00' },
        { claveConcepto: 'tributosGlobalesExtraidos:1', codigoImpreso: null, descripcionImpresa: 'Perc.IVA', importe: '5687.01' },
        { claveConcepto: 'tributosGlobalesExtraidos:2', codigoImpreso: null, descripcionImpresa: 'Imp. Int.', importe: '6134.68' },
      ],
      apariciones: PIE.map(([etiquetaImpresa, valorNumerico], indice) => ({ orden: indice + 1, etiquetaImpresa, valorImpreso: valorNumerico, valorNumerico })),
    },
  },
  conocidoPorSes: {
    articulosPorRenglon: RENGLONES_WINEROD.map(([numeroLinea]) => ({
      numeroLinea, articuloSesId: articuloDe(numeroLinea), origenAsociacion: 'CORRECCION_OPERADOR', maestro: { procedencia: 'MAESTRO_SES', disponible: false },
    })),
  },
})

const det = (valor, calculo = null) => ({ estado: 'DETERMINADO', valor, calculo })
const noAplica = () => ({ estado: 'NO_APLICA', valor: null, calculo: null })
const multiplicar = (a, b) => (Math.round(Number(a) * Number(b) * 100) / 100).toFixed(2)

// Respuesta con el pie del contrato anterior (INTEGRAL_1), como la guardó la ejecución histórica real.
export const respuestaWinerodAnterior = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_1',
  estado: 'COMPLETA',
  interpretacionGeneral: {
    modalidadFacturacion: 'Factura A por bultos. Unidades SES = BULT × UxB + UND. PRECIO e IVA son importes unitarios por envase; PRECIO ya refleja DTO.',
    columnas: COLUMNAS.map(([, semantica, magnitud, incluye], indice) => ({ ordenColumna: indice + 1, semantica, magnitud, incluye, descripcion: 'según la factura' })),
    ambiguedades: [],
  },
  renglones: RENGLONES_WINEROD.map(([numeroLinea, , bultos, porBulto, precio, iva, dto, impInt]) => {
    const unidades = String(Number(bultos) * Number(porBulto))
    return {
      numeroLinea,
      rol: 'ARTICULO',
      articuloSesId: articuloDe(numeroLinea),
      renglonesRelacionados: [],
      semanticaCantidadDocumental: 'BULTOS',
      cantidadDocumental: det(bultos),
      unidadesPorBulto: det(porBulto),
      cantidadSes: det(unidades, `${bultos} × ${porBulto} + 0`),
      magnitudPrecioDocumental: 'UNITARIO',
      precioDocumentalIncluye: ['DESCUENTO'],
      precioDocumental: det(precio),
      descuentos: [{ descripcion: 'DTO', tipo: 'PORCENTAJE', valor: String(Number(dto)), origen: 'COLUMNA', numeroLineaOrigen: null, ordenColumna: 8 }],
      precioCostoUnitarioSes: det(precio),
      netoLinea: det(multiplicar(unidades, precio), `${unidades} × ${precio}`),
      ivaAlicuota: det('21'),
      ivaImporte: det(multiplicar(unidades, iva), `${unidades} × ${iva}`),
      impuestoInterno: det(impInt),
      icl: noAplica(),
      idc: noAplica(),
      calculos: [],
      evidencia: [{ ordenColumna: 6, valorImpreso: precio, interpretacion: 'precio unitario neto con DTO aplicado' }],
      discrepanciasConMaestro: [],
      estadoRenglon: 'COMPLETO',
      incertidumbres: [],
    }
  }),
  pie: {
    conceptos: PIE.map(([etiquetaImpresa, importe, clasificacion, distribuidoEnRenglones], indice) => ({
      orden: indice + 1, etiquetaImpresa, importe, clasificacion, alicuotaIva: ['NETO_GRAVADO', 'IVA'].includes(clasificacion) ? '21' : null,
      distribuidoEnRenglones, explicacion: 'según la factura',
    })),
  },
  conciliacion: {
    sumaNetoRenglones: '199637.16', sumaIvaRenglones: '41923.36', sumaImpuestoInternoRenglones: '6134.68', sumaIclRenglones: '0', sumaIdcRenglones: '0',
    conceptosGlobalesNoDistribuidos: '5687.01', totalCalculado: '253382.21', totalDocumental: '253382.47', diferencia: '-0.26',
    explicacion: 'Reconstrucción con unitarios impresos, sin reaplicar DTO.', hipotesis: [],
  },
})

// La misma interpretación con el pie del contrato vigente (INTEGRAL_2).
export const respuestaWinerod = () => ({
  ...respuestaWinerodAnterior(),
  version: 'LABORATORIO_IA_INTEGRAL_2',
  pie: pieImpuestoInterno({ subtotal: '199637.01', percIibb: '0.00', percIva: '5687.01', impuestoInterno: '6134.68', iva: '41923.77', total: '253382.47' }),
})
