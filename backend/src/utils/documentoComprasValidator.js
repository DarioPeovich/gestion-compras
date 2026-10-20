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
import { clasificacionRenglonesCoherente } from './clasificacionRenglonesConfirmada.js'
import { resultadoRevisionValido } from './resultadoRevision.js'
import { interpretacionDescuentosEstructuraValida } from './descuentosComercialesAbsorbidos.js'
import { validarInterpretacionPieV2Persistida } from '../domain/interpretacionPie/persistenciaPieV2.js'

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
  if (resolucion == null || typeof resolucion !== 'object' || Array.isArray(resolucion)) {
    throw new DocumentoComprasValidationError()
  }
  const claves = Object.keys(resolucion).sort().join(',')
  const legacy = claves === 'semanticaCantidad'
    && ['UNIDADES', 'PACK'].includes(resolucion.semanticaCantidad)
  const version2 = claves === 'ordenColumnaUnidadesPorPresentacion,semanticaCantidad,version'
    && resolucion.version === 2
    && ['UNIDADES', 'PRESENTACION', 'OTRA'].includes(resolucion.semanticaCantidad)
    && (resolucion.ordenColumnaUnidadesPorPresentacion === null
      || (Number.isSafeInteger(resolucion.ordenColumnaUnidadesPorPresentacion)
        && resolucion.ordenColumnaUnidadesPorPresentacion > 0))
    && (resolucion.semanticaCantidad === 'PRESENTACION'
      || resolucion.ordenColumnaUnidadesPorPresentacion === null)
  if (!legacy && !version2) throw new DocumentoComprasValidationError()
}

const SEMANTICAS_COLUMNA_DETALLE_CONFIRMADAS = new Set([
  'CODIGO', 'CANTIDAD', 'DESCRIPCION', 'UNIDAD', 'UNIDADES_POR_PRESENTACION',
  'PRECIO_UNITARIO_LISTA', 'DESCUENTO_PORCENTAJE', 'DESCUENTO_IMPORTE',
  'PRECIO_UNITARIO_FINAL', 'NETO_LINEA', 'IMPORTE_TOTAL_LINEA', 'IVA_ALICUOTA',
  'IVA_IMPORTE', 'TRIBUTO_LINEA',
])

const validarInterpretacionColumnasDetalleConfirmada = (interpretacion) => {
  if (interpretacion == null || typeof interpretacion !== 'object' || Array.isArray(interpretacion)
    || Object.keys(interpretacion).sort().join(',') !== 'columnas,version'
    || interpretacion.version !== 1 || !Array.isArray(interpretacion.columnas)) {
    throw new DocumentoComprasValidationError()
  }
  const ordenes = new Set()
  for (const columna of interpretacion.columnas) {
    if (columna == null || typeof columna !== 'object' || Array.isArray(columna)
      || Object.keys(columna).sort().join(',') !== 'ordenColumna,semantica'
      || !Number.isSafeInteger(columna.ordenColumna) || columna.ordenColumna <= 0
      || ordenes.has(columna.ordenColumna)
      || (columna.semantica !== 'NO_APLICA'
        && !SEMANTICAS_COLUMNA_DETALLE_CONFIRMADAS.has(columna.semantica))) {
      throw new DocumentoComprasValidationError()
    }
    ordenes.add(columna.ordenColumna)
  }
}

const CONCEPTOS_ESTRUCTURALES_PIE = new Set([
  'NETO_GRAVADO',
  'NETO_NO_GRAVADO',
  'EXENTO',
  'IVA_TOTAL',
  'TOTAL_COMPROBANTE',
])
const CLAVE_TOTAL_COMPROBANTE = 'ESTRUCTURAL:TOTAL_COMPROBANTE'

