import { decimalAString6, decimalDesde, estaDentroDeTolerancia } from '../utils/decimalCompras.js'
import { aplicarVistaDerivadaDescuentos } from '../utils/descuentosComercialesAbsorbidos.js'
import {
  evaluarEconomiaConceptoDocumentoCompras,
  evaluarEconomiaDocumentoCompras,
  resolverCantidadDocumentalEconomica,
} from './evaluadorEconomicoDocumentoComprasService.js'
import { construirConceptosPieFactura } from './resolucionPieFacturaDocumentoComprasService.js'
import {
  DESTINOS_REGLAS_ECONOMICAS,
  ReglasEconomicasTransitoriasError,
  normalizarReglasEconomicasDocumentales,
  normalizarReglasEconomicasParciales,
  validarReglasEconomicasTransitorias,
} from '../utils/reglasEconomicasGramatica.js'

const DESTINOS = DESTINOS_REGLAS_ECONOMICAS

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => objetoPlano(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')

export {
  ReglasEconomicasTransitoriasError,
  normalizarReglasEconomicasDocumentales,
  normalizarReglasEconomicasParciales,
  validarReglasEconomicasTransitorias,
}

export const componerReglasEconomicas = (...capas) => Object.assign(
  {}, ...capas.map((reglas) => structuredClone(reglas ?? {})),
)

export const leerCapasEconomicasDocumentales = (datos, proveedorIdActual = null) => {
  const interpretacion = datos?.interpretacionEconomicaConfirmada
  const proveedorComparado = proveedorIdActual ?? datos?.proveedorResuelto?.proveedorId ?? null
  if (interpretacion == null) return { reglasDocumento: {}, reglasHistoricas: {} }
  if (clavesExactas(interpretacion, ['reglas'])) {
    const proveedorHistorico = datos?.proveedorResuelto?.proveedorId
    return {
      reglasDocumento: {},
      reglasHistoricas: proveedorComparado == null || proveedorComparado === proveedorHistorico
        ? normalizarReglasEconomicasDocumentales(interpretacion.reglas) : {},
      snapshotHistorico: {
        proveedorId: proveedorHistorico,
        reglas: normalizarReglasEconomicasDocumentales(interpretacion.reglas),
      },
    }
  }
  const clavesV2 = Object.hasOwn(interpretacion, 'snapshotHistorico')
    ? ['reglas', 'snapshotHistorico', 'version'] : ['reglas', 'version']
  if (!clavesExactas(interpretacion, clavesV2) || interpretacion.version !== 2) {
    throw new ReglasEconomicasTransitoriasError()
  }
  const snapshot = interpretacion.snapshotHistorico
  if (snapshot != null && (!clavesExactas(snapshot, ['proveedorId', 'reglas'])
    || !Number.isSafeInteger(snapshot.proveedorId) || snapshot.proveedorId <= 0)) {
    throw new ReglasEconomicasTransitoriasError()
  }
  return {
    reglasDocumento: normalizarReglasEconomicasParciales(interpretacion.reglas),
    reglasHistoricas: snapshot != null
      && (proveedorComparado == null || proveedorComparado === snapshot.proveedorId)
      ? normalizarReglasEconomicasDocumentales(snapshot.reglas) : {},
    ...(snapshot == null ? {} : {
      snapshotHistorico: {
        proveedorId: snapshot.proveedorId,
        reglas: normalizarReglasEconomicasDocumentales(snapshot.reglas),
      },
    }),
  }
}

export const leerReglasEconomicasDocumentales = (datos, proveedorIdActual = null) => {
  const capas = leerCapasEconomicasDocumentales(datos, proveedorIdActual)
  return componerReglasEconomicas(capas.reglasHistoricas, capas.reglasDocumento)
}

const articuloIdResuelto = (linea) => {
  const id = linea?.resolucionArticulo?.articuloId
  return linea?.tipoLinea === 'ARTICULO'
    && linea.resolucionArticulo?.estado === 'RESUELTO'
    && Number.isSafeInteger(id)
    && id > 0
    ? id
    : null
}

const proyectarMaestro = (articulo, linea) => ({
  es_combustible: typeof linea?.resolucionArticulo?.esCombustible === 'boolean'
    ? linea.resolucionArticulo.esCombustible
    : typeof articulo?.extra?.es_combustible === 'boolean'
      ? articulo.extra.es_combustible
      : undefined,
  imp_interno_monto: articulo?.imp_interno_monto,
  imp_transf_comb: articulo?.imp_transf_comb,
  imp_dioxido_carbono: articulo?.imp_dioxido_carbono,
  alicuota_iva: articulo?.alicuota_iva,
})

const TOLERANCIA_IMPORTE_DOCUMENTAL = '0.010000'
const MARGEN_REDONDEO_IVA_DOCUMENTAL = '0.005000'
const ROL_TRIBUTARIO_PERCEPCION = 2
const sumar = (valores) => valores.reduce((total, valor) => total.plus(valor), decimalDesde(0))
const decimalOpcional = (valor) => {
  try {
    return valor == null ? null : decimalDesde(valor)
  } catch {
    return null
  }
}

const tributosResolucion = (resolucion) => [
  resolucion?.impInterno,
  resolucion?.icl,
  resolucion?.idc,
].filter(Boolean)

// Percepciones globales resueltas: las de las resoluciones v1 del pie o, si se informan, los tributos
// globales resueltos de otra fuente ({ importe, tributosRolesID }, p. ej. el pie v2 verificado), con el
// mismo criterio de rol.
const sumarPercepcionesGlobales = (datos, tributosGlobalesResueltos = null) => sumar(
  (tributosGlobalesResueltos ?? construirConceptosPieFactura(datos)
    .filter(({ resolucion }) => resolucion?.tipoResolucion === 'TRIBUTO_SES')
    .map(({ importe, resolucion }) => ({ importe, tributosRolesID: resolucion.tributosRolesID })))
    .filter(({ tributosRolesID }) => tributosRolesID === ROL_TRIBUTARIO_PERCEPCION)
    .map(({ importe }) => decimalDesde(importe, 'percepcionGlobal')),
)

const escalaDecimalObservada = (valor) => {
  const coincidencia = /^[+-]?\d+(?:\.(\d+))?$/.exec(String(valor ?? '').trim())
  return coincidencia ? (coincidencia[1]?.length ?? 0) : null
}

const escalaPrecisionDocumental = ({ valorObservado, valorDecimal }) => {
  const escalaLiteral = /[.,](\d+)\s*$/.exec(String(valorObservado ?? '').trim())
  const decimalNormalizado = /^[+-]?\d+(?:\.(\d+))?$/.exec(String(valorDecimal ?? '').trim())
  if (!decimalNormalizado) return null
  if (!escalaLiteral) return decimalNormalizado[1]?.length ?? 0
  const fraccionLiteralSinCeros = escalaLiteral[1].replace(/0+$/, '')
  const fraccionNormalizada = (decimalNormalizado[1] ?? '').replace(/0+$/, '')
  return fraccionLiteralSinCeros === fraccionNormalizada
    ? escalaLiteral[1].length
    : escalaDecimalObservada(valorDecimal)
}

const buscarValorEconomico = ({ datos, linea, encabezado }) => {
  const columnas = datos.estructuraColumnasEconomicas?.filter(
    (columna) => columna?.encabezadoObservado === encabezado,
  ) ?? []
  if (columnas.length !== 1) return null
  const valores = linea.extraido?.valoresEconomicosObservados?.filter(
    (valor) => valor?.ordenColumna === columnas[0].ordenColumna,
  ) ?? []
  if (valores.length !== 1 || valores[0].valorDecimal == null) return null
  return {
    valorDecimal: valores[0].valorDecimal,
    valorObservado: valores[0].valorObservado,
  }
}

const columnaMonetariaV1 = (token) => token?.tipo === 'COLUMNA'
  && typeof token.encabezado === 'string'
  && ['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'].includes(token.magnitudValor)

const mismaColumnaMonetaria = (izquierda, derecha) => columnaMonetariaV1(izquierda)
  && columnaMonetariaV1(derecha)
  && izquierda.encabezado === derecha.encabezado
  && izquierda.magnitudValor === derecha.magnitudValor

const reconocerPrecioV1 = (regla) => {
  if (regla?.version !== 1 || regla.tipo !== 'EXPRESION' || !Array.isArray(regla.tokens)) {
    return null
  }
  const tokens = regla.tokens
  if (tokens.length === 1 && columnaMonetariaV1(tokens[0])) {
    return { precio: tokens[0], descuentoPorcentaje: null }
  }
  if (tokens.length === 7
    && mismaColumnaMonetaria(tokens[0], tokens[2])
    && tokens[1]?.tipo === 'OPERADOR' && tokens[1].valor === '-'
    && tokens[3]?.tipo === 'OPERADOR' && tokens[3].valor === '*'
    && tokens[4]?.tipo === 'COLUMNA_ESCALAR'
    && typeof tokens[4].encabezado === 'string'
    && tokens[5]?.tipo === 'OPERADOR' && tokens[5].valor === '/'
    && tokens[6]?.tipo === 'CONSTANTE' && tokens[6].valor === '100') {
    return { precio: tokens[0], descuentoPorcentaje: tokens[4] }
  }
  return null
}

const multiplicadorMagnitudV1 = ({ linea, semanticaCantidad, magnitud }) => {
  if (magnitud === 'TOTAL_LINEA') return decimalDesde(1)
  if (magnitud === 'UNITARIO_SES') {
    const cantidadSes = decimalOpcional(linea.resolucionCantidad?.cantidadSesConfirmada)
    return cantidadSes?.greaterThan(0) ? cantidadSes : null
  }
  if (magnitud === 'UNITARIO_DOCUMENTAL') {
    const cantidad = resolverCantidadDocumentalEconomica({ linea, semanticaCantidad })
    return cantidad.motivo ? null : cantidad.valor
  }
  return null
}

const derivarIncertidumbreLineaV1 = ({ datos, linea, maestro, patron }) => {
  const precioDocumental = buscarValorEconomico({
    datos, linea, encabezado: patron.precio.encabezado,
  })
  const escala = precioDocumental === null
    ? null
    : escalaPrecisionDocumental(precioDocumental)
  if (escala === null) return null
  const multiplicador = multiplicadorMagnitudV1({
    linea,
    semanticaCantidad: datos.resolucionCantidadDocumento?.semanticaCantidad,
    magnitud: patron.precio.magnitudValor,
  })
  if (multiplicador === null) return null

  let factor = decimalDesde(1)
  if (patron.descuentoPorcentaje !== null) {
    const descuentoDocumental = buscarValorEconomico({
      datos, linea, encabezado: patron.descuentoPorcentaje.encabezado,
    })
    const descuento = decimalOpcional(descuentoDocumental?.valorDecimal)
    if (descuento === null || descuento.isNegative() || descuento.greaterThan(100)) return null
    factor = decimalDesde(1).minus(descuento.dividedBy(100))
  }
  const alicuotaIva = decimalOpcional(maestro?.alicuota_iva)
  if (alicuotaIva === null || alicuotaIva.isNegative()) return null

  // valorObservado aporta la escala impresa; valorDecimal queda como fallback cuando no es legible.
  const incertidumbrePrecio = decimalDesde(5).dividedBy(decimalDesde(10).pow(escala + 1))
  const neto = multiplicador.times(incertidumbrePrecio).times(factor)
  return { neto, iva: neto.times(alicuotaIva).dividedBy(100) }
}

export const derivarToleranciasDocumentalesV1 = ({ datos, maestrosPorId }) => {
  const patron = reconocerPrecioV1(datos?.interpretacionEconomicaConfirmada?.reglas?.PRECIO_COSTO)
  if (patron === null || !(maestrosPorId instanceof Map)) return null
  if (!Array.isArray(datos?.lineas)) return null
  const lineas = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  if (lineas.length === 0) return null
  const incertidumbres = lineas.map((linea) => derivarIncertidumbreLineaV1({
    datos,
    linea,
    maestro: maestrosPorId.get(articuloIdResuelto(linea)),
    patron,
  }))
  if (incertidumbres.some((incertidumbre) => incertidumbre === null)) return null
  const neto = sumar(incertidumbres.map((incertidumbre) => incertidumbre.neto))
  const iva = sumar(incertidumbres.map((incertidumbre) => incertidumbre.iva))
    .plus(decimalDesde(MARGEN_REDONDEO_IVA_DOCUMENTAL))
  return { neto, iva }
}

const conciliarLinea = ({ linea, maestro, semanticaCantidad }) => {
  const resolucion = linea.resolucionEconomica
  const cantidadSes = decimalOpcional(linea.resolucionCantidad?.cantidadSesConfirmada)
  const precio = decimalOpcional(resolucion?.precioCosto?.valorUnitarioSesConfirmado)
  const ajuste = decimalOpcional(resolucion?.ajustePrecisionNeto?.valorConfirmado)
  const alicuotaIva = decimalOpcional(maestro?.alicuota_iva)
  if (cantidadSes === null || precio === null || ajuste === null || alicuotaIva === null) return null

  const neto = cantidadSes.times(precio).plus(ajuste)
  const iva = neto.times(alicuotaIva).dividedBy(100)
  const destinosTributo = tributosResolucion(resolucion)
  const unitariosTributo = destinosTributo.map(
    (destino) => decimalOpcional(destino.valorUnitarioSesConfirmado),
  )
  if (unitariosTributo.some((valor) => valor === null)) return null
  const tributos = cantidadSes.times(sumar(unitariosTributo))

  const cantidadDocumental = resolverCantidadDocumentalEconomica({ linea, semanticaCantidad })
  if (cantidadDocumental.motivo) return null
  const documentales = destinosTributo.filter((destino) => destino.valorDocumental != null)
  const tributosDocumentales = documentales.length === 0
    ? null
    : sumar(documentales.map((destino) => {
        const valor = decimalOpcional(destino.valorDocumental)
        if (valor === null) return null
        if (destino.magnitudDocumental === 'UNITARIO_SES') return valor.times(cantidadSes)
        return destino.magnitudDocumental === 'UNITARIO_DOCUMENTAL'
          ? valor.times(cantidadDocumental.valor) : valor
      }))
  if (tributosDocumentales?.isNaN()) return null

  return {
    neto,
    iva,
    tributos,
    tributosDocumentales,
    totalImpreso: decimalOpcional(linea.extraido?.importeTotalLinea),
  }
}

const conciliarConcepto = (linea) => {
  // Con una resolución económica confirmada (neto e IVA verificados por SES, incluida una alícuota
  // decidida por el operador), ésa es la economía del concepto.
  const resolucion = linea.resolucionEconomica
  const netoResuelto = decimalOpcional(resolucion?.ajustePrecisionNeto?.netoDocumental)
  const ivaResuelto = decimalOpcional(resolucion?.iva?.importeDocumental)
  if (resolucion?.iva?.estado === 'CONFIRMADA' && netoResuelto !== null && ivaResuelto !== null) {
    return {
      neto: netoResuelto,
      iva: ivaResuelto,
      tributos: decimalDesde(0),
      tributosDocumentales: null,
      totalImpreso: decimalOpcional(linea.extraido?.importeTotalLinea),
    }
  }
  const cantidad = decimalOpcional(linea.extraido?.cantidad)
  const precio = decimalOpcional(linea.extraido?.precioUnitarioFinal)
  const netoDocumental = decimalOpcional(linea.extraido?.netoLinea)
  const neto = netoDocumental ?? (
    cantidad !== null && precio !== null ? cantidad.times(precio) : null
  )
  if (neto === null) return null

  const ivaDocumental = decimalOpcional(linea.extraido?.ivaImporte)
  const alicuotaIva = decimalOpcional(linea.extraido?.ivaAlicuota)
  const iva = ivaDocumental ?? (
    alicuotaIva !== null ? neto.times(alicuotaIva).dividedBy(100) : null
  )
  if (iva === null) return null

  return {
    neto,
    iva,
    tributos: decimalDesde(0),
    tributosDocumentales: null,
    totalImpreso: decimalOpcional(linea.extraido?.importeTotalLinea),
  }
}

export const conciliarEconomiaDocumentoCompras = ({ datos, maestrosPorId, tributosGlobalesResueltos = null }) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') return null
  const { datos: vista, evaluacion: { absorbidos } } = aplicarVistaDerivadaDescuentos(datos)
  const lineas = vista.lineas.filter(
    (linea) => (linea.tipoLinea === 'ARTICULO' || linea.tipoLinea === 'CONCEPTO')
      && !absorbidos.has(linea.numeroLinea),
  )
  const evaluadas = lineas.map((linea) => (
    linea.tipoLinea === 'CONCEPTO'
      ? conciliarConcepto(linea)
      : conciliarLinea({
          linea,
          maestro: maestrosPorId.get(articuloIdResuelto(linea)),
          semanticaCantidad: datos.resolucionCantidadDocumento?.semanticaCantidad,
        })
  ))
  const totales = datos.totalesExtraidos
  const netoDocumental = sumar([
    decimalOpcional(totales?.netoGravado),
    decimalOpcional(totales?.netoNoGravado),
    decimalOpcional(totales?.exento),
  ].filter((valor) => valor !== null))
  const ivaDocumental = decimalOpcional(totales?.iva)
  const totalDocumental = decimalOpcional(totales?.total)
  if (lineas.length === 0 || evaluadas.some((linea) => linea === null)
    || ivaDocumental === null || totalDocumental === null) {
    return { estado: 'NO_CONCILIADA', motivo: 'DATOS_INSUFICIENTES' }
  }

  const netoCalculado = sumar(evaluadas.map((linea) => linea.neto))
  const ivaCalculado = sumar(evaluadas.map((linea) => linea.iva))
  const tributosCalculados = sumar(evaluadas.map((linea) => linea.tributos))
  const tieneTributoDocumental = evaluadas.some((linea) => linea.tributosDocumentales !== null)
  const tributosLineaDocumentales = tieneTributoDocumental
    ? sumar(evaluadas.map((linea) => linea.tributosDocumentales ?? decimalDesde(0)))
    : tributosCalculados
  const tributosGlobalesObservados = sumar((datos.tributosGlobalesExtraidos ?? [])
    .map((tributo) => decimalOpcional(tributo.importe))
    .filter((valor) => valor !== null))
  const tributosGlobalesNoDistribuidos = totalDocumental
    .minus(netoDocumental)
    .minus(ivaDocumental)
    .minus(tributosLineaDocumentales)
  const totalCalculado = netoCalculado
    .plus(ivaCalculado)
    .plus(tributosCalculados)
    .plus(tributosGlobalesNoDistribuidos)
  const totalesImpresos = evaluadas.map((linea) => linea.totalImpreso)
  const sumaTotalesImpresos = totalesImpresos.every((valor) => valor !== null)
    ? sumar(totalesImpresos)
    : null
  const conceptosGlobalesExcluidosDeLineas = sumarPercepcionesGlobales(datos, tributosGlobalesResueltos)
  const totalEsperadoLineas = totalDocumental.minus(conceptosGlobalesExcluidosDeLineas)
  const diferenciaTotalesImpresos = sumaTotalesImpresos === null
    ? null
    : sumaTotalesImpresos.minus(totalEsperadoLineas)
  const toleranciaAcumulada = decimalDesde(TOLERANCIA_IMPORTE_DOCUMENTAL).times(lineas.length)
  const toleranciasDerivadas = derivarToleranciasDocumentalesV1({ datos, maestrosPorId })
  const toleranciaNeto = toleranciasDerivadas?.neto ?? toleranciaAcumulada
  const toleranciaIva = toleranciasDerivadas?.iva ?? toleranciaAcumulada
  const toleranciaTributos = toleranciaAcumulada
  const toleranciaTotal = toleranciasDerivadas === null
    ? toleranciaAcumulada
    : toleranciaNeto.plus(toleranciaIva).plus(toleranciaTributos)

  const comprobaciones = {
    neto: estaDentroDeTolerancia(netoCalculado, netoDocumental, toleranciaNeto),
    iva: estaDentroDeTolerancia(ivaCalculado, ivaDocumental, toleranciaIva),
    tributosLinea: !tieneTributoDocumental || estaDentroDeTolerancia(
      tributosCalculados,
      tributosLineaDocumentales,
      toleranciaTributos,
    ),
    total: estaDentroDeTolerancia(totalCalculado, totalDocumental, toleranciaTotal),
    totalesImpresos: diferenciaTotalesImpresos === null || estaDentroDeTolerancia(
      diferenciaTotalesImpresos, 0, TOLERANCIA_IMPORTE_DOCUMENTAL,
    ),
  }
  return {
    estado: Object.values(comprobaciones).every(Boolean) ? 'CONCILIADA' : 'NO_CONCILIADA',
    motivo: Object.values(comprobaciones).every(Boolean) ? null : 'DIFERENCIA_DOCUMENTAL',
    toleranciaAcumulada: decimalAString6(toleranciaAcumulada),
    toleranciaNeto: decimalAString6(toleranciaNeto),
    toleranciaIva: decimalAString6(toleranciaIva),
    toleranciaTributos: decimalAString6(toleranciaTributos),
    toleranciaTotal: decimalAString6(toleranciaTotal),
    toleranciaDerivadaAplicada: toleranciasDerivadas !== null,
    toleranciaTotalImpreso: TOLERANCIA_IMPORTE_DOCUMENTAL,
    netoCalculado: decimalAString6(netoCalculado),
    netoDocumental: decimalAString6(netoDocumental),
    ivaCalculado: decimalAString6(ivaCalculado),
    ivaDocumental: decimalAString6(ivaDocumental),
    tributosLineaCalculados: decimalAString6(tributosCalculados),
    tributosLineaDocumentales: decimalAString6(tributosLineaDocumentales),
    tributosGlobalesObservados: decimalAString6(tributosGlobalesObservados),
    tributosGlobalesNoDistribuidos: decimalAString6(tributosGlobalesNoDistribuidos),
    totalCalculado: decimalAString6(totalCalculado),
    totalDocumental: decimalAString6(totalDocumental),
    totalComprobante: decimalAString6(totalDocumental),
    conceptosGlobalesExcluidosDeLineas: decimalAString6(
      conceptosGlobalesExcluidosDeLineas,
    ),
    totalEsperadoLineas: decimalAString6(totalEsperadoLineas),
    sumaTotalesImpresos: sumaTotalesImpresos === null ? null : decimalAString6(sumaTotalesImpresos),
    diferenciaTotalesImpresos: diferenciaTotalesImpresos === null
      ? null
      : decimalAString6(diferenciaTotalesImpresos),
    comprobaciones,
  }
}

