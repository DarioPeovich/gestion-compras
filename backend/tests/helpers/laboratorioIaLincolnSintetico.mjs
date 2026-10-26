// Laboratorio IA — par de facturas con la forma de las dos facturas reales de un proveedor de bebidas usadas en los
// experimentos 2 y 3 (reutilización de fórmulas y continuidad hacia Review). Importes, cantidades y presentaciones
// impresas son los de esas facturas; proveedor, CUIT, códigos y descripciones son inventados.
//  - Origen: cinco renglones con las fórmulas que entregó la IA (contrato INTEGRAL_3), incluidas las variantes con y
//    sin redondear, un bulto 4X6 completo y latas sueltas en notación bultos.unidades (0.018).
//  - Destino: ocho renglones (bultos completos con y sin bonificación, presentación pegada «PETX6», una no
//    reconocida «PET6») como OCR del laboratorio y como documento compras_documento_v2 sin Review.
import { crearDocumentoV2DesdeFixture } from './comprasDocumentoV2Sintetico.mjs'
import { condicion, derivacionPie, derivacionRenglon, operando } from './laboratorioIaDerivaciones.mjs'

export const COLUMNAS_LINCOLN = ['CODIGO', 'CANTIDAD', 'DESCRIPCION', 'P.UNIT', 'BONIF.', 'IMP INT', 'PRECIO']
const CUIT = '30-99999999-7'
const RAZON_SOCIAL = 'BEBIDAS SINTETICAS S.A.'
const ETIQUETAS_PIE = ['SUBTOTAL', 'IMP INTERNOS', 'IVA INSCRIPTO', 'PER.ING.BRU.BSAS', 'PER. 5329', 'TOTAL']

const columnas = () => COLUMNAS_LINCOLN.map((encabezadoImpreso, indice) => ({
  ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: indice >= 3,
}))
const comprobante = (numero) => ({
  tipo: 'FACTURA', letra: 'A', puntoVenta: 4, numero, fechaEmision: '2026-10-15', moneda: null, proveedorImpreso: { razonSocial: RAZON_SOCIAL, cuit: CUIT },
})
// [numeroLinea, descripción, cantidad, P.UNIT, BONIF. | null, IMP INT, PRECIO]
const renglonOcr = ([numeroLinea, descripcion, cantidad, unitario, bonificacion, interno, precio]) => ({
  numeroLinea,
  descripcionImpresa: descripcion,
  unidadImpresa: null,
  cantidadImpresa: cantidad,
  celdas: [[`80${numeroLinea}`, null], [cantidad, cantidad], [descripcion, null], [unitario, unitario], [bonificacion ?? '', bonificacion], [interno, interno], [precio, precio]]
    .map(([valorImpreso, valorNumerico], indice) => ({ ordenColumna: indice + 1, valorImpreso, valorNumerico })),
  codigoImpreso: `80${numeroLinea}`,
})
const pieOcr = (importes) => ({
  totales: { netoGravado: importes[0], netoNoGravado: null, exento: null, iva: importes[2], total: importes[5] },
  iva: [{ alicuota: null, baseImponible: importes[0], importe: importes[2] }],
  conceptos: [
    { claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: null, descripcionImpresa: 'IMP INTERNOS', importe: importes[1] },
    { claveConcepto: 'tributosGlobalesExtraidos:1', codigoImpreso: null, descripcionImpresa: 'PER.ING.BRU.BSAS', importe: importes[3] },
    { claveConcepto: 'tributosGlobalesExtraidos:2', codigoImpreso: 'PER. 5329', descripcionImpresa: null, importe: importes[4] },
  ],
  apariciones: ETIQUETAS_PIE.map((etiquetaImpresa, indice) => ({ orden: indice + 1, etiquetaImpresa, valorImpreso: importes[indice], valorNumerico: importes[indice] })),
})

