// Laboratorio IA — derivaciones (contrato INTEGRAL_3). Constructores de derivaciones y una factura sintética
// de bebidas con la forma de una factura OCR V2 real (columnas CANTIDAD, DESCRIPCION, P.UNIT por bulto, BONIF.
// e IMP INT por línea y PRECIO final con IVA, impuesto interno y una percepción global): bultos completos,
// una bonificación del 100 %, una cantidad en notación bultos.unidades (0.018 = 18 unidades sueltas de un
// bulto 4X6) y una percepción del pie que la columna PRECIO incluye. Importes y descripciones sintéticos.

import { aparicionPie, conceptoPie, pieVigente } from './laboratorioIaPieVigente.mjs'
import { respuestaCorrecta } from './laboratorioIaFactura.mjs'

const referencia = (datos = {}) => ({
  numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, textoImpreso: null, ...datos,
})
export const operando = (identificador, origen, datos, magnitud, valor, unidad = null) => ({
  identificador, origen, referencia: referencia(datos), magnitud, valor, unidad, descripcion: 'sintético',
})
export const condicion = (tipo, descripcion) => ({ tipo, descripcion })
const cuerpo = ({ tipo = 'FORMULA', formula, operandos = [], condiciones = [], reutilizacion = 'POTENCIALMENTE_REUTILIZABLE', motivo = 'sintético' }) => ({
  tipo, formula, operandos, condiciones, reutilizacion, motivo,
})
export const derivacionRenglon = (componente, datos, ordenDescuento = null) => ({ componente, ordenDescuento, ...cuerpo(datos) })
export const derivacionPie = (claveConcepto, datos) => ({ claveConcepto, ...cuerpo(datos) })
// Valor tomado tal cual de una celda del renglón.
export const directo = (componente, identificador, ordenColumna, magnitud, valor, ordenDescuento = null) => derivacionRenglon(componente, {
  tipo: 'VALOR_DOCUMENTAL',
  formula: identificador,
  operandos: [operando(identificador, 'COLUMNA_DOCUMENTAL', { ordenColumna }, magnitud, valor)],
  condiciones: [condicion('ESTRUCTURAL', `la columna ${ordenColumna} tiene esta semántica`)],
}, ordenDescuento)
const derivado = (identificador, componente, magnitud, valor, extra = {}) => operando(identificador, 'VALOR_DERIVADO', { componente, ...extra }, magnitud, valor)
const constante = (identificador, valor, magnitud = 'FACTOR') => operando(identificador, 'CONSTANTE', {}, magnitud, valor)

// Convierte una respuesta INTEGRAL_2 en INTEGRAL_3 sin tocar ningún valor.
export const aContratoConDerivaciones = (respuesta, { renglones = {}, pie = [] } = {}) => ({
  ...respuesta,
  version: 'LABORATORIO_IA_INTEGRAL_3',
  renglones: respuesta.renglones.map((renglon) => ({ ...renglon, derivaciones: renglones[renglon.numeroLinea] ?? [] })),
  pie: { ...respuesta.pie, derivaciones: pie },
})

// ── Factura de bebidas ──

const COLUMNAS = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'P.UNIT', 'BONIF.', 'IMP INT', 'PRECIO']
// numeroLinea, código, descripción, cantidad impresa, P.UNIT por bulto, bonificación, imp. int., PRECIO, artículo, uxb, cantidad SES, costo, neto, IVA
export const RENGLONES_BEBIDAS = [
  [1, '0101', 'AGUA MINERAL 500CC', '1', '6000.00', '600.00', '0.00', '6696.00', 101, '6', '6', '900.000000', '5400.00', '1134.00'],
  [2, '0102', 'JUGO NARANJA 1X6 1L', '1', '4800.00', '4800.00', '0.00', '0.00', 102, '6', '6', '0.000000', '0.00', '0.00'],
  [3, '0103', 'GASEOSA LIMA 4X6 354CC', '0.018', '24000.00', '1800.00', '900.00', '20988.00', 103, '24', '18', '900.000000', '16200.00', '3402.00'],
  [4, '0103', 'GASEOSA LIMA 4X6 354CC', '1', '24000.00', null, '1200.00', '30960.00', 103, '24', '24', '1000.000000', '24000.00', '5040.00'],
]
const PIE_BEBIDAS = [['SUBTOTAL', '45600.00'], ['IMP INTERNOS', '2100.00'], ['IVA INSCRIPTO', '9576.00'], ['PER. PERCEPCION', '1368.00'], ['TOTAL', '58644.00']]
export const CLAVES_BEBIDAS = Object.freeze({ IMPUESTO_INTERNO: 'tributosGlobalesExtraidos:0', PERCEPCION: 'tributosGlobalesExtraidos:1' })

