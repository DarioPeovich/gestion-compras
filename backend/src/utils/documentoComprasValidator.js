import {
  COMPRAS_DOCUMENTO_SCHEMA_VERSION,
} from '../schemas/comprasDocumentoV1.schema.js'
import {
  COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
} from '../schemas/comprasDocumentoV2.schema.js'
import {
  validarComprasDocumentoOcrInicial,
  validarComprasDocumentoV1,
} from './comprasDocumentoV1Validator.js'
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

const validarResolucionCantidadDocumento = (resolucion) => {
  if (
    resolucion == null
    || typeof resolucion !== 'object'
    || Array.isArray(resolucion)
    || Object.keys(resolucion).length !== 1
    || !['UNIDADES', 'PACK'].includes(resolucion.semanticaCantidad)
  ) throw new DocumentoComprasValidationError()
}

const validarResolucionCantidadLinea = (resolucion) => {
  const decimalCanonicoPositivo = (valor) => (
    typeof valor === 'string'
    && /^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(valor)
    && /[1-9]/.test(valor)
  )
  if (
    resolucion == null
    || typeof resolucion !== 'object'
    || Array.isArray(resolucion)
    || Object.keys(resolucion).sort().join(',') !== 'cantidadSesConfirmada,cantidadSesPropuesta,estado,motivo,origen'
    || resolucion.estado !== 'CONFIRMADA'
    || !['EVALUADOR', 'OPERADOR'].includes(resolucion.origen)
    || !decimalCanonicoPositivo(resolucion.cantidadSesConfirmada)
    || (resolucion.cantidadSesPropuesta !== null
      && !decimalCanonicoPositivo(resolucion.cantidadSesPropuesta))
    || (resolucion.origen === 'EVALUADOR'
      && resolucion.cantidadSesPropuesta !== resolucion.cantidadSesConfirmada)
    || resolucion.motivo !== null
  ) throw new DocumentoComprasValidationError()
}

export const actualizacionArticuloProveedorValida = (valor) => {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)
    || typeof valor.actualizarCodigoProveedor !== 'boolean') return false
  const claves = Object.keys(valor).sort().join(',')
  if (claves === 'actualizarCodigoProveedor') return true
  return claves === 'actualizarCodigoProveedor,actualizarPackCompra,packCompra,usarPackCompra'
    && valor.usarPackCompra === true
    && typeof valor.actualizarPackCompra === 'boolean'
    && typeof valor.packCompra === 'string'
    && /^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(valor.packCompra)
    && /[1-9]/.test(valor.packCompra)
}

const separarExtensionesOperacionales = (datos) => {
  if (datos == null || typeof datos !== 'object' || Array.isArray(datos)) return datos
  const copiaDatos = { ...datos }
  if (Object.hasOwn(datos, 'resolucionCantidadDocumento')) {
    validarResolucionCantidadDocumento(datos.resolucionCantidadDocumento)
    delete copiaDatos.resolucionCantidadDocumento
  }
  if (!Array.isArray(datos.lineas)) return copiaDatos
  copiaDatos.lineas = datos.lineas.map((linea) => {
    if (linea == null || typeof linea !== 'object' || Array.isArray(linea)) return linea
    const tieneActualizacion = Object.hasOwn(linea, 'actualizacionArticuloProveedor')
    const tieneResolucionCantidad = Object.hasOwn(linea, 'resolucionCantidad')
    if (!tieneActualizacion && !tieneResolucionCantidad) return linea
    const copia = { ...linea }
    if (tieneActualizacion) {
      const actualizacion = linea.actualizacionArticuloProveedor
      if (
        linea.tipoLinea !== 'ARTICULO'
        || !actualizacionArticuloProveedorValida(actualizacion)
      ) throw new DocumentoComprasValidationError()
      delete copia.actualizacionArticuloProveedor
    }
    if (tieneResolucionCantidad) {
      if (linea.tipoLinea !== 'ARTICULO') throw new DocumentoComprasValidationError()
      validarResolucionCantidadLinea(linea.resolucionCantidad)
      delete copia.resolucionCantidad
    }
    return copia
  })
  return copiaDatos
}

export const validarDocumentoCompras = ({ datos, jsonSchemaVersion }) => {
  const validar = VALIDADORES.get(jsonSchemaVersion)
  if (!validar) throw new DocumentoComprasValidationError()
  validar(separarExtensionesOperacionales(datos))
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

export const validarDocumentoComprasOcrInicial = ({ datos, jsonSchemaVersion }) => {
  if (jsonSchemaVersion === COMPRAS_DOCUMENTO_SCHEMA_VERSION) {
    return validarComprasDocumentoOcrInicial(datos)
  }

  validarDocumentoCompras({ datos, jsonSchemaVersion })
  const resolucionesInicialesValidas =
    datos.tipoDocumento.codigoSesResuelto === null
    && datos.tipoDocumento.estadoResolucion === 'PENDIENTE'
    && datos.proveedorResuelto.estado === 'PENDIENTE'
    && datos.proveedorResuelto.proveedorId === null
    && datos.lineas.every(resolucionArticuloInicialValida)

  if (!resolucionesInicialesValidas) throw new DocumentoComprasValidationError()
  return datos
}
