export const COMPRAS_DOCUMENTO_SCHEMA_VERSION = 'compras_documento_v1'

export const COMPRAS_DOCUMENTO_ENUMS = Object.freeze({
  categoriasDocumento: [
    'FACTURA',
    'NOTA_CREDITO',
    'NOTA_DEBITO',
    'REMITO',
    'OTRO',
    'NO_IDENTIFICADO',
  ],
  estadosResolucion: ['PENDIENTE', 'RESUELTO', 'REQUIERE_REVISION'],
  estadosProveedor: ['PENDIENTE', 'RESUELTO', 'SIN_COINCIDENCIA', 'REQUIERE_REVISION'],
  tiposLinea: ['ARTICULO', 'CONCEPTO'],
  estadosArticulo: [
    'PENDIENTE',
    'RESUELTO',
    'SIN_COINCIDENCIA',
    'REQUIERE_REVISION',
    'NO_APLICA',
  ],
  origenesMatch: [
    'CODIGO_PROVEEDOR',
    'DESCRIPCION_APRENDIDA',
    'BUSQUEDA_APROXIMADA',
    'SELECCION_OPERADOR',
  ],
  codigosAdvertencia: [
    'CAMPO_ILEGIBLE',
    'VALOR_INCOMPLETO',
    'TOTAL_INCONSISTENTE',
    'IMPUESTO_NO_IDENTIFICADO',
    'LINEA_PARCIAL',
    'TIPO_AMBIGUO',
    'OTRO',
  ],
})

export const COMPRAS_DOCUMENTO_DECIMAL_PATTERN = '^-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?$'
export const COMPRAS_DOCUMENTO_FECHA_PATTERN =
  '^[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$'

const nullableString = { type: ['string', 'null'] }
const nullableInteger = { type: ['integer', 'null'] }
const nullableBoolean = { type: ['boolean', 'null'] }
const nullableDecimal = {
  type: ['string', 'null'],
  pattern: COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
}