const maestro = (articuloId, unidadesPorPackCompra) => ({
  procedencia: 'MAESTRO_SES', disponible: true, descripcion: `ARTICULO ${articuloId}`, rubro: 'Minimercado', subrubro: 'Bebidas', esCombustible: false,
  alicuotaIva: '21', unidadesPorPackVenta: '1', unidadesPorPackCompra, relacionConProveedor: true, codigoProveedorEnMaestro: null,
})

export const entradaBebidas = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: {
    comprobante: {
      tipo: 'FACTURA', letra: 'A', puntoVenta: 4, numero: 1, fechaEmision: '2026-10-20', moneda: 'ARS',
      proveedorImpreso: { razonSocial: 'BEBIDAS EJEMPLO S.A.', cuit: '30000000009' },
    },
    columnas: COLUMNAS.map((encabezadoImpreso, indice) => ({ ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: indice >= 3 })),
    renglones: RENGLONES_BEBIDAS.map(([numeroLinea, codigo, descripcion, cantidad, unitario, bonificacion, impuestoInterno, precio]) => ({
      numeroLinea,
      descripcionImpresa: descripcion,
      unidadImpresa: null,
      cantidadImpresa: cantidad,
      celdas: [[1, codigo, null], [2, cantidad, cantidad], [3, descripcion, null], [4, unitario, unitario], [5, bonificacion, bonificacion], [6, impuestoInterno, impuestoInterno], [7, precio, precio]]
        .map(([ordenColumna, valorImpreso, valorNumerico]) => ({ ordenColumna, valorImpreso, valorNumerico })),
      codigoImpreso: codigo,
    })),
    pie: {
      totales: { netoGravado: '45600.00', netoNoGravado: null, exento: null, iva: '9576.00', total: '58644.00' },
      iva: [{ alicuota: null, baseImponible: null, importe: '9576.00' }],
      conceptos: [
        { claveConcepto: CLAVES_BEBIDAS.IMPUESTO_INTERNO, codigoImpreso: null, descripcionImpresa: 'IMP INTERNOS', importe: '2100.00' },
        { claveConcepto: CLAVES_BEBIDAS.PERCEPCION, codigoImpreso: null, descripcionImpresa: 'PER. PERCEPCION', importe: '1368.00' },
      ],
      apariciones: PIE_BEBIDAS.map(([etiquetaImpresa, valorNumerico], indice) => ({ orden: indice + 1, etiquetaImpresa, valorImpreso: valorNumerico, valorNumerico })),
    },
  },
  conocidoPorSes: {
    articulosPorRenglon: RENGLONES_BEBIDAS.map(([numeroLinea, , , , , , , , articuloId]) => ({
      numeroLinea, articuloSesId: articuloId, origenAsociacion: 'DOCUMENTO', maestro: maestro(articuloId, articuloId === 101 ? '6' : null),
    })),
  },
})

const det = (valor) => ({ estado: 'DETERMINADO', valor, calculo: 'sintético' })
const noAplica = () => ({ estado: 'NO_APLICA', valor: null, calculo: null })

// Unidades por bulto: del maestro (renglón 1) o de la presentación impresa en la descripción (PACKSxUNIDADES).
const derivacionUnidadesPorBulto = (numeroLinea, descripcion, uxb) => {
  if (numeroLinea === 1) {
    return derivacionRenglon('unidadesPorBulto', {
      formula: 'UXB_MAESTRO',
      operandos: [operando('UXB_MAESTRO', 'DATO_MAESTRO_SES', { campoMaestro: 'unidadesPorPackCompra' }, 'UNIDADES_POR_BULTO', uxb, 'unidades')],
      condiciones: [condicion('ESTRUCTURAL', 'la descripción no informa presentación y el maestro informa unidades por pack de compra')],
    })
  }
  const [presentacion] = descripcion.match(/\d+X\d+/)
  const [packs, unidades] = presentacion.split('X')
  return derivacionRenglon('unidadesPorBulto', {
    formula: 'PACKS * UNIDADES_POR_PACK',
    operandos: [
      operando('PACKS', 'DESCRIPCION_DOCUMENTAL', { textoImpreso: presentacion }, 'FACTOR', packs),
      operando('UNIDADES_POR_PACK', 'DESCRIPCION_DOCUMENTAL', { textoImpreso: presentacion }, 'FACTOR', unidades, 'unidades'),
    ],
    condiciones: [condicion('ESTRUCTURAL', 'la descripción contiene una presentación con la forma NxM')],
  })
}

