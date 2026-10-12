import { decimalDesde } from './decimalCompras.js'

// Evaluador puro de Cantidad SES (sin base, red ni servicios). Lo reexporta
// services/evaluadorCantidadDocumentoComprasService.js y lo reutiliza el dominio de interpretación.

export const RESOLUCION_CANTIDAD_ESTADOS = Object.freeze({
  PROPUESTA: 'PROPUESTA',
  AMBIGUA: 'AMBIGUA',
  CONFIRMADA: 'CONFIRMADA',
})

export const RESOLUCION_CANTIDAD_MOTIVOS = Object.freeze({
  SEMANTICA_NO_DEFINIDA: 'SEMANTICA_NO_DEFINIDA',
  CANTIDAD_DOCUMENTAL_INVALIDA: 'CANTIDAD_DOCUMENTAL_INVALIDA',
  PACK_VENTA_INVALIDO: 'PACK_VENTA_INVALIDO',
  PACK_COMPRA_INVALIDO: 'PACK_COMPRA_INVALIDO',
  RELACION_PROVEEDOR_NO_DISPONIBLE: 'RELACION_PROVEEDOR_NO_DISPONIBLE',
  RESULTADO_NO_REPRESENTABLE: 'RESULTADO_NO_REPRESENTABLE',
  REQUIERE_REVISION_OPERADOR: 'REQUIERE_REVISION_OPERADOR',
})

const ambigua = (motivo, cantidadSesPropuesta = null) => ({
  estado: RESOLUCION_CANTIDAD_ESTADOS.AMBIGUA,
  cantidadSesPropuesta,
  cantidadSesConfirmada: null,
  origen: 'EVALUADOR',
  motivo,
})

const decimalPositivo = (valor) => {
  try {
    const decimal = decimalDesde(valor)
    return decimal.greaterThan(0) ? decimal : null
  } catch {
    return null
  }
}

const packVentaEfectivo = (valor) => {
  try {
    const pack = decimalDesde(valor ?? '0')
    return pack.greaterThan(0) ? pack : decimalDesde('1')
  } catch {
    return null
  }
}

// La lectura decimal conserva los dígitos originales. Las operaciones se hacen
// como fracciones enteras para que la precisión de Decimal no redondee antes
// de comprobar si el resultado es exactamente un múltiplo de 0.000001.
const fraccionExacta = (decimal) => {
  const [entera, decimales = ''] = decimal.toFixed().split('.')
  return { numerador: BigInt(entera + decimales), denominador: 10n ** BigInt(decimales.length) }
}

const propuestaExacta = (cantidad, venta, compra) => {
  const c = fraccionExacta(cantidad)
  const v = fraccionExacta(venta)
  const p = compra ? fraccionExacta(compra) : { numerador: 1n, denominador: 1n }
  const numerador = c.numerador * p.numerador * v.denominador * 1000000n
  const denominador = c.denominador * p.denominador * v.numerador
  if (numerador % denominador !== 0n) return null
  const escalado = numerador / denominador
  if (escalado <= 0n || escalado >= 100000000000000n) return null
  return `${escalado / 1000000n}.${(escalado % 1000000n).toString().padStart(6, '0')}`
}

export const evaluarCantidadDocumentoCompras = ({
  cantidadDocumental,
  semanticaCantidad,
  packVenta,
  packCompra,
  unidadesPorPresentacion,
  relacionProveedorDisponible,
}) => {
  if (!['UNIDADES', 'PACK', 'PRESENTACION', 'OTRA'].includes(semanticaCantidad)) {
    return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.SEMANTICA_NO_DEFINIDA)
  }
  if (semanticaCantidad === 'OTRA') {
    return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.REQUIERE_REVISION_OPERADOR)
  }
  const cantidad = decimalPositivo(cantidadDocumental)
  if (!cantidad) return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.CANTIDAD_DOCUMENTAL_INVALIDA)
  const venta = packVentaEfectivo(packVenta)
  if (!venta) return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.PACK_VENTA_INVALIDO)

  let compra = null
  if (semanticaCantidad === 'PACK') {
    if (relacionProveedorDisponible !== true) {
      return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.RELACION_PROVEEDOR_NO_DISPONIBLE)
    }
    compra = decimalPositivo(packCompra)
    if (!compra) return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.PACK_COMPRA_INVALIDO)
  } else if (semanticaCantidad === 'PRESENTACION') {
    compra = decimalPositivo(unidadesPorPresentacion)
    if (!compra) return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.PACK_COMPRA_INVALIDO)
  }

  const propuesta = propuestaExacta(cantidad, venta, compra)
  if (propuesta === null) {
    return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.RESULTADO_NO_REPRESENTABLE)
  }
  if (semanticaCantidad === 'PACK' && cantidad.lessThan(1)) {
    return ambigua(RESOLUCION_CANTIDAD_MOTIVOS.REQUIERE_REVISION_OPERADOR, propuesta)
  }
  return {
    estado: RESOLUCION_CANTIDAD_ESTADOS.PROPUESTA,
    cantidadSesPropuesta: propuesta,
    cantidadSesConfirmada: null,
    origen: 'EVALUADOR',
    motivo: null,
  }
}

export default Object.freeze({ evaluarCantidad: evaluarCantidadDocumentoCompras })