// Alcance de la comprobación `totalesImpresos` (Review V3, Paso 5). Esa comprobación sólo es
// concluyente cuando se sabe qué conceptos globales del pie quedan fuera de los renglones (hoy, las
// percepciones resueltas). Devuelve true cuando la ÚNICA comprobación fallida es `totalesImpresos`
// y la diferencia se explica, dentro de la misma tolerancia, excluyendo algún subconjunto de
// conceptos globales del pie todavía SIN resolver: entonces la conclusión depende de decisiones del
// pie que aún no existen. No excluye nada ni cambia la conciliación (sigue NO_CONCILIADA): sólo
// informa que la discrepancia no puede atribuirse todavía a la economía de los renglones. Por
// documento, sin supuestos sobre el tipo de concepto ni sobre el proveedor.
const MAXIMO_CONCEPTOS_PIE_PENDIENTES = 10
export const totalesImpresosDependenDelPie = ({ datos, conciliacion }) => {
  if (conciliacion?.estado !== 'NO_CONCILIADA' || conciliacion.motivo !== 'DIFERENCIA_DOCUMENTAL') return false
  const { totalesImpresos, ...otras } = conciliacion.comprobaciones ?? {}
  if (totalesImpresos !== false || !Object.values(otras).every((valor) => valor === true)) return false
  const diferencia = decimalOpcional(conciliacion.diferenciaTotalesImpresos)
  if (diferencia === null) return false
  const pendientes = construirConceptosPieFactura(datos)
    .filter(({ claveConcepto, resolucion }) => !claveConcepto.startsWith('ESTRUCTURAL:') && resolucion == null)
    .map(({ importe }) => decimalOpcional(importe))
    .filter((importe) => importe !== null && !importe.isZero())
  if (pendientes.length === 0 || pendientes.length > MAXIMO_CONCEPTOS_PIE_PENDIENTES) return false
  for (let mascara = 1; mascara < 2 ** pendientes.length; mascara += 1) {
    const excluidos = sumar(pendientes.filter((_, indice) => Math.floor(mascara / 2 ** indice) % 2 === 1))
    if (estaDentroDeTolerancia(diferencia.plus(excluidos), 0, TOLERANCIA_IMPORTE_DOCUMENTAL)) return true
  }
  return false
}