// ── Origen ──
const ORIGEN = [
  // renglón OCR, presentación (texto, números), declarados: cantidad documental, uxb, cantidad física, costo, neto, IVA
  { ocr: [1, 'GASEOSA A PET X6 1500CC', '1.000', '14801.17', '2812.22', '1072.69', '15938.99'], token: 'X6', numeros: ['6'], d: ['1', '6', '6', '1998.158333', '11988.95', '2517.68'], costo: 'redondear(p / u - d / q, dec)', redondeo: true },
  { ocr: [2, 'AGUA B X6 PET1500#', '1.000', '12201.96', null, '0.00', '15130.43'], token: 'X6', numeros: ['6'], d: ['1', '6', '6', '2033.66', '12201.96', '2562.41'], costo: 'p / u', redondeo: false },
  { ocr: [3, 'GASEOSA C PET X12 500CC', '1.000', '12577.74', '1760.88', '915.68', '14328.58'], token: 'X12', numeros: ['12'], d: ['1', '12', '12', '901.405', '10816.86', '2271.54'], costo: 'p / u - d / q', redondeo: false },
  { ocr: [4, 'CERVEZA D - 4X6 LAT 473', '1.000', '32609.82', null, '4294.52', '44730.70'], token: '4X6', numeros: ['4', '6'], d: ['1', '24', '24', '1358.7425', '32609.82', '6848.06'], costo: 'p / u', redondeo: false },
  { ocr: [5, 'GASEOSA E 4X6 354CC', '0.018', '21554.59', '2263.23', '1183.78', '18423.14'], token: '4X6', numeros: ['4', '6'], d: ['18', '24', '18', '772.372917', '13902.71', '2919.57'], costo: 'redondear(p / u - d / q, dec)', redondeo: true, suelta: true },
]
const PIE_ORIGEN = ['81520.30', '7466.67', '17119.26', '0.00', '2445.61', '108551.84']

const columna = (identificador, numeroLinea, ordenColumna, magnitud, valor) => operando(identificador, 'COLUMNA_DOCUMENTAL', { numeroLinea, ordenColumna, textoImpreso: valor }, magnitud, valor)
const derivado = (identificador, numeroLinea, componente, magnitud, valor, ordenDescuento = null) => operando(identificador, 'VALOR_DERIVADO', { numeroLinea, componente, ordenDescuento }, magnitud, valor)
const constante = (identificador, valor) => operando(identificador, 'CONSTANTE', {}, 'FACTOR', valor)
const directo = (componente, identificador, numeroLinea, ordenColumna, magnitud, valor, ordenDescuento = null) => derivacionRenglon(componente, {
  tipo: 'VALOR_DOCUMENTAL', formula: identificador, operandos: [columna(identificador, numeroLinea, ordenColumna, magnitud, valor)],
  condiciones: [condicion('ESTRUCTURAL', `columna ${ordenColumna}`)],
}, ordenDescuento)

const derivacionesOrigen = ({ ocr: [n, , cantidad, unitario, bonificacion, interno], token, numeros, d: [cd, uxb, cs, costo, neto], costo: formulaCosto, redondeo, suelta }) => [
  suelta
    ? derivacionRenglon('cantidadDocumental', {
      formula: 'q * escala', operandos: [columna('q', n, 2, 'CANTIDAD_DOCUMENTAL', cantidad), constante('escala', '1000')],
      condiciones: [condicion('SUPUESTO', 'la parte decimal codifica unidades sueltas')], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL',
    })
    : directo('cantidadDocumental', 'q', n, 2, 'CANTIDAD_DOCUMENTAL', cd),
  derivacionRenglon('unidadesPorBulto', numeros.length === 1
    ? { tipo: 'VALOR_DOCUMENTAL', formula: 'u', operandos: [operando('u', 'DESCRIPCION_DOCUMENTAL', { numeroLinea: n, ordenColumna: 3, textoImpreso: token }, 'UNIDADES_POR_BULTO', numeros[0])], condiciones: [condicion('SEMANTICA', `${token} identifica envases individuales`)], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }
    : { formula: 'a * b', operandos: ['a', 'b'].map((id, indice) => operando(id, 'DESCRIPCION_DOCUMENTAL', { numeroLinea: n, ordenColumna: 3, textoImpreso: token }, 'FACTOR', numeros[indice])), condiciones: [condicion('SEMANTICA', `${token} son packs de latas`)], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }),
  suelta
    ? derivacionRenglon('cantidadSes', { formula: 'q', operandos: [derivado('q', n, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cd)] })
    : derivacionRenglon('cantidadSes', { formula: 'b * u', operandos: [derivado('b', n, 'cantidadDocumental', 'CANTIDAD_DOCUMENTAL', cd), derivado('u', n, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb)] }),
  directo('precioDocumental', 'p', n, 4, 'POR_BULTO', unitario),
  ...(bonificacion == null ? [] : [directo('descuento', 'd', n, 5, 'TOTAL_LINEA', bonificacion, 1)]),
  derivacionRenglon('precioCostoUnitarioSes', {
    formula: formulaCosto,
    operandos: [
      derivado('p', n, 'precioDocumental', 'POR_BULTO', unitario),
      derivado('u', n, 'unidadesPorBulto', 'UNIDADES_POR_BULTO', uxb),
      ...(bonificacion == null ? [] : [derivado('d', n, 'descuento', 'TOTAL_LINEA', bonificacion, 1), derivado('q', n, 'cantidadSes', 'CANTIDAD_SES', cs)]),
      ...(formulaCosto.startsWith('redondear') ? [constante('dec', '6')] : []),
    ],
  }),
  derivacionRenglon('netoLinea', {
    formula: redondeo ? 'redondear(q * c, dec)' : 'q * c',
    operandos: [derivado('q', n, 'cantidadSes', 'CANTIDAD_SES', cs), derivado('c', n, 'precioCostoUnitarioSes', 'UNITARIO_SES', costo), ...(redondeo ? [constante('dec', '2')] : [])],
  }),
  derivacionRenglon('ivaAlicuota', { formula: 't', operandos: [operando('t', 'DATO_MAESTRO_SES', { numeroLinea: n, campoMaestro: 'alicuotaIva' }, 'PORCENTAJE', '21')], reutilizacion: 'SOLO_DOCUMENTO_ACTUAL' }),
  derivacionRenglon('ivaImporte', {
    formula: 'redondear(n * t / cien, dec)',
    operandos: [derivado('n', n, 'netoLinea', 'TOTAL_LINEA', neto), derivado('t', n, 'ivaAlicuota', 'PORCENTAJE', '21'), constante('cien', '100'), constante('dec', '2')],
  }),
  directo('impuestoInterno', 'i', n, 6, 'TOTAL_LINEA', interno),
]
const det = (valor) => ({ estado: 'DETERMINADO', valor })

