import Decimal from 'decimal.js'

const DecimalDocumentos = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -100,
  toExpPos: 100,
})

export const decimalDesde = (valor, campo = 'valor') => {
  try {
    const decimal = new DecimalDocumentos(valor)
    if (!decimal.isFinite()) throw new Error()
    return decimal
  } catch {
    throw new TypeError(`${campo} debe ser un decimal válido`)
  }
}

export const decimalAString6 = (valor) => decimalDesde(valor)
  .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
  .toFixed(6)

export const calcularAjustePrecisionNeto = ({ cantidad, precioCosto, netoLinea }) => {
  const netoCalculado = decimalDesde(cantidad, 'cantidad')
    .times(decimalDesde(precioCosto, 'precioCosto'))
  return decimalAString6(decimalDesde(netoLinea, 'netoLinea').minus(netoCalculado))
}