export const leerReglasEconomicasActivas = async ({ db, proveedorId }) => {
  const registros = await db.compras_interpretacion_economica_proveedor.findMany({
    where: { proveedor_id: proveedorId, activo: true },
    select: { destino: true, definicion_json: true },
  })
  return Object.fromEntries(registros
    .filter((registro) => DESTINOS.has(registro.destino))
    .map((registro) => [registro.destino, registro.definicion_json]))
}

// Alícuotas de IVA de conceptos DECIDIDAS por el operador y ya persistidas (resolución económica del
// concepto con IVA de origen OPERADOR): se reutilizan para que una reapertura recalcule lo mismo.
export const ivaConceptosDecididosPersistidos = (datos) => new Map((Array.isArray(datos?.lineas) ? datos.lineas : [])
  .filter((linea) => linea?.tipoLinea === 'CONCEPTO' && linea.resolucionEconomica?.iva?.origen === 'OPERADOR'
    && typeof linea.resolucionEconomica.iva.alicuotaConfirmada === 'string')
  .map((linea) => [linea.numeroLinea, linea.resolucionEconomica.iva.alicuotaConfirmada]))

// Un concepto con una alícuota de IVA decidida se evalúa siempre (aunque tenga contrato documental
// legacy): la decisión necesita una resolución económica verificada por SES.
export const prepararResolucionesEconomicasConMaestros = ({
  datos,
  reglasEconomicas,
  maestrosPorId,
  tiposIva = [],
  ivaConceptosDecididos = new Map(),
}) => {
  // La vista derivada existe sólo en memoria: el evaluador trabaja con reglas y columnas.
  const { datos: vista, evaluacion: { absorbidos } } = aplicarVistaDerivadaDescuentos(datos)
  const decididos = new Map([...ivaConceptosDecididosPersistidos(datos), ...ivaConceptosDecididos])
  return vista.lineas
    .filter((linea) => (
      (articuloIdResuelto(linea) != null
      && linea.resolucionCantidad?.estado === 'CONFIRMADA')
      || conceptoRequiereResolucionEconomicaV2(linea, absorbidos)
      || (linea.tipoLinea === 'CONCEPTO' && decididos.has(linea.numeroLinea) && !absorbidos.has(linea.numeroLinea))
    ))
    .map((linea) => {
      if (linea.tipoLinea === 'CONCEPTO') {
        return {
          numeroLinea: linea.numeroLinea,
          ...evaluarEconomiaConceptoDocumentoCompras({
            linea,
            estructuraColumnasEconomicas: vista.estructuraColumnasEconomicas,
            tiposIva,
            alicuotaIvaDecidida: decididos.get(linea.numeroLinea) ?? null,
          }),
        }
      }
      const articuloId = articuloIdResuelto(linea)
      const maestro = articuloId == null ? null : maestrosPorId.get(articuloId)
      const resultado = evaluarEconomiaDocumentoCompras({
        linea,
        estructuraColumnasEconomicas: vista.estructuraColumnasEconomicas,
        reglasEconomicas,
        maestroArticulo: proyectarMaestro(maestro, linea),
        semanticaCantidad: vista.resolucionCantidadDocumento?.semanticaCantidad,
      })
      return { numeroLinea: linea.numeroLinea, ...resultado }
    })
}