export const comprasDocumentoV1Schema = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schemaVersion',
    'tipoDocumento',
    'proveedorExtraido',
    'proveedorResuelto',
    'encabezado',
    'lineas',
    'ivaExtraido',
    'tributosGlobalesExtraidos',
    'totalesExtraidos',
    'advertencias',
  ],
  properties: {
    schemaVersion: { type: 'string', enum: [COMPRAS_DOCUMENTO_SCHEMA_VERSION] },
    tipoDocumento: { $ref: '#/$defs/tipoDocumento' },
    proveedorExtraido: { $ref: '#/$defs/proveedorExtraido' },
    proveedorResuelto: { $ref: '#/$defs/proveedorResuelto' },
    encabezado: { $ref: '#/$defs/encabezado' },
    lineas: {
      type: 'array',
      items: { $ref: '#/$defs/linea' },
    },
    ivaExtraido: {
      type: 'array',
      items: { $ref: '#/$defs/ivaExtraido' },
    },
    tributosGlobalesExtraidos: {
      type: 'array',
      items: { $ref: '#/$defs/tributoObservado' },
    },
    totalesExtraidos: { $ref: '#/$defs/totalesExtraidos' },
    advertencias: {
      type: 'array',
      items: { $ref: '#/$defs/advertencia' },
    },
  },
  $defs: {
    tipoDocumento: {
      type: 'object',
      additionalProperties: false,
      required: ['categoriaExtraida', 'letraExtraida', 'codigoSesResuelto', 'estadoResolucion'],
      properties: {
        categoriaExtraida: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.categoriasDocumento },
        letraExtraida: { type: ['string', 'null'], enum: ['A', 'B', 'C', null] },
        codigoSesResuelto: nullableString,
        estadoResolucion: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.estadosResolucion },
      },
    },
    proveedorExtraido: {
      type: 'object',
      additionalProperties: false,
      required: ['cuit', 'razonSocial'],
      properties: {
        cuit: { type: ['string', 'null'], pattern: '^[0-9]{11}$' },
        razonSocial: nullableString,
      },
    },
    proveedorResuelto: {
      type: 'object',
      additionalProperties: false,
      required: ['estado', 'proveedorId'],
      properties: {
        estado: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.estadosProveedor },
        proveedorId: nullableInteger,
      },
    },
    encabezado: {
      type: 'object',
      additionalProperties: false,
      required: [
        'fechaEmision',
        'fechaVencimiento',
        'puntoVenta',
        'numero',
        'periodoFiscal',
        'motivo',
        'moneda',
      ],
      properties: {
        fechaEmision: { type: ['string', 'null'], pattern: COMPRAS_DOCUMENTO_FECHA_PATTERN },
        fechaVencimiento: { type: ['string', 'null'], pattern: COMPRAS_DOCUMENTO_FECHA_PATTERN },
        puntoVenta: nullableInteger,
        numero: nullableInteger,
        periodoFiscal: {
          type: ['string', 'null'],
          pattern: '^(?:0[1-9]|1[0-2])/[0-9]{4}$',
        },
        motivo: nullableString,
        moneda: { type: ['string', 'null'], pattern: '^[A-Z]{3}$' },
      },
    },
    linea: {
      type: 'object',
      additionalProperties: false,
      required: ['numeroLinea', 'tipoLinea', 'extraido', 'resolucionArticulo'],
      properties: {
        numeroLinea: { type: 'integer', minimum: 1 },
        tipoLinea: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.tiposLinea },
        extraido: { $ref: '#/$defs/lineaExtraida' },
        resolucionArticulo: { $ref: '#/$defs/resolucionArticulo' },
      },
    },
    lineaExtraida: {
      type: 'object',
      additionalProperties: false,
      required: [
        'codigoProveedor',
        'descripcion',
        'unidad',
        'cantidad',
        'precioUnitarioLista',
        'descuentoPorcentaje',
        'descuentoImporte',
        'precioUnitarioFinal',
        'netoLinea',
        'ivaAlicuota',
        'ivaImporte',
        'tributosExtraidos',
      ],
      properties: {
        codigoProveedor: nullableString,
        descripcion: nullableString,
        unidad: nullableString,
        cantidad: nullableDecimal,
        precioUnitarioLista: nullableDecimal,
        descuentoPorcentaje: nullableDecimal,
        descuentoImporte: nullableDecimal,
        precioUnitarioFinal: nullableDecimal,
        netoLinea: nullableDecimal,
        ivaAlicuota: nullableDecimal,
        ivaImporte: nullableDecimal,
        tributosExtraidos: {
          type: 'array',
          items: { $ref: '#/$defs/tributoObservado' },
        },
      },
    },
    resolucionArticulo: {
      type: 'object',
      additionalProperties: false,
      required: [
        'estado',
        'articuloId',
        'codigoSes',
        'descripcionSes',
        'esCombustible',
        'origenMatch',
      ],
      properties: {
        estado: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.estadosArticulo },
        articuloId: nullableInteger,
        codigoSes: nullableString,
        descripcionSes: nullableString,
        esCombustible: nullableBoolean,
        origenMatch: {
          type: ['string', 'null'],
          enum: [...COMPRAS_DOCUMENTO_ENUMS.origenesMatch, null],
        },
      },
    },
    ivaExtraido: {
      type: 'object',
      additionalProperties: false,
      required: ['alicuota', 'baseImponible', 'importe'],
      properties: {
        alicuota: nullableDecimal,
        baseImponible: nullableDecimal,
        importe: nullableDecimal,
      },
    },
    tributoObservado: {
      type: 'object',
      additionalProperties: false,
      required: [
        'codigoObservado',
        'descripcionObservada',
        'baseImponible',
        'alicuota',
        'importe',
      ],
      properties: {
        codigoObservado: nullableString,
        descripcionObservada: nullableString,
        baseImponible: nullableDecimal,
        alicuota: nullableDecimal,
        importe: {
          type: 'string',
          pattern: COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
        },
      },
    },
    tributoTotalObservado: {
      type: 'object',
      additionalProperties: false,
      required: ['codigoObservado', 'descripcionObservada', 'importe'],
      properties: {
        codigoObservado: nullableString,
        descripcionObservada: nullableString,
        importe: {
          type: 'string',
          pattern: COMPRAS_DOCUMENTO_DECIMAL_PATTERN,
        },
      },
    },
    totalesExtraidos: {
      type: 'object',
      additionalProperties: false,
      required: [
        'netoGravado',
        'netoNoGravado',
        'exento',
        'iva',
        'tributosTotalesExtraidos',
        'total',
      ],
      properties: {
        netoGravado: nullableDecimal,
        netoNoGravado: nullableDecimal,
        exento: nullableDecimal,
        iva: nullableDecimal,
        tributosTotalesExtraidos: {
          type: 'array',
          items: { $ref: '#/$defs/tributoTotalObservado' },
        },
        total: nullableDecimal,
      },
    },
    advertencia: {
      type: 'object',
      additionalProperties: false,
      required: ['codigo', 'campo', 'mensaje'],
      properties: {
        codigo: { type: 'string', enum: COMPRAS_DOCUMENTO_ENUMS.codigosAdvertencia },
        campo: nullableString,
        mensaje: { type: 'string', minLength: 1 },
      },
    },
  },
}

export default comprasDocumentoV1Schema
