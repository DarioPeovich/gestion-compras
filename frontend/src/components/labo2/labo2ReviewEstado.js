import Decimal from 'decimal.js'

import {
  catalogoTributarioContingencia,
  seleccionarRolContingencia,
  seleccionarTributoContingencia,
  validarTributosContingencia,
} from '../comprobantes/nuevoComprobanteContingencia.js'

// Review de Laboratorio 2 (COMPACTA_1 histórica y COMPACTA_2 + PROMPT_7_VOCABULARIO). Estado puro, sin React:
//  - arma la vista de lectura desde el DTO que ya produce el puente de hidratación y la ejecución COMPACTA_1 guardada;
//  - detecta los pendientes (tributos del pie sin identidad SES);
//  - aplica las decisiones del operador sobre ese mismo DTO, sin cambiar su contrato ni recalcular importes.
// No interpreta la factura, no calcula importes y no usa resultados V2.

export const CODIGO_TRIBUTO_REQUIERE_OPERADOR = 'TRIBUTO_REQUIERE_OPERADOR'

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const textoONull = (valor) => (valor == null || valor === '' ? null : String(valor))

export const CODIGO_TOTAL_CALCULADO = 'TOTAL_CALCULADO_NO_VERIFICADO'
// Tolerancia de redondeo con la que el backend acepta la diferencia entre el total impreso y el reconstruido.
const TOLERANCIA_DIFERENCIA_TOTAL = 0.05

export const decisionesIniciales = () => ({ tributos: {}, totalCalculadoConfirmado: false })

// Cantidad física elegida por el operador para un renglón cuya cantidad Terra declaró incierta (PROMPT_8.2). Ninguna alternativa se elige por defecto.
export const elegirCantidadDecision = (decisiones, numeroLinea, interpretacion, cantidadFisica) => ({
  ...decisiones,
  cantidades: { ...(decisiones.cantidades ?? {}), [String(numeroLinea)]: { interpretacion, cantidadFisica: String(cantidadFisica) } },
})
export const quitarCantidadDecision = (decisiones, numeroLinea) => {
  const { [String(numeroLinea)]: _quitada, ...resto } = decisiones.cantidades ?? {} // eslint-disable-line no-unused-vars
  const { cantidades: _anterior, ...sinCantidades } = decisiones // eslint-disable-line no-unused-vars
  return Object.keys(resto).length === 0 ? sinCantidades : { ...sinCantidades, cantidades: resto }
}
// Alternativa elegida para un renglón incierto, o null si no hay elección válida (renglón sin decisión o decisión que no corresponde a ninguna alternativa).
const alternativaElegida = (incierto, decisiones) => {
  const decision = decisiones?.cantidades?.[String(incierto.numeroLinea)]
  if (decision == null) return null
  return incierto.alternativas.find((alternativa) => alternativa.interpretacion === decision.interpretacion && Number(alternativa.cantidadFisica) === Number(decision.cantidadFisica)) ?? null
}
// Renglones con cantidad incierta, cada uno con su elección vigente (null = pendiente).
export const cantidadesInciertas = (dto, decisiones) => (dto?.metadataDocumental?.incertidumbreCantidadLaboratorio2 ?? [])
  .map((incierto) => ({ ...incierto, elegida: alternativaElegida(incierto, decisiones) }))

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

// Un importe documental pendiente se clasifica de UNA sola forma: como otro tributo SES (tributo y rol del catálogo) o como IVA del
// comprobante (con su alícuota). Elegir una forma descarta la otra, de modo que nunca se incorpore a las dos.
const sinClave = (objeto, clave) => {
  if (objeto == null || !(clave in objeto)) return objeto
  const resto = { ...objeto }
  delete resto[clave]
  return resto
}
const sinIvaDe = (decisiones, claveConcepto) => (decisiones.iva == null || !(claveConcepto in decisiones.iva) ? decisiones : { ...decisiones, iva: sinClave(decisiones.iva, claveConcepto) })

export const elegirTributoDecision = (decisiones, claveConcepto, valor) => ({
  ...sinIvaDe(decisiones, claveConcepto),
  tributos: { ...decisiones.tributos, [claveConcepto]: { ...(decisiones.tributos[claveConcepto] ?? {}), tributoSesId: textoONull(valor) } },
})