const validarResolucionesPieFactura = (resoluciones) => {
  if (!Array.isArray(resoluciones)) throw new DocumentoComprasValidationError()
  const claves = new Set()
  for (const resolucion of resoluciones) {
    const firmaClaves = Object.keys(resolucion ?? {}).sort().join(',')
    if (
      resolucion == null
      || typeof resolucion !== 'object'
      || Array.isArray(resolucion)
      || ![
        'claveConcepto,conceptoEstructural,tipoResolucion,tributoSesId',
        'claveConcepto,conceptoEstructural,tipoResolucion,tributoSesId,tributosRolesID',
      ].includes(firmaClaves)
      || typeof resolucion.claveConcepto !== 'string'
      || resolucion.claveConcepto.trim() !== resolucion.claveConcepto
      || resolucion.claveConcepto.length < 1
      || resolucion.claveConcepto.length > 200
      || claves.has(resolucion.claveConcepto)
    ) throw new DocumentoComprasValidationError()
    claves.add(resolucion.claveConcepto)

    const estructural = resolucion.tipoResolucion === 'ESTRUCTURAL'
      && CONCEPTOS_ESTRUCTURALES_PIE.has(resolucion.conceptoEstructural)
      && resolucion.tributoSesId === null
      && (!Object.hasOwn(resolucion, 'tributosRolesID') || resolucion.tributosRolesID === null)
    const tributoSes = resolucion.tipoResolucion === 'TRIBUTO_SES'
      && resolucion.conceptoEstructural === null
      && (resolucion.tributoSesId === null
        || (Number.isSafeInteger(resolucion.tributoSesId) && resolucion.tributoSesId > 0))
      && (!Object.hasOwn(resolucion, 'tributosRolesID')
        || resolucion.tributosRolesID === null
        || (Number.isSafeInteger(resolucion.tributosRolesID) && resolucion.tributosRolesID > 0))
    const informacionAdicional = resolucion.tipoResolucion === 'INFORMACION_ADICIONAL'
      && resolucion.conceptoEstructural === null
      && resolucion.tributoSesId === null
      && Object.hasOwn(resolucion, 'tributosRolesID')
      && resolucion.tributosRolesID === null
    const totalEnFilaCanonica = resolucion.conceptoEstructural !== 'TOTAL_COMPROBANTE'
      || resolucion.claveConcepto === CLAVE_TOTAL_COMPROBANTE
    if ((!estructural && !tributoSes && !informacionAdicional) || !totalEnFilaCanonica) {
      throw new DocumentoComprasValidationError()
    }
  }
}

// Forma del contrato: cada aparición material del pie observado (por su orden) con la etiqueta
// vigente al confirmar y la clasificación aceptada. Sin importes ni IDs: los IDs locales siguen en
// resolucionesPieFactura. La coherencia con el documento la verifica la confirmación.
const textoContrato = (valor, maximo) => typeof valor === 'string'
  && valor.length > 0 && valor.length <= maximo && valor.trim() === valor

const validarInterpretacionPieObservadoConfirmada = (interpretacion) => {
  if (!clavesExactas(interpretacion, ['conceptos', 'version'])
    || interpretacion.version !== 1 || !Array.isArray(interpretacion.conceptos)) {
    throw new DocumentoComprasValidationError()
  }
  const ordenes = new Set()
  for (const concepto of interpretacion.conceptos) {
    if (!clavesExactas(concepto, [
      'clasificacion', 'claveConcepto', 'conceptoEstructural', 'etiquetaObservada', 'orden',
    ])
      || !Number.isSafeInteger(concepto.orden) || concepto.orden <= 0
      || ordenes.has(concepto.orden)
      || !textoContrato(concepto.etiquetaObservada, 500)
      || (concepto.claveConcepto !== null && !textoContrato(concepto.claveConcepto, 200))) {
      throw new DocumentoComprasValidationError()
    }
    ordenes.add(concepto.orden)
    const estructural = concepto.clasificacion === 'ESTRUCTURAL'
      && CONCEPTOS_ESTRUCTURALES_PIE.has(concepto.conceptoEstructural)
      && concepto.claveConcepto !== null
    const tributo = concepto.clasificacion === 'TRIBUTO'
      && concepto.conceptoEstructural === null
      && concepto.claveConcepto !== null
    const informacionAdicional = concepto.clasificacion === 'INFORMACION_ADICIONAL'
      && concepto.conceptoEstructural === null
    if (!estructural && !tributo && !informacionAdicional) throw new DocumentoComprasValidationError()
  }
}

