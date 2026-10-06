import Decimal from 'decimal.js'

export const ESCALA_ECONOMICA = 6
export const REDONDEO_ECONOMICO = 'ROUND_HALF_UP'

const DecimalCompras = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
  toExpNeg: -100,
  toExpPos: 100,
})

const PATRON_DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/

const errorDecimal = (nombreCampo, detalle) => {
  throw new TypeError(`${nombreCampo} ${detalle}`)
}

export const decimalDesde = (valor, nombreCampo = 'valor') => {
  if (DecimalCompras.isDecimal(valor) || Decimal.isDecimal(valor)) {
    if (!valor.isFinite()) errorDecimal(nombreCampo, 'debe ser un decimal finito')
    return new DecimalCompras(valor.toString())
  }

  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) errorDecimal(nombreCampo, 'debe ser un número finito')
    return new DecimalCompras(valor.toString())
  }

  if (typeof valor !== 'string') {
    errorDecimal(nombreCampo, 'debe ser un string decimal o número finito')
  }

  const texto = valor.trim()
  if (!texto || !PATRON_DECIMAL.test(texto)) {
    errorDecimal(nombreCampo, 'debe usar formato decimal sin separadores de miles')
  }

  return new DecimalCompras(texto)
}

export const decimalOpcionalDesde = (valor, nombreCampo = 'valor') => (
  valor === null || valor === undefined ? null : decimalDesde(valor, nombreCampo)
)

export const decimalAString6 = (valor) => (
  decimalDesde(valor).toDecimalPlaces(ESCALA_ECONOMICA, Decimal.ROUND_HALF_UP).toFixed(ESCALA_ECONOMICA)
)

// Espejo del normalizador documental del frontend. Conserva el texto OCR cuando no puede
// interpretarlo de forma completa, en lugar de extraer o fabricar un importe parcial.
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

export const sumarDecimal = (...valores) => decimalAString6(
  valores.reduce(
    (total, valor, indice) => total.plus(decimalDesde(valor, `sumando[${indice}]`)),
    new DecimalCompras(0),
  ),
)

export const restarDecimal = (a, b) => decimalAString6(
  decimalDesde(a, 'minuendo').minus(decimalDesde(b, 'sustraendo')),
)

export const multiplicarDecimal = (a, b) => decimalAString6(
  decimalDesde(a, 'factorA').times(decimalDesde(b, 'factorB')),
)

export const dividirDecimal = (a, b) => {
  const divisor = decimalDesde(b, 'divisor')
  if (divisor.isZero()) throw new RangeError('divisor no puede ser cero')
  return decimalAString6(decimalDesde(a, 'dividendo').dividedBy(divisor))
}

export const igualDecimal = (a, b) => decimalDesde(a).equals(decimalDesde(b))

export const compararDecimal = (a, b) => decimalDesde(a).comparedTo(decimalDesde(b))

export const absDecimal = (valor) => decimalAString6(decimalDesde(valor).abs())

export const diferenciaDecimal = (a, b) => restarDecimal(a, b)

export const estaDentroDeTolerancia = (a, b, tolerancia) => {
  const limite = decimalDesde(tolerancia, 'tolerancia')
  if (limite.isNegative()) throw new RangeError('tolerancia no puede ser negativa')
  return decimalDesde(a).minus(decimalDesde(b)).abs().lessThanOrEqualTo(limite)
}

export const calcularNetoLinea = ({ cantidad, precioUnitario }) => multiplicarDecimal(
  decimalDesde(cantidad, 'cantidad'),
  decimalDesde(precioUnitario, 'precioUnitario'),
)

export const calcularImporteLineaAjustado = ({
  netoCalculado,
  ajustePrecisionNeto = '0',
}) => sumarDecimal(netoCalculado, ajustePrecisionNeto ?? '0')

export const calcularIva = ({ base, alicuota }) => decimalAString6(
  decimalDesde(base, 'base')
    .times(decimalDesde(alicuota, 'alicuota'))
    .dividedBy(100),
)

export const calcularTributoUnitario = ({ cantidad, importeUnitario }) => multiplicarDecimal(
  decimalDesde(cantidad, 'cantidad'),
  decimalDesde(importeUnitario, 'importeUnitario'),
)