export const elegirRolDecision = (decisiones, claveConcepto, valor) => ({
  ...sinIvaDe(decisiones, claveConcepto),
  tributos: { ...decisiones.tributos, [claveConcepto]: { ...(decisiones.tributos[claveConcepto] ?? {}), tributosRolesID: textoONull(valor) } },
})

// Alícuotas de IVA que el operador puede elegir: las de los artículos ya hidratados del comprobante (con su tipo de IVA SES y la base
// de sus renglones). No se consulta ningún catálogo nuevo ni se deduce ninguna alícuota.
export const alicuotasIvaDisponibles = (dto) => {
  const porAlicuota = new Map()
  for (const item of dto?.formulario?.items ?? []) {
    const alicuota = Number(item?.alicuota_iva)
    if (!(alicuota > 0) || item?.iva_tipo_id == null || item.iva_tipo_id === '') continue
    const actual = porAlicuota.get(alicuota) ?? { alicuota, ivaTipoId: item.iva_tipo_id, base: new Decimal(0) }
    actual.base = actual.base.plus(new Decimal(item.importe_linea ?? 0))
    porAlicuota.set(alicuota, actual)
  }
  return [...porAlicuota.values()].sort((a, b) => a.alicuota - b.alicuota)
}

// Clasifica el importe pendiente como IVA del comprobante con la alícuota elegida (decisión explícita del operador).
export const elegirIvaDecision = (decisiones, claveConcepto, alicuota) => {
  const texto = textoONull(alicuota)
  return {
    ...decisiones,
    tributos: sinClave(decisiones.tributos, claveConcepto),
    iva: texto == null ? sinClave(decisiones.iva, claveConcepto) : { ...(decisiones.iva ?? {}), [claveConcepto]: { alicuota: texto } },
  }
}
// Vuelve a clasificarlo como otro tributo (descarta la decisión de IVA).
export const quitarIvaDecision = (decisiones, claveConcepto) => sinIvaDe(decisiones, claveConcepto)
export const clasificadoComoIva = (decisiones, claveConcepto) => decisiones?.iva?.[claveConcepto] != null

