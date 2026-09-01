import {
  COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
  comprasDocumentoV1Schema,
} from './comprasDocumentoV1.schema.js'

export const COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION = 'compras_documento_v2'

export const COMPRAS_DOCUMENTO_V2_ENUMS = Object.freeze({
  semanticasEconomicas: [
    'PRECIO_UNITARIO_LISTA',
    'DESCUENTO_PORCENTAJE',
    'DESCUENTO_IMPORTE',
    'PRECIO_UNITARIO_FINAL',
    'NETO_LINEA',
    'IMPORTE_TOTAL_LINEA',
    'IVA_ALICUOTA',
    'IVA_IMPORTE',
    'TRIBUTO_LINEA',
  ],
  clasificacionesSemanticas: ['DIRECTA', 'INFERIDA_DOCUMENTO', 'AMBIGUA'],
})

const nullableString = { type: ['string', 'null'] }
const nullableDecimal = {
  type: ['string', 'null'],
  pattern: COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
}

export const comprasDocumentoV2Schema = structuredClone(comprasDocumentoV1Schema)

comprasDocumentoV2Schema.required.splice(
  comprasDocumentoV2Schema.required.indexOf('lineas'),
  0,
  'estructuraColumnasEconomicas',
)
comprasDocumentoV2Schema.properties.schemaVersion = {
  type: 'string',
  enum: [COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION],
}
comprasDocumentoV2Schema.properties.estructuraColumnasEconomicas = {
  type: 'array',
  items: { $ref: '#/$defs/columnaEconomica' },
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

comprasDocumentoV2Schema.$defs.lineaExtraida.required.splice(
  comprasDocumentoV2Schema.$defs.lineaExtraida.required.indexOf('ivaAlicuota'),
  0,
  'importeTotalLinea',
)
comprasDocumentoV2Schema.$defs.lineaExtraida.required.push('valoresEconomicosObservados')
comprasDocumentoV2Schema.$defs.lineaExtraida.properties.importeTotalLinea = nullableDecimal
comprasDocumentoV2Schema.$defs.lineaExtraida.properties.valoresEconomicosObservados = {
  type: 'array',
  items: { $ref: '#/$defs/valorEconomicoObservado' },
}

comprasDocumentoV2Schema.$defs.advertencia.properties.codigo.enum.push(
  'SEMANTICA_ECONOMICA_AMBIGUA',
)

export default comprasDocumentoV2Schema
