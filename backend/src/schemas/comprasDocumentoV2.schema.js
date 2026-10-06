import {
  COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
  comprasDocumentoV1Schema,
} from './comprasDocumentoV1.schema.js'

export const COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION = 'compras_documento_v2'

const SEMANTICAS_ECONOMICAS = [
  'PRECIO_UNITARIO_LISTA',
  'DESCUENTO_PORCENTAJE',
  'DESCUENTO_IMPORTE',
  'PRECIO_UNITARIO_FINAL',
  'NETO_LINEA',
  'IMPORTE_TOTAL_LINEA',
  'IVA_ALICUOTA',
  'IVA_IMPORTE',
  'TRIBUTO_LINEA',
]

// Semánticas para conceptos del pie/resumen/totales del documento.
// Reutiliza los mismos identificadores que conceptosPieFactura.js para coherencia semántica.
export const SEMANTICAS_PIE = Object.freeze([
  'NETO_GRAVADO',
  'NETO_NO_GRAVADO',
  'EXENTO',
  'IVA_TOTAL',
  'TOTAL_COMPROBANTE',
])

export const COMPRAS_DOCUMENTO_V2_ENUMS = Object.freeze({
  semanticasEconomicas: SEMANTICAS_ECONOMICAS,
  clasificacionesSemanticas: ['DIRECTA', 'INFERIDA_DOCUMENTO', 'AMBIGUA'],
  // Concepto de columna para estructuraColumnasDetalle (TODAS las columnas del detalle, no sólo
  // las económicas): reutiliza exactamente las semánticas económicas existentes y agrega las
  // no económicas mínimas pedidas. No introduce una taxonomía nueva ni reemplaza la existente.
  semanticasColumnaDetalle: [
    'CODIGO',
    'CANTIDAD',
    'DESCRIPCION',
    'UNIDAD',
    'UNIDADES_POR_PRESENTACION',
    ...SEMANTICAS_ECONOMICAS,
  ],
})

const nullableString = { type: ['string', 'null'] }
const nullableDecimal = {
  type: ['string', 'null'],
  pattern: COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
}

export const comprasDocumentoV2Schema = structuredClone(comprasDocumentoV1Schema)

// Extiende proveedorExtraido en V2 para conservar el CUIT literal del comprobante.
// La segunda lectura fiscal ya lo extrae; este campo lo persiste separado del normalizado.
comprasDocumentoV2Schema.$defs.proveedorExtraido.required.push('cuitObservado')
comprasDocumentoV2Schema.$defs.proveedorExtraido.properties.cuitObservado = nullableString

comprasDocumentoV2Schema.required.splice(
  comprasDocumentoV2Schema.required.indexOf('lineas'),
  0,
  'estructuraColumnasDetalle',
  'estructuraColumnasEconomicas',
  'conceptosPieObservados',
)
comprasDocumentoV2Schema.properties.schemaVersion = {
  type: 'string',
  enum: [COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION],
}
comprasDocumentoV2Schema.properties.estructuraColumnasEconomicas = {
  type: 'array',
  items: { $ref: '#/$defs/columnaEconomica' },
}
comprasDocumentoV2Schema.properties.estructuraColumnasDetalle = {
  type: 'array',
  items: { $ref: '#/$defs/columnaDetalle' },
}

comprasDocumentoV2Schema.$defs.columnaEconomica = {
  type: 'object',
  additionalProperties: false,
  required: [
    'ordenColumna',
    'encabezadoGrupoObservado',
    'encabezadoObservado',
    'semantica',
    'clasificacionSemantica',
    'fundamento',
  ],
  properties: {
    ordenColumna: { type: 'integer', minimum: 1 },
    encabezadoGrupoObservado: nullableString,
    encabezadoObservado: nullableString,
    semantica: {
      type: ['string', 'null'],
      enum: [...COMPRAS_DOCUMENTO_V2_ENUMS.semanticasEconomicas, null],
    },
    clasificacionSemantica: {
      type: 'string',
      enum: COMPRAS_DOCUMENTO_V2_ENUMS.clasificacionesSemanticas,
    },
    fundamento: nullableString,
  },
}

