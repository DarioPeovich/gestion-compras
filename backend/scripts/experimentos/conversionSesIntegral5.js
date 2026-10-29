import Decimal from 'decimal.js'

// Laboratorio IA — INTEGRAL_5: conversión de SES de unidades físicas a unidades de manejo SES. Responsabilidad de SES, no
// de la IA (ver RESPONSABILIDADES_INTEGRAL_5):
//   cantidadSes            = cantidadFisica / packVentaEfectivo
//   precioCostoUnitarioSes = costoUnitarioFisico × packVentaEfectivo
// packVentaEfectivo es unidadesPorPackVenta del maestro del artículo SES; regla funcional de SES: un PackVenta null equivale
// a 1 (PackVentaEfectivo = 1). La regla es sólo de PackVenta: no se aplica a unidadesPorPackCompra ni a la presentación
// confirmada por el operador (unidadesPorPackConfirmadas). Un valor presente pero no positivo o no numérico es inválido y no
// se convierte. No modifica el maestro: sólo lectura y en memoria.

const Decimal28 = Decimal.clone({ precision: 28 })
const DECIMAL = /^-?[0-9]+(\.[0-9]+)?$/

const decimalONulo = (valor) => {
  const texto = valor == null ? null : String(valor)
  return texto != null && DECIMAL.test(texto) ? new Decimal28(texto) : null
}

export const MOTIVOS_NO_CONVERTIBLE = Object.freeze({
  MAESTRO_NO_DISPONIBLE: 'El renglón no tiene un artículo del maestro SES disponible',
  PACK_VENTA_INVALIDO: 'unidadesPorPackVenta no es un número mayor que cero',
  VALOR_FISICO_NO_DISPONIBLE: 'La IA no determinó el valor físico a convertir',
})

export function convertirASes({ cantidadFisica, costoUnitarioFisico, unidadesPorPackVenta }) {
  const informado = unidadesPorPackVenta != null
  const pack = informado ? decimalONulo(unidadesPorPackVenta) : new Decimal28(1)
  const motivoPack = pack == null || pack.lte(0) ? 'PACK_VENTA_INVALIDO' : null
  const convertir = (valorFisico, operacion) => {
    if (motivoPack != null) return { estado: 'NO_CONVERTIBLE', motivo: motivoPack, valor: null }
    const fisico = decimalONulo(valorFisico)
    if (fisico == null) return { estado: 'NO_CONVERTIBLE', motivo: 'VALOR_FISICO_NO_DISPONIBLE', valor: null }
    const resultado = operacion(fisico, pack)
    return { estado: 'CONVERTIDO', motivo: null, valor: resultado.toFixed() }
  }
  return {
    unidadesPorPackVenta: informado ? String(unidadesPorPackVenta) : null,
    packVentaEfectivo: motivoPack == null ? pack.toFixed() : null,
    packVentaNullComoUno: motivoPack == null && !informado,
    cantidadSes: convertir(cantidadFisica, (fisico, divisor) => fisico.div(divisor)),
    precioCostoUnitarioSes: convertir(costoUnitarioFisico, (fisico, factor) => fisico.times(factor)),
  }
}

// Convierte los renglones de una respuesta INTEGRAL_5 con el maestro de la entrada. No modifica ninguno de los dos.
export function convertirRenglonesASes({ entrada, respuesta }) {
  const maestroPorLinea = new Map((entrada?.conocidoPorSes?.articulosPorRenglon ?? []).map((item) => [item.numeroLinea, item.maestro]))
  return (respuesta?.renglones ?? []).map((renglon) => {
    const maestro = maestroPorLinea.get(renglon.numeroLinea)
    // Sin artículo del maestro no hay PackVenta que leer: no se aplica la regla de PackVenta null.
    if (maestro?.disponible !== true) {
      const sinMaestro = { estado: 'NO_CONVERTIBLE', motivo: 'MAESTRO_NO_DISPONIBLE', valor: null }
      return { numeroLinea: renglon.numeroLinea, unidadesPorPackVenta: null, packVentaEfectivo: null, packVentaNullComoUno: false, cantidadSes: sinMaestro, precioCostoUnitarioSes: { ...sinMaestro } }
    }
    return {
      numeroLinea: renglon.numeroLinea,
      ...convertirASes({
        cantidadFisica: renglon.cantidadFisica?.estado === 'DETERMINADO' ? renglon.cantidadFisica.valor : null,
        costoUnitarioFisico: renglon.costoUnitarioFisico?.estado === 'DETERMINADO' ? renglon.costoUnitarioFisico.valor : null,
        unidadesPorPackVenta: maestro.unidadesPorPackVenta,
      }),
    }
  })
}
