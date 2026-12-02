import {
  agruparIvaDecimal,
  calcularLineaComprobanteDecimal,
  calcularTotalComprobanteDecimal,
  compararDecimal,
  decimalAString6,
  decimalDesde,
  restarDecimal,
  sumarDecimal,
  sumarNetosLineas,
  sumarTotalesTributos,
} from '../utils/decimalCompras.js'

const TRIBUTO_IIBB = 5
const TRIBUTO_MUNICIPAL = 7
const ROL_IMPUESTO = 1
const ROL_PERCEPCION = 2
const ROL_RETENCION = 3

// Roles tributarios que este cálculo sabe registrar (los mismos que exige normalizarTributos).
export const rolTributarioSoportadoPorCalculo = (rolId) => rolId === ROL_IMPUESTO || rolId === ROL_PERCEPCION

// Clase de cálculo de un rol tributario local, con las MISMAS constantes del cálculo (única fuente):
// IMPUESTO, PERCEPCION o RETENCION; null para un rol que el cálculo no conoce. Quien arma el snapshot
// del catálogo para el pie v2 la usa; nadie más debe repetir estos números.
const CLASE_POR_ROL = new Map([[ROL_IMPUESTO, 'IMPUESTO'], [ROL_PERCEPCION, 'PERCEPCION'], [ROL_RETENCION, 'RETENCION']])
export const claseRolTributarioCalculo = (rolId) => CLASE_POR_ROL.get(rolId) ?? null

export class CalculoComprobanteComprasError extends Error {
  constructor(message) {
    super(message)
    this.name = 'CalculoComprobanteComprasError'
    this.status = 400
  }
}

const normalizarEconomico = (valor, campo, valorDefault) => {
  const efectivo = valor === null || valor === undefined ? valorDefault : valor
  if (efectivo === undefined) throw new CalculoComprobanteComprasError(`${campo} es obligatorio`)
  try {
    return decimalAString6(decimalDesde(efectivo, campo))
  } catch {
    throw new CalculoComprobanteComprasError(`${campo} debe ser un decimal válido`)
  }
}

const exigirNoNegativo = (valor, campo) => {
  if (compararDecimal(valor, '0') < 0) {
    throw new CalculoComprobanteComprasError(`${campo} no puede ser negativo`)
  }
  return valor
}

const normalizarIdEnteroPositivo = (valor, campo) => {
  const esNumeroValido = typeof valor === 'number'
    && Number.isSafeInteger(valor)
    && valor > 0
  const texto = typeof valor === 'string' ? valor.trim() : ''
  const numeroDesdeTexto = /^[1-9]\d*$/.test(texto) ? Number(texto) : NaN
  const esTextoValido = Number.isSafeInteger(numeroDesdeTexto) && numeroDesdeTexto > 0

  if (!esNumeroValido && !esTextoValido) {
    throw new CalculoComprobanteComprasError(`${campo} debe ser un entero positivo`)
  }
  return esNumeroValido ? valor : numeroDesdeTexto
}