export const prepararRevisionEconomica = async ({
  db,
  datos,
  proveedorId,
  reglasEconomicasTransitorias = {},
  tiposIva = [],
  ivaConceptosDecididos = new Map(),
}) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') {
    return {
      reglasEconomicasProveedor: {}, reglasEconomicasDocumentales: {},
      reglasEconomicasHistoricas: {},
      reglasEconomicas: {}, propuestasEconomicas: [], conciliacionEconomica: null,
    }
  }
  const transitorias = validarReglasEconomicasTransitorias(reglasEconomicasTransitorias)
  const capasDocumentales = leerCapasEconomicasDocumentales(datos, proveedorId)
  const ids = [...new Set(datos.lineas.map(articuloIdResuelto).filter((id) => id != null))]
  const [reglasEconomicas, articulos] = await Promise.all([
    leerReglasEconomicasActivas({ db, proveedorId }),
    ids.length === 0
      ? []
      : db.compras_articulos_cache.findMany({
          where: { hfsql_articulos_id: { in: ids } },
          select: {
            hfsql_articulos_id: true,
            imp_interno_monto: true,
            imp_transf_comb: true,
            imp_dioxido_carbono: true,
            alicuota_iva: true,
            extra: true,
          },
        }),
  ])
  const maestrosPorId = new Map(articulos.map((articulo) => [articulo.hfsql_articulos_id, articulo]))
  const reglasDocumentales = componerReglasEconomicas(
    capasDocumentales.reglasHistoricas,
    capasDocumentales.reglasDocumento,
  )
  const reglasEfectivas = componerReglasEconomicas(
    reglasEconomicas,
    reglasDocumentales,
    transitorias,
  )
  const propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
    datos,
    reglasEconomicas: reglasEfectivas,
    maestrosPorId,
    tiposIva,
    ivaConceptosDecididos,
  })
  const conciliacionEconomica = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId })
  return {
    reglasEconomicasProveedor: reglasEconomicas,
    reglasEconomicasDocumentales: capasDocumentales.reglasDocumento,
    reglasEconomicasHistoricas: capasDocumentales.reglasHistoricas,
    reglasEconomicas: reglasEfectivas,
    propuestasEconomicas,
    conciliacionEconomica,
  }
}