// DTO con las decisiones del operador. Mismo contrato de NuevoComprobante: sólo se completan campos que ya existen en
// `tributosAdicionales` (tributo y rol del catálogo) y se retiran los avisos / pendientes que esas decisiones resuelven.
export const aplicarDecisionesReviewLabo2 = (dto, decisiones = decisionesIniciales()) => {
  const catalogo = catalogoTributarioContingencia(dto.metadataDocumental)
  const resueltos = new Set()
  // Importes pendientes que el operador clasificó explícitamente como IVA: se suman al detalle de IVA de su alícuota y NO quedan como
  // tributo. Sólo se aplica a un importe pendiente y a una alícuota que realmente tienen los artículos del comprobante.
  const alicuotas = alicuotasIvaDisponibles(dto)
  const ivaPorAlicuota = new Map()
  const tributosAdicionales = (dto.formulario.tributosAdicionales ?? []).filter((tributo) => {
    if (!(tributoSinIdentidad(tributo) && sinImporte(tributo))) {
      const clasificacion = tributoSinIdentidad(tributo) ? decisiones?.iva?.[tributo.claveConcepto] : null
      const disponible = clasificacion == null ? null : alicuotas.find((item) => String(item.alicuota) === String(clasificacion.alicuota))
      if (disponible == null) return true
      ivaPorAlicuota.set(disponible.alicuota, new Decimal(ivaPorAlicuota.get(disponible.alicuota) ?? 0).plus(new Decimal(tributo.importe)))
      resueltos.add(tributo.claveConcepto)
      return false
    }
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
  let ivaFilas = dto.formulario.ivaFilas
  for (const [alicuota, importeIva] of ivaPorAlicuota) {
    const filas = ivaFilas ?? []
    const existente = filas.findIndex((fila) => Number(fila.alicuota) === alicuota)
    if (existente >= 0) {
      ivaFilas = filas.map((fila, indice) => (indice === existente
        ? { ...fila, importe_iva: new Decimal(fila.importe_iva ?? 0).plus(importeIva).toDecimalPlaces(2).toNumber(), _importeEditado: true }
        : fila))
    } else {
      const disponible = alicuotas.find((item) => item.alicuota === alicuota)
      ivaFilas = [...filas, {
        _uid: `iva-labo2-clasificado-${alicuota}`, iva_tipo_id: disponible.ivaTipoId, alicuota, base_imponible: disponible.base.toNumber(),
        importe_iva: importeIva.toDecimalPlaces(2).toNumber(), _importeEditado: true,
      }]
    }
  }
  // PROMPT_8.2: cada renglón de cantidad incierta toma el ítem de la alternativa que el operador eligió; sin elección queda el valor provisional, marcado como pendiente.
  const inciertas = cantidadesInciertas(dto, decisiones)
  const items = inciertas.length === 0 ? dto.formulario.items : dto.formulario.items.map((item) => inciertas.find((incierta) => incierta.uid === item._uid)?.elegida?.item ?? item)
  return {
    ...dto,
    formulario: { ...dto.formulario, ...(items === dto.formulario.items ? {} : { items }), tributosAdicionales, ...(ivaFilas === dto.formulario.ivaFilas ? {} : { ivaFilas }) },
    metadataDocumental: {
      ...dto.metadataDocumental,
      ...(inciertas.length === 0 ? {} : { incertidumbreCantidadLaboratorio2: inciertas }),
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
  const sinElegir = cantidadesInciertas(aplicado, decisiones).filter((incierta) => incierta.elegida == null)
  if (sinElegir.length > 0) return `Elegí la cantidad física del renglón ${sinElegir.map((incierta) => incierta.numeroLinea).join(', ')}: la IA no pudo determinar si la cantidad documental son unidades o packs.`
  if (totalCalculadoSinConfirmar(aplicado)) return `Confirmá el total calculado (${aplicado.metadataDocumental.totalCalculado.valor}): el documento no lo informa.`
  // Una contradicción material entre lo que interpretó la IA y lo que se hidrata (el total impreso no cierra con el neto, el IVA y los
  // tributos del DTO) no se convierte en un DTO aparentemente válido: hasta que se resuelva no se continúa. Hasta la tolerancia de
  // redondeo del backend (0,05) la diferencia sólo se informa.
  // Una incertidumbre fiscal material (la IA entregó importes de un componente que no resolvió) no se resuelve por conciliación aritmética.
  const sinResolver = (aplicado.advertencias ?? []).find((advertencia) => advertencia.codigo === 'FISCAL_COMPONENTE_SIN_RESOLVER')
  if (sinResolver != null) return sinResolver.mensaje
  const diferencia = (aplicado.advertencias ?? []).find((advertencia) => advertencia.codigo === 'DIFERENCIA_TOTAL_DOCUMENTAL')
  if (diferencia != null && Math.abs(Number(diferencia.diferencia)) > TOLERANCIA_DIFERENCIA_TOTAL) {
    return `El total documental no cierra con lo hidratado (diferencia ${Math.abs(Number(diferencia.diferencia)).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}): ${diferencia.mensaje}`
  }
  return validarTributosContingencia({
    tributosAdicionales: aplicado.formulario.tributosAdicionales,
    catalogo: catalogoTributarioContingencia(aplicado.metadataDocumental),
    pieOtros: aplicado.formulario.pieOtros,
  })
}

const numero = (valor) => (valor == null ? null : Number(valor))

// ── Verificación de SES y pie fiscal (COMPACTA_2) ───────────────────────────────────────────────────────────────────────────────────
// Sólo presentación: la respuesta de la IA y los hallazgos de SES (analizarPieFiscal / revisarEstructuraCompacta2, calculados en el
// servidor) se muestran por separado y tal como llegaron. Nada se corrige, se oculta ni se recalcula acá.
const VERSION_FISCAL_EXPERIMENTAL_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1'
// FISCAL_EXPERIMENTAL_1 conserva COMPACTA_2 y agrega fiscalLinea (por renglón) y resultadoFiscal (pie final): la IA los entrega, SES los verifica y los transporta.
const VERSION_FISCAL_CLASIFICADO_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1'
// FISCAL_CLASIFICADO_1 (PROMPT_8.1) = FISCAL_EXPERIMENTAL_1 + tipoRenglon (por renglón) + numeroLineaOrigen (por percepción).
// FISCAL_INCERTIDUMBRE_1 (PROMPT_8.2) = FISCAL_CLASIFICADO_1 + alternativasCantidad por renglón: se presenta y se hidrata igual que 8.1.
const VERSION_FISCAL_INCERTIDUMBRE_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1'
export const esFiscalClasificado = (fuente) => fuente?.respuesta?.version === VERSION_FISCAL_CLASIFICADO_1 || fuente?.respuesta?.version === VERSION_FISCAL_INCERTIDUMBRE_1
export const esFiscalCompleto = (fuente) => fuente?.respuesta?.version === VERSION_FISCAL_EXPERIMENTAL_1 || esFiscalClasificado(fuente)
export const esCompacta2 = (fuente) => fuente?.respuesta?.version === 'LABORATORIO_2_RESPUESTA_COMPACTA_2' || esFiscalCompleto(fuente)

const importeHallazgo = (valor) => (valor == null ? '—' : Number(valor).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const rotulo = (hallazgo) => (hallazgo.etiqueta == null || hallazgo.etiqueta === '' ? 'un concepto del pie' : `«${hallazgo.etiqueta}»`)

// Texto de cada hallazgo de SES. Los códigos son los de analizarPieFiscal; uno desconocido se muestra con su código, sin suprimirlo.
export const describirHallazgoSes = (hallazgo) => {
  switch (hallazgo.codigo) {
    case 'CONCILIACION_PIE':
      return `El pie no concilia: el total impreso ${importeHallazgo(hallazgo.total)} difiere en ${importeHallazgo(hallazgo.diferencia)} de la suma de netos, IVA y tributos del pie (${importeHallazgo(hallazgo.componentes)}).`
    case 'IVA_INCOHERENTE':
      return `El IVA de ${rotulo(hallazgo)} (${importeHallazgo(hallazgo.importe)}) no coincide con base × alícuota (${importeHallazgo(hallazgo.importeEsperado)}).`
    case 'DUPLICACION_POSIBLE':
      return `${rotulo(hallazgo)} (${importeHallazgo(hallazgo.importe)}) podría estar duplicado: los renglones ya suman ${importeHallazgo(hallazgo.importeEnRenglones)} de impuestos internos.`
    case 'IMPORTE_NO_DETERMINADO':
      return `${rotulo(hallazgo)} debe registrarse pero la IA no determinó su importe.`
    case 'RELACION_INDETERMINADA':
      return `No se pudo establecer si ${rotulo(hallazgo)} ya está incluido en los renglones.`
    case 'FISCAL_COMPONENTES_INFORMADOS':
      return `El total de componentes que informó la IA (${importeHallazgo(hallazgo.informado)}) no coincide con la suma de sus propios componentes (${importeHallazgo(hallazgo.calculado)}).`
    case 'FISCAL_TOTAL_NO_CIERRA':
      return `El resultado fiscal de la IA no cierra con el total impreso ${importeHallazgo(hallazgo.total)}: los componentes suman ${importeHallazgo(hallazgo.componentes)} (diferencia ${importeHallazgo(hallazgo.diferencia)}).`
    case 'FISCAL_IVA_RENGLONES':
      return `El IVA por renglón que informó la IA (${importeHallazgo(hallazgo.renglones)}) difiere del IVA por alícuota del resultado fiscal (${importeHallazgo(hallazgo.canonico)}).`
    case 'FISCAL_IMPUESTO_RENGLONES':
      return `El ${hallazgo.impuesto === 'iclItc' ? 'ICL/ITC' : hallazgo.impuesto === 'idc' ? 'IDC' : 'impuesto interno (otros)'} por renglón (${importeHallazgo(hallazgo.renglones)}) difiere del importe del resultado fiscal (${importeHallazgo(hallazgo.canonico)}).`
    case 'FISCAL_COMPONENTE_SIN_RESOLVER':
      return `La IA no resolvió ${hallazgo.nombre ?? hallazgo.componente}, pero entregó importes de ese componente (${(hallazgo.evidencia ?? []).map((e) => `${e.fuente === 'fiscalLinea' ? `renglón ${e.numeroLinea}` : `pie «${e.etiqueta}»`} ${importeHallazgo(e.importe)}`).join(', ')}): queda pendiente de revisión.`
    case 'FISCAL_DIFERENCIA_INFORMADA':
      return `La diferencia con el total que informó la IA (${importeHallazgo(hallazgo.informada)}) no coincide con la calculada (${importeHallazgo(hallazgo.calculada)}).`
    case 'FISCAL_NETOS_SUMA_RENGLONES':
      return `La suma de netos de los renglones que declaró la IA (${importeHallazgo(hallazgo.declarada)}) no coincide con la suma real (${importeHallazgo(hallazgo.renglones)}).`
    case 'FISCAL_NETOS_VS_RENGLONES':
      return `Los netos del documento (${importeHallazgo(hallazgo.documento)}) difieren de la suma de netos de los renglones (${importeHallazgo(hallazgo.renglones)}).`
    case 'FISCAL_BASES_IVA_VS_NETO_GRAVADO':
      return `Las bases del IVA (${importeHallazgo(hallazgo.bases)}) difieren del neto gravado (${importeHallazgo(hallazgo.gravado)}).`
    case 'FISCAL_BASE_IVA_LINEA':
      return `La base del IVA del renglón ${hallazgo.numeroLinea} (${importeHallazgo(hallazgo.base)}) difiere de su neto (${importeHallazgo(hallazgo.neto)}).`
    case 'FISCAL_IVA_LINEA_INCOHERENTE':
      return `El IVA del renglón ${hallazgo.numeroLinea} (${importeHallazgo(hallazgo.importe)}) no coincide con base × alícuota (${importeHallazgo(hallazgo.esperado)}).`
    case 'FISCAL_IVA_ALICUOTA_INCOHERENTE':
      return `El IVA al ${hallazgo.alicuota} % (${importeHallazgo(hallazgo.importe)}) no coincide con base × alícuota (${importeHallazgo(hallazgo.esperado)}).`
    case 'FISCAL_IMPORTE_EN_RENGLONES':
      return `Lo que la IA declaró como suma en los renglones de ${hallazgo.impuesto} (${importeHallazgo(hallazgo.declarado)}) no coincide con la suma real (${importeHallazgo(hallazgo.renglones)}).`
    case 'FISCAL_IMPUESTO_INTERNO_LINEA':
      return `El impuesto interno del renglón ${hallazgo.numeroLinea} (${importeHallazgo(hallazgo.impuestoInterno)}) no coincide con su detalle ICL + IDC + otros (${importeHallazgo(hallazgo.detalle)}).`
    default:
      return `Hallazgo ${hallazgo.codigo}`
  }
}

// Conciliación de Fiscal completo: sale de verificarResultadoFiscal (total del documento contra la suma de sus componentes), no del pie por apariciones.
const conciliacionFiscalCompleto = (fiscal) => {
  if (fiscal?.total == null || fiscal.diferencia == null) return null
  return { total: fiscal.total, componentes: fiscal.componentes, diferencia: fiscal.diferencia, cierra: Math.abs(Number(fiscal.diferencia)) <= TOLERANCIA_DIFERENCIA_TOTAL }
}

export const construirVerificacionSes = (fuente) => {
  if (!esCompacta2(fuente)) return null
  const verificacion = fuente.verificacionSes ?? null
  return {
    estructura: verificacion?.estructura == null
      ? null
      : { valida: verificacion.estructura.valida === true, errores: verificacion.estructura.errores ?? [], cobertura: verificacion.estructura.cobertura ?? null },
    hallazgos: [...(verificacion?.pieFiscal?.hallazgos ?? []), ...(verificacion?.fiscalCompleto?.hallazgos ?? [])].map((hallazgo) => ({ ...hallazgo, mensaje: describirHallazgoSes(hallazgo) })),
    conciliacion: verificacion?.pieFiscal?.conciliacion ?? conciliacionFiscalCompleto(verificacion?.fiscalCompleto),
    disponible: verificacion != null,
  }
}

// Pie fiscal tal como lo interpretó la IA (COMPACTA_2): cada concepto con su clase, de dónde sale el importe y qué tratamiento propone.
export const construirPieFiscalIa = (fuente) => {
  const pie = esCompacta2(fuente) ? fuente.respuesta.pieFiscal : null
  if (pie == null) return null
  return {
    totalImpreso: pie.totalImpreso ?? null,
    origenTotal: pie.origenTotal ?? null,
    incertidumbres: pie.incertidumbres ?? [],
    conceptos: (pie.conceptos ?? []).map((concepto) => ({
      ordenAparicion: concepto.ordenAparicion ?? null,
      etiqueta: concepto.etiqueta ?? '',
      clase: concepto.clase ?? null,
      alicuota: concepto.alicuota ?? null,
      base: concepto.base ?? null,
      importe: concepto.importe ?? null,
      origenImporte: concepto.origenImporte ?? null,
      tratamiento: concepto.tratamiento ?? null,
      relacionConRenglones: concepto.relacionConRenglones ?? null,
      importeEnRenglones: concepto.importeEnRenglones ?? null,
      evidencia: concepto.evidencia ?? '',
    })),
  }
}

// Contexto comercial que el operador informó para ESTA consulta, con su procedencia (nunca un dato del proveedor).
export const construirContextoComercialReview = (fuente) => {
  const contexto = fuente?.contextoComercial ?? null
  if (contexto == null) return { informado: false, modalidadHabitual: null, observacion: null, procedencia: null }
  return {
    informado: true,
    modalidadHabitual: contexto.modalidadHabitual ?? null,
    observacion: contexto.observacion ?? null,
    procedencia: contexto.procedencia ?? null,
  }
}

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
  // El ítem del ingreso no lleva PackCompra: el que se muestra acá es el confirmado al interpretar.
  const packsConfirmados = new Map((fuente?.entrada?.confirmadoPorOperador?.renglones ?? []).map((renglon) => [renglon.numeroLinea, Number(renglon.packCompraConfirmadoRevision) || null]))
  const inciertasPorRenglon = new Map((dto.metadataDocumental?.incertidumbreCantidadLaboratorio2 ?? []).map((incierta) => [incierta.numeroLinea, incierta]))
  const todosLosRenglones = observados.map((observado) => {
    const fiscal = fiscales.get(observado.numeroLinea) ?? null
    const item = itemsPorRenglon.get(observado.numeroLinea) ?? {}
    const economico = economicos.get(observado.numeroLinea) ?? {}
    const esFiscal = fiscal != null
    const incierta = inciertasPorRenglon.get(observado.numeroLinea) ?? null
    const esConcepto = esFiscal || observado.clasificacion === 'CONCEPTO'
    return {
      numeroLinea: observado.numeroLinea,
      // FISCAL_CLASIFICADO_1: la clasificación que entregó Terra para el renglón (null en las demás interpretaciones).
      tipoRenglon: economico.tipoRenglon ?? null,
      esFiscal,
      importeFiscal: fiscal?.importe ?? null,
      claveConceptoFiscal: fiscal?.claveConcepto ?? null,
      esConcepto,
      codigoImpreso: observado.codigoImpreso ?? null,
      descripcionImpresa: observado.descripcionImpresa ?? null,
      cantidadImpresa: observado.cantidadImpresa ?? null,
      articulo: esConcepto ? null : { id: item.hfsql_articulos_id ?? null, codigo: item.articulo_codigo ?? item.cod_ses ?? null, descripcion: item.descripcion ?? null },
      packCompra: esConcepto ? null : (packsConfirmados.get(observado.numeroLinea) ?? null),
      // Cantidad incierta (PROMPT_8.2): hasta que el operador elija no se muestra una cantidad como si estuviera determinada.
      cantidadIncierta: incierta != null,
      cantidadPendiente: incierta != null && incierta.elegida == null,
      cantidadFisica: incierta == null ? economico.cantidadFisica ?? null : incierta.elegida?.cantidadFisica ?? null,
      costoUnitarioFisico: incierta == null ? economico.costoUnitarioFisico ?? null : incierta.elegida?.costoUnitarioFisico ?? null,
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
      // FISCAL_EXPERIMENTAL_1: el IVA y los impuestos del renglón tal como los informó la IA (con su origen), sin reinterpretar.
      fiscalLinea: economico.fiscalLinea ?? null,
    }
  })
  // Un renglón que Terra clasificó como PERCEPCION no es un renglón comercial: se presenta sólo en la sección fiscal (resultadoFiscalIa.percepciones).
  const renglones = esFiscalClasificado(fuente) ? todosLosRenglones.filter((renglon) => renglon.tipoRenglon !== 'PERCEPCION') : todosLosRenglones
  const incertidumbres = todosLosRenglones.filter((renglon) => renglon.incertidumbres.length > 0)
  const verificacionSes = construirVerificacionSes(fuente)
  return {
    encabezado: {
      caso: fuente?.caso ?? dto.metadataDocumental?.casoLaboratorio2 ?? null,
      ejecucionId: fuente?.ejecucionId ?? dto.metadataDocumental?.ejecucionLaboratorio2 ?? null,
      contrato: fuente?.contrato?.familia ?? (fuente?.respuesta?.version === 'LABORATORIO_2_RESPUESTA_COMPACTA_1' ? 'COMPACTA_1' : null),
      prompt: fuente?.contrato?.prompt ?? null,
      modelo: fuente?.metricas?.modelo ?? null,
      razonamiento: fuente?.metricas?.razonamiento ?? null,
      tipoComprobante: comprobante.tipo ?? null,
      puntoVenta: dto.formulario.puntoVenta,
      numero: dto.formulario.nroComprobante,
      fecha: dto.formulario.fecha,
      proveedor: { id: dto.proveedor?.proveedorId ?? null, nombre: dto.proveedor?.ficha?.razon_social ?? dto.proveedor?.ficha?.nombre ?? null, cuit: dto.proveedor?.ficha?.cuit ?? null },
    },
    renglones,
    // PROMPT_8.2: los renglones con cantidad incierta, con sus alternativas y la elección del operador (null = pendiente).
    cantidadesInciertas: (dto.metadataDocumental?.incertidumbreCantidadLaboratorio2 ?? []).map(({ numeroLinea, descripcion, netoLinea, alternativas, elegida }) => ({
      numeroLinea, descripcion, netoLinea, elegida: elegida == null ? null : { interpretacion: elegida.interpretacion, cantidadFisica: elegida.cantidadFisica },
      alternativas: alternativas.map(({ interpretacion, cantidadFisica, costoUnitarioFisico, explicacion }) => ({ interpretacion, cantidadFisica, costoUnitarioFisico, explicacion })),
    })),
    pieFiscalIa: construirPieFiscalIa(fuente),
    // FISCAL_EXPERIMENTAL_1: el pie económico final que entregó la IA (netos, IVA, impuestos, percepciones, total, representaciones repetidas y
    // conciliación), tal como llegó. Las representaciones repetidas son evidencia: no se suman.
    resultadoFiscalIa: esFiscalCompleto(fuente) ? (fuente.respuesta.resultadoFiscal ?? null) : null,
    verificacionSes,
    contextoComercial: construirContextoComercialReview(fuente),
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
      ...(verificacionSes == null ? [] : [
        ...(verificacionSes.hallazgos.length > 0 ? [{ codigo: 'VERIFICACION_SES_HALLAZGOS', mensaje: `La verificación de SES informa ${verificacionSes.hallazgos.length} hallazgo(s) sobre el pie fiscal: revisalos abajo; no se corrigieron.` }] : []),
        ...(verificacionSes.estructura?.valida === false ? [{ codigo: 'VERIFICACION_SES_ESTRUCTURA', mensaje: 'La estructura de la respuesta no pasó la verificación de SES.' }] : []),
      ]),
    ],
  }
}
