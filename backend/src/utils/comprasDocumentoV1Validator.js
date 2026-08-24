import Ajv2020 from 'ajv/dist/2020.js'

import { comprasDocumentoV1Schema } from '../schemas/comprasDocumentoV1.schema.js'

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validarSchema = ajv.compile(comprasDocumentoV1Schema)

export class ComprasDocumentoV1ValidationError extends Error {
  constructor() {
    super('La extracción no cumple el contrato compras_documento_v1')
    this.name = 'ComprasDocumentoV1ValidationError'
    this.code = 'INVALID_STRUCTURED_OUTPUT'
    this.status = 502
  }
}

export const validarComprasDocumentoV1 = (datos) => {
  if (!validarSchema(datos)) throw new ComprasDocumentoV1ValidationError()
  return datos
}

const resolucionArticuloInicialValida = (linea) => {
  const resolucion = linea.resolucionArticulo
  const estadoEsperado = linea.tipoLinea === 'CONCEPTO' ? 'NO_APLICA' : 'PENDIENTE'
  return resolucion.estado === estadoEsperado
    && resolucion.articuloId === null
    && resolucion.codigoSes === null
    && resolucion.descripcionSes === null
    && resolucion.esCombustible === null
    && resolucion.origenMatch === null
}

export const validarComprasDocumentoOcrInicial = (datos) => {
  validarComprasDocumentoV1(datos)
  const resolucionesInicialesValidas =
    datos.tipoDocumento.codigoSesResuelto === null
    && datos.tipoDocumento.estadoResolucion === 'PENDIENTE'
    && datos.proveedorResuelto.estado === 'PENDIENTE'
    && datos.proveedorResuelto.proveedorId === null
    && datos.lineas.every(resolucionArticuloInicialValida)

  if (!resolucionesInicialesValidas) throw new ComprasDocumentoV1ValidationError()
  return datos
}