const DESTINOS_ECONOMICOS = new Set(['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC'])
const MAGNITUDES_DOCUMENTALES = new Set(['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'])
const MAGNITUDES_PRECIO = new Set([...MAGNITUDES_DOCUMENTALES, 'UNITARIO_PRESENTACION'])
const OPERADORES_ECONOMICOS = new Set(['+', '-', '*', '/'])
const DECIMAL_ECONOMICO = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/

const operandoPrecioValido = (token) => (
  clavesExactas(token, ['encabezado', 'magnitudValor', 'tipo'])
    && token.tipo === 'COLUMNA'
    && typeof token.encabezado === 'string'
    && token.encabezado.trim().length > 0
    && MAGNITUDES_PRECIO.has(token.magnitudValor)
) || (
  clavesExactas(token, ['encabezado', 'tipo'])
    && token.tipo === 'COLUMNA_ESCALAR'
    && typeof token.encabezado === 'string'
    && token.encabezado.trim().length > 0
) || (
  clavesExactas(token, ['tipo', 'valor'])
    && token.tipo === 'CONSTANTE'
    && typeof token.valor === 'string'
    && DECIMAL_ECONOMICO.test(token.valor.trim())
)

const tokensPrecioValidos = (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return false
  let esperaOperando = true
  let profundidad = 0
  for (const token of tokens) {
    const parentesis = clavesExactas(token, ['tipo', 'valor'])
      && token.tipo === 'PARENTESIS'
      && ['(', ')'].includes(token.valor)
    if (esperaOperando) {
      if (operandoPrecioValido(token)) {
        esperaOperando = false
      } else if (parentesis && token.valor === '(') {
        profundidad += 1
      } else {
        return false
      }
    } else if (clavesExactas(token, ['tipo', 'valor'])
      && token.tipo === 'OPERADOR'
      && OPERADORES_ECONOMICOS.has(token.valor)) {
      esperaOperando = true
    } else if (parentesis && token.valor === ')' && profundidad > 0) {
      profundidad -= 1
    } else {
      return false
    }
  }
  return !esperaOperando && profundidad === 0
}

const validarReglasInterpretacionEconomica = (reglas, requierePrecio) => {
  if (!objetoPlano(reglas)
    || (requierePrecio && !Object.hasOwn(reglas, 'PRECIO_COSTO'))
    || Object.keys(reglas).some((destino) => !DESTINOS_ECONOMICOS.has(destino))) {
    throw new DocumentoComprasValidationError()
  }
  for (const [destino, regla] of Object.entries(reglas)) {
    if (destino === 'PRECIO_COSTO') {
      if (!clavesExactas(regla, ['tipo', 'tokens', 'version'])
        || regla.version !== 1 || regla.tipo !== 'EXPRESION'
        || !tokensPrecioValidos(regla.tokens)) {
        throw new DocumentoComprasValidationError()
      }
    } else if (!clavesExactas(regla, ['encabezado', 'magnitud', 'tipo', 'version'])
      || regla.version !== 1 || regla.tipo !== 'COLUMNA'
      || typeof regla.encabezado !== 'string' || regla.encabezado.trim().length === 0
      || !MAGNITUDES_DOCUMENTALES.has(regla.magnitud)) {
      throw new DocumentoComprasValidationError()
    }
  }
}

