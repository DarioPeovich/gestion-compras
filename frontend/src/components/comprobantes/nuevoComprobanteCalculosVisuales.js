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

const TRIBUTO_SES_IMPUESTO_INTERNO = 4
const TRIBUTO_SES_IIBB = 5
const TRIBUTO_SES_MUNICIPAL = 7
const TRIBUTOS_SES_APERTURA_IMPUESTO_INTERNO = new Set([8, 9])
const ROLES_TRIBUTARIOS_APLICABLES_AL_TOTAL = new Set([1, 2])
const ROL_RETENCION = 3

export const COMPOSICION_IMPUESTO_INTERNO = Object.freeze({
  COMBUSTIBLE: 'COMBUSTIBLE',
  NO_COMBUSTIBLE: 'NO_COMBUSTIBLE',
  MIXTO: 'MIXTO',
})

export const esEdicionFiscalDelOperador = (sourceInfo) => sourceInfo?.source === 'event'

export const registrarIntervencionTributoFiscal = (
  intervenidos,
  campo,
  sourceInfo,
) => esEdicionFiscalDelOperador(sourceInfo)
  ? { ...intervenidos, [campo]: true }
  : intervenidos

export const registrarIntervencionIvaFiscal = (
  intervenidos,
  campo,
  sourceInfo,
) => {
  if (!esEdicionFiscalDelOperador(sourceInfo)) return intervenidos
  if (campo === 'base_imponible') return { ...intervenidos, base: true }
  if (campo === 'importe_iva') return { ...intervenidos, importe: true }
  return { ...intervenidos, base: true }
}

const claveFilaIva = (fila) => (
  `${String(fila?.iva_tipo_id ?? '')}|${decimalAString6(decimalSeguro(fila?.alicuota))}`
)

export const calcularImporteIvaFiscalPropuesto = (baseImponible, alicuota) => (
  Math.round(
    decimalSeguro(baseImponible)
      .times(decimalSeguro(alicuota))
      .dividedBy(100)
      .toNumber() * 1000,
  ) / 1000
)

export const sincronizarIvaFiscalVisual = ({
  filasFiscales,
  filasCalculadas,
  baseIntervenida,
  importeIntervenido,
}) => {
  if (!baseIntervenida && !importeIntervenido) {
    return filasCalculadas.map((fila) => ({ ...fila }))
  }
  if (baseIntervenida && importeIntervenido) {
    return filasFiscales
  }

  const calculadasPorClave = new Map(
    filasCalculadas.map((fila) => [claveFilaIva(fila), fila]),
  )
  const estructuraCompatible = filasFiscales.length === filasCalculadas.length
    && filasFiscales.every((fila) => calculadasPorClave.has(claveFilaIva(fila)))
  if (!estructuraCompatible) return filasFiscales

  return filasFiscales.map((fila) => {
    const calculada = calculadasPorClave.get(claveFilaIva(fila))
    if (baseIntervenida) {
      return {
        ...fila,
        importe_iva: calcularImporteIvaFiscalPropuesto(
          fila.base_imponible,
          fila.alicuota,
        ),
      }
    }
    return {
      ...fila,
      base_imponible: calculada.base_imponible,
    }
  })
}

export const sincronizarTributosFiscalesVisual = ({
  pieFiscal,
  calculados,
  intervenidos,
  composicion = COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE,
  impuestoInternoNoCombustibleCalculado = 0,
}) => {
  const icl = intervenidos.icl ? pieFiscal.icl : calculados.icl
  const idc = intervenidos.idc ? pieFiscal.idc : calculados.idc
  let impuestoInterno

  if (composicion === COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE) {
    impuestoInterno = decimalSeguro(icl).plus(decimalSeguro(idc))
  } else if (composicion === COMPOSICION_IMPUESTO_INTERNO.MIXTO) {
    const componenteNoCombustible = intervenidos.imp_interno
      ? decimalSeguro(pieFiscal.imp_interno)
        .minus(decimalSeguro(icl))
        .minus(decimalSeguro(idc))
      : decimalSeguro(impuestoInternoNoCombustibleCalculado)
    impuestoInterno = decimalSeguro(icl).plus(decimalSeguro(idc)).plus(componenteNoCombustible)
  } else {
    impuestoInterno = intervenidos.imp_interno
      ? pieFiscal.imp_interno
      : calculados.imp_interno
  }

  return {
    ...pieFiscal,
    icl,
    idc,
    imp_interno: composicion === COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE
      ? impuestoInterno
      : decimalAString6(impuestoInterno),
  }
}