export const prepararResolucionesEconomicas = async (entrada) => {
  const { propuestasEconomicas } = await prepararRevisionEconomica(entrada)
  return propuestasEconomicas
}

const iguales = (a, b) => a === b

const confirmarDestino = ({ propuesta, confirmacion, tipo }) => {
  if (propuesta?.estado !== 'PROPUESTA' || confirmacion?.estado !== 'CONFIRMADA') return null
  if (tipo === 'iva') {
    const inmutables = ['importeDocumental', 'alicuotaPropuesta', 'ivaTipoIdConfirmado']
    if (inmutables.some((campo) => !iguales(confirmacion[campo], propuesta[campo]))) return null
    if (confirmacion.motivo !== null
      || confirmacion.alicuotaConfirmada !== propuesta.alicuotaPropuesta
      || confirmacion.origen !== propuesta.origen) return null
    return { ...confirmacion }
  }
  const esAjuste = tipo === 'ajuste'
  const campoPropuesto = esAjuste ? 'valorPropuesto' : 'valorUnitarioSesPropuesto'
  const campoConfirmado = esAjuste ? 'valorConfirmado' : 'valorUnitarioSesConfirmado'
  const inmutables = esAjuste
    ? ['netoDocumental', 'valorPropuesto']
    : tipo === 'tributo'
      ? ['valorDocumental', 'magnitudDocumental', 'valorUnitarioSesPropuesto']
      : ['valorUnitarioDocumental', 'valorUnitarioSesPropuesto']
  if (inmutables.some((campo) => !iguales(confirmacion[campo], propuesta[campo]))) return null
  if (confirmacion.motivo !== null || typeof confirmacion[campoConfirmado] !== 'string') return null
  const origenEsperado = confirmacion[campoConfirmado] === propuesta[campoPropuesto]
    ? propuesta.origen
    : 'OPERADOR'
  if (confirmacion.origen !== origenEsperado) return null
  return { ...confirmacion }
}

