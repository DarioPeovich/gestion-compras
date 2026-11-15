import {
  catalogoTributarioContingencia,
  seleccionarRolContingencia,
  seleccionarTributoContingencia,
  validarTributosContingencia,
} from '../comprobantes/nuevoComprobanteContingencia.js'

// Review de Laboratorio 2 (COMPACTA_1 + PROMPT_3). Estado puro, sin React:
//  - arma la vista de lectura desde el DTO que ya produce el puente de hidratación y la ejecución COMPACTA_1 guardada;
//  - detecta los pendientes (tributos del pie sin identidad SES);
//  - aplica las decisiones del operador sobre ese mismo DTO, sin cambiar su contrato ni recalcular importes.
// No interpreta la factura, no calcula importes y no usa resultados V2.

export const CODIGO_TRIBUTO_REQUIERE_OPERADOR = 'TRIBUTO_REQUIERE_OPERADOR'

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const textoONull = (valor) => (valor == null || valor === '' ? null : String(valor))

export const CODIGO_TOTAL_CALCULADO = 'TOTAL_CALCULADO_NO_VERIFICADO'

export const decisionesIniciales = () => ({ tributos: {}, totalCalculadoConfirmado: false })

export const confirmarTotalCalculadoDecision = (decisiones, confirmado) => ({ ...decisiones, totalCalculadoConfirmado: confirmado === true })

// El documento no informa su total y el puente propuso uno calculado: hasta que el operador lo confirma no se continúa.
export const totalCalculadoSinConfirmar = (dto) => {
  const total = dto?.metadataDocumental?.totalCalculado
  return total != null && total.confirmadoPorOperador !== true
}

export const tributoSinIdentidad = (tributo) => !idPositivo(tributo?.tributoSesId) || !idPositivo(tributo?.tributosRolesID)

// Un residual de importe cero no es un tributo: no hay nada que identificar ni registrar (el puente puede emitirlo cuando el pie
// concilia exactamente).
const sinImporte = (tributo) => Number(tributo?.importe) === 0

// Los tributos del pie que el puente dejó sin tributo SES o sin rol: lo único que el operador debe resolver acá.
export const tributosPendientesDto = (dto) => (dto?.formulario?.tributosAdicionales ?? []).filter((tributo) => tributoSinIdentidad(tributo) && !sinImporte(tributo))

export const elegirTributoDecision = (decisiones, claveConcepto, valor) => ({
  ...decisiones,
  tributos: { ...decisiones.tributos, [claveConcepto]: { ...(decisiones.tributos[claveConcepto] ?? {}), tributoSesId: textoONull(valor) } },
})

export const elegirRolDecision = (decisiones, claveConcepto, valor) => ({
  ...decisiones,
  tributos: { ...decisiones.tributos, [claveConcepto]: { ...(decisiones.tributos[claveConcepto] ?? {}), tributosRolesID: textoONull(valor) } },
})

// DTO con las decisiones del operador. Mismo contrato de NuevoComprobante: sólo se completan campos que ya existen en
// `tributosAdicionales` (tributo y rol del catálogo) y se retiran los avisos / pendientes que esas decisiones resuelven.
export const aplicarDecisionesReviewLabo2 = (dto, decisiones = decisionesIniciales()) => {
  const catalogo = catalogoTributarioContingencia(dto.metadataDocumental)
  const resueltos = new Set()
  const tributosAdicionales = (dto.formulario.tributosAdicionales ?? []).filter((tributo) => {
    if (!(tributoSinIdentidad(tributo) && sinImporte(tributo))) return true
    resueltos.add(tributo.claveConcepto)
    return false
  }).map((tributo) => {
    const decision = decisiones?.tributos?.[tributo.claveConcepto]
    if (decision == null) return tributo
    const conTributo = seleccionarTributoContingencia(tributo, catalogo, decision.tributoSesId)
    const completo = seleccionarRolContingencia(conTributo, catalogo, decision.tributosRolesID)
    if (!tributoSinIdentidad(completo)) resueltos.add(tributo.claveConcepto)
    return completo
  })
  const pendientes = dto.metadataDocumental?.pendientesContingencia
  const sinPendientesResueltos = (lista) => (Array.isArray(lista) ? lista.filter((item) => !resueltos.has(item.claveConcepto)) : lista)
  const quedanSinResolver = tributosAdicionales.some((tributo) => tributoSinIdentidad(tributo))
  const totalCalculado = dto.metadataDocumental?.totalCalculado
  const totalConfirmado = totalCalculado != null && decisiones?.totalCalculadoConfirmado === true
  return {
    ...dto,
    formulario: { ...dto.formulario, tributosAdicionales },
    metadataDocumental: {
      ...dto.metadataDocumental,
      ...(totalCalculado == null ? {} : { totalCalculado: { ...totalCalculado, confirmadoPorOperador: totalConfirmado } }),
      pendientesContingencia: pendientes == null ? pendientes : { ...pendientes, pie: sinPendientesResueltos(pendientes.pie) },
    },
    advertencias: (dto.advertencias ?? [])
      .filter((advertencia) => advertencia.codigo !== CODIGO_TRIBUTO_REQUIERE_OPERADOR || quedanSinResolver)
      .map((advertencia) => (advertencia.codigo === CODIGO_TOTAL_CALCULADO && totalConfirmado
        ? { ...advertencia, mensaje: `${totalCalculado.etiqueta}: ${totalCalculado.valor}. Confirmado por el operador; sigue sin verificarse en el documento.` }
        : advertencia)),
  }
}