// Representación mínima de TODAS las columnas del detalle (económicas y no económicas), para
// que Paso 2 del Wizard pueda identificar qué es cada columna impresa sin depender todavía de
// clasificacionSemantica/fundamento (esa profundidad sigue siendo exclusiva de columnaEconomica).
comprasDocumentoV2Schema.$defs.columnaDetalle = {
  type: 'object',
  additionalProperties: false,
  required: ['ordenColumna', 'encabezadoObservado', 'semantica'],
  properties: {
    ordenColumna: { type: 'integer', minimum: 1 },
    encabezadoObservado: nullableString,
    semantica: {
      type: ['string', 'null'],
      enum: [...COMPRAS_DOCUMENTO_V2_ENUMS.semanticasColumnaDetalle, null],
    },
  },
}

comprasDocumentoV2Schema.$defs.valorEconomicoObservado = {
  type: 'object',
  additionalProperties: false,
  required: ['ordenColumna', 'valorObservado', 'valorDecimal'],
  properties: {
    ordenColumna: { type: 'integer', minimum: 1 },
    valorObservado: nullableString,
    valorDecimal: nullableDecimal,
  },
}

// Evidencia de todas las celdas del detalle. Se conserva en paralelo a
// valoresEconomicosObservados para no cambiar el contrato de los evaluadores históricos.
comprasDocumentoV2Schema.$defs.valorColumnaDetalleObservado = {
  type: 'object',
  additionalProperties: false,
  required: ['ordenColumna', 'valorObservado', 'valorDecimal'],
  properties: {
    ordenColumna: { type: 'integer', minimum: 1 },
    valorObservado: nullableString,
    valorDecimal: nullableDecimal,
  },
}

comprasDocumentoV2Schema.$defs.lineaExtraida.required.splice(
  comprasDocumentoV2Schema.$defs.lineaExtraida.required.indexOf('ivaAlicuota'),
  0,
  'importeTotalLinea',
)
comprasDocumentoV2Schema.$defs.lineaExtraida.required.push('valoresEconomicosObservados')
comprasDocumentoV2Schema.$defs.lineaExtraida.required.push('valoresColumnasDetalleObservados')
comprasDocumentoV2Schema.$defs.lineaExtraida.properties.importeTotalLinea = nullableDecimal
comprasDocumentoV2Schema.$defs.lineaExtraida.properties.valoresEconomicosObservados = {
  type: 'array',
  items: { $ref: '#/$defs/valorEconomicoObservado' },
}
comprasDocumentoV2Schema.$defs.lineaExtraida.properties.valoresColumnasDetalleObservados = {
  type: 'array',
  items: { $ref: '#/$defs/valorColumnaDetalleObservado' },
}

comprasDocumentoV2Schema.$defs.advertencia.properties.codigo.enum.push(
  'SEMANTICA_ECONOMICA_AMBIGUA',
)

// Evidencia documental del pie/resumen/totales tal como aparece en el documento.
// Separado de totalesExtraidos (interpretación normalizada) para preservar la etiqueta observada.
// El campo es required en el contrato enviado a OpenAI (strict mode no admite opcionales),
// pero null es válido cuando el pie no es identificable. Documentos históricos sin el campo
// se tratan como null en el validador para compatibilidad sin migración.
comprasDocumentoV2Schema.$defs.conceptoPieObservado = {
  type: 'object',
  additionalProperties: false,
  required: ['orden', 'etiquetaObservada', 'valorObservado', 'valorDecimal', 'semantica'],
  properties: {
    orden: { type: 'integer', minimum: 1 },
    etiquetaObservada: nullableString,
    valorObservado: nullableString,
    valorDecimal: nullableDecimal,
    semantica: {
      type: ['string', 'null'],
      enum: [...SEMANTICAS_PIE, null],
    },
  },
}

comprasDocumentoV2Schema.properties.conceptosPieObservados = {
  type: ['array', 'null'],
  items: { $ref: '#/$defs/conceptoPieObservado' },
}

export default comprasDocumentoV2Schema
