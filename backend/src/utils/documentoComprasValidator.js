import {
  COMPRAS_DOCUMENTO_SCHEMA_VERSION,
} from '../schemas/comprasDocumentoV1.schema.js'
import {
  COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
} from '../schemas/comprasDocumentoV2.schema.js'
import { validarComprasDocumentoV1 } from './comprasDocumentoV1Validator.js'
import { validarComprasDocumentoV2 } from './comprasDocumentoV2Validator.js'

const VALIDADORES = new Map([
  [COMPRAS_DOCUMENTO_SCHEMA_VERSION, validarComprasDocumentoV1],
  [COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION, validarComprasDocumentoV2],
])

export class DocumentoComprasValidationError extends Error {
  constructor() {
    super('La versión del contrato documental no está soportada')
    this.name = 'DocumentoComprasValidationError'
    this.code = 'INVALID_STRUCTURED_OUTPUT'
    this.status = 502
  }
}

export const esVersionDocumentoComprasSoportada = (jsonSchemaVersion) =>
  VALIDADORES.has(jsonSchemaVersion)

export const validarDocumentoCompras = ({ datos, jsonSchemaVersion }) => {
  const validar = VALIDADORES.get(jsonSchemaVersion)
  if (!validar) throw new DocumentoComprasValidationError()
  return validar(datos)
}
