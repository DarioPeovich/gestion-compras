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

const CLAVES_PRECIO_COSTO = [
  'estado',
  'motivo',
  'origen',
  'valorUnitarioDocumental',
  'valorUnitarioSesConfirmado',
  'valorUnitarioSesPropuesto',
]
const CLAVES_TRIBUTO = [
  'estado',
  'magnitudDocumental',
  'motivo',
  'origen',
  'valorDocumental',
  'valorUnitarioSesConfirmado',
  'valorUnitarioSesPropuesto',
]
const CLAVES_AJUSTE_PRECISION_NETO = [
  'estado',
  'motivo',
  'netoDocumental',
  'origen',
  'valorConfirmado',
  'valorPropuesto',
]
const CLAVES_ECONOMIA_NO_COMBUSTIBLE = ['ajustePrecisionNeto', 'impInterno', 'precioCosto']
const CLAVES_ECONOMIA_COMBUSTIBLE = ['ajustePrecisionNeto', 'icl', 'idc', 'precioCosto']
const DECIMAL_CANONICO_NO_NEGATIVO = /^(?:0|[1-9]\d{0,7})\.\d{6}$/
const DECIMAL_CANONICO_CON_SIGNO = /^-?(?:0|[1-9]\d{0,7})\.\d{6}$/

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')
const decimalCanonicoNoNegativo = (valor) => typeof valor === 'string'
  && DECIMAL_CANONICO_NO_NEGATIVO.test(valor)
const decimalCanonicoConSigno = (valor) => typeof valor === 'string'
  && DECIMAL_CANONICO_CON_SIGNO.test(valor)

const validarPrecioCosto = (resolucion) => {
  if (
    !clavesExactas(resolucion, CLAVES_PRECIO_COSTO)
    || resolucion.estado !== 'CONFIRMADA'
    || resolucion.motivo !== null
    || !['REGLA_PROVEEDOR', 'OPERADOR'].includes(resolucion.origen)
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioDocumental)
    || (resolucion.valorUnitarioSesPropuesto !== null
      && !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesPropuesto))
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesConfirmado)
    || (resolucion.origen === 'REGLA_PROVEEDOR'
      && (resolucion.valorUnitarioSesPropuesto === null
        || resolucion.valorUnitarioSesPropuesto !== resolucion.valorUnitarioSesConfirmado))
  ) throw new DocumentoComprasValidationError()
}

const validarTributoEconomico = (resolucion) => {
  if (
    !clavesExactas(resolucion, CLAVES_TRIBUTO)
    || resolucion.estado !== 'CONFIRMADA'
    || resolucion.motivo !== null
    || !['REGLA_PROVEEDOR', 'MAESTRO_SES', 'OPERADOR'].includes(resolucion.origen)
    || (resolucion.valorDocumental !== null
      && !decimalCanonicoNoNegativo(resolucion.valorDocumental))
    || ![null, 'UNITARIO', 'TOTAL_LINEA'].includes(resolucion.magnitudDocumental)
    || (resolucion.valorDocumental === null) !== (resolucion.magnitudDocumental === null)
    || (resolucion.valorUnitarioSesPropuesto !== null
      && !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesPropuesto))
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesConfirmado)
  ) throw new DocumentoComprasValidationError()

  const propuestaAutomaticaValida = resolucion.valorUnitarioSesPropuesto !== null
    && resolucion.valorUnitarioSesPropuesto === resolucion.valorUnitarioSesConfirmado
  if (resolucion.origen === 'MAESTRO_SES' && (
    resolucion.valorDocumental !== null
    || resolucion.magnitudDocumental !== null
    || !propuestaAutomaticaValida
  )) throw new DocumentoComprasValidationError()
  if (resolucion.origen === 'REGLA_PROVEEDOR' && (
    resolucion.valorDocumental === null
    || resolucion.magnitudDocumental === null
    || !propuestaAutomaticaValida
  )) throw new DocumentoComprasValidationError()
}

const validarAjustePrecisionNeto = (resolucion) => {
  if (
    !clavesExactas(resolucion, CLAVES_AJUSTE_PRECISION_NETO)
    || resolucion.estado !== 'CONFIRMADA'
    || resolucion.motivo !== null
    || !['EVALUADOR', 'OPERADOR'].includes(resolucion.origen)
    || (resolucion.netoDocumental !== null
      && !decimalCanonicoNoNegativo(resolucion.netoDocumental))
    || !decimalCanonicoConSigno(resolucion.valorPropuesto)
    || !decimalCanonicoConSigno(resolucion.valorConfirmado)
    || (resolucion.origen === 'EVALUADOR'
      && resolucion.valorPropuesto !== resolucion.valorConfirmado)
  ) throw new DocumentoComprasValidationError()
}

const validarResolucionEconomicaLinea = (linea) => {
  const resolucion = linea.resolucionEconomica
  const esNoCombustible = clavesExactas(resolucion, CLAVES_ECONOMIA_NO_COMBUSTIBLE)
  const esCombustible = clavesExactas(resolucion, CLAVES_ECONOMIA_COMBUSTIBLE)
  if (!esNoCombustible && !esCombustible) throw new DocumentoComprasValidationError()

  // El contrato actual admite esCombustible=null. Cuando existe el booleano,
  // se puede exigir el shape correspondiente sin consultar fuentes externas.
  const combustiblePersistido = linea.resolucionArticulo?.esCombustible
  if ((combustiblePersistido === true && !esCombustible)
    || (combustiblePersistido === false && !esNoCombustible)) {
    throw new DocumentoComprasValidationError()
  }

  validarPrecioCosto(resolucion.precioCosto)
  validarAjustePrecisionNeto(resolucion.ajustePrecisionNeto)
  if (esNoCombustible) validarTributoEconomico(resolucion.impInterno)
  else {
    validarTributoEconomico(resolucion.icl)
    validarTributoEconomico(resolucion.idc)
  }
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

const separarExtensionesOperacionales = (datos, jsonSchemaVersion) => {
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
    const tieneResolucionEconomica = Object.hasOwn(linea, 'resolucionEconomica')
    if (!tieneActualizacion && !tieneResolucionCantidad && !tieneResolucionEconomica) return linea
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
    if (tieneResolucionEconomica) {
      if (
        jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
        || linea.tipoLinea !== 'ARTICULO'
      ) throw new DocumentoComprasValidationError()
      validarResolucionEconomicaLinea(linea)
      delete copia.resolucionEconomica
    }
    return copia
  })
  return copiaDatos
}

export const validarDocumentoCompras = ({ datos, jsonSchemaVersion }) => {
  const validar = VALIDADORES.get(jsonSchemaVersion)
  if (!validar) throw new DocumentoComprasValidationError()
  validar(separarExtensionesOperacionales(datos, jsonSchemaVersion))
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