export const actualizarTributoFiscalVisual = ({
  pieFiscal,
  campo,
  valor,
  composicion,
}) => {
  if (campo === 'imp_interno'
    && composicion === COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE) return pieFiscal

  const actualizado = { ...pieFiscal, [campo]: valor }
  if (!['icl', 'idc'].includes(campo)) return actualizado

  const composicionEfectiva = composicion === COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE
    && decimalSeguro(actualizado.icl).plus(decimalSeguro(actualizado.idc)).isPositive()
    ? COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE
    : composicion

  if (composicionEfectiva === COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE) {
    return {
      ...actualizado,
      imp_interno: decimalAString6(
        decimalSeguro(actualizado.icl).plus(decimalSeguro(actualizado.idc)),
      ),
    }
  }
  if (composicionEfectiva !== COMPOSICION_IMPUESTO_INTERNO.MIXTO) return actualizado

  const componenteNoCombustible = decimalSeguro(pieFiscal.imp_interno)
    .minus(decimalSeguro(pieFiscal.icl))
    .minus(decimalSeguro(pieFiscal.idc))
  return {
    ...actualizado,
    imp_interno: decimalAString6(
      decimalSeguro(actualizado.icl)
        .plus(decimalSeguro(actualizado.idc))
        .plus(componenteNoCombustible),
    ),
  }
}