const calcularItem = (item, indice) => {
  const prefijo = `items[${indice}]`
  const esConcepto = String(item.hfsql_articulos_id) === '-99'
  const esCombustible = !esConcepto && item.es_combustible === true
  if (!esConcepto && typeof item.es_combustible !== 'boolean') {
    throw new CalculoComprobanteComprasError(
      'es_combustible debe ser booleano para todos los artículos vinculados',
    )
  }
  if (!esConcepto && !esCombustible) {
    const iclInformado = normalizarEconomico(item.icl_unit, `${prefijo}.icl_unit`, '0')
    const idcInformado = normalizarEconomico(item.idc_unit, `${prefijo}.idc_unit`, '0')
    if (compararDecimal(iclInformado, '0') !== 0 || compararDecimal(idcInformado, '0') !== 0) {
      throw new CalculoComprobanteComprasError(
        'Un artículo no combustible no puede informar ICL ni IDC',
      )
    }
  }

  const iclUnit = exigirNoNegativo(
    normalizarEconomico(esCombustible ? item.icl_unit : '0', `${prefijo}.icl_unit`, '0'),
    `${prefijo}.icl_unit`,
  )
  const idcUnit = exigirNoNegativo(
    normalizarEconomico(esCombustible ? item.idc_unit : '0', `${prefijo}.idc_unit`, '0'),
    `${prefijo}.idc_unit`,
  )
  const impInternoMonto = exigirNoNegativo(
    normalizarEconomico(
      esCombustible || esConcepto ? '0' : item.imp_interno_monto,
      `${prefijo}.imp_interno_monto`,
      '0',
    ),
    `${prefijo}.imp_interno_monto`,
  )

  let calculados
  try {
    calculados = calcularLineaComprobanteDecimal({
      cantidad: normalizarEconomico(item.cantidad, `${prefijo}.cantidad`),
      precio_costo: normalizarEconomico(item.precio_costo, `${prefijo}.precio_costo`),
      ajuste_precision_neto: normalizarEconomico(
        item.ajuste_precision_neto,
        `${prefijo}.ajuste_precision_neto`,
        '0',
      ),
      alicuota_iva: normalizarEconomico(item.alicuota_iva, `${prefijo}.alicuota_iva`, '0'),
      es_combustible: esCombustible,
      icl_unit: iclUnit,
      idc_unit: idcUnit,
      imp_interno_monto: impInternoMonto,
    })
  } catch (error) {
    if (error instanceof CalculoComprobanteComprasError) throw error
    throw new CalculoComprobanteComprasError(`${prefijo} contiene valores económicos inválidos`)
  }

  return {
    ...item,
    ...calculados,
    iva_tipo_id: normalizarIdEnteroPositivo(item.iva_tipo_id, `${prefijo}.iva_tipo_id`),
    alicuota_iva: normalizarEconomico(item.alicuota_iva, `${prefijo}.alicuota_iva`, '0'),
    es_combustible: esCombustible,
    icl_unit: iclUnit,
    idc_unit: idcUnit,
    imp_interno_monto: impInternoMonto,
  }
}

// `conservarBaseSinIva` (pie fiscal con netos): una base al 0 % cargada en la tabla de IVA es una base gravada identificada como tal y se conserva.
const normalizarIvaManual = (filas, { conservarBaseSinIva = false } = {}) => filas
  .map((fila, indice) => ({
    iva_tipo_id: normalizarIdEnteroPositivo(
      fila.iva_tipo_id,
      `iva_detalle_manual[${indice}].iva_tipo_id`,
    ),
    alicuota: normalizarEconomico(fila.alicuota, `iva_detalle_manual[${indice}].alicuota`, '0'),
    base_imponible: normalizarEconomico(fila.base_imponible, `iva_detalle_manual[${indice}].base_imponible`, '0'),
    importe_iva: normalizarEconomico(fila.importe_iva, `iva_detalle_manual[${indice}].importe_iva`, '0'),
  }))
  .filter((fila) => compararDecimal(fila.importe_iva, '0') > 0 || (conservarBaseSinIva && compararDecimal(fila.base_imponible, '0') > 0))

const normalizarTributos = (tributos, { legado = false } = {}) => {
  const campo = legado ? 'percepciones' : 'tributos'
  if (!Array.isArray(tributos)) {
    throw new CalculoComprobanteComprasError(`${campo} debe ser un array`)
  }
  return tributos.map((tributo, indice) => {
    const prefijo = legado ? `percepciones[${indice}]` : `tributos[${indice}]`
    if (tributo == null || typeof tributo !== 'object' || Array.isArray(tributo)) {
      throw new CalculoComprobanteComprasError(`${prefijo} debe ser un objeto`)
    }
    const tributosRolesId = legado
      ? ROL_PERCEPCION
      : normalizarIdEnteroPositivo(tributo.tributos_roles_id, `${prefijo}.tributos_roles_id`)
    if (tributosRolesId === ROL_RETENCION) {
      throw new CalculoComprobanteComprasError(
        `${prefijo}.tributos_roles_id RETENCION todavía no está soportado para registración`,
      )
    }
    if (![ROL_IMPUESTO, ROL_PERCEPCION].includes(tributosRolesId)) {
      throw new CalculoComprobanteComprasError(`${prefijo}.tributos_roles_id no está soportado`)
    }
    return {
      ...tributo,
      tributos_roles_id: tributosRolesId,
      tributo_id: normalizarIdEnteroPositivo(
        tributo.tributo_id,
        `${prefijo}.tributo_id`,
      ),
      importe: exigirNoNegativo(
        normalizarEconomico(tributo.importe, `${prefijo}.importe`, '0'),
        `${prefijo}.importe`,
      ),
    }
  })
}