export const calcularImpuestoInterno = ({
  esCombustible,
  cantidad,
  importeIcl = '0',
  importeIdc = '0',
  importeUnitario = '0',
}) => (
  esCombustible === true
    ? sumarDecimal(importeIcl, importeIdc)
    : calcularTributoUnitario({ cantidad, importeUnitario })
)

export const calcularLineaComprobanteDecimal = ({
  cantidad,
  precio_costo,
  ajuste_precision_neto = '0',
  alicuota_iva,
  es_combustible,
  icl_unit = '0',
  idc_unit = '0',
  imp_interno_monto = '0',
}) => {
  const cantidadCanonica = decimalAString6(decimalDesde(cantidad, 'cantidad'))
  const precioCanonico = decimalAString6(decimalDesde(precio_costo, 'precio_costo'))
  const netoCalculado = calcularNetoLinea({
    cantidad: cantidadCanonica,
    precioUnitario: precioCanonico,
  })
  const ajusteCanonico = decimalAString6(decimalDesde(
    ajuste_precision_neto ?? '0',
    'ajuste_precision_neto',
  ))
  const importeLinea = calcularImporteLineaAjustado({
    netoCalculado,
    ajustePrecisionNeto: ajusteCanonico,
  })
  const importeIcl = es_combustible === true
    ? calcularTributoUnitario({ cantidad: cantidadCanonica, importeUnitario: icl_unit })
    : '0.000000'
  const importeIdc = es_combustible === true
    ? calcularTributoUnitario({ cantidad: cantidadCanonica, importeUnitario: idc_unit })
    : '0.000000'

  return {
    cantidad: cantidadCanonica,
    precio_costo: precioCanonico,
    ajuste_precision_neto: ajusteCanonico,
    importe_linea: importeLinea,
    importe_iva: calcularIva({ base: importeLinea, alicuota: alicuota_iva }),
    importe_icl: importeIcl,
    importe_idc: importeIdc,
    importe_imp_interno: calcularImpuestoInterno({
      esCombustible: es_combustible,
      cantidad: cantidadCanonica,
      importeIcl,
      importeIdc,
      importeUnitario: imp_interno_monto,
    }),
  }
}

export const sumarNetosLineas = (itemsCalculados) => sumarDecimal(
  ...itemsCalculados.map((item, indice) => decimalDesde(item.importe_linea, `items[${indice}].importe_linea`)),
)

export const agruparIvaDecimal = (itemsCalculados) => {
  const grupos = new Map()

  itemsCalculados.forEach((item, indice) => {
    const ivaTipoId = String(item.iva_tipo_id ?? '').trim()
    if (!ivaTipoId) throw new TypeError(`items[${indice}].iva_tipo_id es obligatorio`)
    const alicuota = decimalAString6(decimalDesde(item.alicuota, `items[${indice}].alicuota`))
    const clave = `${ivaTipoId}|${alicuota}`
    const actual = grupos.get(clave) ?? {
      iva_tipo_id: ivaTipoId,
      alicuota,
      base_imponible: '0.000000',
      importe_iva: '0.000000',
    }
    grupos.set(clave, {
      ...actual,
      base_imponible: sumarDecimal(actual.base_imponible, item.importe_linea),
      importe_iva: sumarDecimal(actual.importe_iva, item.importe_iva),
    })
  })

  return [...grupos.values()]
}

export const sumarTotalesTributos = (itemsCalculados) => ({
  importe_icl: sumarDecimal(...itemsCalculados.map((item) => item.importe_icl)),
  importe_idc: sumarDecimal(...itemsCalculados.map((item) => item.importe_idc)),
  importe_imp_interno: sumarDecimal(...itemsCalculados.map((item) => item.importe_imp_interno)),
})

export const sumarPercepciones = ({ iibb = '0', municipal = '0' }) => sumarDecimal(iibb, municipal)

export const calcularTotalComprobanteDecimal = ({
  subtotal,
  iva,
  impuestoInterno,
  percepcionIibb = '0',
  percepcionMunicipal = '0',
}) => sumarDecimal(subtotal, iva, impuestoInterno, percepcionIibb, percepcionMunicipal)
