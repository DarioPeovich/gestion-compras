import {
  articulo,
  confirmarColumnas,
  confirmarDocumento,
  crearDocumento,
} from './interpretacionFacturaFixtures.mjs'

// Documentos con la estructura de columnas de la factura de combustible del caso real (mismo
// proveedor, mismos encabezados relevantes ITC e IDC). Los importes, cantidades, número de
// comprobante y cantidad de renglones cambian entre facturas; nada de eso debe intervenir en el
// aprendizaje ni en su reutilización.

export const CUIT_COMBUSTIBLE = '30700834979'
export const PROVEEDOR_COMBUSTIBLE = 501
export const ENCABEZADOS_COMBUSTIBLE = ['DESCRIPCIÓN', 'CANT/UNI', 'PRECIO/UNI', 'IMPORTE', '%IVA', 'IVA', 'ITC', 'IDC']
export const SEMANTICAS_COMBUSTIBLE = Object.freeze({
  DESCRIPCIÓN: 'DESCRIPCION',
  'CANT/UNI': 'CANTIDAD',
  'PRECIO/UNI': 'PRECIO_UNITARIO_LISTA',
  IMPORTE: 'NETO_LINEA',
  '%IVA': 'IVA_ALICUOTA',
  IVA: 'IVA_IMPORTE',
  ITC: 'TRIBUTO_LINEA',
  IDC: 'TRIBUTO_LINEA',
})
// Decisiones económicas del operador en la primera factura: ITC → ICL y IDC → IDC, ambos por el
// total de la línea; el precio de costo, por el precio unitario impreso.
export const REGLAS_COMBUSTIBLE = Object.freeze({
  PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO/UNI', magnitudValor: 'UNITARIO_DOCUMENTAL' }] },
  ICL: { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' },
  IDC: { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' },
})

const renglon = ({ litros, unitario, importe, itc, idc }) => articulo(litros, importe, {
  DESCRIPCIÓN: null, 'CANT/UNI': litros, 'PRECIO/UNI': unitario, IMPORTE: importe, '%IVA': '21.00', IVA: null, ITC: itc, IDC: idc,
})

// Primera factura (la confirmada por el operador): dos renglones.
export const primeraFacturaCombustible = ({ encabezados = ENCABEZADOS_COMBUSTIBLE, cuit = CUIT_COMBUSTIBLE } = {}) => crearDocumento({
  cuit,
  encabezados,
  numeroComprobante: 200592,
  renglones: [
    renglon({ litros: '1000', unitario: '900.00', importe: '900000.00', itc: '120000.00', idc: '8000.00' }),
    renglon({ litros: '500', unitario: '1000.00', importe: '500000.00', itc: '70000.00', idc: '4000.00' }),
  ],
})

// Primera factura confirmada por Review: columnas del Paso 2, artículos, cantidades y economía.
export const primeraFacturaConfirmada = (opciones = {}) => confirmarDocumento(
  confirmarColumnas(primeraFacturaCombustible(opciones), SEMANTICAS_COMBUSTIBLE),
)

// Segunda factura del mismo proveedor: otro comprobante, otros importes, tres renglones y otro pie.
export const segundaFacturaCombustible = ({ encabezados = ENCABEZADOS_COMBUSTIBLE, cuit = CUIT_COMBUSTIBLE, celdas = {} } = {}) => crearDocumento({
  cuit,
  encabezados,
  numeroComprobante: 201792,
  renglones: [
    renglon({ litros: '7000', unitario: '780.25', importe: '5461750.00', itc: '5461458.95', idc: '622478.53', ...celdas }),
    renglon({ litros: '5000', unitario: '790.50', importe: '3952500.00', itc: '3952928.26', idc: '242143.07' }),
    renglon({ litros: '2400', unitario: '773.40', importe: '1856160.00', itc: '1856223.65', idc: '211566.06' }),
  ],
  pie: [['Importe total neto gravado', '11270410.00'], ['Importe total de otras percepciones', '12319010.52'], ['Importe total factura', '23589420.52']],
  totales: { netoGravado: '11270410.00', netoNoGravado: null, exento: null, iva: null, total: '23589420.52', tributosTotalesExtraidos: [] },
  tributosGlobales: [{ codigoObservado: null, descripcionObservada: 'Importe total de otras percepciones', importe: '12319010.52' }],
})