export const impuestoInternoMixtoEsConsistente = (pieFiscal) => (
  decimalSeguro(pieFiscal?.imp_interno)
    .greaterThanOrEqualTo(
      decimalSeguro(pieFiscal?.icl).plus(decimalSeguro(pieFiscal?.idc)),
    )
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

const tributoAdicionalAplicableAlTotal = (tributo, pieOtros, exclusionesPorIdSes) => {
  const rolId = Number(tributo?.tributosRolesID)
  if (rolId === ROL_RETENCION) return false
  if (Number.isFinite(rolId) && !ROLES_TRIBUTARIOS_APLICABLES_AL_TOTAL.has(rolId)) return false
  if (tributo?.representadoEnLineas === true) return false
  // Un ingreso en contingencia no deduce la semántica de un tributo por su ID local.
  if (!exclusionesPorIdSes) return true

  const tributoSesId = Number(tributo?.tributoSesId)
  if (TRIBUTOS_SES_APERTURA_IMPUESTO_INTERNO.has(tributoSesId)) return false
  if (tributoSesId === TRIBUTO_SES_IMPUESTO_INTERNO
    && decimalSeguro(pieOtros?.imp_interno).greaterThan(0)) return false
  if (tributoSesId === TRIBUTO_SES_IIBB
    && decimalSeguro(pieOtros?.iibb).greaterThan(0)) return false
  if (tributoSesId === TRIBUTO_SES_MUNICIPAL
    && decimalSeguro(pieOtros?.munic).greaterThan(0)) return false
  return true
}

export const calcularTotalFiscalVisual = ({
  filasIva,
  pieOtros = {},
  tributosAdicionales = [],
  exclusionesPorIdSes = true,
  // Neto no gravado y exento del pie: forman parte del total y no tienen fila de IVA.
  netosSinIva = [],
}) => decimalAString6(
  sumar(filasIva.map((fila) => fila.base_imponible))
    .plus(sumar(netosSinIva))
    .plus(sumar(filasIva.map((fila) => fila.importe_iva)))
    .plus(decimalSeguro(pieOtros.imp_interno))
    .plus(decimalSeguro(pieOtros.iibb))
    .plus(decimalSeguro(pieOtros.munic))
    .plus(sumar(
      tributosAdicionales
        .filter((tributo) => tributoAdicionalAplicableAlTotal(tributo, pieOtros, exclusionesPorIdSes))
        .map((tributo) => tributo.importe),
    )),
)

// Con netos en el pie, los renglones al 0 % no generan fila de IVA: una alícuota 0 % no implica por sí sola que sea gravada, no gravada o exenta.
export const calcularIvaGravadoDesdeItemsVisual = (items) => calcularIvaAgrupadoVisual(items)
  .filter((fila) => !decimalSeguro(fila.alicuota).isZero())

export const calcularNetoSinIvaDeItemsVisual = (items) => decimalAString6(
  sumar(items.filter((item) => decimalSeguro(item.alicuota_iva).isZero()).map((item) => item.importe_linea)),
)

export const CLAVE_IVA_ALICUOTA_PREDETERMINADA = 'comprobantes.iva_alicuota_predeterminada'

export const MOTIVOS_SIN_IVA_PREDETERMINADO = Object.freeze({ NO_DISPONIBLE: 'NO_DISPONIBLE', SIN_COINCIDENCIA: 'SIN_COINCIDENCIA' })

// Tipo de IVA que se preselecciona en una fila o concepto nuevo: el del PORCENTAJE configurado en la parametrización de la empresa, buscado en su
// catálogo de IVA por porcentaje (el identificador varía entre empresas). NO hay valor de contingencia: si el parámetro no está disponible o su
// porcentaje no existe en el catálogo, no se selecciona nada (tipo null) y el operador elige. Nunca se usa el 21 % ni el primero del catálogo.
export const resolverIvaPredeterminado = (tiposIva = [], parametros = null) => {
  const configurada = parametros?.[CLAVE_IVA_ALICUOTA_PREDETERMINADA]
  if (typeof configurada !== 'string' || configurada.trim() === '') return { tipo: null, motivo: MOTIVOS_SIN_IVA_PREDETERMINADO.NO_DISPONIBLE, alicuota: null }
  let porcentaje
  try {
    porcentaje = decimalDesde(configurada)
  } catch {
    return { tipo: null, motivo: MOTIVOS_SIN_IVA_PREDETERMINADO.NO_DISPONIBLE, alicuota: null }
  }
  const tipo = tiposIva.find((candidato) => {
    try { return decimalDesde(candidato?.alicuota).equals(porcentaje) } catch { return false }
  }) ?? null
  return tipo
    ? { tipo, motivo: null, alicuota: configurada }
    : { tipo: null, motivo: MOTIVOS_SIN_IVA_PREDETERMINADO.SIN_COINCIDENCIA, alicuota: configurada }
}

export const mensajeSinIvaPredeterminado = ({ motivo, alicuota }) => (motivo === MOTIVOS_SIN_IVA_PREDETERMINADO.SIN_COINCIDENCIA
  ? `La alícuota de IVA predeterminada configurada (${alicuota} %) no existe en el catálogo de IVA de la empresa. Seleccioná el IVA manualmente.`
  : 'No se pudo obtener la alícuota de IVA predeterminada de la empresa. Seleccioná el IVA manualmente.')

// Una fila o concepto de IVA queda SIN SELECCIONAR cuando no tiene tipo de IVA (iva_tipo_id vacío); un tipo del 0 % elegido expresamente tiene su
// propio identificador y no es lo mismo.
export const sinTipoIvaSeleccionado = (fila) => String(fila?.iva_tipo_id ?? '').trim() === ''

export const calcularResumenVisual = ({
  items,
  percepcionIibb = 0,
  percepcionMunicipal = 0,
  tributosAdicionales = [],
}) => {
  const subtotal = sumar(items.map((item) => item.importe_linea))
  const iva = sumar(items.map((item) => item.importe_iva))
  const impuestoInterno = sumar(items.map((item) => item.importe_imp_interno))
  const total = subtotal
    .plus(iva)
    .plus(impuestoInterno)
    .plus(decimalSeguro(percepcionIibb))
    .plus(decimalSeguro(percepcionMunicipal))
    .plus(sumar(tributosAdicionales.map((tributo) => tributo.importe)))
  return {
    subtotal: decimalAString6(subtotal),
    iva: decimalAString6(iva),
    total: decimalAString6(total),
  }
}

export const calcularDiferenciaVisual = (totalFactura, sumaCalculada) => (
  decimalAString6(decimalSeguro(totalFactura).minus(decimalSeguro(sumaCalculada)))
)