// Primer motivo que impide continuar, o null. Usa la misma validación de tributos que NuevoComprobante.
export const motivoBloqueoReview = (dto, decisiones) => {
  const aplicado = aplicarDecisionesReviewLabo2(dto, decisiones)
  if (totalCalculadoSinConfirmar(aplicado)) return `Confirmá el total calculado (${aplicado.metadataDocumental.totalCalculado.valor}): el documento no lo informa.`
  return validarTributosContingencia({
    tributosAdicionales: aplicado.formulario.tributosAdicionales,
    catalogo: catalogoTributarioContingencia(aplicado.metadataDocumental),
    pieOtros: aplicado.formulario.pieOtros,
  })
}

const numero = (valor) => (valor == null ? null : Number(valor))

// Vista de lectura. Los valores económicos son los originales de COMPACTA_1; el artículo SES, el PackCompra y los importes
// derivados salen del DTO ya hidratado (nada se recalcula acá).
export const construirVistaReview = ({ dto, fuente }) => {
  const observados = fuente?.entrada?.observadoEnDocumento?.renglones ?? []
  const economicos = new Map((fuente?.respuesta?.renglones ?? []).map((renglon) => [renglon.numeroLinea, renglon]))
  // Cada ítem materializado conserva el número de su renglón documental en su `_uid` (labo2-<renglón>-<n>): la correspondencia
  // no depende de posiciones, porque los conceptos fiscales del pie son renglones sin ítem.
  const itemsPorRenglon = new Map((dto.formulario.items ?? []).map((item) => [Number(/^labo2-(\d+)-/.exec(String(item?._uid ?? ''))?.[1]), item]))
  const fiscales = new Map((dto.metadataDocumental?.conceptosFiscalesLaboratorio2 ?? []).map((concepto) => [concepto.numeroLinea, concepto]))
  const comprobante = fuente?.entrada?.observadoEnDocumento?.comprobante ?? {}
  const renglones = observados.map((observado) => {
    const fiscal = fiscales.get(observado.numeroLinea) ?? null
    const item = itemsPorRenglon.get(observado.numeroLinea) ?? {}
    const economico = economicos.get(observado.numeroLinea) ?? {}
    const esFiscal = fiscal != null
    const esConcepto = esFiscal || observado.clasificacion === 'CONCEPTO'
    return {
      numeroLinea: observado.numeroLinea,
      esFiscal,
      importeFiscal: fiscal?.importe ?? null,
      claveConceptoFiscal: fiscal?.claveConcepto ?? null,
      esConcepto,
      codigoImpreso: observado.codigoImpreso ?? null,
      descripcionImpresa: observado.descripcionImpresa ?? null,
      cantidadImpresa: observado.cantidadImpresa ?? null,
      articulo: esConcepto ? null : { id: item.hfsql_articulos_id ?? null, codigo: item.articulo_codigo ?? item.cod_ses ?? null, descripcion: item.descripcion ?? null },
      packCompra: esConcepto ? null : (item.packCompra ?? null),
      cantidadFisica: economico.cantidadFisica ?? null,
      costoUnitarioFisico: economico.costoUnitarioFisico ?? null,
      netoLinea: economico.netoLinea ?? null,
      impuestoInterno: economico.impuestoInterno ?? null,
      alicuotaIva: numero(item.alicuota_iva),
      importeIva: numero(item.importe_iva),
      importeIcl: numero(item.importe_icl),
      importeIdc: numero(item.importe_idc),
      // Importes impresos tal como los devolvió la IA (concepto, columna y valor originales), sin reinterpretar.
      importesDocumentales: (economico.importesDocumentales ?? []).map(({ concepto, columna, valor }) => ({ concepto: concepto ?? null, columna: columna ?? null, valor: valor ?? null })),
      explicacion: economico.explicacion ?? '',
      incertidumbres: economico.incertidumbres ?? [],
    }
  })
  const incertidumbres = renglones.filter((renglon) => renglon.incertidumbres.length > 0)
  return {
    encabezado: {
      caso: fuente?.caso ?? dto.metadataDocumental?.casoLaboratorio2 ?? null,
      ejecucionId: fuente?.ejecucionId ?? dto.metadataDocumental?.ejecucionLaboratorio2 ?? null,
      modelo: fuente?.metricas?.modelo ?? null,
      razonamiento: fuente?.metricas?.razonamiento ?? null,
      tipoComprobante: comprobante.tipo ?? null,
      puntoVenta: dto.formulario.puntoVenta,
      numero: dto.formulario.nroComprobante,
      fecha: dto.formulario.fecha,
      proveedor: { id: dto.proveedor?.proveedorId ?? null, nombre: dto.proveedor?.ficha?.razon_social ?? dto.proveedor?.ficha?.nombre ?? null, cuit: dto.proveedor?.ficha?.cuit ?? null },
    },
    renglones,
    pie: {
      ivaFilas: (dto.formulario.ivaFilas ?? []).map((fila) => ({ alicuota: numero(fila.alicuota), base: numero(fila.base_imponible), importe: numero(fila.importe_iva) })),
      icl: numero(dto.formulario.pieOtros?.icl),
      idc: numero(dto.formulario.pieOtros?.idc),
      impuestoInterno: numero(dto.formulario.pieOtros?.imp_interno),
      totalDocumental: numero(dto.formulario.totalManual),
      totalCalculado: dto.metadataDocumental?.totalCalculado ?? null,
      observaciones: fuente?.respuesta?.observaciones ?? [],
    },
    advertencias: [
      ...(dto.advertencias ?? []).map((advertencia) => ({ codigo: advertencia.codigo, mensaje: advertencia.mensaje })),
      ...(incertidumbres.length > 0 ? [{ codigo: 'INCERTIDUMBRES', mensaje: `${incertidumbres.length} renglón(es) con incertidumbres informadas por la IA.` }] : []),
    ],
  }
}