// Importe del pie sin IVA (no gravado, exento y bases al 0 %) que NO está en ningún renglón al 0 %: es lo único que se suma al total reconstruido
// desde los renglones. Lo que ya está en un renglón no se cuenta dos veces.
export const netoSinIvaNoRepresentado = ({ netos, ivaDetalle = [], itemsCalculados = [] }) => {
  const delPie = sumarDecimal(
    netos.neto_no_gravado,
    netos.neto_exento,
    ...ivaDetalle.filter((fila) => compararDecimal(fila.alicuota, '0') === 0).map((fila) => fila.base_imponible),
  )
  const enRenglones = sumarDecimal(...itemsCalculados
    .filter((item) => compararDecimal(item.alicuota_iva, '0') === 0)
    .map((item) => item.importe_linea))
  return compararDecimal(delPie, enRenglones) > 0 ? restarDecimal(delPie, enRenglones) : '0.000000'
}

export const calcularComprobanteCompras = ({
  items = [],
  percepciones = [],
  tributos,
  ivaDetalleManual = [],
  pieOtros = {},
  subtotalInformado,
  totalInformado,
  usarPieFiscalConfirmado = false,
  subtotalIndependiente = false,
  // Pie fiscal con netos ({ no_gravado, exento }) o null para conservar el tratamiento anterior. Sólo con el pie fiscal confirmado.
  netosFiscales = null,
}) => {
  const itemsCalculados = items.map(calcularItem)
  const esDetallado = itemsCalculados.length > 0
  const tributosCalculados = tributos === undefined
    ? normalizarTributos(percepciones, { legado: true })
    : normalizarTributos(tributos)
  const percepcionesCalculadas = tributosCalculados
    .filter((tributo) => tributo.tributos_roles_id === ROL_PERCEPCION)
  const subtotalCalculadoLineas = sumarNetosLineas(itemsCalculados)
  const conNetos = usarPieFiscalConfirmado && netosFiscales != null
  const ivaDetalleCalculado = esDetallado && !usarPieFiscalConfirmado
    ? agruparIvaDecimal(itemsCalculados
      .filter((item) => compararDecimal(item.importe_iva, '0') !== 0)
      .map((item) => ({
        iva_tipo_id: item.iva_tipo_id,
        alicuota: item.alicuota_iva,
        importe_linea: item.importe_linea,
        importe_iva: item.importe_iva,
      })))
    : normalizarIvaManual(ivaDetalleManual, { conservarBaseSinIva: netosFiscales != null })
  const ivaDetalle = ivaDetalleCalculado.map((fila, indice) => ({
    ...fila,
    iva_tipo_id: normalizarIdEnteroPositivo(
      fila.iva_tipo_id,
      `iva_detalle[${indice}].iva_tipo_id`,
    ),
  }))
  const totalIva = sumarDecimal(...ivaDetalle.map((fila) => fila.importe_iva))
  // Con netos, la cabecera sale del pie fiscal y la calcula el servidor: gravado = bases del desglose de IVA; subtotal = los tres netos. El subtotal que
  // envía el navegador no se usa y los renglones nunca se suman encima del pie.
  const netoDelPie = (campo) => exigirNoNegativo(normalizarEconomico(netosFiscales?.[campo], `netos_fiscales.${campo}`, '0'), `netos_fiscales.${campo}`)
  const netos = !conNetos ? null : {
    neto_gravado: sumarDecimal(...ivaDetalle.map((fila) => fila.base_imponible)),
    neto_no_gravado: netoDelPie('no_gravado'),
    neto_exento: netoDelPie('exento'),
    iva_total: totalIva,
  }
  const subtotal = conNetos
    ? sumarDecimal(netos.neto_gravado, netos.neto_no_gravado, netos.neto_exento)
    : usarPieFiscalConfirmado
      ? exigirNoNegativo(normalizarEconomico(subtotalInformado, 'subtotal'), 'subtotal')
      : esDetallado
        ? subtotalCalculadoLineas
        : normalizarEconomico(subtotalInformado, 'subtotal', '0')
  const totalesTributosCalculadosLineas = sumarTotalesTributos(itemsCalculados)
  const totalesTributos = esDetallado && !usarPieFiscalConfirmado
    ? totalesTributosCalculadosLineas
    : {
        importe_icl: normalizarEconomico(pieOtros.icl, 'pie_otros.icl', '0'),
        importe_idc: normalizarEconomico(pieOtros.idc, 'pie_otros.idc', '0'),
        importe_imp_interno: normalizarEconomico(pieOtros.imp_interno, 'pie_otros.imp_interno', '0'),
      }
  const percepcionIibb = sumarDecimal(...percepcionesCalculadas
    .filter((percepcion) => Number(percepcion.tributo_id) === TRIBUTO_IIBB)
    .map((percepcion) => percepcion.importe))
  const percepcionMunicipal = sumarDecimal(...percepcionesCalculadas
    .filter((percepcion) => Number(percepcion.tributo_id) === TRIBUTO_MUNICIPAL)
    .map((percepcion) => percepcion.importe))
  const otrasPercepciones = sumarDecimal(...percepcionesCalculadas
    .filter((percepcion) => ![TRIBUTO_IIBB, TRIBUTO_MUNICIPAL].includes(Number(percepcion.tributo_id)))
    .map((percepcion) => percepcion.importe))
  const hayComponentesCalculables = esDetallado
    || subtotalIndependiente === true
    || ivaDetalle.length > 0
    || tributosCalculados.length > 0
    || compararDecimal(totalesTributos.importe_imp_interno, '0') !== 0
  const totalBase = calcularTotalComprobanteDecimal({
    subtotal,
    iva: totalIva,
    impuestoInterno: totalesTributos.importe_imp_interno,
    percepcionIibb,
    percepcionMunicipal,
  })
  const totalReconstruido = hayComponentesCalculables
    ? sumarDecimal(
        totalBase,
        otrasPercepciones,
        ...tributosCalculados
          .filter((tributo) => tributo.tributos_roles_id === ROL_IMPUESTO)
          .map((tributo) => tributo.importe),
      )
    : subtotal
  const total = usarPieFiscalConfirmado
    ? exigirNoNegativo(normalizarEconomico(totalInformado, 'total'), 'total')
    : hayComponentesCalculables
      ? totalReconstruido
      : normalizarEconomico(totalInformado, 'total', subtotal)

  return {
    itemsCalculados,
    ivaDetalle,
    percepcionesCalculadas,
    tributosCalculados,
    subtotalCalculadoLineas,
    ivaDetalleCalculadoLineas: esDetallado
      ? agruparIvaDecimal(itemsCalculados
          .filter((item) => compararDecimal(item.importe_iva, '0') !== 0)
          .map((item) => ({
            iva_tipo_id: item.iva_tipo_id,
            alicuota: item.alicuota_iva,
            importe_linea: item.importe_linea,
            importe_iva: item.importe_iva,
          })))
      : [],
    totalesTributosCalculadosLineas,
    subtotal,
    netos,
    totalIva,
    ...totalesTributos,
    percepcionIibb,
    percepcionMunicipal,
    totalPercepciones: sumarDecimal(percepcionIibb, percepcionMunicipal, otrasPercepciones),
    totalReconstruido,
    tieneTotalReconstruidoIndependiente: hayComponentesCalculables,
    total,
  }
}
