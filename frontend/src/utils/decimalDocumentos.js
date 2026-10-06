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

// Normaliza únicamente representaciones documentales con separadores inequívocos para este flujo.
// No elimina símbolos ni intenta adivinar textos OCR que no sean importes decimales completos.
export const normalizarDecimalDocumental = (valor) => {
  if (valor == null || String(valor).trim() === '') return null
  const texto = String(valor).trim().replace(/\s+/g, '')
  const ultimoPunto = texto.lastIndexOf('.')
  const ultimaComa = texto.lastIndexOf(',')
  let normalizado = texto
  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    const separadorDecimal = ultimoPunto > ultimaComa ? '.' : ','
    const separadorMiles = separadorDecimal === '.' ? ',' : '.'
    normalizado = texto.split(separadorMiles).join('').replace(separadorDecimal, '.')
  } else if (ultimaComa >= 0) {
    normalizado = texto.replace(',', '.')
  }
  if (!/^-?\d+(?:\.\d+)?$/.test(normalizado)) return null
  const [enteroConSigno, fraccion] = normalizado.split('.')
  const negativo = enteroConSigno.startsWith('-')
  const entero = enteroConSigno.replace('-', '').replace(/^0+(?=\d)/, '') || '0'
  return `${negativo ? '-' : ''}${entero}${fraccion == null ? '' : `.${fraccion}`}`
}

export const calcularAjustePrecisionNeto = ({ cantidad, precioCosto, netoLinea }) => {
  const netoCalculado = decimalDesde(cantidad, 'cantidad')
    .times(decimalDesde(precioCosto, 'precioCosto'))
  return decimalAString6(decimalDesde(netoLinea, 'netoLinea').minus(netoCalculado))
}