export const confirmarPropuestaEconomica = ({ propuesta, confirmacion }) => {
  if (propuesta?.estado !== 'PROPUESTA' || propuesta.resolucionEconomica == null
    || confirmacion == null || typeof confirmacion !== 'object' || Array.isArray(confirmacion)) return null
  const esperada = propuesta.resolucionEconomica
  const claves = Object.keys(esperada).sort()
  if (Object.keys(confirmacion).sort().join(',') !== claves.join(',')) return null
  const resultado = {}
  for (const clave of claves) {
    const tipo = clave === 'precioCosto'
      ? 'precio'
      : clave === 'ajustePrecisionNeto'
        ? 'ajuste'
        : clave === 'iva' ? 'iva' : 'tributo'
    const confirmado = confirmarDestino({ propuesta: esperada[clave], confirmacion: confirmacion[clave], tipo })
    if (confirmado == null) return null
    resultado[clave] = confirmado
  }
  return resultado
}

export const materializarPropuestaEconomicaInequivoca = (propuesta) => {
  if (propuesta?.estado !== 'PROPUESTA' || propuesta.motivo != null
    || propuesta.resolucionEconomica == null
    || typeof propuesta.resolucionEconomica !== 'object'
    || Array.isArray(propuesta.resolucionEconomica)) return null

  const entradas = Object.entries(propuesta.resolucionEconomica)
  if (entradas.length === 0) return null
  const confirmacion = {}
  for (const [clave, destino] of entradas) {
    if (clave === 'iva') return null
    const esAjuste = clave === 'ajustePrecisionNeto'
    const campoPropuesto = esAjuste ? 'valorPropuesto' : 'valorUnitarioSesPropuesto'
    const campoConfirmado = esAjuste ? 'valorConfirmado' : 'valorUnitarioSesConfirmado'
    if (destino?.estado !== 'PROPUESTA' || destino.motivo != null
      || typeof destino.origen !== 'string'
      || typeof destino[campoPropuesto] !== 'string') return null
    confirmacion[clave] = {
      ...structuredClone(destino),
      estado: 'CONFIRMADA',
      [campoConfirmado]: destino[campoPropuesto],
    }
  }

  return confirmarPropuestaEconomica({ propuesta, confirmacion })
}

