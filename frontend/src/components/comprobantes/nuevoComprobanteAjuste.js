import { decimalAString6 } from '../../utils/decimalDocumentos.js'

export const AJUSTE_PRECISION_NETO_CERO = '0.000000'

export const normalizarAjustePrecisionNeto = (valor) => (
  valor === null || valor === undefined
    ? AJUSTE_PRECISION_NETO_CERO
    : decimalAString6(valor)
)

export const normalizarAjusteItem = (item) => ({
  ...item,
  ajuste_precision_neto: normalizarAjustePrecisionNeto(item.ajuste_precision_neto),
})

export const actualizarCampoItem = (item, campo, valor) => ({
  ...item,
  [campo]: valor,
  ajuste_precision_neto: campo === 'cantidad' || campo === 'precio_costo'
    ? AJUSTE_PRECISION_NETO_CERO
    : normalizarAjustePrecisionNeto(item.ajuste_precision_neto),
})

export const ajustePrecisionNetoParaPayload = (item) => (
  normalizarAjustePrecisionNeto(item.ajuste_precision_neto)
)