export const respuestaOrigenLincoln = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_3',
  estado: 'INTERPRETADA',
  renglones: ORIGEN.map((renglon) => {
    const [n, , , unitario, bonificacion, interno] = renglon.ocr
    const [cd, uxb, cs, costo, neto, iva] = renglon.d
    return {
      numeroLinea: n,
      cantidadDocumental: det(cd), unidadesPorBulto: det(uxb), cantidadSes: det(cs), precioDocumental: det(unitario),
      descuentos: bonificacion == null ? [] : [{ tipo: 'IMPORTE', valor: bonificacion }],
      precioCostoUnitarioSes: det(costo), netoLinea: det(neto), ivaAlicuota: det('21'), ivaImporte: det(iva), impuestoInterno: det(interno),
      derivaciones: derivacionesOrigen(renglon),
    }
  }),
  pie: {
    conceptos: [
      { claveConcepto: 'tributosGlobalesExtraidos:0', etiquetaImpresa: 'IMP INTERNOS', importe: PIE_ORIGEN[1], clasificacion: 'IMPUESTO_INTERNO', tratamiento: 'DISTRIBUIDO_EN_RENGLONES' },
      { claveConcepto: 'tributosGlobalesExtraidos:1', etiquetaImpresa: 'PER.ING.BRU.BSAS', importe: PIE_ORIGEN[3], clasificacion: 'PERCEPCION', tratamiento: 'CARGO_INDEPENDIENTE' },
      { claveConcepto: 'tributosGlobalesExtraidos:2', etiquetaImpresa: 'PER. 5329', importe: PIE_ORIGEN[4], clasificacion: 'PERCEPCION', tratamiento: 'CARGO_INDEPENDIENTE' },
    ],
    derivaciones: [[0, 2], [1, 4], [2, 5]].map(([concepto, aparicion]) => derivacionPie(`tributosGlobalesExtraidos:${concepto}`, {
      tipo: 'VALOR_DOCUMENTAL', formula: 'i',
      operandos: [operando('i', 'APARICION_PIE', { claveConcepto: `tributosGlobalesExtraidos:${concepto}`, ordenAparicion: aparicion }, 'IMPORTE_PIE', PIE_ORIGEN[aparicion - 1])],
    })),
  },
})
export const entradaOrigenLincoln = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: { comprobante: comprobante(100), columnas: columnas(), renglones: ORIGEN.map(({ ocr }) => renglonOcr(ocr)), pie: pieOcr(PIE_ORIGEN) },
  conocidoPorSes: {
    articulosPorRenglon: ORIGEN.map(({ ocr: [numeroLinea] }) => ({
      numeroLinea, articuloSesId: 9300 + numeroLinea, origenAsociacion: 'DOCUMENTO', maestro: { procedencia: 'MAESTRO_SES', disponible: true, alicuotaIva: '21', unidadesPorPackVenta: null, unidadesPorPackCompra: null },
    })),
  },
})

// ── Destino ──
export const RENGLONES_DESTINO_LINCOLN = [
  [1, 'GASEOSA A PET X6 1500CC TITAN', '1.000', '15545.01', '2642.65', '1137.82', '17136.74'],
  [2, 'POMELO B PETX6 1.5L', '1.000', '15545.01', '2642.65', '1137.82', '17136.74'],
  [3, 'AGUA C PETX6 1500', '1.000', '12081.14', null, '0.00', '14980.61'],
  [4, 'NARANJA D PET X12 500CC', '2.000', '13164.91', '6845.75', '1935.80', '26096.04'],
  [5, 'ISOTONICA E PETX6 500', '1.000', '10570.99', '2748.46', '0.00', '9699.94'],
  [6, 'ISOTONICA F PETX6 500', '2.000', '10570.99', '5496.91', '0.00', '19399.88'],
  [7, 'ISOTONICA G PET6 500', '2.000', '10570.99', '5496.91', '0.00', '19399.88'],
  [8, 'ISOTONICA H UVA X6 500', '1.000', '10570.99', '2748.46', '0.00', '9699.94'],
]
export const PIE_DESTINO_LINCOLN = ['104305.12', '4211.44', '21904.08', '0.00', '3129.15', '133549.79']