// Cantidad SES: bultos completos × unidades por bulto, salvo la notación bultos.unidades (sin condición segura).
const derivacionCantidadSes = (numeroLinea, cantidad, uxb, cantidadSes) => (numeroLinea === 3
  ? derivacionRenglon('cantidadSes', {
    formula: 'CANTIDAD * MIL',
    operandos: [
      operando('CANTIDAD', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'CANTIDAD_DOCUMENTAL', cantidad),
      constante('MIL', '1000'),
    ],
    condiciones: [
      condicion('ESTRUCTURAL', 'la cantidad impresa es menor que 1 y tiene tres decimales'),
      condicion('SEMANTICA', 'la parte decimal de tres cifras expresa unidades sueltas del bulto, no una fracción decimal'),
      condicion('SUPUESTO', 'ninguna leyenda confirma la notación bultos.unidades; se infiere del control con la columna PRECIO'),
    ],
    reutilizacion: 'NO_DETERMINADA',
    motivo: 'Una sola factura no demuestra que la notación se use siempre igual ni distingue con seguridad unidades sueltas de bultos.',
  })
  : derivacionRenglon('cantidadSes', {
    formula: 'BULTOS * UXB',
    operandos: [derivado('BULTOS', 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cantidad), derivado('UXB', 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb, { numeroLinea })],
    condiciones: [condicion('ESTRUCTURAL', 'la cantidad impresa es entera: bultos completos')],
  }))

// Costo unitario SES: valor de la mercadería facturada menos la bonificación, por unidad SES.
const derivacionCosto = (numeroLinea, cantidad, unitario, bonificacion, uxb, cantidadSes) => {
  const mercaderia = numeroLinea === 3 ? 'P_UNIT * CANTIDAD_SES / UXB' : 'BULTOS * P_UNIT'
  const operandos = [
    ...(numeroLinea === 3 ? [derivado('UXB', 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb)] : [derivado('BULTOS', 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cantidad)]),
    operando('P_UNIT', 'COLUMNA_DOCUMENTAL', { ordenColumna: 4 }, 'POR_BULTO', unitario),
    ...(bonificacion == null ? [] : [derivado('BONIF', 'descuento', 'TOTAL_LINEA', bonificacion, { ordenDescuento: 1 })]),
    derivado('CANTIDAD_SES', 'cantidadSes', 'CANTIDAD_SES', cantidadSes),
  ]
  return derivacionRenglon('precioCostoUnitarioSes', {
    formula: `redondear((${mercaderia}${bonificacion == null ? '' : ' - BONIF'}) / CANTIDAD_SES, 6)`,
    operandos,
    condiciones: [condicion('ESTRUCTURAL', 'P.UNIT es precio por bulto sin IVA; la bonificación es un importe total del renglón')],
  })
}

