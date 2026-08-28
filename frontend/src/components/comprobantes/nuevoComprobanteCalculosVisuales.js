import { decimalAString6, decimalDesde } from '../../utils/decimalDocumentos.js'

const decimalSeguro = (valor) => {
  try {
    return decimalDesde(valor ?? 0)
  } catch {
    return decimalDesde(0)
  }
}

const sumar = (valores) => valores.reduce(
  (total, valor) => total.plus(decimalSeguro(valor)),
  decimalDesde(0),
)

export const calcularImportesLineaVisual = (item) => {
  const cantidad = decimalSeguro(item.cantidad)
  const importeLinea = cantidad
    .times(decimalSeguro(item.precio_costo))
    .plus(decimalSeguro(item.ajuste_precision_neto))
  const importeIva = importeLinea
    .times(decimalSeguro(item.alicuota_iva))
    .dividedBy(100)
  const importeIcl = item.es_combustible === true
    ? cantidad.times(decimalSeguro(item.icl_unit))
    : decimalDesde(0)
  const importeIdc = item.es_combustible === true
    ? cantidad.times(decimalSeguro(item.idc_unit))
    : decimalDesde(0)
  const importeImpuestoInterno = item.es_combustible === true
    ? importeIcl.plus(importeIdc)
    : cantidad.times(decimalSeguro(item.imp_interno_monto))

  return {
    importe_linea: decimalAString6(importeLinea),
    importe_iva: decimalAString6(importeIva),
    importe_icl: decimalAString6(importeIcl),
    importe_idc: decimalAString6(importeIdc),
    importe_imp_interno: decimalAString6(importeImpuestoInterno),
  }
}

export const calcularIvaAgrupadoVisual = (items) => {
  const grupos = new Map()
  for (const item of items) {
    const iva = decimalSeguro(item.importe_iva)
    if (!iva.isPositive()) continue
    const alicuota = decimalAString6(decimalSeguro(item.alicuota_iva))
    const ivaTipoId = String(item.iva_tipo_id ?? '')
    const key = `${ivaTipoId}|${alicuota}`
    const grupo = grupos.get(key) ?? {
      base: decimalDesde(0),
      monto: decimalDesde(0),
      alicuota,
      ivaTipoId,
    }
    grupo.base = grupo.base.plus(decimalSeguro(item.importe_linea))
    grupo.monto = grupo.monto.plus(iva)
    grupos.set(key, grupo)
  }

  return [...grupos.values()].map((grupo) => ({
    _uid: `iva-${grupo.ivaTipoId}-${grupo.alicuota}`,
    iva_tipo_id: grupo.ivaTipoId,
    alicuota: grupo.alicuota,
    base_imponible: decimalAString6(grupo.base),
    importe_iva: decimalAString6(grupo.monto),
  }))
}

export const calcularTotalesIvaVisual = (filas) => ({
  base: decimalAString6(sumar(filas.map((fila) => fila.base_imponible))),
  iva: decimalAString6(sumar(filas.map((fila) => fila.importe_iva))),
})

export const calcularResumenVisual = ({
  items,
  percepcionIibb = 0,
  percepcionMunicipal = 0,
}) => {
  const subtotal = sumar(items.map((item) => item.importe_linea))
  const iva = sumar(items.map((item) => item.importe_iva))
  const impuestoInterno = sumar(items.map((item) => item.importe_imp_interno))
  const total = subtotal
    .plus(iva)
    .plus(impuestoInterno)
    .plus(decimalSeguro(percepcionIibb))
    .plus(decimalSeguro(percepcionMunicipal))
  return {
    subtotal: decimalAString6(subtotal),
    iva: decimalAString6(iva),
    total: decimalAString6(total),
  }
}

export const calcularDiferenciaVisual = (totalFactura, sumaCalculada) => (
  decimalAString6(decimalSeguro(totalFactura).minus(decimalSeguro(sumaCalculada)))
)