export const entradaDestinoLincoln = () => ({
  version: 'LABORATORIO_IA_ENTRADA_1',
  observadoEnDocumento: { comprobante: comprobante(200), columnas: columnas(), renglones: RENGLONES_DESTINO_LINCOLN.map(renglonOcr), pie: pieOcr(PIE_DESTINO_LINCOLN) },
  conocidoPorSes: { articulosPorRenglon: RENGLONES_DESTINO_LINCOLN.map(([numeroLinea]) => ({ numeroLinea, articuloSesId: null, origenAsociacion: null, maestro: null })) },
})

const COLUMNAS_ECONOMICAS = [
  ['P.UNIT', 'PRECIO_UNITARIO_LISTA'], ['BONIF.', 'DESCUENTO_IMPORTE'], ['IMP INT', 'TRIBUTO_LINEA'], ['PRECIO', 'IMPORTE_TOTAL_LINEA'],
].map(([encabezadoObservado, semantica], indice) => ({
  ordenColumna: indice + 4, encabezadoGrupoObservado: null, encabezadoObservado, semantica, clasificacionSemantica: 'DIRECTA', fundamento: null,
}))

// Documento compras_documento_v2 del destino tal como lo deja el OCR: sin proveedor, artículos ni Review.
export const datosDestinoLincolnV2 = async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  const [subtotal, internos, iva, iibb, percepcion, total] = PIE_DESTINO_LINCOLN
  datos.proveedorExtraido = { cuit: CUIT.replace(/\D/g, ''), razonSocial: RAZON_SOCIAL, cuitObservado: CUIT }
  datos.encabezado = { ...datos.encabezado, puntoVenta: 4, numero: 200, fechaEmision: '2026-10-15', fechaVencimiento: null, periodoFiscal: null, moneda: null }
  datos.estructuraColumnasEconomicas = structuredClone(COLUMNAS_ECONOMICAS)
  datos.estructuraColumnasDetalle = COLUMNAS_LINCOLN.map((encabezadoObservado, indice) => ({
    ordenColumna: indice + 1, encabezadoObservado, semantica: ['CODIGO', 'CANTIDAD', 'DESCRIPCION', ...COLUMNAS_ECONOMICAS.map(({ semantica }) => semantica)][indice],
  }))
  const plantilla = datos.lineas[0]
  datos.lineas = RENGLONES_DESTINO_LINCOLN.map(([numeroLinea, descripcion, cantidad, unitario, bonificacion, interno, precio]) => {
    const linea = structuredClone(plantilla)
    linea.numeroLinea = numeroLinea
    linea.extraido = {
      ...linea.extraido,
      codigoProveedor: `80${numeroLinea}`, descripcion, unidad: null, cantidad,
      precioUnitarioLista: unitario, descuentoPorcentaje: null, descuentoImporte: bonificacion, precioUnitarioFinal: null, netoLinea: null,
      ivaAlicuota: null, ivaImporte: null, importeTotalLinea: precio,
      tributosExtraidos: [{ codigoObservado: 'IMP INT', descripcionObservada: null, baseImponible: null, alicuota: null, importe: interno }],
      valoresEconomicosObservados: [[4, unitario], [5, bonificacion], [6, interno], [7, precio]]
        .map(([ordenColumna, valor]) => ({ ordenColumna, valorObservado: valor, valorDecimal: valor })),
    }
    return linea
  })
  const tributos = [[null, 'IMP INTERNOS', internos], [null, 'PER.ING.BRU.BSAS', iibb], ['PER. 5329', null, percepcion]]
  datos.ivaExtraido = [{ alicuota: null, baseImponible: subtotal, importe: iva }]
  datos.tributosGlobalesExtraidos = tributos.map(([codigoObservado, descripcionObservada, importe]) => ({ codigoObservado, descripcionObservada, baseImponible: null, alicuota: null, importe }))
  datos.totalesExtraidos = {
    netoGravado: subtotal, netoNoGravado: null, exento: null, iva, total,
    tributosTotalesExtraidos: tributos.map(([codigoObservado, descripcionObservada, importe]) => ({ codigoObservado, descripcionObservada, importe })),
  }
  return datos
}