export const derivacionesBebidas = (numeroLinea) => {
  const [, , descripcion, cantidad, unitario, bonificacion, impuestoInterno, , , uxb, cantidadSes, costo, neto] = RENGLONES_BEBIDAS[numeroLinea - 1]
  return [
    directo('cantidadDocumental', 'CANTIDAD', 2, 'CANTIDAD_DOCUMENTAL', cantidad),
    derivacionUnidadesPorBulto(numeroLinea, descripcion, uxb),
    derivacionCantidadSes(numeroLinea, cantidad, uxb, cantidadSes),
    directo('precioDocumental', 'P_UNIT', 4, 'POR_BULTO', unitario),
    ...(bonificacion == null ? [] : [directo('descuento', 'BONIF', 5, 'TOTAL_LINEA', bonificacion, 1)]),
    derivacionCosto(numeroLinea, cantidad, unitario, bonificacion, uxb, cantidadSes),
    derivacionRenglon('netoLinea', {
      formula: 'redondear(CANTIDAD_SES * COSTO, 2)',
      operandos: [derivado('CANTIDAD_SES', 'cantidadSes', 'CANTIDAD_SES', cantidadSes), derivado('COSTO', 'precioCostoUnitarioSes', 'UNITARIO_SES', costo)],
    }),
    derivacionRenglon('ivaAlicuota', {
      formula: 'ALICUOTA_MAESTRO',
      operandos: [operando('ALICUOTA_MAESTRO', 'DATO_MAESTRO_SES', { campoMaestro: 'alicuotaIva' }, 'PORCENTAJE', '21')],
      condiciones: [condicion('ESTRUCTURAL', 'el maestro informa la alícuota y el pie no la contradice')],
    }),
    derivacionRenglon('ivaImporte', {
      formula: 'redondear(NETO * ALICUOTA / CIEN, 2)',
      operandos: [derivado('NETO', 'netoLinea', 'TOTAL_LINEA', neto), derivado('ALICUOTA', 'ivaAlicuota', 'PORCENTAJE', '21'), constante('CIEN', '100')],
    }),
    ...(Number(impuestoInterno) === 0 ? [] : [directo('impuestoInterno', 'IMP_INT', 6, 'TOTAL_LINEA', impuestoInterno)]),
  ]
}

// Percepción global: un cargo propio del pie (la columna PRECIO la incluye), nunca costo del artículo.
export const derivacionPercepcionBebidas = () => derivacionPie(CLAVES_BEBIDAS.PERCEPCION, {
  formula: 'redondear(SUBTOTAL * ALICUOTA / CIEN, 2)',
  operandos: [
    operando('SUBTOTAL', 'APARICION_PIE', { ordenAparicion: 1 }, 'IMPORTE_PIE', '45600.00'),
    constante('ALICUOTA', '3', 'PORCENTAJE'),
    constante('CIEN', '100'),
  ],
  condiciones: [condicion('SUPUESTO', 'la alícuota no está impresa: se deduce de la columna PRECIO, que incluye IVA, impuesto interno y la percepción')],
  reutilizacion: 'SOLO_DOCUMENTO_ACTUAL',
  motivo: 'La alícuota de una percepción depende del padrón del comprador y puede cambiar entre facturas.',
})