export const conceptoTieneContratoLegacySuficiente = (linea) => {
  if (linea?.tipoLinea !== 'CONCEPTO') return false
  const cantidad = decimalOpcional(linea.extraido?.cantidad)
  if (cantidad === null || !cantidad.greaterThan(0)) return false
  const ivaImporte = decimalOpcional(linea.extraido?.ivaImporte)
  const ivaAlicuota = decimalOpcional(linea.extraido?.ivaAlicuota)
  if (ivaImporte !== null && ivaImporte.greaterThan(0)
    && (ivaAlicuota === null || ivaAlicuota.lessThan(0))) return false
  const precio = decimalOpcional(linea.extraido?.precioUnitarioFinal)
  if (precio !== null && precio.greaterThanOrEqualTo(0)) return true
  const neto = decimalOpcional(linea.extraido?.netoLinea)
  return neto !== null && neto.greaterThanOrEqualTo(0)
}

// `absorbidos` (Set de numeroLinea) excluye los descuentos comerciales asociados a un artículo
// mediante una agrupación confirmada y válida: ya no son obligaciones económicas independientes.
export const conceptoRequiereResolucionEconomicaV2 = (linea, absorbidos = null) => (
  linea?.tipoLinea === 'CONCEPTO'
  && !(absorbidos instanceof Set && absorbidos.has(linea.numeroLinea))
  && !conceptoTieneContratoLegacySuficiente(linea)
)

export const obtenerEsCombustibleMaestro = (articulo) => (
  typeof articulo?.extra?.es_combustible === 'boolean' ? articulo.extra.es_combustible : null
)

export default Object.freeze({
  prepararResolucionesEconomicas,
  confirmarPropuestaEconomica,
  materializarPropuestaEconomicaInequivoca,
})