const validarInterpretacionEconomicaConfirmada = (interpretacion) => {
  if (clavesExactas(interpretacion, ['reglas'])) {
    validarReglasInterpretacionEconomica(interpretacion.reglas, true)
    return
  }
  const tieneSnapshot = objetoPlano(interpretacion)
    && Object.hasOwn(interpretacion, 'snapshotHistorico')
  const claves = tieneSnapshot
    ? ['reglas', 'snapshotHistorico', 'version'] : ['reglas', 'version']
  if (!clavesExactas(interpretacion, claves) || interpretacion.version !== 2) {
    throw new DocumentoComprasValidationError()
  }
  validarReglasInterpretacionEconomica(interpretacion.reglas, false)
  if (tieneSnapshot) {
    const snapshot = interpretacion.snapshotHistorico
    if (!clavesExactas(snapshot, ['proveedorId', 'reglas'])
      || !Number.isSafeInteger(snapshot.proveedorId) || snapshot.proveedorId <= 0) {
      throw new DocumentoComprasValidationError()
    }
    validarReglasInterpretacionEconomica(snapshot.reglas, true)
  }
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
const CLAVES_IVA_CONCEPTO = [
  'alicuotaConfirmada',
  'alicuotaPropuesta',
  'estado',
  'importeDocumental',
  'ivaTipoIdConfirmado',
  'motivo',
  'origen',
]
const CLAVES_ECONOMIA_NO_COMBUSTIBLE = ['ajustePrecisionNeto', 'impInterno', 'precioCosto']
const CLAVES_ECONOMIA_COMBUSTIBLE = ['ajustePrecisionNeto', 'icl', 'idc', 'precioCosto']
const CLAVES_ECONOMIA_CONCEPTO = ['ajustePrecisionNeto', 'iva', 'precioCosto']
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

const validarPrecioCostoConcepto = (resolucion) => {
  if (
    !clavesExactas(resolucion, CLAVES_PRECIO_COSTO)
    || resolucion.estado !== 'CONFIRMADA'
    || resolucion.motivo !== null
    || resolucion.origen !== 'EVIDENCIA_DOCUMENTAL'
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioDocumental)
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesPropuesto)
    || !decimalCanonicoNoNegativo(resolucion.valorUnitarioSesConfirmado)
    || resolucion.valorUnitarioDocumental !== resolucion.valorUnitarioSesPropuesto
    || resolucion.valorUnitarioSesPropuesto !== resolucion.valorUnitarioSesConfirmado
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
    || ![null, 'UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'].includes(resolucion.magnitudDocumental)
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

const validarIvaConcepto = (resolucion) => {
  if (
    !clavesExactas(resolucion, CLAVES_IVA_CONCEPTO)
    || resolucion.estado !== 'CONFIRMADA'
    || resolucion.motivo !== null
    // OPERADOR: alícuota decidida por el operador (por ejemplo, propuesta de IA aplicada) y
    // verificada por SES contra la evidencia del renglón y el catálogo de IVA.
    || !['EVIDENCIA_DOCUMENTAL', 'OPERADOR'].includes(resolucion.origen)
    || !decimalCanonicoNoNegativo(resolucion.importeDocumental)
    || !decimalCanonicoNoNegativo(resolucion.alicuotaPropuesta)
    || resolucion.alicuotaConfirmada !== resolucion.alicuotaPropuesta
    || !Number.isSafeInteger(resolucion.ivaTipoIdConfirmado)
    || resolucion.ivaTipoIdConfirmado <= 0
  ) throw new DocumentoComprasValidationError()
}

// Forma exacta de la naturaleza del neto confirmada (contrato P3A): estado CONFIRMADA, naturaleza
// EXENTO o NETO_NO_GRAVADO, origen OPERADOR y la huella SHA-256 de la evidencia del renglón.
export const resolucionNaturalezaNetoValida = (valor) => valor != null
  && typeof valor === 'object'
  && !Array.isArray(valor)
  && Object.keys(valor).sort().join(',') === 'estado,huellaEvidencia,naturaleza,origen'
  && valor.estado === 'CONFIRMADA'
  && ['EXENTO', 'NETO_NO_GRAVADO'].includes(valor.naturaleza)
  && valor.origen === 'OPERADOR'
  && typeof valor.huellaEvidencia === 'string'
  && /^[0-9a-f]{64}$/.test(valor.huellaEvidencia)

const validarResolucionEconomicaLinea = (linea) => {
  const resolucion = linea.resolucionEconomica
  if (linea.tipoLinea === 'CONCEPTO') {
    if (!clavesExactas(resolucion, CLAVES_ECONOMIA_CONCEPTO)) {
      throw new DocumentoComprasValidationError()
    }
    validarPrecioCostoConcepto(resolucion.precioCosto)
    validarAjustePrecisionNeto(resolucion.ajustePrecisionNeto)
    validarIvaConcepto(resolucion.iva)
    return
  }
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

const cumpleValidacion = (validar) => {
  try {
    validar()
    return true
  } catch (error) {
    if (error instanceof DocumentoComprasValidationError) return false
    throw error
  }
}

// Predicados puros con la MISMA regla que valida el documento persistido (sin duplicarla):
// una Cantidad SES confirmada y una resolución económica confirmada completa de la línea
// (precio de costo, ajuste de precisión y, según el tipo de línea, tributos o IVA).
export const resolucionCantidadLineaConfirmada = (resolucion) => cumpleValidacion(
  () => validarResolucionCantidadLinea(resolucion),
)
export const resolucionEconomicaLineaConfirmada = (linea) => (
  ['ARTICULO', 'CONCEPTO'].includes(linea?.tipoLinea)
  && linea.resolucionEconomica != null
  && cumpleValidacion(() => validarResolucionEconomicaLinea(linea))
)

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

const resolucionPresentacionValida = (valor) => valor != null
  && typeof valor === 'object'
  && !Array.isArray(valor)
  && Object.keys(valor).sort().join(',')
    === 'estado,origen,packVenta,unidadesPorPresentacion'
  && valor.estado === 'CONFIRMADA'
  && ['COLUMNA_DOCUMENTO', 'MAESTRO_PROVEEDOR_ARTICULO', 'OPERADOR'].includes(valor.origen)
  && typeof valor.unidadesPorPresentacion === 'string'
  && /^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(valor.unidadesPorPresentacion)
  && /[1-9]/.test(valor.unidadesPorPresentacion)
  && typeof valor.packVenta === 'string'
  && /^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(valor.packVenta)
  && /[1-9]/.test(valor.packVenta)

const separarExtensionesOperacionales = (datos, jsonSchemaVersion) => {
  if (datos == null || typeof datos !== 'object' || Array.isArray(datos)) return datos
  const copiaDatos = { ...datos }
  if (Object.hasOwn(datos, 'resolucionCantidadDocumento')) {
    validarResolucionCantidadDocumento(datos.resolucionCantidadDocumento)
    delete copiaDatos.resolucionCantidadDocumento
  }
  if (Object.hasOwn(datos, 'resolucionesPieFactura')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION) {
      throw new DocumentoComprasValidationError()
    }
    validarResolucionesPieFactura(datos.resolucionesPieFactura)
    delete copiaDatos.resolucionesPieFactura
  }
  if (Object.hasOwn(datos, 'interpretacionEconomicaConfirmada')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION) {
      throw new DocumentoComprasValidationError()
    }
    validarInterpretacionEconomicaConfirmada(datos.interpretacionEconomicaConfirmada)
    delete copiaDatos.interpretacionEconomicaConfirmada
  }
  if (Object.hasOwn(datos, 'interpretacionColumnasDetalleConfirmada')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION) {
      throw new DocumentoComprasValidationError()
    }
    validarInterpretacionColumnasDetalleConfirmada(
      datos.interpretacionColumnasDetalleConfirmada,
    )
    delete copiaDatos.interpretacionColumnasDetalleConfirmada
  }
  // Documentos históricos sin este contrato siguen siendo válidos: simplemente no lo tienen.
  if (Object.hasOwn(datos, 'interpretacionPieObservadoConfirmada')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION) {
      throw new DocumentoComprasValidationError()
    }
    validarInterpretacionPieObservadoConfirmada(datos.interpretacionPieObservadoConfirmada)
    delete copiaDatos.interpretacionPieObservadoConfirmada
  }
  if (Object.hasOwn(datos, 'interpretacionDescuentosConfirmada')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
      || !interpretacionDescuentosEstructuraValida(datos.interpretacionDescuentosConfirmada)
      // PERFIL sólo indica la procedencia de una PROPUESTA; todavía no existe un camino que la
      // confirme y persista, así que un documento no puede guardarla.
      || datos.interpretacionDescuentosConfirmada.grupos.some((grupo) => grupo.origen === 'PERFIL')) {
      throw new DocumentoComprasValidationError()
    }
    delete copiaDatos.interpretacionDescuentosConfirmada
  }
  // Clasificación confirmada de renglones: sólo V2 y coherente con la clasificación efectiva.
  if (Object.hasOwn(datos, 'clasificacionRenglonesConfirmada')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION || !clasificacionRenglonesCoherente(datos)) {
      throw new DocumentoComprasValidationError()
    }
    delete copiaDatos.clasificacionRenglonesConfirmada
  }
  // Interpretación del pie v2 persistida (lectura): sólo V2 y con la forma y las reglas exactas del
  // módulo de persistencia. Un documento sin esta clave sigue siendo válido. Que el cliente no pueda
  // fabricarla ni alterarla lo controla la confirmación contra lo persistido, no este validador.
  if (Object.hasOwn(datos, 'interpretacionPieV2')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
      || !validarInterpretacionPieV2Persistida(datos.interpretacionPieV2).valida) {
      throw new DocumentoComprasValidationError()
    }
    delete copiaDatos.interpretacionPieV2
  }
  // Salida confirmada de Review (RESUELTO o CONTINGENCIA): sólo V2 y con la forma exacta.
  if (Object.hasOwn(datos, 'resultadoRevision')) {
    if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION || !resultadoRevisionValido(datos.resultadoRevision)) {
      throw new DocumentoComprasValidationError()
    }
    delete copiaDatos.resultadoRevision
  }
  if (Object.hasOwn(datos, 'verificacionDocumental')) {
    const vd = datos.verificacionDocumental
    if (vd == null || typeof vd !== 'object' || Array.isArray(vd)
      || typeof vd.confirmada !== 'boolean') throw new DocumentoComprasValidationError()
    delete copiaDatos.verificacionDocumental
  }
  if (!Array.isArray(datos.lineas)) return copiaDatos
  copiaDatos.lineas = datos.lineas.map((linea) => {
    if (linea == null || typeof linea !== 'object' || Array.isArray(linea)) return linea
    const tieneActualizacion = Object.hasOwn(linea, 'actualizacionArticuloProveedor')
    const tieneResolucionCantidad = Object.hasOwn(linea, 'resolucionCantidad')
    const tieneResolucionEconomica = Object.hasOwn(linea, 'resolucionEconomica')
    const tieneResolucionPresentacion = Object.hasOwn(linea, 'resolucionPresentacion')
    const tieneResolucionNaturalezaNeto = Object.hasOwn(linea, 'resolucionNaturalezaNeto')
    if (!tieneActualizacion && !tieneResolucionCantidad && !tieneResolucionEconomica
      && !tieneResolucionPresentacion && !tieneResolucionNaturalezaNeto) return linea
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
        || !['ARTICULO', 'CONCEPTO'].includes(linea.tipoLinea)
      ) throw new DocumentoComprasValidationError()
      validarResolucionEconomicaLinea(linea)
      delete copia.resolucionEconomica
    }
    if (tieneResolucionPresentacion) {
      if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
        || linea.tipoLinea !== 'ARTICULO'
        || !resolucionPresentacionValida(linea.resolucionPresentacion)) {
        throw new DocumentoComprasValidationError()
      }
      delete copia.resolucionPresentacion
    }
    // Naturaleza del neto con IVA 0 confirmada por el operador (sólo V2, artículo o concepto).
    if (tieneResolucionNaturalezaNeto) {
      if (jsonSchemaVersion !== COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
        || !['ARTICULO', 'CONCEPTO'].includes(linea.tipoLinea)
        || !resolucionNaturalezaNetoValida(linea.resolucionNaturalezaNeto)) {
        throw new DocumentoComprasValidationError()
      }
      delete copia.resolucionNaturalezaNeto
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