export const respuestaBebidas = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_3',
  estado: 'COMPLETA',
  interpretacionGeneral: {
    modalidadFacturacion: 'Precio por bulto sin IVA, bonificación e impuesto interno por línea; PRECIO final de la línea',
    columnas: [
      [1, 'CODIGO', 'TEXTO', []], [2, 'CANTIDAD', 'CANTIDAD', []], [3, 'DESCRIPCION', 'TEXTO', []], [4, 'PRECIO_POR_BULTO', 'POR_BULTO', []],
      [5, 'DESCUENTO_IMPORTE', 'TOTAL_LINEA', []], [6, 'IMPUESTO_INTERNO', 'TOTAL_LINEA', []], [7, 'TOTAL_LINEA', 'TOTAL_LINEA', ['IVA', 'IMPUESTO_INTERNO', 'DESCUENTO']],
    ].map(([ordenColumna, semantica, magnitud, incluye]) => ({ ordenColumna, semantica, magnitud, incluye, descripcion: 'sintético' })),
    ambiguedades: [],
  },
  renglones: RENGLONES_BEBIDAS.map(([numeroLinea, , , cantidad, unitario, bonificacion, impuestoInterno, , articuloId, uxb, cantidadSes, costo, neto, iva]) => ({
    numeroLinea,
    rol: 'ARTICULO',
    articuloSesId: articuloId,
    renglonesRelacionados: [],
    semanticaCantidadDocumental: numeroLinea === 3 ? 'OTRA' : 'BULTOS',
    cantidadDocumental: det(cantidad),
    unidadesPorBulto: det(uxb),
    cantidadSes: det(cantidadSes),
    magnitudPrecioDocumental: 'POR_BULTO',
    precioDocumentalIncluye: [],
    precioDocumental: det(unitario),
    descuentos: bonificacion == null ? [] : [{ descripcion: 'sintético', tipo: 'IMPORTE', valor: bonificacion, origen: 'COLUMNA', numeroLineaOrigen: null, ordenColumna: 5 }],
    precioCostoUnitarioSes: det(costo),
    netoLinea: det(neto),
    ivaAlicuota: det('21'),
    ivaImporte: det(iva),
    impuestoInterno: Number(impuestoInterno) === 0 ? noAplica() : det(impuestoInterno),
    icl: noAplica(),
    idc: noAplica(),
    calculos: [],
    evidencia: [],
    discrepanciasConMaestro: [],
    estadoRenglon: 'COMPLETO',
    incertidumbres: [],
    derivaciones: derivacionesBebidas(numeroLinea),
  })),
  pie: {
    ...pieVigente({
      conceptos: [
        conceptoPie(CLAVES_BEBIDAS.IMPUESTO_INTERNO, 'IMP INTERNOS', '2100.00', 'IMPUESTO_INTERNO', 'DISTRIBUIDO_EN_RENGLONES'),
        conceptoPie(CLAVES_BEBIDAS.PERCEPCION, 'PER. PERCEPCION', '1368.00', 'PERCEPCION', 'CARGO_INDEPENDIENTE'),
      ],
      apariciones: [
        aparicionPie(1, 'SUBTOTAL', '45600.00', 'NETO_GRAVADO', 'DISTRIBUIDO_EN_RENGLONES'),
        aparicionPie(2, 'IMP INTERNOS', '2100.00', 'IMPUESTO_INTERNO', 'REPRESENTA_CONCEPTO', CLAVES_BEBIDAS.IMPUESTO_INTERNO),
        aparicionPie(3, 'IVA INSCRIPTO', '9576.00', 'IVA', 'DISTRIBUIDO_EN_RENGLONES'),
        aparicionPie(4, 'PER. PERCEPCION', '1368.00', 'PERCEPCION', 'REPRESENTA_CONCEPTO', CLAVES_BEBIDAS.PERCEPCION),
        aparicionPie(5, 'TOTAL', '58644.00', 'TOTAL', 'RESUMEN_DE_CONCEPTOS'),
      ],
    }),
    derivaciones: [
      derivacionPie(CLAVES_BEBIDAS.IMPUESTO_INTERNO, {
        tipo: 'VALOR_DOCUMENTAL',
        formula: 'IMP_INT_PIE',
        operandos: [operando('IMP_INT_PIE', 'CONCEPTO_PIE', { claveConcepto: CLAVES_BEBIDAS.IMPUESTO_INTERNO }, 'IMPORTE_PIE', '2100.00')],
      }),
      derivacionPercepcionBebidas(),
    ],
  },
  conciliacion: {
    sumaNetoRenglones: '45600.00', sumaIvaRenglones: '9576.00', sumaImpuestoInternoRenglones: '2100.00', sumaIclRenglones: null, sumaIdcRenglones: null,
    conceptosGlobalesNoDistribuidos: '1368.00', totalCalculado: '58644.00', totalDocumental: '58644.00', diferencia: '0.00', explicacion: 'sintético', hipotesis: [],
  },
})

// La factura de impuesto interno incluido (laboratorioIaFactura.mjs) con derivaciones: costo = precio impreso − impuesto interno unitario.
export const respuestaCorrectaConDerivaciones = () => {
  const respuesta = respuestaCorrecta()
  const renglones = Object.fromEntries(respuesta.renglones.filter(({ rol }) => rol === 'ARTICULO').map((renglon) => [renglon.numeroLinea, [
    directo('cantidadSes', 'UNIDADES', 5, 'CANTIDAD_DOCUMENTAL', renglon.cantidadSes.valor),
    derivacionRenglon('precioCostoUnitarioSes', {
      formula: 'PRECIO - IMP_INT_UNITARIO',
      operandos: [
        operando('PRECIO', 'COLUMNA_DOCUMENTAL', { ordenColumna: 6 }, 'UNITARIO_DOCUMENTAL', renglon.precioDocumental.valor),
        operando('IMP_INT_UNITARIO', 'COLUMNA_DOCUMENTAL', { ordenColumna: 9 }, 'UNITARIO_DOCUMENTAL', (Number(renglon.precioDocumental.valor) - Number(renglon.precioCostoUnitarioSes.valor)).toFixed(2)),
      ],
      condiciones: [condicion('ESTRUCTURAL', 'el precio unitario impreso incluye el impuesto interno, impreso por unidad en otra columna')],
    }),
  ]]))
  return aContratoConDerivaciones(respuesta, { renglones })
}
