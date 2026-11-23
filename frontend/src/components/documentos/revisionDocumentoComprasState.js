import {
  CONCEPTOS_ESTRUCTURALES_PIE,
  construirConceptosPieFactura,
  importeDecimalPieRepresentable,
  importeMaterialPie,
  resolucionesPiePorClave,
} from '../../services/conceptosPieFactura.js'
import {
  CorreccionPieNoProyectableError,
  reconciliarProyeccionesPie,
  sincronizarCorreccionPie,
} from '../../services/sincronizacionPieDocumental.js'
import { decimalDesde, normalizarDecimalDocumental } from '../../utils/decimalDocumentos.js'
import {
  aplicarVistaDerivadaDescuentos,
  evaluarInterpretacionDescuentos,
  interpretacionDescuentosEstructuraValida,
  reglaPrecioCostoCanonicaDescuentos,
  reglaReferenciaDescuentoAsociado,
} from '../../utils/descuentosComercialesAbsorbidos.js'

export { CONCEPTOS_ESTRUCTURALES_PIE, construirConceptosPieFactura }
export { CorreccionPieNoProyectableError, reconciliarProyeccionesPie }
export { normalizarDecimalDocumental }

const ORIGENES_MAPPING_APRENDIDO = new Set([
  'CODIGO_PROVEEDOR',
  'DESCRIPCION_APRENDIDA',
])

const SEMANTICAS_ECONOMICAS_POR_CAMPO = Object.freeze({
  precioUnitarioLista: 'PRECIO_UNITARIO_LISTA',
  descuentoPorcentaje: 'DESCUENTO_PORCENTAJE',
  descuentoImporte: 'DESCUENTO_IMPORTE',
  precioUnitarioFinal: 'PRECIO_UNITARIO_FINAL',
  netoLinea: 'NETO_LINEA',
  importeTotalLinea: 'IMPORTE_TOTAL_LINEA',
  ivaAlicuota: 'IVA_ALICUOTA',
  ivaImporte: 'IVA_IMPORTE',
})

export const cambiarResolucionConceptoPieFactura = (estado, claveConcepto, resolucion) => {
  const resoluciones = resolucionesPiePorClave(estado.datosDraft)
  if (resolucion == null) resoluciones.delete(claveConcepto)
  else resoluciones.set(claveConcepto, structuredClone(resolucion))
  return {
    ...estado,
    datosDraft: {
      ...estado.datosDraft,
      resolucionesPieFactura: [...resoluciones.values()],
    },
    conciliacionEconomica: null,
  }
}

export const resolverTotalesEstructuralesClaros = (datos) => {
  const copia = structuredClone(datos)
  const resoluciones = resolucionesPiePorClave(copia)
  for (const concepto of construirConceptosPieFactura(copia)) {
    if (concepto.resolucion != null || concepto.semanticaOcr == null) continue
    resoluciones.set(concepto.claveConcepto, {
      claveConcepto: concepto.claveConcepto,
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: concepto.semanticaOcr,
      tributoSesId: null,
      tributosRolesID: null,
    })
  }
  copia.resolucionesPieFactura = [...resoluciones.values()]
  return copia
}

export const totalesComprobantePuedenAvanzar = (datos) => {
  const conceptos = construirConceptosPieFactura(datos)
  const claveTotal = 'ESTRUCTURAL:TOTAL_COMPROBANTE'
  const totalCanonico = conceptos.find((concepto) => concepto.claveConcepto === claveTotal)
  if (!totalCanonico || !importeDecimalPieRepresentable(totalCanonico.importe)) return false

  const resolucionTotal = totalCanonico.resolucion
  if (resolucionTotal?.tipoResolucion !== 'ESTRUCTURAL'
    || resolucionTotal.conceptoEstructural !== 'TOTAL_COMPROBANTE'
    || resolucionTotal.tributoSesId !== null
    || (Object.hasOwn(resolucionTotal, 'tributosRolesID')
      && resolucionTotal.tributosRolesID !== null)) return false

  const resolucionesTotal = (Array.isArray(datos?.resolucionesPieFactura)
    ? datos.resolucionesPieFactura : []).filter(
    (actual) => actual?.conceptoEstructural === 'TOTAL_COMPROBANTE',
  )
  if (resolucionesTotal.length !== 1
    || resolucionesTotal[0].claveConcepto !== claveTotal) return false

  return conceptos.every((concepto) => {
    if (!importeMaterialPie(concepto.importe)) return true
    const resolucion = concepto.resolucion
    if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') return true
    if (resolucion?.tipoResolucion === 'TRIBUTO_SES') {
      return Number.isSafeInteger(resolucion.tributoSesId) && resolucion.tributoSesId > 0
        && Number.isSafeInteger(resolucion.tributosRolesID) && resolucion.tributosRolesID > 0
    }
    if (resolucion?.tipoResolucion !== 'ESTRUCTURAL') return false
    return concepto.claveConcepto !== 'ESTRUCTURAL:TOTAL_COMPROBANTE'
      || resolucion.conceptoEstructural === 'TOTAL_COMPROBANTE'
  }) && pieObservadoPuedeAvanzar(datos)
}

// ── Conceptos impresos del pie (conceptosPieObservados) ─────────────────────────────────────
// Cada aparición con importe material debe quedar vinculada a un concepto resuelto del pie de
// Review o declararse información adicional. El vínculo es la decisión: la semántica OCR sólo
// alimenta una propuesta, y sólo cuando es inequívoca. Mismo contrato que valida el backend
// (backend/src/utils/decisionesInterpretacionRevision.js).
export const VINCULO_PIE_INFORMACION_ADICIONAL = 'INFORMACION_ADICIONAL'

const conceptoPieObservadoMaterial = (concepto) => (
  typeof concepto?.valorDecimal === 'string' && /[1-9]/.test(concepto.valorDecimal)
)
const etiquetaPieObservada = (concepto) => (
  typeof concepto?.etiquetaObservada === 'string' && concepto.etiquetaObservada.trim() !== ''
    ? concepto.etiquetaObservada.trim()
    : null
)
const etiquetaComparablePie = (valor) => (typeof valor === 'string' && valor.trim() !== ''
  ? valor.trim().toUpperCase() : null)
const idTributarioPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

const clasificacionVinculoPie = (vinculo, conceptosPorClave) => {
  if (vinculo === VINCULO_PIE_INFORMACION_ADICIONAL) {
    return { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null }
  }
  const resolucion = conceptosPorClave.get(vinculo)?.resolucion
  if (resolucion?.tipoResolucion === 'ESTRUCTURAL') {
    return {
      clasificacion: 'ESTRUCTURAL',
      conceptoEstructural: resolucion.conceptoEstructural,
      claveConcepto: vinculo,
    }
  }
  if (resolucion?.tipoResolucion === 'TRIBUTO_SES'
    && idTributarioPositivo(resolucion.tributoSesId)
    && idTributarioPositivo(resolucion.tributosRolesID)) {
    return { clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: vinculo }
  }
  if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') {
    return { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: vinculo }
  }
  return null
}

// Propuesta inequívoca de vínculo: una única aparición material con la semántica estructural X y
// un concepto ESTRUCTURAL:X; o, sin semántica, una única aparición y un único tributo de Review con
// la misma etiqueta (el mismo criterio que sincroniza correcciones del pie). Dos apariciones con
// la misma semántica o etiqueta no proponen nada: el operador decide cuál es cuál.
const proponerVinculoPieObservado = ({ observado, materiales, conceptos, conceptosPorClave }) => {
  if (typeof observado.semantica === 'string') {
    const clave = `ESTRUCTURAL:${observado.semantica}`
    const mismaSemantica = materiales.filter((actual) => actual.semantica === observado.semantica)
    return mismaSemantica.length === 1 && conceptosPorClave.has(clave) ? clave : null
  }
  const etiqueta = etiquetaComparablePie(observado.etiquetaObservada)
  if (etiqueta == null) return null
  const mismaEtiqueta = materiales.filter((actual) => actual.semantica == null
    && etiquetaComparablePie(actual.etiquetaObservada) === etiqueta)
  const tributos = conceptos.filter((concepto) => !concepto.claveConcepto.startsWith('ESTRUCTURAL:')
    && etiquetaComparablePie(concepto.codigoObservado ?? concepto.descripcionObservada) === etiqueta)
  return mismaEtiqueta.length === 1 && tributos.length === 1 ? tributos[0].claveConcepto : null
}

export const preguntasPieObservado = (datos) => {
  const observados = Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : []
  const materiales = observados.filter(conceptoPieObservadoMaterial)
  if (materiales.length === 0) return []
  const conceptos = construirConceptosPieFactura(datos)
  const conceptosPorClave = new Map(conceptos.map((concepto) => [concepto.claveConcepto, concepto]))
  const repeticiones = new Map()
  for (const observado of observados) {
    repeticiones.set(observado?.orden, (repeticiones.get(observado?.orden) ?? 0) + 1)
  }
  const decisiones = new Map(
    (datos?.interpretacionPieObservadoConfirmada?.conceptos ?? []).map((decision) => [decision.orden, decision]),
  )
  return [...materiales].sort((a, b) => a.orden - b.orden).map((observado) => {
    const etiquetaObservada = etiquetaPieObservada(observado)
    const identificable = Number.isSafeInteger(observado.orden) && observado.orden > 0
      && repeticiones.get(observado.orden) === 1
    // Una decisión previa sólo sigue vigente si se tomó sobre la misma etiqueta y su concepto existe.
    const previa = decisiones.get(observado.orden)
    const vinculoPrevio = previa?.claveConcepto ?? (previa?.clasificacion === 'INFORMACION_ADICIONAL'
      ? VINCULO_PIE_INFORMACION_ADICIONAL : null)
    const decision = identificable && previa && previa.etiquetaObservada === etiquetaObservada
      && (vinculoPrevio === VINCULO_PIE_INFORMACION_ADICIONAL || conceptosPorClave.has(vinculoPrevio))
      ? vinculoPrevio
      : null
    const propuesta = identificable
      ? proponerVinculoPieObservado({ observado, materiales, conceptos, conceptosPorClave })
      : null
    const vinculo = decision ?? propuesta
    const clasificacion = vinculo == null ? null : clasificacionVinculoPie(vinculo, conceptosPorClave)
    return {
      orden: observado.orden,
      etiquetaObservada,
      valorObservado: observado.valorObservado ?? null,
      valorDecimal: observado.valorDecimal,
      semanticaOcr: observado.semantica ?? null,
      propuesta,
      decidida: decision != null,
      vinculo,
      clasificacion,
      resuelta: identificable && etiquetaObservada != null && clasificacion != null,
    }
  })
}

export const pieObservadoPuedeAvanzar = (datos) => preguntasPieObservado(datos)
  .every((pregunta) => pregunta.resuelta)

// Registra la decisión del operador sobre una aparición impresa (vínculo = claveConcepto de Review,
// VINCULO_PIE_INFORMACION_ADICIONAL o null para volver a la propuesta). La clasificación definitiva
// se deriva de la resolución vinculada al confirmar.
export const decidirConceptoPieObservado = (estado, orden, vinculo) => {
  const datos = estado.datosDraft
  const observado = (datos.conceptosPieObservados ?? []).find((actual) => actual.orden === orden)
  const conceptosPorClave = new Map(
    construirConceptosPieFactura(datos).map((concepto) => [concepto.claveConcepto, concepto]),
  )
  const restantes = (datos.interpretacionPieObservadoConfirmada?.conceptos ?? [])
    .filter((decision) => decision.orden !== orden)
  const etiquetaObservada = etiquetaPieObservada(observado)
  const conceptos = vinculo == null || observado == null || etiquetaObservada == null ? restantes : [
    ...restantes,
    {
      orden,
      etiquetaObservada,
      ...(clasificacionVinculoPie(vinculo, conceptosPorClave) ?? {
        clasificacion: null,
        conceptoEstructural: null,
        claveConcepto: vinculo === VINCULO_PIE_INFORMACION_ADICIONAL ? null : vinculo,
      }),
    },
  ]
  return {
    ...estado,
    datosDraft: {
      ...datos,
      interpretacionPieObservadoConfirmada: {
        version: 1,
        conceptos: conceptos.sort((a, b) => a.orden - b.orden),
      },
    },
  }
}

// Contrato confirmado del pie observado: una entrada por aparición material, construida en una
// sola operación desde el estado efectivo (decisiones vigentes y propuestas aceptadas).
export const materializarPieObservadoConfirmado = (datos) => {
  const preguntas = preguntasPieObservado(datos)
  if (preguntas.length === 0) return null
  const pendiente = preguntas.find((pregunta) => !pregunta.resuelta)
  if (pendiente) {
    throw new RevisionDocumentoComprasStateError(
      `Indicá qué representa “${pendiente.etiquetaObservada ?? `concepto ${pendiente.orden}`}” en el pie del comprobante.`,
    )
  }
  return {
    version: 1,
    conceptos: preguntas.map((pregunta) => ({
      orden: pregunta.orden,
      etiquetaObservada: pregunta.etiquetaObservada,
      clasificacion: pregunta.clasificacion.clasificacion,
      conceptoEstructural: pregunta.clasificacion.conceptoEstructural,
      claveConcepto: pregunta.clasificacion.claveConcepto,
    })),
  }
}

export const actualizarProveedorExtraido = (datos, campo, valor) => ({
  ...datos,
  proveedorExtraido: {
    ...datos.proveedorExtraido,
    [campo]: valor == null || valor === '' ? null : String(valor),
  },
})

export const actualizarCuitDocumental = (datos, valor) => {
  const cuitObservado = valor == null || valor === '' ? null : String(valor)
  const digitos = cuitObservado?.replace(/\D/g, '') ?? ''
  return {
    ...datos,
    proveedorExtraido: {
      ...datos.proveedorExtraido,
      cuitObservado,
      cuit: digitos.length === 11 ? digitos : null,
    },
  }
}

export const actualizarValorEconomicoObservado = ({ datos, numeroLinea, ordenColumna, valor }) => {
  const valorObservado = valor == null || valor === '' ? null : String(valor)
  const valorDecimal = normalizarDecimalDocumental(valorObservado)
  return {
    ...datos,
    lineas: datos.lineas.map((linea) => linea.numeroLinea !== numeroLinea ? linea : ({
      ...linea,
      extraido: {
        ...linea.extraido,
        valoresEconomicosObservados: (linea.extraido.valoresEconomicosObservados ?? []).map(
          (observado) => observado.ordenColumna !== ordenColumna ? observado : ({
            ...observado,
            valorObservado,
            valorDecimal,
          }),
        ),
        valoresColumnasDetalleObservados: (
          linea.extraido.valoresColumnasDetalleObservados ?? []
        ).map((observado) => observado.ordenColumna !== ordenColumna ? observado : ({
          ...observado,
          valorObservado,
          valorDecimal,
        })),
      },
    })),
  }
}

// Una corrección de importe se propaga a las proyecciones normalizadas del pie; lanza
// CorreccionPieNoProyectableError si no puede hacerlo inequívocamente.
export const actualizarConceptoPieObservado = ({ datos, orden, campo, valor }) => {
  const valorNormalizado = valor == null || valor === '' ? null : String(valor)
  const anterior = (datos.conceptosPieObservados ?? []).find((concepto) => concepto.orden === orden)
  const valorDecimal = campo === 'valorObservado' ? normalizarDecimalDocumental(valorNormalizado) : null
  const proyectado = campo === 'valorObservado' && anterior
    ? sincronizarCorreccionPie({ datos, anterior, nuevoValor: valorDecimal })
    : datos
  return {
    ...proyectado,
    conceptosPieObservados: (datos.conceptosPieObservados ?? []).map((concepto) => {
      if (concepto.orden !== orden) return concepto
      if (campo === 'etiquetaObservada') return { ...concepto, etiquetaObservada: valorNormalizado }
      if (campo === 'valorObservado') {
        return { ...concepto, valorObservado: valorNormalizado, valorDecimal }
      }
      return concepto
    }),
  }
}

export const actualizarTotalExtraido = (datos, campo, valor) => ({
  ...datos,
  totalesExtraidos: {
    ...datos.totalesExtraidos,
    [campo]: valor == null || valor === '' ? null : String(valor),
  },
})

export const actualizarIvaExtraido = (datos, indice, campo, valor) => ({
  ...datos,
  ivaExtraido: (datos.ivaExtraido ?? []).map((fila, i) =>
    i === indice ? { ...fila, [campo]: valor == null || valor === '' ? null : String(valor) } : fila,
  ),
})

export const actualizarTributoGlobal = (datos, indice, campo, valor) => ({
  ...datos,
  tributosGlobalesExtraidos: (datos.tributosGlobalesExtraidos ?? []).map((fila, i) =>
    i === indice ? { ...fila, [campo]: valor == null || valor === '' ? null : String(valor) } : fila,
  ),
})

export const actualizarTributoTotalExtraido = (datos, indice, campo, valor) => ({
  ...datos,
  totalesExtraidos: {
    ...datos.totalesExtraidos,
    tributosTotalesExtraidos: ((datos.totalesExtraidos ?? {}).tributosTotalesExtraidos ?? [])
      .map((fila, i) =>
        i === indice ? { ...fila, [campo]: valor == null || valor === '' ? null : String(valor) } : fila,
      ),
  },
})

export const actualizarCampoExtraidoLinea = ({ datos, numeroLinea, campo, valor }) => {
  const valorNormalizado = valor == null || valor === '' ? null : String(valor)
  const semantica = SEMANTICAS_ECONOMICAS_POR_CAMPO[campo]
  const columna = semantica == null
    ? null
    : datos.estructuraColumnasEconomicas?.find((actual) => actual.semantica === semantica)

  return {
    ...datos,
    lineas: datos.lineas.map((linea) => {
      if (linea.numeroLinea !== numeroLinea) return linea
      const valoresEconomicosObservados = columna == null
        || !Array.isArray(linea.extraido.valoresEconomicosObservados)
        ? linea.extraido.valoresEconomicosObservados
        : linea.extraido.valoresEconomicosObservados.map((observado) => (
            observado.ordenColumna === columna.ordenColumna
              ? {
                  ...observado,
                  valorObservado: valorNormalizado,
                  valorDecimal: valorNormalizado,
                }
              : observado
          ))
      return {
        ...linea,
        extraido: {
          ...linea.extraido,
          [campo]: valorNormalizado,
          ...(valoresEconomicosObservados === undefined
            ? {}
            : { valoresEconomicosObservados }),
        },
      }
    }),
  }
}

export const MAESTRO_ARTICULO_PROVEEDOR_ESTADOS = Object.freeze({
  IDLE: 'IDLE',
  CARGANDO: 'CARGANDO',
  CARGADO: 'CARGADO',
  ERROR: 'ERROR',
})

export const COMPARACION_CODIGO_PROVEEDOR_ESTADOS = Object.freeze({
  SIN_CODIGO_DOCUMENTO: 'SIN_CODIGO_DOCUMENTO',
  COINCIDE: 'COINCIDE',
  DIFERENTE: 'DIFERENTE',
  RELACION_INEXISTENTE: 'RELACION_INEXISTENTE',
  MAESTRO_SIN_CODIGO: 'MAESTRO_SIN_CODIGO',
  MAESTRO_NO_DISPONIBLE: 'MAESTRO_NO_DISPONIBLE',
})

export const crearEstadoActualizacionArticuloProveedor = () => ({
  actualizarCodigoProveedor: false,
})

// Precedencia: DOCUMENTO_PERSISTIDO u OPERADOR > PERFIL_LOCAL (perfil aprendido del proveedor, resuelto
// por el backend) > DEFAULT_PROVEEDOR > sin resolución.
export const RESOLUCION_CANTIDAD_ORIGENES = Object.freeze({
  DOCUMENTO_PERSISTIDO: 'DOCUMENTO_PERSISTIDO',
  DEFAULT_PROVEEDOR: 'DEFAULT_PROVEEDOR',
  PERFIL_LOCAL: 'PERFIL_LOCAL',
  OPERADOR: 'OPERADOR',
})

export const RESOLUCION_PRESENTACION_ORIGENES = Object.freeze({
  COLUMNA_DOCUMENTO: 'COLUMNA_DOCUMENTO',
  MAESTRO_PROVEEDOR_ARTICULO: 'MAESTRO_PROVEEDOR_ARTICULO',
  OPERADOR: 'OPERADOR',
})

export const cantidadSesValida = (valor) => {
  if (typeof valor !== 'string') return false
  const coincidencia = /^(\d+)(?:\.(\d{1,6}))?$/.exec(valor.trim())
  if (!coincidencia || !/[1-9]/.test(valor)) return false
  return (coincidencia[1].replace(/^0+/, '') || '0').length <= 8
}

export const packCompraMaestroValido = (linea) => (
  linea.maestroArticuloProveedor?.relacionExiste === true
  && cantidadSesValida(String(linea.maestroArticuloProveedor.packCompra ?? ''))
)

// PackCompra 0 / vacío / nulo es PENDIENTE: el operador debe indicar UNIDADES (1) o PACK (N). Sin decisión no hay
// valor por omisión. Representación mínima sobre la decisión existente: UNIDADES = 1; PACK = decisión con otro valor o
// todavía sin completar; sin decisión = pendiente.
export const modoPackCompraRevision = (linea) => {
  const decision = linea.actualizacionArticuloProveedor
  if (decision?.usarPackCompra !== true) return null
  return cantidadSesValida(decision.packCompra) && decimalPositivoCanonico6(decision.packCompra) === '1.000000'
    ? 'UNIDADES'
    : 'PACK'
}

export const obtenerPackCompraEfectivo = (linea) => {
  const decision = linea.actualizacionArticuloProveedor
  if (decision?.usarPackCompra === true) {
    return cantidadSesValida(decision.packCompra) ? decision.packCompra : null
  }
  return packCompraMaestroValido(linea) ? linea.maestroArticuloProveedor.packCompra : null
}

export const decimalPositivoCanonico6 = (valor, fallback = null) => {
  if (!cantidadSesValida(String(valor ?? ''))) return fallback
  const [entera, fraccion = ''] = String(valor).trim().split('.')
  return `${entera.replace(/^0+/, '') || '0'}.${fraccion.padEnd(6, '0')}`
}

export const packVentaCanonico = (estadoLinea) => {
  const valor = estadoLinea?.maestroArticuloProveedor?.packCantidad
  const texto = String(valor ?? '0').trim()
  if (!/^\d+(?:\.\d{1,6})?$/.test(texto)) return null
  return /[1-9]/.test(texto) ? decimalPositivoCanonico6(texto) : '1.000000'
}

export const ordenColumnaUnidadesPorPresentacion = (datos) => {
  const columnas = (datos?.estructuraColumnasDetalle ?? []).filter(
    (columna) => columna?.semantica === 'UNIDADES_POR_PRESENTACION',
  )
  return columnas.length === 1 ? columnas[0].ordenColumna : null
}

const valorDetallePorOrden = (lineaDocumento, ordenColumna) => {
  if (!Number.isSafeInteger(ordenColumna)) return null
  const observado = lineaDocumento?.extraido?.valoresColumnasDetalleObservados
    ?.find((valor) => valor?.ordenColumna === ordenColumna)?.valorDecimal
  return decimalPositivoCanonico6(observado)
}

export const obtenerResolucionPresentacionEfectiva = ({
  lineaDocumento,
  estadoLinea,
  resolucionCantidadDocumento,
}) => {
  if (resolucionCantidadDocumento?.version !== 2
    || resolucionCantidadDocumento.semanticaCantidad !== 'PRESENTACION') return null
  const guardada = estadoLinea?.resolucionPresentacion
  if (guardada?.estado === 'CONFIRMADA'
    && decimalPositivoCanonico6(guardada.unidadesPorPresentacion) != null) {
    return {
      ...guardada,
      unidadesPorPresentacion: decimalPositivoCanonico6(guardada.unidadesPorPresentacion),
      packVenta: decimalPositivoCanonico6(guardada.packVenta, packVentaCanonico(estadoLinea)),
    }
  }
  const orden = resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion
  const documental = valorDetallePorOrden(lineaDocumento, orden)
  if (documental != null) {
    return {
      estado: 'CONFIRMADA',
      unidadesPorPresentacion: documental,
      packVenta: packVentaCanonico(estadoLinea),
      origen: RESOLUCION_PRESENTACION_ORIGENES.COLUMNA_DOCUMENTO,
    }
  }
  const maestro = packCompraMaestroValido(estadoLinea)
    ? decimalPositivoCanonico6(estadoLinea.maestroArticuloProveedor.packCompra)
    : null
  if (maestro != null) {
    return {
      estado: 'PROPUESTA',
      unidadesPorPresentacion: maestro,
      packVenta: packVentaCanonico(estadoLinea),
      origen: RESOLUCION_PRESENTACION_ORIGENES.MAESTRO_PROVEEDOR_ARTICULO,
    }
  }
  return {
    estado: 'AMBIGUA',
    unidadesPorPresentacion: null,
    packVenta: packVentaCanonico(estadoLinea),
    origen: null,
  }
}

export const confirmarPresentacionDesdeMaestro = (estado, numeroLinea) => {
  const lineaDocumento = estado.datosDraft.lineas.find(
    (linea) => linea.numeroLinea === numeroLinea,
  )
  const estadoLinea = estado.lineas[numeroLinea]
  const propuesta = obtenerResolucionPresentacionEfectiva({
    lineaDocumento,
    estadoLinea,
    resolucionCantidadDocumento: estado.resolucionCantidadDocumento,
  })
  if (propuesta?.estado !== 'PROPUESTA') return estado
  return {
    ...estado,
    lineas: {
      ...estado.lineas,
      [numeroLinea]: {
        ...estadoLinea,
        resolucionPresentacion: { ...propuesta, estado: 'CONFIRMADA' },
        resolucionCantidad: null,
        evaluacionCantidadKey: null,
      },
    },
  }
}

export const editarPresentacionOperador = (estado, numeroLinea, valor) => {
  const estadoLinea = estado.lineas[numeroLinea]
  if (estadoLinea == null) return estado
  return {
    ...estado,
    lineas: {
      ...estado.lineas,
      [numeroLinea]: {
        ...estadoLinea,
        resolucionPresentacion: {
          estado: cantidadSesValida(String(valor ?? '')) ? 'CONFIRMADA' : 'AMBIGUA',
          unidadesPorPresentacion: String(valor ?? ''),
          packVenta: packVentaCanonico(estadoLinea),
          origen: RESOLUCION_PRESENTACION_ORIGENES.OPERADOR,
        },
        resolucionCantidad: null,
        evaluacionCantidadKey: null,
      },
    },
  }
}

// Paso 5: si el operador ya fijó Pack Compra explícitamente (mismo gate que ya usa
// obtenerPackCompraEfectivo), la carga automática de la ficha proveedor-artículo no puede
// alterar el Pack Compra operacional de esa línea — no hay nada que esperar. En caso contrario,
// mientras esa carga no haya terminado (todavía no corresponde al proveedor/artículo vigente, o
// sigue IDLE/CARGANDO) el Pack Compra efectivo todavía puede cambiar.
export const cargaMaestroPuedeAlterarPackCompra = (linea, proveedorId) => {
  if (linea.tipoLinea !== 'ARTICULO' || linea.actualizacionArticuloProveedor?.usarPackCompra === true) {
    return false
  }
  const articuloId = linea.seleccionado?.articuloId
  if (!proveedorId || !articuloId) return false
  const maestro = linea.maestroArticuloProveedor
  const mismaConsulta = maestro?.proveedorId === proveedorId && maestro?.articuloId === articuloId
  return !mismaConsulta
    || maestro.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE
    || maestro.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO
}

export const algunaCargaMaestroPuedeAlterarPackCompra = (estado) => {
  const proveedorId = estado.proveedor.seleccionado?.id ?? null
  return Object.values(estado.lineas).some(
    (linea) => cargaMaestroPuedeAlterarPackCompra(linea, proveedorId),
  )
}

export const datosMaestrosArticulosSeleccionadosListos = (estado) => {
  const proveedorId = estado?.proveedor?.seleccionado?.id ?? null
  if (!proveedorId) return false

  return Object.values(estado.lineas ?? {}).every((linea) => {
    const articuloId = linea.seleccionado?.articuloId
    if (linea.tipoLinea !== 'ARTICULO' || !articuloId) return true
    const maestro = linea.maestroArticuloProveedor
    const correspondeSeleccion = maestro?.proveedorId === proveedorId
      && maestro?.articuloId === articuloId
    return correspondeSeleccion
      && maestro.estado === MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO
  })
}

export const cargasMaestrasSeleccionadasPendientes = (estado) => (
  !datosMaestrosArticulosSeleccionadosListos(estado)
)

export const entradaEvaluacionCantidad = (
  linea,
  estadoLinea,
  semanticaCantidad,
  resolucionCantidadDocumento = null,
) => {
  const resolucionPresentacion = obtenerResolucionPresentacionEfectiva({
    lineaDocumento: linea,
    estadoLinea,
    resolucionCantidadDocumento,
  })
  return {
    cantidadDocumental: linea.extraido.cantidad,
    semanticaCantidad,
    packVenta: estadoLinea.maestroArticuloProveedor.packCantidad,
    packCompra: obtenerPackCompraEfectivo(estadoLinea),
    unidadesPorPresentacion: resolucionPresentacion?.estado === 'CONFIRMADA'
      ? resolucionPresentacion.unidadesPorPresentacion : null,
    // El operador aporta el dato operacional faltante, sin crear una relación maestra.
    relacionProveedorDisponible: estadoLinea.maestroArticuloProveedor.relacionExiste === true
      || (estadoLinea.actualizacionArticuloProveedor.usarPackCompra === true
        && obtenerPackCompraEfectivo(estadoLinea) != null),
  }
}

export const claveEvaluacionCantidad = (
  linea,
  estadoLinea,
  semanticaCantidad,
  resolucionCantidadDocumento = null,
) => {
  const entrada = entradaEvaluacionCantidad(
    linea, estadoLinea, semanticaCantidad, resolucionCantidadDocumento,
  )
  return [
    entrada.semanticaCantidad,
    entrada.cantidadDocumental,
    entrada.packVenta,
    entrada.packCompra,
    entrada.unidadesPorPresentacion,
    entrada.relacionProveedorDisponible,
  ].join(':')
}

const actualizarDecisionPackCompra = (linea, packCompra) => {
  const mismaDecision = decimalComparable(packCompra)
    === decimalComparable(linea.actualizacionArticuloProveedor.packCompra)
  const decisionExplicita = mismaDecision && linea.packCompraDecisionExplicita === true
  return {
    ...linea,
    packCompraDecisionExplicita: decisionExplicita,
    actualizacionArticuloProveedor: {
      ...linea.actualizacionArticuloProveedor,
      packCompra,
      usarPackCompra: true,
      actualizarPackCompra: cantidadSesValida(packCompra)
        && (decisionExplicita
          ? linea.actualizacionArticuloProveedor.actualizarPackCompra === true
          : !packCompraMaestroValido(linea)
            || decimalComparable(packCompra) !== decimalComparable(linea.maestroArticuloProveedor.packCompra)),
    },
  }
}

// Compatibilidad con la transición V1 caracterizada. La UI productiva utiliza
// cambiarPackCompraRevision, que aplica invalidaciones según la semántica vigente.
export const editarPackCompra = (linea, packCompra) => ({
  ...actualizarDecisionPackCompra(linea, packCompra),
  resolucionCantidad: linea.resolucionCantidad?.origen === 'OPERADOR'
    ? linea.resolucionCantidad : null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
  evaluandoCantidad: false,
})

export const establecerActualizacionPackCompra = (linea, guardar) => ({
  ...linea,
  packCompraDecisionExplicita: true,
  actualizacionArticuloProveedor: {
    ...linea.actualizacionArticuloProveedor,
    actualizarPackCompra: guardar === true
      && linea.actualizacionArticuloProveedor.usarPackCompra === true
      && cantidadSesValida(linea.actualizacionArticuloProveedor.packCompra),
  },
})

const decimalComparable = (valor) => {
  const [entera, fraccion = ''] = String(valor).trim().split('.')
  return `${entera.replace(/^0+/, '') || '0'}.${fraccion.replace(/0+$/, '')}`
}

export const actualizacionProveedorParaPayload = (decision) => {
  const base = { actualizarCodigoProveedor: decision.actualizarCodigoProveedor === true }
  if (decision.usarPackCompra !== true || !cantidadSesValida(decision.packCompra)) return base
  const [entera, fraccion = ''] = decision.packCompra.trim().split('.')
  return {
    ...base,
    packCompra: `${entera.replace(/^0+/, '') || '0'}.${fraccion.padEnd(6, '0')}`,
    usarPackCompra: true,
    actualizarPackCompra: decision.actualizarPackCompra === true,
  }
}

const decimalCanonico = (valor) => {
  if (!cantidadSesValida(valor)) return null
  const [entera, fraccion = ''] = valor.trim().split('.')
  return `${entera.replace(/^0+/, '') || '0'}.${fraccion.padEnd(6, '0')}`
}

export const puedeConfirmarCambiosRevision = ({
  revisionPersistida,
  semanticaCantidadModificada,
  cantidadSesModificada,
  articuloModificado,
  datosExtraidosModificados,
  economiaModificada,
  economiaPendienteDePersistir,
  pieFacturaModificado,
}) => !revisionPersistida || semanticaCantidadModificada || cantidadSesModificada
  || articuloModificado === true || datosExtraidosModificados === true
  || economiaModificada === true || economiaPendienteDePersistir === true
  || pieFacturaModificado === true

export const aplicarEvaluacionCantidad = (estadoLinea, resolucionCantidad, evaluacionKey) => {
  if (
    estadoLinea.resolucionCantidad?.estado === 'CONFIRMADA'
    || estadoLinea.resolucionCantidad?.origen === 'OPERADOR'
  ) return estadoLinea
  return {
    ...estadoLinea,
    resolucionCantidad,
    evaluacionCantidadKey: evaluacionKey,
    evaluandoCantidad: false,
    errorCantidad: '',
  }
}

export const editarCantidadSes = (estadoLinea, cantidadSesConfirmada) => ({
  ...estadoLinea,
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: estadoLinea.resolucionCantidad?.cantidadSesPropuesta ?? null,
    cantidadSesConfirmada,
    origen: 'OPERADOR',
    motivo: null,
  },
  evaluandoCantidad: false,
  errorCantidad: '',
})

export const resolucionCantidadConfirmable = (resolucion) => {
  if (resolucion?.estado === 'PROPUESTA' && cantidadSesValida(resolucion.cantidadSesPropuesta)) {
    return {
      ...resolucion,
      estado: 'CONFIRMADA',
      cantidadSesConfirmada: resolucion.cantidadSesPropuesta,
    }
  }
  if (resolucion?.estado === 'CONFIRMADA' && cantidadSesValida(resolucion.cantidadSesConfirmada)) {
    return { ...resolucion }
  }
  return null
}

const semanticaCantidadValida = (valor) => (
  ['UNIDADES', 'PACK', 'PRESENTACION', 'OTRA'].includes(valor)
)

const crearResolucionCantidadInicial = (datos, proveedor) => {
  const persistida = datos.resolucionCantidadDocumento?.semanticaCantidad
  if (semanticaCantidadValida(persistida)) {
    return {
      ...(datos.resolucionCantidadDocumento?.version === 2
        ? {
            version: 2,
            ordenColumnaUnidadesPorPresentacion:
              datos.resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion ?? null,
          }
        : {}),
      semanticaCantidad: persistida,
      guardarComoDefaultProveedor: false,
      origen: RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    }
  }
  const proveedorDefault = proveedor?.semanticaCantidadDefault
  return semanticaCantidadValida(proveedorDefault)
    ? {
        semanticaCantidad: proveedorDefault,
        guardarComoDefaultProveedor: false,
        origen: RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR,
      }
    : null
}

const cantidadEsOverrideOperador = (linea) => (
  linea.resolucionCantidad?.estado === 'CONFIRMADA'
  && linea.resolucionCantidad.origen === 'OPERADOR'
)

const invalidarCantidadDerivada = (linea) => linea.tipoLinea !== 'ARTICULO'
  || cantidadEsOverrideOperador(linea)
  ? linea
  : {
      ...linea,
      resolucionCantidad: null,
      evaluacionCantidadKey: null,
      evaluacionCantidadRequestId: null,
      evaluandoCantidad: false,
      errorCantidad: '',
    }

const invalidarEconomiaDerivadaDeCantidad = (datos) => ({
  ...datos,
  lineas: datos.lineas.map((linea) => {
    if (linea.tipoLinea !== 'ARTICULO' || linea.resolucionEconomica == null) return linea
    const actualizada = { ...linea }
    delete actualizada.resolucionEconomica
    return actualizada
  }),
})

// Fija la resolución de cantidad del documento con las invalidaciones derivadas de cambiar su semántica
// (Cantidad SES, presentaciones y economía se recalculan). El ORIGEN es el de la resolución recibida:
// OPERADOR (cambiarSemanticaCantidadDocumento) o PERFIL_LOCAL (aplicarInterpretacionPerfilRevision).
const fijarResolucionCantidadDocumento = (estado, resolucionCantidadDocumento) => {
  const { semanticaCantidad } = resolucionCantidadDocumento
  return {
  ...estado,
  resolucionCantidadDocumento,
  lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
    numero,
    linea.tipoLinea !== 'ARTICULO' ? linea : {
      ...invalidarCantidadDerivada(linea),
      ...(semanticaCantidad === 'PACK' ? {} : {
        resolucionCantidad: null,
        evaluacionCantidadKey: null,
      }),
      ...(semanticaCantidad === 'PRESENTACION'
        ? {} : { resolucionPresentacion: null }),
    },
  ])),
  datosDraft: invalidarEconomiaDerivadaDeCantidad(estado.datosDraft),
  propuestasEconomicas: [],
  conciliacionEconomica: null,
  }
}

export const cambiarSemanticaCantidadDocumento = (estado, semanticaCantidad) => fijarResolucionCantidadDocumento(
  estado,
  semanticaCantidad === 'PACK'
    ? {
        semanticaCantidad,
        guardarComoDefaultProveedor: false,
        origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
      }
    : {
        version: 2,
        semanticaCantidad,
        ordenColumnaUnidadesPorPresentacion: semanticaCantidad === 'PRESENTACION'
          ? ordenColumnaUnidadesPorPresentacion(estado.datosDraft)
          : null,
        origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
      },
)

// Cantidad del perfil aprendido (interpretacionPerfil.cantidad de GET /revision): resolución v2 con origen
// PERFIL_LOCAL, sin inferir nada (la columna de unidades por presentación es exactamente la enviada) y
// sólo si es coherente con el documento. null si no es válida (no se aplica nada).
const resolucionCantidadDelPerfil = (datos, cantidad) => {
  if (cantidad == null || typeof cantidad !== 'object') return null
  const { semanticaCantidad, ordenColumnaUnidadesPorPresentacion: orden } = cantidad
  if (!['UNIDADES', 'PRESENTACION', 'OTRA'].includes(semanticaCantidad)) return null
  if (semanticaCantidad === 'PRESENTACION') {
    const existe = Number.isSafeInteger(orden) && orden > 0
      && columnasDetalleIdentificables(datos).some((columna) => columna.ordenColumna === orden)
    if (!existe) return null
  } else if (orden !== null) {
    return null
  }
  return {
    version: 2,
    semanticaCantidad,
    ordenColumnaUnidadesPorPresentacion: semanticaCantidad === 'PRESENTACION' ? orden : null,
    origen: RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL,
  }
}

export const seleccionarSemanticaCantidadLocal = cambiarSemanticaCantidadDocumento

export const establecerRecordarSemanticaCantidadLocal = (estado, recordar) => ({
  ...estado,
  resolucionCantidadDocumento: estado.resolucionCantidadDocumento == null
    ? null
    : estado.resolucionCantidadDocumento.version === 2
      ? estado.resolucionCantidadDocumento
    : {
        ...estado.resolucionCantidadDocumento,
        guardarComoDefaultProveedor: recordar === true,
      },
})

export const continuarRevisionDocumentoCompras = async ({
  puedeContinuarIngreso,
  confirmarRevision,
  recargarRevision,
  navegarIngreso,
}) => {
  if (!puedeContinuarIngreso) {
    const resultado = await confirmarRevision()
    if (!resultado) return false
    if (resultado.listoParaRegistrar === false) {
      await recargarRevision()
      return false
    }
  }
  navegarIngreso()
  return true
}

const DESTINOS_TRIBUTARIOS = ['IMP_INTERNO', 'ICL', 'IDC']
export const MAGNITUDES_TRIBUTO_LINEA = Object.freeze([
  'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA',
])
const CAMPOS_TRIBUTARIOS = {
  IMP_INTERNO: 'impInterno',
  ICL: 'icl',
  IDC: 'idc',
}

export const columnasEconomicasRevision = (datos) => (
  Array.isArray(datos?.estructuraColumnasEconomicas)
    ? datos.estructuraColumnasEconomicas
      .filter((columna) => typeof columna?.encabezadoObservado === 'string'
        && columna.encabezadoObservado.length > 0)
      .map((columna) => ({
        ordenColumna: columna.ordenColumna,
        encabezado: columna.encabezadoObservado,
        semantica: columna.semantica ?? null,
        clasificacionSemantica: columna.clasificacionSemantica ?? null,
        fundamento: columna.fundamento ?? null,
      }))
    : []
)

export const columnasCalculadoraPrecio = (datos) => {
  const columnas = columnasEconomicasRevision(datos)
  const cantidadesPorEncabezado = new Map()
  for (const columna of columnas) {
    cantidadesPorEncabezado.set(
      columna.encabezado,
      (cantidadesPorEncabezado.get(columna.encabezado) ?? 0) + 1,
    )
  }
  const ordenesConValor = new Set(
    (datos?.lineas ?? [])
      .filter((linea) => linea?.tipoLinea === 'ARTICULO')
      .flatMap((linea) => linea?.extraido?.valoresEconomicosObservados ?? [])
      .filter((valor) => valor?.valorDecimal != null && String(valor.valorDecimal).trim() !== '')
      .map((valor) => valor.ordenColumna),
  )
  return columnas.filter((columna) => cantidadesPorEncabezado.get(columna.encabezado) === 1
    && ordenesConValor.has(columna.ordenColumna))
}

// Paso 2 del Wizard: TODAS las columnas del detalle (económicas y no económicas), ordenadas por
// ordenColumna. Documentos históricos sin estructuraColumnasDetalle devuelven [] — Paso 2 debe
// mostrar un mensaje, no reconstruir nada desde estructuraColumnasEconomicas ni campos planos.
export const columnasDetalleRevision = (datos) => (
  Array.isArray(datos?.estructuraColumnasDetalle)
    ? datos.estructuraColumnasDetalle
      .filter((columna) => Number.isInteger(columna?.ordenColumna))
      .map((columna) => ({
        ordenColumna: columna.ordenColumna,
        encabezado: typeof columna.encabezadoObservado === 'string'
          && columna.encabezadoObservado.trim().length > 0
          ? columna.encabezadoObservado
          : 'Columna sin título',
        semantica: columna.semantica ?? null,
      }))
      .sort((a, b) => a.ordenColumna - b.ordenColumna)
    : []
)

const ETIQUETAS_SEMANTICA_COLUMNA_DETALLE = Object.freeze({
  CODIGO: 'Código',
  CANTIDAD: 'Cantidad',
  DESCRIPCION: 'Descripción',
  UNIDAD: 'Unidad',
  UNIDADES_POR_PRESENTACION: 'Unidades por Presentación (Pack)',
  PRECIO_UNITARIO_LISTA: 'Precio unitario',
  DESCUENTO_PORCENTAJE: 'Bonificación / descuento %',
  DESCUENTO_IMPORTE: 'Bonificación / descuento',
  // Compatibilidad con documentos y propuestas anteriores. En Review ambas claves describen
  // una columna de precio impresa; la relación con descuentos se resuelve en Precio de costo.
  PRECIO_UNITARIO_FINAL: 'Precio unitario',
  NETO_LINEA: 'Importe neto',
  IMPORTE_TOTAL_LINEA: 'Importe total',
  IVA_ALICUOTA: 'Alícuota IVA',
  IVA_IMPORTE: 'Importe IVA',
  TRIBUTO_LINEA: 'Impuesto / tributo',
})

export const etiquetaSemanticaColumnaDetalle = (semantica) => (
  semantica === 'NO_APLICA'
    ? 'No se utiliza'
    : ETIQUETAS_SEMANTICA_COLUMNA_DETALLE[semantica] ?? 'Sin interpretar'
)

// Mismas semánticas que ETIQUETAS_SEMANTICA_COLUMNA_DETALLE, en el mismo orden, para poblar
// el selector de "Cambiar"/"Indicar qué representa" sin exponer el enum interno al operador.
export const OPCIONES_SEMANTICA_COLUMNA_DETALLE = Object.freeze(
  [
    ...Object.entries(ETIQUETAS_SEMANTICA_COLUMNA_DETALLE)
      .filter(([semantica]) => semantica !== 'PRECIO_UNITARIO_FINAL')
      .map(([semantica, etiqueta]) => ({ semantica, etiqueta })),
    { semantica: 'NO_APLICA', etiqueta: 'No utilizar esta columna' },
  ],
)

const columnaDetalleResuelta = (semantica) => (
  semantica === 'NO_APLICA'
  || Object.hasOwn(ETIQUETAS_SEMANTICA_COLUMNA_DETALLE, semantica ?? '')
)

const FUNDAMENTO_COLUMNA_NO_APLICA = 'El operador indicó no utilizar esta columna.'

const decimalesObservadosColumna = (datos, ordenColumna) => (
  [...new Set((datos?.lineas ?? [])
    .filter((linea) => linea?.tipoLinea === 'ARTICULO')
    .map((linea) => {
      const detalle = linea?.extraido?.valoresColumnasDetalleObservados
        ?.find((valor) => valor?.ordenColumna === ordenColumna)?.valorDecimal
      return detalle ?? linea?.extraido?.valoresEconomicosObservados
        ?.find((valor) => valor?.ordenColumna === ordenColumna)?.valorDecimal
    })
    .filter((valor) => typeof valor === 'string' && valor.length > 0))]
)

const posibleAlicuotaIva = (datos, columna) => {
  const columnaEconomica = datos?.estructuraColumnasEconomicas
    ?.find((actual) => actual.ordenColumna === columna.ordenColumna)
  const conservaCasoAmbiguo = columnaEconomica?.semantica === null
    && columnaEconomica?.fundamento === FUNDAMENTO_COLUMNA_NO_APLICA
  if (!['DESCUENTO_PORCENTAJE', 'IVA_ALICUOTA'].includes(columnaEconomica?.semantica)
    && !conservaCasoAmbiguo) return null
  const valores = decimalesObservadosColumna(datos, columna.ordenColumna)
  if (valores.length !== 1) return null
  const alicuotas = new Set((datos?.ivaExtraido ?? []).map((iva) => iva?.alicuota).filter(Boolean))
  return alicuotas.has(valores[0]) ? valores[0] : null
}

// Aplica las decisiones del operador (indexadas por ordenColumna) sobre la propuesta de OCR.
// "Aceptar" y "Cambiar" escriben la misma decisión; la vista mantiene un índice local y el draft
// conserva tanto la semántica efectiva como el marcador explícito para reconstruirla al reabrir.
//
// Una propuesta OCR visible NO es, por sí sola, una confirmación del operador: hasta que exista
// una decisión, la columna NO se considera resuelta aunque OCR ya haya identificado su semántica
// (aceptada/aprendida es lo que habilita avanzar, no la sola presencia de una propuesta).
// aprendida: la decisión vigente la materializó Review desde el perfil LOCAL aprendido del proveedor
// (aplicarInterpretacionPerfilRevision, con origen PERFIL_LOCAL); una edición posterior del operador
// la vuelve una decisión del operador.
export const preguntasColumnasDetalle = (datos, decisiones = {}) => {
  const decisionesPersistidas = Object.fromEntries(
    (datos?.interpretacionColumnasDetalleConfirmada?.columnas ?? []).map((columna) => [
      columna.ordenColumna,
      { semantica: columna.semantica },
    ]),
  )
  const decisionesEfectivas = { ...decisionesPersistidas, ...(decisiones ?? {}) }
  return columnasDetalleRevision(datos).map((columna) => {
    const decidida = Object.hasOwn(decisionesEfectivas, columna.ordenColumna)
    const ivaPosible = posibleAlicuotaIva(datos, columna)
    const columnaEconomica = datos?.estructuraColumnasEconomicas
      ?.find((actual) => actual.ordenColumna === columna.ordenColumna)
    const noAplicaPersistido = columnaEconomica?.semantica === null
      && columnaEconomica?.fundamento === FUNDAMENTO_COLUMNA_NO_APLICA
    const semanticaPropuesta = noAplicaPersistido
      ? 'NO_APLICA'
      : ivaPosible ? null : columna.semantica
    const semantica = decidida
      ? decisionesEfectivas[columna.ordenColumna]?.semantica ?? null
      : semanticaPropuesta
    const origen = !decidida ? 'OCR'
      : decisionesEfectivas[columna.ordenColumna]?.origen === ORIGEN_DECISION_PERFIL_LOCAL ? ORIGEN_DECISION_PERFIL_LOCAL : 'OPERADOR'
    const aprendida = origen === ORIGEN_DECISION_PERFIL_LOCAL
    const decisionTributaria = decisionesEfectivas[columna.ordenColumna]?.tributo ?? null
    const tributoResuelto = semantica !== 'TRIBUTO_LINEA'
      || (DESTINOS_TRIBUTARIOS.includes(decisionTributaria?.destino)
        && MAGNITUDES_TRIBUTO_LINEA.includes(decisionTributaria?.magnitud))
    const requiereDecision = semanticaPropuesta == null
      || ivaPosible != null
      || ['UNIDADES_POR_PRESENTACION', 'TRIBUTO_LINEA'].includes(semanticaPropuesta)
    return {
      ordenColumna: columna.ordenColumna,
      encabezado: ivaPosible ? 'Valor sin título' : columna.encabezado,
      semantica,
      origen,
      aceptada: decidida,
      aprendida,
      resuelta: decidida && columnaDetalleResuelta(semantica) && tributoResuelto,
      requiereDecision,
      decisionTributaria,
      valoresObservados: decimalesObservadosColumna(datos, columna.ordenColumna),
      sugerencia: ivaPosible ? 'IVA_ALICUOTA' : null,
      mensajeSugerencia: ivaPosible
        ? `En todas las líneas aparece ${ivaPosible} y coincide con el resumen fiscal.`
        : null,
    }
  })
}

const CAMPO_LINEA_POR_SEMANTICA = Object.freeze({
  PRECIO_UNITARIO_LISTA: 'precioUnitarioLista',
  DESCUENTO_PORCENTAJE: 'descuentoPorcentaje',
  DESCUENTO_IMPORTE: 'descuentoImporte',
  PRECIO_UNITARIO_FINAL: 'precioUnitarioFinal',
  NETO_LINEA: 'netoLinea',
  IMPORTE_TOTAL_LINEA: 'importeTotalLinea',
  IVA_ALICUOTA: 'ivaAlicuota',
  IVA_IMPORTE: 'ivaImporte',
})

export const reinterpretarColumnaDetalle = (datos, ordenColumna, semantica) => {
  const columnaAnterior = datos?.estructuraColumnasEconomicas
    ?.find((columna) => columna.ordenColumna === ordenColumna)
  const campoAnterior = CAMPO_LINEA_POR_SEMANTICA[columnaAnterior?.semantica]
  const noAplica = semantica === 'NO_APLICA'
  const semanticaPersistida = noAplica ? null : semantica
  const campoNuevo = CAMPO_LINEA_POR_SEMANTICA[semanticaPersistida]
  const columnasConfirmadas = new Map(
    (datos.interpretacionColumnasDetalleConfirmada?.columnas ?? [])
      .map((columna) => [columna.ordenColumna, columna]),
  )
  columnasConfirmadas.set(ordenColumna, { ordenColumna, semantica })
  return {
    ...datos,
    interpretacionColumnasDetalleConfirmada: {
      version: 1,
      columnas: [...columnasConfirmadas.values()].sort(
        (izquierda, derecha) => izquierda.ordenColumna - derecha.ordenColumna,
      ),
    },
    estructuraColumnasDetalle: (datos.estructuraColumnasDetalle ?? []).map((columna) => (
      columna.ordenColumna === ordenColumna
        ? { ...columna, semantica: semanticaPersistida }
        : columna
    )),
    estructuraColumnasEconomicas: (datos.estructuraColumnasEconomicas ?? []).map((columna) => (
      columna.ordenColumna === ordenColumna
        ? {
          ...columna,
          semantica: semanticaPersistida,
          clasificacionSemantica: noAplica ? 'AMBIGUA' : 'INFERIDA_DOCUMENTO',
          fundamento: noAplica
            ? FUNDAMENTO_COLUMNA_NO_APLICA
            : 'Interpretación confirmada por el operador durante la revisión.',
        }
        : columna
    )),
    lineas: (datos.lineas ?? []).map((linea) => {
      const valorDetalle = linea?.extraido?.valoresColumnasDetalleObservados
        ?.find((observado) => observado.ordenColumna === ordenColumna)?.valorDecimal
      const valor = valorDetalle ?? linea?.extraido?.valoresEconomicosObservados
        ?.find((observado) => observado.ordenColumna === ordenColumna)?.valorDecimal ?? null
      return {
        ...linea,
        extraido: {
          ...linea.extraido,
          ...(campoAnterior && campoAnterior !== campoNuevo ? { [campoAnterior]: null } : {}),
          ...(campoNuevo ? { [campoNuevo]: valor } : {}),
        },
      }
    }),
  }
}

// Documento histórico sin estructuraColumnasDetalle → columnasDetalleRevision devuelve [] →
// every() sobre un array vacío es true: nunca bloquea Siguiente, sin necesidad de un caso
// especial.
export const columnasDetallePuedenAvanzar = (datos, decisiones = {}) => (
  preguntasColumnasDetalle(datos, decisiones).every(
    (pregunta) => !pregunta.requiereDecision || pregunta.resuelta,
  )
)

// Columnas que pueden identificarse fuera de su posición: orden válido y encabezado observado.
// Una columna anónima nunca se materializa como decisión confirmada.
export const columnasDetalleIdentificables = (datos) => (
  Array.isArray(datos?.estructuraColumnasDetalle) ? datos.estructuraColumnasDetalle : []
).filter((columna) => Number.isSafeInteger(columna?.ordenColumna) && columna.ordenColumna > 0
  && typeof columna.encabezadoObservado === 'string' && columna.encabezadoObservado.trim() !== '')

// Snapshot completo de lo que el operador aceptó en el Paso 2: TODAS las columnas identificables
// con su semántica efectiva (propuesta aceptada sin cambios, corrección o NO_APLICA), no sólo las
// modificadas. Parte del mismo estado efectivo que valida el gate del paso (decisiones del
// operador y decisiones tributarias reconstruidas desde las reglas vigentes) y no muta el estado.
export const materializarColumnasDetalleConfirmadas = (estado) => {
  const datos = estado.datosDraft
  if (!Array.isArray(datos?.estructuraColumnasDetalle)) return null
  const identificables = new Set(columnasDetalleIdentificables(datos).map((columna) => columna.ordenColumna))
  const decisiones = reconstruirDecisionesTributariasPaso2({
    datos, reglasEconomicas: estado.reglasEconomicas ?? {},
  })
  const columnas = preguntasColumnasDetalle(datos, decisiones)
    .filter((pregunta) => identificables.has(pregunta.ordenColumna))
    .map((pregunta) => {
      if ((pregunta.requiereDecision && !pregunta.resuelta) || !columnaDetalleResuelta(pregunta.semantica)) {
        throw new RevisionDocumentoComprasStateError(
          `Confirmá la interpretación de la columna “${pregunta.encabezado}”.`,
        )
      }
      return { ordenColumna: pregunta.ordenColumna, semantica: pregunta.semantica }
    })
  return { version: 1, columnas }
}

// Una columna tributaria sólo se reconstruye como resuelta cuando la regla efectiva identifica un
// único destino. Tomar la primera coincidencia ocultaba perfiles contradictorios (por ejemplo ICL e
// IDC sobre el mismo encabezado): el Paso 2 parecía confirmado y P2 recién lo rechazaba en el Paso 6.
const reglaTributariaParaColumna = (reglas, encabezado) => {
  const encontradas = Object.entries(reglas ?? {})
    .filter(([destino, regla]) => DESTINOS_TRIBUTARIOS.includes(destino)
      && regla?.tipo === 'COLUMNA' && regla.encabezado === encabezado)
  return encontradas.length === 1 ? encontradas[0] : null
}

export const reconstruirDecisionesTributariasPaso2 = ({ datos, reglasEconomicas = {} }) => {
  const tributarias = columnasEconomicasRevision(datos)
    .filter((columna) => columna.semantica === 'TRIBUTO_LINEA')
  const decisiones = Object.fromEntries(
    (datos?.interpretacionColumnasDetalleConfirmada?.columnas ?? []).map((columna) => [
      columna.ordenColumna,
      { semantica: columna.semantica },
    ]),
  )
  for (const columna of tributarias) {
    const encontrada = reglaTributariaParaColumna(reglasEconomicas, columna.encabezado)
    if (encontrada) {
      decisiones[columna.ordenColumna] = {
        ...decisiones[columna.ordenColumna],
        semantica: 'TRIBUTO_LINEA',
        tributo: {
          destino: encontrada[0], magnitud: encontrada[1].magnitud,
        },
      }
    }
  }
  return decisiones
}

export const aplicarDecisionTributariaPaso2 = (estado, {
  ordenColumna, destino, magnitud = null,
}) => {
  if (!DESTINOS_TRIBUTARIOS.includes(destino)
    || !MAGNITUDES_TRIBUTO_LINEA.includes(magnitud)) return estado
  const columna = columnasEconomicasRevision(estado.datosDraft)
    .find((actual) => actual.ordenColumna === ordenColumna)
  if (!columna || columna.semantica !== 'TRIBUTO_LINEA') return estado
  const reglasEconomicasTransitorias = {
    ...(estado.reglasEconomicasTransitorias ?? {}),
    [destino]: { version: 1, tipo: 'COLUMNA', encabezado: columna.encabezado, magnitud },
  }
  return aplicarEvaluacionEconomicaRevision(estado, {
    reglasEconomicasTransitorias,
    propuestasEconomicas: [],
  })
}

// ── Interpretación aprendida (perfil LOCAL del proveedor, resuelto por el backend en GET /revision) ──
// Materializa la propuesta de columnas del perfil con las mismas transiciones que una decisión del
// operador (reinterpretarColumnaDetalle y aplicarDecisionTributariaPaso2), con procedencia PERFIL_LOCAL.
// No reconstruye ni evalúa el aprendizaje: sólo aplica lo que el backend verificó compatible. Nunca
// reemplaza una decisión ya tomada (confirmada en el documento o del operador) ni una columna cuyo
// encabezado ya no coincide; nunca aplica el pie (sigue su flujo propio).
// También la CANTIDAD: si el perfil trae una cantidad válida y coherente con el documento, se fija como
// resolución v2 con origen PERFIL_LOCAL (no OPERADOR), con las invalidaciones de un cambio de semántica.
// Reemplaza un default del proveedor o la ausencia de resolución; nunca una cantidad persistida del
// documento ni una decisión del operador.
export const ORIGEN_DECISION_PERFIL_LOCAL = 'PERFIL_LOCAL'
export const aplicarInterpretacionPerfilRevision = ({ estado, decisiones = {}, interpretacionPerfil = null }) => {
  const sinCambios = {
    estado, decisiones, aplicadas: [], omitidas: [], perfil: null, cantidadAplicada: false, economiaAplicada: { agrupaciones: false, precioCosto: false },
  }
  if (interpretacionPerfil?.estado !== 'PERFIL_COMPATIBLE' || interpretacionPerfil.origen !== 'LOCAL') return sinCambios
  if (estado?.datosDraft?.schemaVersion !== 'compras_documento_v2') return sinCambios
  const yaDecididas = new Set([
    ...(estado.datosDraft.interpretacionColumnasDetalleConfirmada?.columnas ?? []).map(({ ordenColumna }) => ordenColumna),
    ...Object.keys(decisiones).map(Number),
  ])
  const identificables = new Map(columnasDetalleIdentificables(estado.datosDraft).map((columna) => [columna.ordenColumna, columna]))
  let actual = estado
  const siguientes = { ...decisiones }
  const aplicadas = []
  const omitidas = []
  const capturas = []
  for (const columna of interpretacionPerfil.columnas) {
    const delDocumento = identificables.get(columna.ordenColumna)
    if (delDocumento?.encabezadoObservado !== columna.encabezado || yaDecididas.has(columna.ordenColumna)) {
      omitidas.push(columna.ordenColumna)
      continue
    }
    const tributaria = columna.semantica === 'TRIBUTO_LINEA'
    const datosAntes = actual.datosDraft
    actual = { ...actual, datosDraft: reinterpretarColumnaDetalle(actual.datosDraft, columna.ordenColumna, columna.semantica) }
    capturas.push(capturaColumnaPerfil(datosAntes, actual.datosDraft, columna.ordenColumna, columna.semantica))
    siguientes[columna.ordenColumna] = {
      semantica: columna.semantica,
      ...(tributaria ? { tributo: columna.tributo == null ? null : { ...columna.tributo } } : {}),
      origen: ORIGEN_DECISION_PERFIL_LOCAL,
    }
    if (tributaria && columna.tributo != null) {
      actual = aplicarDecisionTributariaPaso2(actual, {
        ordenColumna: columna.ordenColumna, destino: columna.tributo.destino, magnitud: columna.tributo.magnitud,
      })
      const regla = actual.reglasEconomicasTransitorias?.[columna.tributo.destino]
      if (regla != null) actual = { ...actual, reglasEconomicasPerfil: { ...actual.reglasEconomicasPerfil, [columna.tributo.destino]: structuredClone(regla) } }
    }
    aplicadas.push(columna.ordenColumna)
  }
  const origenCantidad = actual.resolucionCantidadDocumento?.origen
  const cantidadDecidida = [RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO, RESOLUCION_CANTIDAD_ORIGENES.OPERADOR].includes(origenCantidad)
  const cantidad = cantidadDecidida ? null : resolucionCantidadDelPerfil(actual.datosDraft, interpretacionPerfil.cantidad)
  if (cantidad != null) actual = fijarResolucionCantidadDocumento(actual, cantidad)
  const economia = aplicarEconomiaDelPerfil(actual, interpretacionPerfil.economia)
  const algoAplicado = capturas.length > 0 || cantidad != null || economia.aplicada.agrupaciones || economia.aplicada.precioCosto
  return {
    estado: !algoAplicado ? economia.estado : {
      ...economia.estado,
      perfilLocalAplicado: {
        columnas: capturas,
        confirmadaPrevia: {
          presente: Object.hasOwn(estado.datosDraft, 'interpretacionColumnasDetalleConfirmada'),
          valor: estado.datosDraft.interpretacionColumnasDetalleConfirmada,
        },
        agrupaciones: economia.agrupacionesPrevias,
      },
    },
    decisiones: siguientes,
    aplicadas,
    omitidas,
    perfil: interpretacionPerfil.perfil,
    cantidadAplicada: cantidad != null,
    economiaAplicada: economia.aplicada,
  }
}

// Economía del perfil: SÓLO decisiones (la regla de precio y la agrupación de descuentos que el backend
// derivó de ESTE documento); los costos los calcula después el evaluador SES con la factura actual.
//   agrupaciones  sólo si el documento todavía no tiene una (persistida o decidida) y supera la
//                 verificación de descuentos sobre este documento;
//   precioCosto   sólo si es una regla completa, el precio no está decidido (documento persistido u
//                 operador) y, si usa el descuento asociado, hay una agrupación que lo respalde. Reemplaza
//                 una regla general del proveedor; queda como transitoria con procedencia PERFIL_LOCAL.
const aplicarEconomiaDelPerfil = (estado, economia) => {
  let actual = estado
  const aplicada = { agrupaciones: false, precioCosto: false }
  let agrupacionesPrevias = null
  const agrupaciones = economia?.agrupaciones ?? null
  if (agrupaciones != null && actual.datosDraft.interpretacionDescuentosConfirmada == null
    && interpretacionDescuentosEstructuraValida(agrupaciones)
    && evaluarInterpretacionDescuentos(actual.datosDraft, agrupaciones).invalidos.length === 0) {
    agrupacionesPrevias = {
      presente: Object.hasOwn(actual.datosDraft, 'interpretacionDescuentosConfirmada'),
      valor: actual.datosDraft.interpretacionDescuentosConfirmada,
      aplicada: structuredClone(agrupaciones),
    }
    actual = {
      ...actual,
      datosDraft: { ...actual.datosDraft, interpretacionDescuentosConfirmada: structuredClone(agrupaciones) },
      propuestasEconomicas: [],
      conciliacionEconomica: null,
    }
    aplicada.agrupaciones = true
  }
  const regla = economia?.precioCosto ?? null
  const decidido = [ORIGENES_REGLA_ECONOMICA.DOCUMENTO_PERSISTIDO, ORIGENES_REGLA_ECONOMICA.OPERADOR]
    .includes(origenReglaEconomicaRevision(actual, 'PRECIO_COSTO'))
  if (regla != null && reglaPrecioCompleta(regla) && !decidido
    && (!reglaReferenciaDescuentoAsociado(regla) || actual.datosDraft.interpretacionDescuentosConfirmada != null)) {
    actual = {
      ...aplicarEvaluacionEconomicaRevision(actual, {
        reglasEconomicasTransitorias: { ...(actual.reglasEconomicasTransitorias ?? {}), PRECIO_COSTO: structuredClone(regla) },
        propuestasEconomicas: [],
      }),
      reglasEconomicasPerfil: { ...(actual.reglasEconomicasPerfil ?? {}), PRECIO_COSTO: structuredClone(regla) },
    }
    aplicada.precioCosto = true
  }
  return { estado: actual, aplicada, agrupacionesPrevias }
}

// ── Descarte de lo aprendido del proveedor (cambio de proveedor) ──
// Cada columna que materializó el perfil guarda lo que había antes (semántica OCR/documental de la
// estructura y los campos de línea que reinterpretarColumnaDetalle reescribió). Al descartar se restaura
// sólo lo que sigue siendo del perfil: una columna que después decidió el operador
// (registrarDecisionColumnaOperador) o cuya semántica ya cambió no se toca, y un campo de línea que otra
// decisión posterior reescribió tampoco. La evidencia persistida (valores observados) nunca se modifica.
const CAMPOS_LINEA_COLUMNA = Object.freeze([...new Set(Object.values(CAMPO_LINEA_POR_SEMANTICA))])
const CLAVES_SEMANTICA_ECONOMICA = Object.freeze(['semantica', 'clasificacionSemantica', 'fundamento'])
const capturaColumnaPerfil = (antes, despues, ordenColumna, semantica) => {
  const deColumna = (datos, coleccion) => datos?.[coleccion]?.find((columna) => columna.ordenColumna === ordenColumna) ?? null
  return {
    ordenColumna,
    semanticaAplicada: semantica === 'NO_APLICA' ? null : semantica,
    detalle: deColumna(antes, 'estructuraColumnasDetalle'),
    economica: deColumna(antes, 'estructuraColumnasEconomicas'),
    lineas: (antes.lineas ?? []).flatMap((linea, indice) => {
      const previo = linea?.extraido ?? {}
      const posterior = despues.lineas?.[indice]?.extraido ?? {}
      const campos = CAMPOS_LINEA_COLUMNA
        .filter((campo) => !Object.is(previo[campo], posterior[campo]) || Object.hasOwn(previo, campo) !== Object.hasOwn(posterior, campo))
        .map((campo) => ({ campo, presente: Object.hasOwn(previo, campo), antes: previo[campo], despues: posterior[campo] }))
      return campos.length === 0 ? [] : [{ numeroLinea: linea.numeroLinea, campos }]
    }),
  }
}
const restaurarClaves = (actual, previo, claves) => {
  const restaurado = { ...actual }
  for (const clave of claves) {
    if (Object.hasOwn(previo, clave)) restaurado[clave] = previo[clave]
    else delete restaurado[clave]
  }
  return restaurado
}
const restaurarColumnaPerfil = (datos, captura) => {
  const { ordenColumna } = captura
  const vigente = datos.estructuraColumnasDetalle?.find((columna) => columna.ordenColumna === ordenColumna)
  if ((vigente?.semantica ?? null) !== captura.semanticaAplicada) return null
  const camposPorLinea = new Map(captura.lineas.map(({ numeroLinea, campos }) => [numeroLinea, campos]))
  const confirmada = datos.interpretacionColumnasDetalleConfirmada
  return {
    ...datos,
    ...(confirmada?.columnas ? {
      interpretacionColumnasDetalleConfirmada: {
        ...confirmada, columnas: confirmada.columnas.filter((columna) => columna.ordenColumna !== ordenColumna),
      },
    } : {}),
    estructuraColumnasDetalle: (datos.estructuraColumnasDetalle ?? []).map((columna) => (
      columna.ordenColumna === ordenColumna && captura.detalle != null ? restaurarClaves(columna, captura.detalle, ['semantica']) : columna
    )),
    estructuraColumnasEconomicas: (datos.estructuraColumnasEconomicas ?? []).map((columna) => (
      columna.ordenColumna === ordenColumna && captura.economica != null
        ? restaurarClaves(columna, captura.economica, CLAVES_SEMANTICA_ECONOMICA) : columna
    )),
    lineas: (datos.lineas ?? []).map((linea) => {
      const campos = camposPorLinea.get(linea.numeroLinea)
      if (campos === undefined) return linea
      const extraido = { ...linea.extraido }
      for (const { campo, presente, antes, despues } of campos) {
        if (!Object.is(extraido[campo], despues)) continue
        if (presente) extraido[campo] = antes
        else delete extraido[campo]
      }
      return { ...linea, extraido }
    }),
  }
}
// La agrupación de descuentos del perfil se quita sólo si sigue siendo exactamente la aplicada.
const restaurarAgrupacionesPerfil = (datos, previas) => {
  if (previas == null || JSON.stringify(datos.interpretacionDescuentosConfirmada) !== JSON.stringify(previas.aplicada)) return datos
  return restaurarClaves(datos, { ...(previas.presente ? { interpretacionDescuentosConfirmada: previas.valor } : {}) }, ['interpretacionDescuentosConfirmada'])
}
// Restaura las semánticas de una UNIDADES_POR_PRESENTACION revertida en una cantidad PRESENTACION que
// decidió otro origen (operador o documento): se recalcula conservando su origen.
const recalcularPresentacionTrasRevertir = (estado, revertidas) => {
  const resolucion = estado.resolucionCantidadDocumento
  if (resolucion?.version !== 2 || resolucion.semanticaCantidad !== 'PRESENTACION') return estado
  if (!revertidas.some(({ semanticaAplicada }) => semanticaAplicada === 'UNIDADES_POR_PRESENTACION')) return estado
  const recalculado = cambiarSemanticaCantidadDocumento(estado, 'PRESENTACION')
  return { ...recalculado, resolucionCantidadDocumento: { ...recalculado.resolucionCantidadDocumento, origen: resolucion.origen } }
}

export const descartarPerfilLocalRevision = (estado) => {
  const aplicado = estado?.perfilLocalAplicado ?? null
  if (aplicado == null && Object.keys(estado?.reglasEconomicasPerfil ?? {}).length === 0) return estado
  let datos = estado.datosDraft
  const revertidas = []
  for (const captura of [...(aplicado?.columnas ?? [])].reverse()) {
    const restaurados = restaurarColumnaPerfil(datos, captura)
    if (restaurados == null) continue
    datos = restaurados
    revertidas.push(captura)
  }
  if (revertidas.length > 0 && (datos.interpretacionColumnasDetalleConfirmada?.columnas ?? []).length === 0
    && aplicado.confirmadaPrevia?.valor == null) {
    datos = restaurarClaves(datos, {
      ...(aplicado.confirmadaPrevia?.presente ? { interpretacionColumnasDetalleConfirmada: aplicado.confirmadaPrevia.valor } : {}),
    }, ['interpretacionColumnasDetalleConfirmada'])
  }
  datos = restaurarAgrupacionesPerfil(datos, aplicado?.agrupaciones ?? null)
  const transitorias = reglasTransitoriasSinPerfil(estado)
  const siguiente = {
    ...estado,
    datosDraft: datos === estado.datosDraft ? datos : invalidarEconomiaArticulos(datos),
    perfilLocalAplicado: null,
    reglasEconomicasTransitorias: transitorias,
    reglasEconomicasPerfil: {},
    reglasEconomicas: componerReglasEconomicasRevision({
      reglasProveedor: estado.reglasEconomicasProveedor,
      reglasHistoricas: estado.reglasEconomicasHistoricas,
      reglasDocumento: estado.reglasEconomicasDocumentales,
      overridesOperador: transitorias,
    }),
    propuestasEconomicas: [],
    conciliacionEconomica: null,
  }
  return recalcularPresentacionTrasRevertir(siguiente, revertidas)
}

// Una decisión del operador sobre una columna la saca de lo aprendido: un cambio de proveedor ya no la
// revierte. Con `tributo`, la regla tributaria de esa columna también pasa a ser del operador.
export const registrarDecisionColumnaOperador = (estado, ordenColumna, { tributo = false } = {}) => {
  const aplicado = estado?.perfilLocalAplicado ?? null
  let siguiente = estado
  if (aplicado?.columnas?.some((captura) => captura.ordenColumna === ordenColumna)) {
    siguiente = {
      ...siguiente,
      perfilLocalAplicado: { ...aplicado, columnas: aplicado.columnas.filter((captura) => captura.ordenColumna !== ordenColumna) },
    }
  }
  if (!tributo) return siguiente
  const encabezado = columnasEconomicasRevision(siguiente.datosDraft).find((columna) => columna.ordenColumna === ordenColumna)?.encabezado
  const perfil = siguiente.reglasEconomicasPerfil ?? {}
  const sinColumna = Object.fromEntries(Object.entries(perfil)
    .filter(([destino, regla]) => !(DESTINOS_TRIBUTARIOS.includes(destino) && regla?.tipo === 'COLUMNA' && regla.encabezado === encabezado)))
  return Object.keys(sinColumna).length === Object.keys(perfil).length ? siguiente : { ...siguiente, reglasEconomicasPerfil: sinColumna }
}

// Decisiones de columnas sin las de procedencia PERFIL_LOCAL (misma referencia si no había ninguna).
export const decisionesSinPerfilLocal = (decisiones = {}) => {
  const entradas = Object.entries(decisiones ?? {})
  const propias = entradas.filter(([, decision]) => decision?.origen !== ORIGEN_DECISION_PERFIL_LOCAL)
  return propias.length === entradas.length ? decisiones : Object.fromEntries(propias)
}

// ¿Las columnas quedaron todas resueltas y alguna proviene del perfil aprendido? (No hace falta la IA.)
export const columnasResueltasDesdePerfil = (datos, decisiones = {}) => columnasDetallePuedenAvanzar(datos, decisiones)
  && preguntasColumnasDetalle(datos, decisiones).some((pregunta) => pregunta.aprendida)

export const destinosTributariosRevision = ({ datos, propuestasEconomicas }) => {
  const destinos = new Set()
  for (const propuesta of Array.isArray(propuestasEconomicas) ? propuestasEconomicas : []) {
    for (const destino of DESTINOS_TRIBUTARIOS) {
      if (propuesta?.resolucionEconomica?.[CAMPOS_TRIBUTARIOS[destino]] != null) {
        destinos.add(destino)
      }
    }
  }
  for (const linea of Array.isArray(datos?.lineas) ? datos.lineas : []) {
    if (linea?.tipoLinea !== 'ARTICULO') continue
    if (linea.resolucionArticulo?.esCombustible === true) {
      destinos.add('ICL')
      destinos.add('IDC')
    } else if (linea.resolucionArticulo?.esCombustible === false) {
      destinos.add('IMP_INTERNO')
    }
  }
  return DESTINOS_TRIBUTARIOS.filter((destino) => destinos.has(destino))
}

const magnitudValorValida = (valor) => (
  ['UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'UNITARIO_PRESENTACION', 'TOTAL_LINEA']
    .includes(valor)
)

const clavesExactas = (valor, claves) => valor != null
  && typeof valor === 'object'
  && !Array.isArray(valor)
  && Object.keys(valor).sort().join(',') === [...claves].sort().join(',')

const columnaMonetariaCompleta = (token) => token?.tipo === 'COLUMNA'
  && typeof token.encabezado === 'string'
  && token.encabezado !== ''
  && (token.magnitudValor === undefined || magnitudValorValida(token.magnitudValor))

const operandoPrecioCompleto = (token) => columnaMonetariaCompleta(token)
  || (clavesExactas(token, ['encabezado', 'tipo'])
    && token.tipo === 'COLUMNA_ESCALAR'
    && typeof token.encabezado === 'string'
    && token.encabezado !== '')
  || (clavesExactas(token, ['tipo', 'valor'])
    && token.tipo === 'CONSTANTE'
    && typeof token.valor === 'string'
    && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(token.valor.trim()))

const parentesisPrecioCompleto = (token) => clavesExactas(token, ['tipo', 'valor'])
  && token.tipo === 'PARENTESIS'
  && ['(', ')'].includes(token.valor)

export const validarTokensFormulaPrecio = (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return false
  let esperaOperando = true
  let profundidad = 0
  for (const token of tokens) {
    if (esperaOperando) {
      if (operandoPrecioCompleto(token)) {
        esperaOperando = false
      } else if (parentesisPrecioCompleto(token) && token.valor === '(') {
        profundidad += 1
      } else {
        return false
      }
    } else if (token?.tipo === 'OPERADOR' && ['+', '-', '*', '/'].includes(token.valor)) {
      esperaOperando = true
    } else if (parentesisPrecioCompleto(token) && token.valor === ')' && profundidad > 0) {
      profundidad -= 1
    } else {
      return false
    }
  }
  return !esperaOperando && profundidad === 0
}

const reglaPrecioCompleta = (regla) => regla?.version === 1
  && regla.tipo === 'EXPRESION'
  && validarTokensFormulaPrecio(regla.tokens)

export const normalizarConstanteFormulaPrecio = (valor) => {
  const normalizado = normalizarDecimalDocumental(valor)
  if (normalizado == null) throw new Error('Ingresá un número válido.')
  return normalizado
}

export const agregarTokenFormulaPrecio = (tokens, token) => [
  ...structuredClone(tokens), structuredClone(token),
]

export const borrarUltimoTokenFormulaPrecio = (tokens) => structuredClone(tokens.slice(0, -1))

export const construirReglaFormulaPrecio = (tokens) => {
  if (!validarTokensFormulaPrecio(tokens)) {
    throw new Error('La fórmula está incompleta o contiene elementos en un orden inválido.')
  }
  return { version: 1, tipo: 'EXPRESION', tokens: structuredClone(tokens) }
}

export const TIPOS_DESCUENTO_PRECIO = Object.freeze({
  NO: 'NO',
  IMPORTE: 'IMPORTE',
  PORCENTAJE: 'PORCENTAJE',
})

// Cada operando monetario se normaliza primero a total de línea; luego se aplica la operación y el
// resultado se divide por las unidades SES. Ver el evaluador económico (no se modifica aquí).
const TEXTO_PRECIO_POR_MAGNITUD = Object.freeze({
  UNITARIO_DOCUMENTAL: 'Precio unitario × cantidad facturada',
  UNITARIO_SES: 'Precio por unidad SES × unidades SES',
  UNITARIO_PRESENTACION: 'Precio por Presentación (Pack) convertido a total de línea',
  TOTAL_LINEA: 'Precio total de la línea',
})
const TEXTO_DESCUENTO_POR_MAGNITUD = Object.freeze({
  UNITARIO_DOCUMENTAL: 'bonificación por unidad × cantidad facturada',
  UNITARIO_SES: 'bonificación por unidad SES × unidades SES',
  TOTAL_LINEA: 'descuento total de la línea',
})

// Descripción visible de la regla simple de Precio de costo. Depende de la magnitud del precio Y de
// la del descuento; describe siempre la normalización a total de línea, la operación y la división
// final por unidades SES (no modifica tokens ni evaluador).
export const describirFormulaPrecio = (configuracion) => {
  const textoPrecio = TEXTO_PRECIO_POR_MAGNITUD[configuracion?.precio?.magnitudValor]
  if (textoPrecio === undefined) return ''
  const precioAgrupado = textoPrecio.includes('×') ? `(${textoPrecio})` : textoPrecio
  if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO) {
    return `${precioAgrupado} ÷ unidades SES`
  }
  if (configuracion.tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE) {
    return `(${precioAgrupado} − ${precioAgrupado} × porcentaje de descuento ÷ 100) ÷ unidades SES`
  }
  const textoDescuento = TEXTO_DESCUENTO_POR_MAGNITUD[configuracion.descuento?.magnitudValor]
  if (textoDescuento === undefined) return ''
  return `(${textoPrecio} − ${textoDescuento}) ÷ unidades SES`
}

const columnaMonetariaCanonica = (token) => ({
  tipo: 'COLUMNA',
  encabezado: token?.encabezado ?? '',
  magnitudValor: token?.magnitudValor ?? 'UNITARIO_DOCUMENTAL',
})

const mismaColumnaMonetaria = (izquierda, derecha) => izquierda?.tipo === 'COLUMNA'
  && derecha?.tipo === 'COLUMNA'
  && izquierda.encabezado === derecha.encabezado
  && (izquierda.magnitudValor ?? 'UNITARIO_DOCUMENTAL')
    === (derecha.magnitudValor ?? 'UNITARIO_DOCUMENTAL')

export const crearConfiguracionPrecioFuncional = (regla) => {
  const vacia = {
    reconocida: true,
    tipoDescuento: TIPOS_DESCUENTO_PRECIO.NO,
    precio: { encabezado: '', magnitudValor: '' },
    descuento: { encabezado: '', magnitudValor: '' },
  }
  if (!reglaPrecioCompleta(regla)) return vacia

  const tokens = regla.tokens
  const precio = columnaMonetariaCanonica(tokens[0])
  if (tokens.length === 1 && tokens[0]?.tipo === 'COLUMNA') {
    return { ...vacia, precio, reconocida: true }
  }
  if (tokens.length === 3
    && tokens[0]?.tipo === 'COLUMNA'
    && tokens[1]?.tipo === 'OPERADOR'
    && tokens[1].valor === '-'
    && tokens[2]?.tipo === 'COLUMNA') {
    return {
      ...vacia,
      precio,
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: columnaMonetariaCanonica(tokens[2]),
    }
  }
  if (tokens.length === 7
    && mismaColumnaMonetaria(tokens[0], tokens[2])
    && tokens[1]?.tipo === 'OPERADOR' && tokens[1].valor === '-'
    && tokens[3]?.tipo === 'OPERADOR' && tokens[3].valor === '*'
    && tokens[4]?.tipo === 'COLUMNA_ESCALAR'
    && tokens[5]?.tipo === 'OPERADOR' && tokens[5].valor === '/'
    && tokens[6]?.tipo === 'CONSTANTE'
    && tokens[6].valor === '100') {
    return {
      ...vacia,
      precio,
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
      descuento: { encabezado: tokens[4].encabezado, magnitudValor: '' },
    }
  }
  return {
    ...vacia,
    reconocida: false,
    tipoDescuento: '',
    precio: tokens[0]?.tipo === 'COLUMNA' ? precio : vacia.precio,
  }
}

const CANDIDATAS_SEMANTICA_PRECIO = ['PRECIO_UNITARIO_LISTA', 'PRECIO_UNITARIO_FINAL']

const columnaUnicaPorSemantica = (columnas, semantica) => {
  const candidatas = columnas.filter((columna) => columna.clasificacionSemantica === 'DIRECTA'
    && columna.semantica === semantica)
  return candidatas.length === 1 ? candidatas[0] : null
}

// Paso 5 (Fase 2): preselecciona Precio de Costo y Bonificación con la metadata OCR V2 ya
// presente en estructuraColumnasEconomicas (semantica/clasificacionSemantica), pero sólo cuando
// todavía no hay ninguna decisión que respetar: ni una regla PRECIO_COSTO persistida completa
// (reglaPersistida), ni un valor ya presente en configuracionPrecio (persistido parcial o ya
// elegido por el operador). Nunca inventa una fórmula nueva: usa exactamente la misma
// representación {precio, descuento, tipoDescuento} que ya consume construirReglaPrecioFuncional.
// Si hay más de una columna candidata compatible, no elige arbitrariamente y deja el campo tal
// como llegó (comportamiento V1).
export const preseleccionarConfiguracionPrecioDesdeOcr = ({
  configuracionPrecio,
  reglaPersistida,
  columnas,
}) => {
  if (reglaPrecioCompleta(reglaPersistida) || !Array.isArray(columnas)) return configuracionPrecio
  let resultado = configuracionPrecio

  if (resultado.precio.encabezado === '') {
    const candidatasPrecio = columnas.filter((columna) => columna.clasificacionSemantica === 'DIRECTA'
      && CANDIDATAS_SEMANTICA_PRECIO.includes(columna.semantica))
    if (candidatasPrecio.length === 1) {
      resultado = {
        ...resultado,
        precio: { encabezado: candidatasPrecio[0].encabezado, magnitudValor: '' },
      }
    }
  }

  if (resultado.tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO && resultado.descuento.encabezado === '') {
    const columnaImporte = columnaUnicaPorSemantica(columnas, 'DESCUENTO_IMPORTE')
    const columnaPorcentaje = columnaUnicaPorSemantica(columnas, 'DESCUENTO_PORCENTAJE')
    if (columnaImporte && !columnaPorcentaje) {
      resultado = {
        ...resultado,
        tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
        descuento: { encabezado: columnaImporte.encabezado, magnitudValor: 'UNITARIO_DOCUMENTAL' },
      }
    } else if (columnaPorcentaje && !columnaImporte) {
      resultado = {
        ...resultado,
        tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
        descuento: { encabezado: columnaPorcentaje.encabezado, magnitudValor: '' },
      }
    }
  }

  return resultado
}

// Wizard V2: el Paso 2 presenta al operador la semántica de cada columna del detalle y no deja
// avanzar con columnas sin interpretar, así que al llegar a Bonificación esa semántica ya es una
// decisión validada aunque OCR la haya clasificado como INFERIDA_DOCUMENTO. La bonificación se
// descuenta del precio unitario previo al descuento: se usa la única columna validada como
// PRECIO_UNITARIO_LISTA y, sólo si no hay ninguna, la única PRECIO_UNITARIO_FINAL. Con dos columnas
// de la misma semántica no se elige.
export const completarPrecioConColumnaValidadaEnDetalle = ({ configuracionPrecio, datos }) => {
  if (configuracionPrecio.precio.encabezado !== '') return configuracionPrecio
  const semanticaEnDetalle = new Map(columnasDetalleRevision(datos)
    .map((columna) => [columna.ordenColumna, columna.semantica]))
  const validadas = columnasEconomicasRevision(datos).filter((columna) => (
    CANDIDATAS_SEMANTICA_PRECIO.includes(columna.semantica)
    && semanticaEnDetalle.get(columna.ordenColumna) === columna.semantica
  ))
  const listas = validadas.filter((columna) => columna.semantica === 'PRECIO_UNITARIO_LISTA')
  const candidatas = listas.length > 0
    ? listas
    : validadas.filter((columna) => columna.semantica === 'PRECIO_UNITARIO_FINAL')
  if (candidatas.length !== 1) return configuracionPrecio
  return {
    ...configuracionPrecio,
    precio: { encabezado: candidatas[0].encabezado, magnitudValor: '' },
  }
}

export const construirReglaPrecioFuncional = ({ configuracion, reglaOriginal }) => {
  if (configuracion?.reconocida === false) {
    if (reglaPrecioCompleta(reglaOriginal)) return structuredClone(reglaOriginal)
    throw new Error('Elegí cómo se aplica el descuento o la bonificación.')
  }
  const precio = configuracion?.precio
  if (typeof precio?.encabezado !== 'string' || precio.encabezado === ''
    || !magnitudValorValida(precio.magnitudValor)) {
    throw new Error('Completá la columna y la forma del precio de costo.')
  }
  const tokenPrecio = {
    tipo: 'COLUMNA', encabezado: precio.encabezado, magnitudValor: precio.magnitudValor,
  }
  const tipoDescuento = configuracion?.tipoDescuento
  if (tipoDescuento === TIPOS_DESCUENTO_PRECIO.NO) {
    return { version: 1, tipo: 'EXPRESION', tokens: [tokenPrecio] }
  }
  const descuento = configuracion?.descuento
  if (typeof descuento?.encabezado !== 'string' || descuento.encabezado === '') {
    throw new Error('Seleccioná la columna del descuento o la bonificación.')
  }
  if (tipoDescuento === TIPOS_DESCUENTO_PRECIO.IMPORTE) {
    if (!magnitudValorValida(descuento.magnitudValor)) {
      throw new Error('Indicá cómo está expresado el descuento o la bonificación.')
    }
    return {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        tokenPrecio,
        { tipo: 'OPERADOR', valor: '-' },
        {
          tipo: 'COLUMNA',
          encabezado: descuento.encabezado,
          magnitudValor: descuento.magnitudValor,
        },
      ],
    }
  }
  if (tipoDescuento === TIPOS_DESCUENTO_PRECIO.PORCENTAJE) {
    return {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        tokenPrecio,
        { tipo: 'OPERADOR', valor: '-' },
        { ...tokenPrecio },
        { tipo: 'OPERADOR', valor: '*' },
        { tipo: 'COLUMNA_ESCALAR', encabezado: descuento.encabezado },
        { tipo: 'OPERADOR', valor: '/' },
        { tipo: 'CONSTANTE', valor: '100' },
      ],
    }
  }
  throw new Error('Elegí cómo se aplica el descuento o la bonificación.')
}

const reglaTributoCompleta = (regla) => regla?.version === 1
  && regla.tipo === 'COLUMNA'
  && typeof regla.encabezado === 'string'
  && regla.encabezado !== ''
  && ['UNITARIO', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES', 'TOTAL_LINEA'].includes(regla.magnitud)

export const crearBorradorReglasEconomicas = (reglasEconomicas = {}) => {
  const reglas = reglasEconomicas != null && typeof reglasEconomicas === 'object'
    && !Array.isArray(reglasEconomicas) ? reglasEconomicas : {}
  const borrador = {}
  borrador.PRECIO_COSTO = reglaPrecioCompleta(reglas.PRECIO_COSTO)
    ? {
        ...structuredClone(reglas.PRECIO_COSTO),
        tokens: reglas.PRECIO_COSTO.tokens.map((token) => token.tipo === 'COLUMNA'
          ? { ...structuredClone(token), magnitudValor: token.magnitudValor ?? 'UNITARIO_DOCUMENTAL' }
          : structuredClone(token)),
      }
    : {
        version: 1,
        tipo: 'EXPRESION',
        tokens: [{ tipo: 'COLUMNA', encabezado: '', magnitudValor: '' }],
      }
  for (const destino of DESTINOS_TRIBUTARIOS) {
    borrador[destino] = reglaTributoCompleta(reglas[destino])
      ? {
          ...structuredClone(reglas[destino]),
          magnitud: reglas[destino].magnitud === 'UNITARIO'
            ? 'UNITARIO_DOCUMENTAL'
            : reglas[destino].magnitud,
        }
      : { version: 1, tipo: 'COLUMNA', encabezado: '', magnitud: '' }
  }
  return borrador
}

export const construirReglasEconomicasTransitorias = ({ borrador, destinosTributarios }) => {
  if (!reglaPrecioCompleta(borrador?.PRECIO_COSTO)) {
    throw new Error('Completá la fórmula de Precio de Costo.')
  }
  const reglas = { PRECIO_COSTO: structuredClone(borrador.PRECIO_COSTO) }
  for (const destino of destinosTributarios) {
    if (DESTINOS_TRIBUTARIOS.includes(destino) && reglaTributoCompleta(borrador[destino])) {
      reglas[destino] = structuredClone(borrador[destino])
    }
  }
  return reglas
}

const reglasEconomicasObjeto = (reglas) => (
  reglas != null && typeof reglas === 'object' && !Array.isArray(reglas) ? reglas : {}
)

export const componerReglasEconomicasRevision = ({
  reglasProveedor = {}, reglasHistoricas = {}, reglasDocumento = {}, overridesOperador = {},
} = {}) => ({
  ...structuredClone(reglasEconomicasObjeto(reglasProveedor)),
  ...structuredClone(reglasEconomicasObjeto(reglasHistoricas)),
  ...structuredClone(reglasEconomicasObjeto(reglasDocumento)),
  ...structuredClone(reglasEconomicasObjeto(overridesOperador)),
})

export const extraerOverridesEconomicos = ({ reglasBase, reglasEditadas }) => {
  const base = reglasEconomicasObjeto(reglasBase)
  return Object.fromEntries(Object.entries(reglasEconomicasObjeto(reglasEditadas))
    .filter(([destino, regla]) => JSON.stringify(base[destino]) !== JSON.stringify(regla))
    .map(([destino, regla]) => [destino, structuredClone(regla)]))
}

// ── Procedencia de una regla económica efectiva ──
// Las reglas del perfil aprendido viajan al evaluador como transitorias (las mismas que tomaría el
// operador) y se distinguen por `reglasEconomicasPerfil`: una transitoria idéntica a la del perfil es
// PERFIL_LOCAL; cualquier otra transitoria es del OPERADOR. Precedencia al aplicar el perfil:
// DOCUMENTO_PERSISTIDO u OPERADOR > PERFIL_LOCAL > PROVEEDOR > sin regla.
export const ORIGENES_REGLA_ECONOMICA = Object.freeze({
  DOCUMENTO_PERSISTIDO: 'DOCUMENTO_PERSISTIDO',
  OPERADOR: 'OPERADOR',
  PERFIL_LOCAL: 'PERFIL_LOCAL',
  PROVEEDOR: 'PROVEEDOR',
})
const mismaRegla = (a, b) => a != null && b != null && JSON.stringify(a) === JSON.stringify(b)
export const origenReglaEconomicaRevision = (estado, destino) => {
  const transitoria = estado?.reglasEconomicasTransitorias?.[destino]
  if (mismaRegla(transitoria, estado?.reglasEconomicasPerfil?.[destino])) return ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL
  if (transitoria != null) return ORIGENES_REGLA_ECONOMICA.OPERADOR
  if (estado?.reglasEconomicasDocumentales?.[destino] != null || estado?.reglasEconomicasHistoricas?.[destino] != null) {
    return ORIGENES_REGLA_ECONOMICA.DOCUMENTO_PERSISTIDO
  }
  if (estado?.reglasEconomicasProveedor?.[destino] != null) return ORIGENES_REGLA_ECONOMICA.PROVEEDOR
  return null
}
// Transitorias del operador (sin las que aportó el perfil aprendido).
// Sin reglas del perfil conserva la misma referencia (nada que descartar).
const reglasTransitoriasSinPerfil = (estado) => {
  const transitorias = estado?.reglasEconomicasTransitorias ?? {}
  const delPerfil = Object.keys(transitorias)
    .filter((destino) => origenReglaEconomicaRevision(estado, destino) === ORIGENES_REGLA_ECONOMICA.PERFIL_LOCAL)
  if (delPerfil.length === 0) return transitorias
  return Object.fromEntries(Object.entries(transitorias).filter(([destino]) => !delPerfil.includes(destino)))
}

// Evaluación del precio de costo pedida por el OPERADOR (paso «Precio de costo»): la regla pasa a ser
// suya aunque coincida con la del perfil.
export const registrarEvaluacionPrecioOperador = (estado, evaluacion) => {
  const siguiente = aplicarEvaluacionEconomicaRevision(estado, evaluacion)
  const reglasEconomicasPerfil = { ...(siguiente.reglasEconomicasPerfil ?? {}) }
  delete reglasEconomicasPerfil.PRECIO_COSTO
  return { ...siguiente, reglasEconomicasPerfil }
}

export const reglasEconomicasBaseRevision = (estado) => componerReglasEconomicasRevision({
  reglasProveedor: estado.reglasEconomicasProveedor,
  reglasHistoricas: estado.reglasEconomicasHistoricas,
  reglasDocumento: estado.reglasEconomicasDocumentales,
})

export const incorporarReglasEconomicasProveedor = (estado, proveedorId, reglasProveedor) => {
  if (estado.proveedor.seleccionado?.id !== proveedorId) return estado
  return {
    ...estado,
    reglasEconomicasProveedor: structuredClone(reglasEconomicasObjeto(reglasProveedor)),
    reglasEconomicas: componerReglasEconomicasRevision({
      reglasProveedor,
      reglasHistoricas: estado.reglasEconomicasHistoricas,
      reglasDocumento: estado.reglasEconomicasDocumentales,
      overridesOperador: estado.reglasEconomicasTransitorias,
    }),
  }
}

export const interpretacionEconomicaResuelta = ({ reglasEconomicas, propuestasEconomicas }) => (
  reglaPrecioCompleta(reglasEconomicas?.PRECIO_COSTO)
  && Array.isArray(propuestasEconomicas)
  && propuestasEconomicas.length > 0
  && propuestasEconomicas.every((propuesta) => propuesta?.estado === 'PROPUESTA')
)

const confirmarDestinoEconomico = (destino, clave) => {
  if (clave === 'iva') {
    return {
      ...structuredClone(destino),
      estado: 'CONFIRMADA',
      alicuotaConfirmada: destino.alicuotaPropuesta,
    }
  }
  const esAjuste = clave === 'ajustePrecisionNeto'
  return {
    ...structuredClone(destino),
    estado: 'CONFIRMADA',
    ...(esAjuste
      ? { valorConfirmado: destino.valorPropuesto }
      : { valorUnitarioSesConfirmado: destino.valorUnitarioSesPropuesto }),
  }
}

export const confirmarResolucionEconomicaPropuesta = (propuesta) => {
  if (propuesta?.estado !== 'PROPUESTA' || propuesta.resolucionEconomica == null) return null
  return Object.fromEntries(Object.entries(propuesta.resolucionEconomica).map(
    ([clave, destino]) => [clave, confirmarDestinoEconomico(destino, clave)],
  ))
}

export const economiaPendienteDePersistir = ({ datos, propuestasEconomicas }) => {
  const articulos = Array.isArray(datos?.lineas)
    ? datos.lineas.filter((linea) => linea?.tipoLinea === 'ARTICULO') : []
  if (articulos.length === 0
    || !articulos.some((linea) => linea.resolucionEconomica == null)) return false

  const propuestasPorLinea = new Map((Array.isArray(propuestasEconomicas)
    ? propuestasEconomicas : []).map((propuesta) => [propuesta.numeroLinea, propuesta]))
  return articulos.every((linea) => (
    confirmarResolucionEconomicaPropuesta(propuestasPorLinea.get(linea.numeroLinea)) != null
  ))
}

export const aplicarEvaluacionEconomicaRevision = (estado, {
  reglasEconomicasTransitorias,
  propuestasEconomicas,
}) => ({
  ...estado,
  reglasEconomicasTransitorias: structuredClone(reglasEconomicasTransitorias),
  reglasEconomicas: componerReglasEconomicasRevision({
    reglasProveedor: estado.reglasEconomicasProveedor,
    reglasHistoricas: estado.reglasEconomicasHistoricas,
    reglasDocumento: estado.reglasEconomicasDocumentales,
    overridesOperador: reglasEconomicasTransitorias,
  }),
  propuestasEconomicas: structuredClone(propuestasEconomicas),
  conciliacionEconomica: null,
  lineas: Object.fromEntries(Object.entries(estado.lineas ?? {}).map(([numeroLinea, linea]) => {
    if (linea.tipoLinea !== 'CONCEPTO' || linea.resolucionEconomicaConcepto == null) {
      return [numeroLinea, linea]
    }
    const actualizada = { ...linea }
    delete actualizada.resolucionEconomicaConcepto
    return [numeroLinea, actualizada]
  })),
  datosDraft: {
    ...estado.datosDraft,
    lineas: estado.datosDraft.lineas.map((linea) => {
      if (linea.tipoLinea !== 'ARTICULO') return linea
      const actualizada = { ...linea }
      delete actualizada.resolucionEconomica
      return actualizada
    }),
  },
})

// ── Descuentos comerciales asociados a un artículo (agrupación de renglones) ─────────────────
// La relación confirmada vive en datosDraft.interpretacionDescuentosConfirmada. La vista derivada
// (columna sintética y neto descontado) existe sólo en memoria: nunca se guarda en el borrador.

export const renglonesAbsorbidosRevision = (datos) => evaluarInterpretacionDescuentos(datos).absorbidos

const sinPropiedad = (objeto, clave) => {
  const copia = { ...objeto }
  delete copia[clave]
  return copia
}

const iguales = (izquierda, derecha) => {
  if (izquierda === derecha) return true
  if (izquierda == null || derecha == null
    || typeof izquierda !== 'object' || typeof derecha !== 'object') return false
  if (Array.isArray(izquierda) !== Array.isArray(derecha)) return false
  const clavesIzquierda = Object.keys(izquierda)
  const clavesDerecha = Object.keys(derecha)
  return clavesIzquierda.length === clavesDerecha.length
    && clavesIzquierda.every((clave) => Object.hasOwn(derecha, clave)
      && iguales(izquierda[clave], derecha[clave]))
}

// La relación confirmada se envía tal cual al backend, que aplica su validación autoritativa. Si
// algún grupo es inválido u obsoleto la confirmación final se bloquea (no se filtra ni se
// persiste un subconjunto): el operador debe descartar o reconfirmar la interpretación.
export const construirInterpretacionDescuentosEconomia = (estado) => (
  estado?.datosDraft?.interpretacionDescuentosConfirmada ?? null
)

export const interpretacionDescuentosConfirmadaNoVigente = (datos) => {
  const interpretacion = datos?.interpretacionDescuentosConfirmada
  if (interpretacion === undefined || interpretacion === null) return false
  return !interpretacionDescuentosEstructuraValida(interpretacion)
    || evaluarInterpretacionDescuentos(datos).invalidos.length > 0
}

export const MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE = 'Las asociaciones de descuentos '
  + 'comerciales confirmadas ya no son válidas o están obsoletas. Descartá la interpretación '
  + 'o volvé a confirmarla antes de continuar.'

// La sugerencia es transitoria: se registra y se descarta fuera de datosDraft, de las reglas y de
// las propuestas económicas. No equivale a una confirmación.
export const registrarSugerenciaContextual = (estado, sugerencia) => ({
  ...estado,
  sugerenciaContextual: structuredClone(sugerencia),
})

export const descartarSugerenciaContextual = (estado) => sinPropiedad(estado, 'sugerenciaContextual')

// Aceptación atómica de la sugerencia previamente registrada en estado.sugerenciaContextual:
// relación, regla PRECIO_COSTO y propuestas calculadas por SES se aplican juntas o no se aplica
// nada (lanza sin modificar el estado). Si se recibe una sugerencia externa debe ser idéntica a la
// registrada. Las propuestas deben provenir de la evaluación del backend con esa misma relación;
// el costo nunca proviene de la IA.
export const aceptarSugerenciaContextual = (estado, sugerenciaExterna = undefined, { documentoId } = {}) => {
  const rechazar = (mensaje) => {
    throw new RevisionDocumentoComprasStateError(mensaje)
  }
  const registrada = estado?.sugerenciaContextual
  if (registrada == null || typeof registrada !== 'object') {
    rechazar('No hay una sugerencia registrada para aceptar')
  }
  if (sugerenciaExterna !== undefined && !iguales(sugerenciaExterna, registrada)) {
    rechazar('La sugerencia aceptada no coincide con la sugerencia registrada')
  }
  const { interpretacionDescuentos, reglaPrecioCosto, propuestasEconomicas } = registrada
  const datos = estado.datosDraft
  if (datos?.schemaVersion !== 'compras_documento_v2') {
    rechazar('La sugerencia sólo se aplica a documentos OCR v2')
  }
  if (!interpretacionDescuentosEstructuraValida(interpretacionDescuentos)
    || interpretacionDescuentos.grupos.length === 0) {
    rechazar('La interpretación sugerida no es válida')
  }
  const evaluacion = evaluarInterpretacionDescuentos(datos, interpretacionDescuentos)
  if (evaluacion.invalidos.length > 0 || evaluacion.grupos.length === 0) {
    rechazar('Las asociaciones sugeridas no son válidas o están obsoletas')
  }
  const canonica = reglaPrecioCostoCanonicaDescuentos(
    aplicarVistaDerivadaDescuentos(datos, interpretacionDescuentos),
  )
  if (!canonica.aplicable || !iguales(canonica.regla, reglaPrecioCosto)) {
    rechazar('La regla de Precio de costo no es la regla canónica de la interpretación')
  }
  if (!Array.isArray(propuestasEconomicas)
    || propuestasEconomicas.some((propuesta) => !Number.isSafeInteger(propuesta?.numeroLinea)
      || !['PROPUESTA', 'AMBIGUA'].includes(propuesta?.estado)
      || evaluacion.absorbidos.has(propuesta.numeroLinea))) {
    rechazar('Las propuestas económicas no corresponden a la interpretación sugerida')
  }
  const numerosPropuestas = propuestasEconomicas.map((propuesta) => propuesta.numeroLinea)
  if (new Set(numerosPropuestas).size !== numerosPropuestas.length) {
    rechazar('Hay propuestas económicas duplicadas para un mismo artículo')
  }
  if (interpretacionDescuentos.grupos.some(
    (grupo) => !propuestaSesUtilizable(propuestasEconomicas, grupo.articuloNumeroLinea),
  )) {
    rechazar('Falta la propuesta de SES de algún artículo asociado')
  }

  const siguiente = aplicarEvaluacionEconomicaRevision({
    ...sinPropiedad(sinPropiedad(estado, 'sugerenciaContextual'), 'advertenciasAplicadas'),
    datosDraft: {
      ...datos,
      interpretacionDescuentosConfirmada: structuredClone(interpretacionDescuentos),
    },
  }, {
    reglasEconomicasTransitorias: {
      ...(estado.reglasEconomicasTransitorias ?? {}),
      PRECIO_COSTO: structuredClone(reglaPrecioCosto),
    },
    propuestasEconomicas: structuredClone(propuestasEconomicas),
  })
  // Las advertencias observadas durante el análisis se conservan sólo como estado transitorio de la
  // pantalla (fuera de datosDraft, reglas, payload y persistencia), atadas a la clave de insumos
  // del estado ya aplicado; no se guarda la respuesta cruda de la IA.
  const advertencias = advertenciasTransitorias(registrada.advertencias)
  return documentoId === undefined || advertencias.length === 0
    ? siguiente
    : {
        ...siguiente,
        advertenciasAplicadas: {
          claveInsumos: construirClaveInsumosSugerencia(siguiente, documentoId),
          advertencias,
        },
      }
}

const sinReglasDeDescuentoAsociado = (reglas) => Object.fromEntries(
  Object.entries(reglasEconomicasObjeto(reglas))
    .filter(([, regla]) => !reglaReferenciaDescuentoAsociado(regla)),
)

const reglasDeDescuentoAsociado = (reglas) => Object.values(reglasEconomicasObjeto(reglas))
  .some(reglaReferenciaDescuentoAsociado)

// Descarta la interpretación ya confirmada. Quita la relación y toda regla que referencie la
// columna sintética en cualquier capa (transitoria, documental persistida, histórica), porque sin la
// relación esa columna no existe. Como la capa documental vuelve a leerse de la base al confirmar,
// si había una regla subyacente (proveedor o histórica) se materializa de forma explícita como
// override transitorio para reemplazar a la documental; si no hay reemplazo, el paso de Precio de
// costo queda sin regla y bloqueado hasta que el operador elija o confirme una nueva. Invalida
// las propuestas y resoluciones económicas derivadas.
export const descartarInterpretacionDescuentosConfirmada = (estado) => {
  const reglasProveedor = sinReglasDeDescuentoAsociado(estado.reglasEconomicasProveedor)
  const reglasHistoricas = sinReglasDeDescuentoAsociado(estado.reglasEconomicasHistoricas)
  const reglasDocumentales = sinReglasDeDescuentoAsociado(estado.reglasEconomicasDocumentales)
  const transitorias = sinReglasDeDescuentoAsociado(estado.reglasEconomicasTransitorias)

  const documentalSintetica = reglaReferenciaDescuentoAsociado(
    estado.reglasEconomicasDocumentales?.PRECIO_COSTO,
  ) || reglaReferenciaDescuentoAsociado(estado.reglasEconomicasHistoricas?.PRECIO_COSTO)
  const subyacente = componerReglasEconomicasRevision({ reglasProveedor, reglasHistoricas }).PRECIO_COSTO
  if (documentalSintetica && subyacente !== undefined && !Object.hasOwn(transitorias, 'PRECIO_COSTO')) {
    transitorias.PRECIO_COSTO = structuredClone(subyacente)
  }

  const interpretacionPersistida = estado.datosDraft?.interpretacionEconomicaConfirmada
  const datosSinRelacion = sinPropiedad(estado.datosDraft, 'interpretacionDescuentosConfirmada')
  const datosDraft = interpretacionPersistida == null ? datosSinRelacion : {
    ...datosSinRelacion,
    interpretacionEconomicaConfirmada: {
      ...interpretacionPersistida,
      reglas: sinReglasDeDescuentoAsociado(interpretacionPersistida.reglas),
      ...(interpretacionPersistida.snapshotHistorico == null ? {} : {
        snapshotHistorico: {
          ...interpretacionPersistida.snapshotHistorico,
          reglas: sinReglasDeDescuentoAsociado(interpretacionPersistida.snapshotHistorico.reglas),
        },
      }),
    },
  }

  return aplicarEvaluacionEconomicaRevision({
    ...sinPropiedad(estado, 'advertenciasAplicadas'),
    datosDraft,
    reglasEconomicasProveedor: reglasProveedor,
    reglasEconomicasHistoricas: reglasHistoricas,
    reglasEconomicasDocumentales: reglasDocumentales,
  }, {
    reglasEconomicasTransitorias: transitorias,
    propuestasEconomicas: [],
  })
}

// ── Asistencia contextual de IA: disponibilidad, vigencia de insumos y registro transitorio ─────

// Renglones CONCEPTO con importe negativo (candidatos a descuento comercial). Depende sólo del
// contrato documental: nunca del proveedor.
export const renglonesNegativosRevision = (datos) => (datos?.lineas ?? []).filter((linea) => {
  const neto = Number(linea?.extraido?.netoLinea)
  return linea?.tipoLinea === 'CONCEPTO' && Number.isFinite(neto) && neto < 0
})

// El análisis se ofrece cuando el documento V2 verificado tiene renglones negativos por asociar.
export const hayDescuentosParaAnalizar = (estado) => {
  const datos = estado?.datosDraft
  return datos?.schemaVersion === 'compras_documento_v2'
    && datos?.verificacionDocumental?.confirmada === true
    && renglonesNegativosRevision(datos).length > 0
}

// Se habilita sólo si SES tiene lo necesario para calcular los costos: proveedor y artículos con
// Cantidad SES confirmada. No completa ni inventa información faltante.
export const puedeAnalizarDescuentosConIA = (estado) => {
  if (!hayDescuentosParaAnalizar(estado)) return false
  if (!Number.isSafeInteger(Number(estado?.proveedor?.seleccionado?.id))) return false
  const articulos = estado.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  return articulos.length > 0
    && construirContextoOperacionalEconomia(estado).articulos.length === articulos.length
}

// Clave canónica de los insumos con los que se solicita la sugerencia: todo lo que interviene en la
// evidencia que recibe la IA, en la verificación y en el cálculo de SES. Si cualquiera cambia (incluida
// la reapertura de la Verificación Documental) la solicitud en vuelo se ignora y la sugerencia
// pendiente deja de mostrarse y de poder aplicarse. No incluye la propia sugerencia.
export const construirClaveInsumosSugerencia = (estado, documentoId) => {
  const datos = estado?.datosDraft ?? {}
  return JSON.stringify({
    documentoId: documentoId ?? null,
    schemaVersion: datos.schemaVersion ?? null,
    verificacionDocumental: datos.verificacionDocumental ?? null,
    tipoDocumento: datos.tipoDocumento ?? null,
    encabezado: datos.encabezado ?? null,
    proveedorId: estado?.proveedor?.seleccionado?.id ?? null,
    articulosSeleccionados: (datos.lineas ?? [])
      .filter((linea) => linea.tipoLinea === 'ARTICULO')
      .map((linea) => [linea.numeroLinea, estado?.lineas?.[linea.numeroLinea]?.seleccionado?.articuloId ?? null]),
    lineas: (datos.lineas ?? []).map((linea) => ({
      numeroLinea: linea.numeroLinea, tipoLinea: linea.tipoLinea, extraido: linea.extraido,
    })),
    columnasDetalle: datos.estructuraColumnasDetalle ?? null,
    columnasEconomicas: datos.estructuraColumnasEconomicas ?? null,
    totales: datos.totalesExtraidos ?? null,
    conceptosPie: datos.conceptosPieObservados ?? null,
    relacionConfirmada: datos.interpretacionDescuentosConfirmada ?? null,
    contexto: estado ? construirContextoOperacionalEconomia(estado) : null,
    packs: estado ? construirPacksCompraOperacionales(estado) : null,
    detalle: estado ? construirInterpretacionDetalleEconomia(estado) : null,
    reglas: estado?.reglasEconomicasTransitorias ?? {},
  })
}

const decimalSeguroSugerencia = (valor) => {
  try {
    return typeof valor === 'string' || typeof valor === 'number' ? decimalDesde(valor) : null
  } catch {
    return null
  }
}

// ¿Existe exactamente una propuesta SES para el artículo, en estado PROPUESTA y con un Precio de
// costo PROPUESTO y utilizable? El costo siempre lo calculó el evaluador SES.
export const propuestaSesUtilizable = (propuestas, articuloNumeroLinea) => {
  const candidatas = (Array.isArray(propuestas) ? propuestas : [])
    .filter((propuesta) => propuesta?.numeroLinea === articuloNumeroLinea)
  if (candidatas.length !== 1) return false
  const [propuesta] = candidatas
  const precio = propuesta.resolucionEconomica?.precioCosto
  if (propuesta.estado !== 'PROPUESTA' || precio?.estado !== 'PROPUESTA') return false
  const valor = decimalSeguroSugerencia(precio.valorUnitarioSesPropuesto)
  return typeof precio.valorUnitarioSesPropuesto === 'string' && valor !== null && !valor.isNegative()
}

const numerosOrdenados = (lista) => [...lista].sort((a, b) => a - b)

// Garantiza que lo que se muestra de una sugerencia aplicable es exactamente lo que se aplicaría:
// correspondencia exacta entre los grupos visibles (verificación) y la interpretación, netos
// coincidentes con la evaluación determinística local y una propuesta SES utilizable por artículo.
export const verificarCoherenciaSugerenciaAplicable = ({ datos, sugerencia }) => {
  const falla = (motivo) => ({ coherente: false, motivo })
  if (sugerencia?.estado !== 'APLICABLE' || sugerencia?.aplicable !== true) return falla('NO_APLICABLE')
  const interpretacion = sugerencia.interpretacionDescuentos
  if (!interpretacionDescuentosEstructuraValida(interpretacion) || interpretacion.grupos.length === 0) {
    return falla('INTERPRETACION_INVALIDA')
  }
  const evaluacion = evaluarInterpretacionDescuentos(datos, interpretacion)
  if (evaluacion.invalidos.length > 0 || evaluacion.grupos.length !== interpretacion.grupos.length) {
    return falla('INTERPRETACION_NO_VERIFICABLE')
  }
  const visibles = sugerencia.verificacion?.grupos
  if (!Array.isArray(visibles) || visibles.length === 0) return falla('SIN_GRUPOS_VISIBLES')
  if (visibles.length !== interpretacion.grupos.length) return falla('GRUPOS_VISIBLES_DISTINTOS')
  const articulosVisibles = visibles.map((visible) => visible?.articuloNumeroLinea)
  if (new Set(articulosVisibles).size !== articulosVisibles.length) return falla('GRUPOS_VISIBLES_DUPLICADOS')

  for (const [indice, grupo] of interpretacion.grupos.entries()) {
    const visible = visibles.find((actual) => actual?.articuloNumeroLinea === grupo.articuloNumeroLinea)
    if (!visible) return falla('ARTICULO_NO_COINCIDE')
    if (visible.valido !== true) return falla('GRUPO_VISIBLE_NO_VALIDADO')
    const esperados = numerosOrdenados(grupo.renglonesAbsorbidos.map((renglon) => renglon.numeroLinea))
    const mostrados = Array.isArray(visible.renglonesAbsorbidos)
      && visible.renglonesAbsorbidos.every(Number.isSafeInteger)
      ? numerosOrdenados(visible.renglonesAbsorbidos)
      : null
    if (mostrados === null || mostrados.length !== esperados.length
      || mostrados.some((numero, posicion) => numero !== esperados[posicion])) {
      return falla('DESCUENTOS_NO_COINCIDEN')
    }
    const netoLocal = decimalSeguroSugerencia(evaluacion.grupos[indice].netoDerivado)
    const netoVisible = decimalSeguroSugerencia(visible.netoDerivado)
    if (netoLocal === null || netoVisible === null || !netoLocal.equals(netoVisible)) {
      return falla('NETO_NO_COINCIDE')
    }
  }

  const propuestas = sugerencia.propuestasEconomicas
  if (!Array.isArray(propuestas)) return falla('PROPUESTAS_AUSENTES')
  const numeros = propuestas.map((propuesta) => propuesta?.numeroLinea)
  if (new Set(numeros).size !== numeros.length) return falla('PROPUESTAS_DUPLICADAS')
  if (interpretacion.grupos.some((grupo) => !propuestaSesUtilizable(propuestas, grupo.articuloNumeroLinea))) {
    return falla('PROPUESTA_SES_NO_UTILIZABLE')
  }
  return { coherente: true, motivo: null }
}

// Copia mínima (código, mensaje y renglones) de las advertencias de una sugerencia aplicada.
const advertenciasTransitorias = (advertencias) => (Array.isArray(advertencias) ? advertencias : [])
  .filter((item) => typeof item?.codigo === 'string' && typeof item?.mensaje === 'string')
  .map((item) => ({
    codigo: item.codigo,
    mensaje: item.mensaje,
    renglones: (Array.isArray(item.renglones) ? item.renglones : []).filter(Number.isSafeInteger),
  }))

// Advertencias a mostrar en la interpretación confirmada: sólo mientras sigan vigentes los insumos
// con que se aplicó y la interpretación confirmada exista.
export const advertenciasAplicadasVigentes = (estado, documentoId) => {
  const guardadas = estado?.advertenciasAplicadas
  if (guardadas == null || estado?.datosDraft?.interpretacionDescuentosConfirmada == null) return []
  return guardadas.claveInsumos === construirClaveInsumosSugerencia(estado, documentoId)
    ? guardadas.advertencias
    : []
}

export const sugerenciaContextualVigente = (estado, documentoId) => (
  estado?.sugerenciaContextual != null
  && estado.sugerenciaContextual.claveInsumos === construirClaveInsumosSugerencia(estado, documentoId)
)

// Descarta la sugerencia pendiente si sus insumos cambiaron (no toca nada más).
export const invalidarSugerenciaContextualObsoleta = (estado, documentoId) => (
  estado?.sugerenciaContextual == null || sugerenciaContextualVigente(estado, documentoId)
    ? estado
    : descartarSugerenciaContextual(estado)
)

// Registra la sugerencia sólo si los insumos vigentes son los mismos con los que se solicitó y la
// respuesta es aplicable. El snapshot queda fuera de datosDraft, reglas y propuestas.
export const registrarSugerenciaContextualVigente = (estado, respuesta, claveInsumos, documentoId) => (
  respuesta?.estado === 'APLICABLE' && respuesta?.aplicable === true
    && construirClaveInsumosSugerencia(estado, documentoId) === claveInsumos
    && verificarCoherenciaSugerenciaAplicable({ datos: estado.datosDraft, sugerencia: respuesta }).coherente
    ? registrarSugerenciaContextual(estado, { ...respuesta, claveInsumos })
    : estado
)

export const MENSAJE_REGLA_DESCUENTO_SIN_INTERPRETACION = 'La regla de Precio de costo referencia '
  + 'un descuento asociado que no está confirmado. Elegí o confirmá una nueva regla antes de continuar.'

// Una regla que referencia la columna sintética sólo es válida mientras exista una relación vigente.
export const reglaDescuentoAsociadoSinInterpretacion = (estado) => {
  const hayRelacion = renglonesAbsorbidosRevision(estado?.datosDraft).size > 0
  return !hayRelacion && (
    reglasDeDescuentoAsociado(estado?.reglasEconomicas)
    || reglasDeDescuentoAsociado(estado?.reglasEconomicasTransitorias)
    || reglasDeDescuentoAsociado(estado?.reglasEconomicasDocumentales)
  )
}

const SIMBOLOS_OPERADOR = { '+': '+', '-': '−', '*': '×', '/': '÷' }
const ETIQUETAS_DESTINO = {
  IMP_INTERNO: 'Impuesto interno',
  ICL: 'ICL',
  IDC: 'IDC',
}

const ETIQUETAS_MAGNITUD = {
  UNITARIO: 'Por unidad impresa',
  UNITARIO_DOCUMENTAL: 'Por unidad impresa',
  UNITARIO_SES: 'Por artículo',
  UNITARIO_PRESENTACION: 'Por Presentación (Pack)',
  TOTAL_LINEA: 'Total de línea',
}

export const descripcionReglaPrecio = (regla) => reglaPrecioCompleta(regla)
  ? regla.tokens.map((token) => {
      if (token.tipo === 'COLUMNA') {
        return `${token.encabezado} (${ETIQUETAS_MAGNITUD[token.magnitudValor ?? 'UNITARIO_DOCUMENTAL']})`
      }
      if (token.tipo === 'COLUMNA_ESCALAR') return token.encabezado
      if (token.tipo === 'CONSTANTE') return token.valor
      if (token.tipo === 'PARENTESIS') return token.valor
      return SIMBOLOS_OPERADOR[token.valor]
    }).join(' ')
  : 'Sin definir'

export const descripcionReglaTributo = (destino, regla) => reglaTributoCompleta(regla)
  ? `${ETIQUETAS_DESTINO[destino]}: ${regla.encabezado} · ${ETIQUETAS_MAGNITUD[regla.magnitud]}`
  : null

export const construirPacksCompraOperacionales = (estado) => estado.datosDraft.lineas
  .filter((lineaDocumento) => lineaDocumento.tipoLinea === 'ARTICULO')
  .map((lineaDocumento) => {
    const linea = estado.lineas[lineaDocumento.numeroLinea]
    if (linea == null) return null
    const decision = actualizacionProveedorParaPayload(linea.actualizacionArticuloProveedor)
    return decision.usarPackCompra === true
      ? { numeroLinea: lineaDocumento.numeroLinea, packCompra: decision.packCompra }
      : null
  })
  .filter(Boolean)

// La evaluación económica debe usar la interpretación de columnas del Paso 2 (todavía sólo en el
// borrador), la misma que confirmar-revision reevalúa: semántica por columna y netoLinea por línea.
export const construirInterpretacionDetalleEconomia = (estado) => (
  Array.isArray(estado.datosDraft.estructuraColumnasEconomicas)
    ? {
        columnas: estado.datosDraft.estructuraColumnasEconomicas.map((columna) => ({
          ordenColumna: columna.ordenColumna,
          semantica: columna.semantica ?? null,
        })),
        lineas: estado.datosDraft.lineas
          .filter((linea) => linea.tipoLinea === 'ARTICULO')
          .map((linea) => ({
            numeroLinea: linea.numeroLinea,
            netoLinea: linea.extraido?.netoLinea ?? null,
          })),
      }
    : null
)

export const construirContextoOperacionalEconomia = (estado) => ({
  semanticaCantidad: estado.resolucionCantidadDocumento?.semanticaCantidad ?? null,
  articulos: estado.datosDraft.lineas
    .filter((lineaDocumento) => lineaDocumento.tipoLinea === 'ARTICULO')
    .map((lineaDocumento) => {
      const linea = estado.lineas[lineaDocumento.numeroLinea]
      const resolucionCantidad = resolucionCantidadConfirmable(linea?.resolucionCantidad)
      const resolucionPresentacion = obtenerResolucionPresentacionEfectiva({
        lineaDocumento,
        estadoLinea: linea,
        resolucionCantidadDocumento: estado.resolucionCantidadDocumento,
      })
      const base = {
        numeroLinea: lineaDocumento.numeroLinea,
        articuloId: Number(linea?.seleccionado?.articuloId),
        esCombustible: linea?.maestroArticuloProveedor?.esCombustible ?? null,
        cantidadSesConfirmada: decimalCanonico(resolucionCantidad?.cantidadSesConfirmada),
      }
      return estado.resolucionCantidadDocumento?.version !== 2 ? base : {
        ...base,
        unidadesPorPresentacion: resolucionPresentacion?.estado === 'CONFIRMADA'
          ? resolucionPresentacion.unidadesPorPresentacion : null,
        packVenta: resolucionPresentacion?.estado === 'CONFIRMADA'
          ? resolucionPresentacion.packVenta : null,
        origenPresentacion: resolucionPresentacion?.estado === 'CONFIRMADA'
          ? resolucionPresentacion.origen : null,
      }
    })
    .filter((linea) => Number.isSafeInteger(linea.articuloId)
      && linea.articuloId > 0
      && typeof linea.cantidadSesConfirmada === 'string'),
})

// Snapshot de las dependencias económicas por línea (artículo, Pack Compra operacional y
// cantidad SES confirmada) usado para detectar cuándo una evaluación económica en curso quedó
// obsoleta. Se ordena por numeroLinea para que la evaluationKey sea determinística.
export const construirDependenciasEconomicasLineas = (estado) => Object.entries(estado.lineas)
  .filter(([, linea]) => linea.tipoLinea === 'ARTICULO')
  .map(([numeroLinea, linea]) => ({
    numeroLinea: Number(numeroLinea),
    articuloId: linea.seleccionado?.articuloId ?? null,
    packCompraOperacional: obtenerPackCompraEfectivo(linea),
    cantidadSesConfirmada: linea.resolucionCantidad?.estado === 'CONFIRMADA'
      ? linea.resolucionCantidad.cantidadSesConfirmada ?? null
      : null,
  }))
  .sort((a, b) => a.numeroLinea - b.numeroLinea)

const valorEconomicoOrdenado = (valor) => {
  if (Array.isArray(valor)) return valor.map(valorEconomicoOrdenado)
  if (valor != null && typeof valor === 'object') {
    return Object.fromEntries(
      Object.keys(valor).sort().map((clave) => [clave, valorEconomicoOrdenado(valor[clave])]),
    )
  }
  return valor
}

// Clave determinística por valor (no por identidad de referencia) de todas las dependencias
// económicas relevantes para una evaluación: proveedor operacional, artículo/Pack Compra/cantidad
// SES por línea, semántica de cantidad del documento y las reglas económicas (borrador + config
// de precio) con las que se evaluaría. Dos evaluaciones con las mismas dependencias producen la
// misma clave aunque los objetos de entrada sean referencias distintas.
export const construirEvaluationKeyEconomica = ({
  proveedorId = null,
  semanticaCantidad = null,
  dependenciasLineas = [],
  borradorReglas = {},
  configuracionPrecio = {},
}) => JSON.stringify(valorEconomicoOrdenado({
  proveedorId,
  semanticaCantidad,
  lineas: dependenciasLineas,
  borradorReglas,
  configuracionPrecio,
}))

// Decide si una respuesta de evaluación económica todavía es vigente. requestId protege el orden
// de llegada entre solicitudes (la última emitida gana, sin importar el orden de resolución);
// evaluationKey protege contra cambios de dependencias ocurridos mientras la solicitud vigente
// seguía en curso, aunque no se haya emitido una solicitud nueva.
export const debeAplicarseEvaluacionEconomica = ({
  montado = true,
  requestId,
  requestIdVigente,
  evaluationKey,
  evaluationKeyVigente,
}) => montado === true
  && requestId === requestIdVigente
  && evaluationKey === evaluationKeyVigente

export const mensajeAmbiguedadEconomica = (motivo) => ({
  REGLA_PRECIO_AUSENTE: 'Falta definir cómo obtener el precio de costo.',
  COLUMNA_NO_ENCONTRADA: 'No se encontró una columna utilizada por la interpretación.',
  COLUMNA_DUPLICADA: 'La factura contiene más de una columna con el mismo encabezado.',
  VALOR_DOCUMENTAL_NO_DISPONIBLE: 'Falta un valor necesario en esta línea.',
  EXPRESION_INVALIDA: 'La fórmula de precio no es válida.',
  DIVISION_POR_CERO: 'La fórmula produce una división por cero.',
  RESULTADO_NEGATIVO: 'La fórmula produce un precio negativo.',
  CANTIDAD_DOCUMENTAL_INVALIDA: 'La cantidad de factura no es válida.',
  CANTIDAD_SES_NO_CONFIRMADA: 'Primero debe confirmarse la cantidad SES.',
  TIPO_ARTICULO_NO_RESUELTO: 'No se pudo determinar el tipo fiscal del artículo.',
  VALOR_MAESTRO_NO_DISPONIBLE: 'Falta información fiscal del artículo en SES.',
  EVIDENCIA_CONCEPTO_INSUFICIENTE: 'Falta evidencia documental para reconstruir el concepto.',
  EVIDENCIA_CONCEPTO_AMBIGUA: 'La evidencia documental del concepto admite más de una interpretación.',
  TRIBUTO_CONCEPTO_NO_SOPORTADO: 'El concepto contiene un tributo de línea que este contrato no representa.',
  IVA_CONCEPTO_NO_RESOLUBLE: 'El IVA del concepto no coincide inequívocamente con el catálogo SES.',
  TOTAL_CONCEPTO_NO_CONCILIA: 'El precio, el IVA y el total del concepto no concilian.',
}[motivo] ?? 'La interpretación de esta línea requiere revisión.')

export const importeEconomicoVisible = (valor) => {
  const numero = Number(valor)
  return Number.isFinite(numero)
    ? numero.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : '—'
}

export const cantidadDocumentoVisible = (valor) => {
  const texto = String(valor ?? '').trim()
  const coincidencia = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(texto)
  if (!coincidencia) return texto || '—'
  const [, signo, parteEntera, parteDecimal = ''] = coincidencia
  const enteros = parteEntera.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const decimales = parteDecimal.replace(/0+$/, '')
  return `${signo}${enteros}${decimales ? `,${decimales}` : ''}`
}

export const reiniciarActualizacionArticuloProveedor = (estadoLinea) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  actualizacionArticuloProveedor: {
    ...estadoLinea.actualizacionArticuloProveedor,
    actualizarCodigoProveedor: false,
  },
})

const normalizarCodigoProveedorParaComparacion = (valor) => String(valor ?? '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toUpperCase()

export const compararCodigoProveedor = ({ codigoDocumento, maestroArticuloProveedor }) => {
  const documentoNormalizado = normalizarCodigoProveedorParaComparacion(codigoDocumento)
  if (!documentoNormalizado) return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.SIN_CODIGO_DOCUMENTO
  if (maestroArticuloProveedor?.estado !== MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE
  }
  if (typeof maestroArticuloProveedor.relacionExiste !== 'boolean') {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE
  }
  if (maestroArticuloProveedor.relacionExiste === false) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE
  }
  const maestroNormalizado = normalizarCodigoProveedorParaComparacion(
    maestroArticuloProveedor.codigoProveedor,
  )
  if (maestroArticuloProveedor.relacionExiste === true && !maestroNormalizado) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO
  }
  if (maestroArticuloProveedor.relacionExiste === true && documentoNormalizado === maestroNormalizado) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.COINCIDE
  }
  return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE
}

export const permiteActualizarCodigoProveedor = (comparacion) => [
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO,
].includes(comparacion)

export const establecerActualizacionCodigoProveedor = (estadoLinea, actualizar) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: true,
  actualizacionArticuloProveedor: {
    ...estadoLinea.actualizacionArticuloProveedor,
    actualizarCodigoProveedor: actualizar === true,
  },
})

export const crearEstadoMaestroArticuloProveedor = (extras = {}) => ({
  estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE,
  proveedorId: null,
  articuloId: null,
  requestId: null,
  codigoProveedor: undefined,
  packCompra: undefined,
  packCantidad: undefined,
  relacionExiste: undefined,
  esCombustible: null,
  error: '',
  ...extras,
})

const claveMaestroArticuloProveedor = (proveedorId, articuloId) => (
  `${proveedorId}:${articuloId}`
)

export const normalizarFichaMaestraArticuloProveedor = (respuesta, articuloId) => {
  const contenido = respuesta?.data ?? respuesta
  const lista = Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
  const coincidencias = lista.filter((articulo) => Number(articulo?.articulos_id) === Number(articuloId))
  if (coincidencias.length !== 1) throw new Error('La ficha SES del artículo no es única')
  return coincidencias[0]
}

export const crearLectorMaestroArticuloProveedor = (
  buscarPorId,
  { concurrenciaMaxima = 3, reintentosAutomaticos = 1 } = {},
) => {
  const solicitudes = new Map()
  const cola = []
  let activas = 0

  const despachar = () => {
    while (activas < concurrenciaMaxima && cola.length > 0) {
      const tarea = cola.shift()
      activas += 1
      Promise.resolve()
        .then(tarea.ejecutar)
        .then(tarea.resolve, tarea.reject)
        .finally(() => {
          activas -= 1
          despachar()
        })
    }
  }
  const encolar = (ejecutar) => new Promise((resolve, reject) => {
    cola.push({ ejecutar, resolve, reject })
    despachar()
  })
  // La relación proveedor-artículo (Pack Compra, código del proveedor) sólo existe en la ficha consultada con el
  // proveedor del comprobante: el backend traduce ese ID local al HFSQL. Si WinDev no devuelve ficha para ese
  // proveedor (sin relación todavía), se usa la ficha general (proveedor 0) declarando que la relación no existe.
  // Un error de red/servidor nunca se interpreta como relación inexistente.
  const consultarConReintento = async (proveedorId, articuloId) => {
    let ultimoError
    for (let intento = 0; intento <= reintentosAutomaticos; intento += 1) {
      try {
        const respuesta = await buscarPorId(articuloId, proveedorId)
        const contenido = respuesta?.data ?? respuesta
        const lista = Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
        if (lista.length > 0) return respuesta
        const general = normalizarFichaMaestraArticuloProveedor(await buscarPorId(articuloId, 0), articuloId)
        return { ok: true, data: [{ ...general, relacion_existe: false, pack_compra: null, artic_proveed_id: null }] }
      } catch (error) {
        ultimoError = error
      }
    }
    throw ultimoError
  }

  return {
    cargar: ({ proveedorId, articuloId }) => {
      const clave = claveMaestroArticuloProveedor(proveedorId, articuloId)
      if (!solicitudes.has(clave)) {
        // La cola evita saturar WinDev con todas las líneas a la vez y el reintento absorbe fallos transitorios.
        solicitudes.set(clave, encolar(() => consultarConReintento(proveedorId, articuloId))
          .then((respuesta) => normalizarFichaMaestraArticuloProveedor(respuesta, articuloId)))
      }
      return solicitudes.get(clave)
    },
    limpiar: () => solicitudes.clear(),
  }
}

export const iniciarCargaMaestroArticuloProveedor = (
  estadoLinea,
  proveedorId,
  articuloId,
  requestId,
  { conservarActualizacion = false } = {},
) => ({
  ...estadoLinea,
  actualizacionArticuloProveedor: conservarActualizacion
    || estadoLinea.codigoProveedorDecisionExplicita
    || estadoLinea.packCompraDecisionExplicita
    || estadoLinea.actualizacionArticuloProveedor?.usarPackCompra === true
    ? estadoLinea.actualizacionArticuloProveedor
    : crearEstadoActualizacionArticuloProveedor(),
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO,
    proveedorId,
    articuloId,
    requestId,
    esCombustible: typeof estadoLinea.maestroArticuloProveedor?.esCombustible === 'boolean'
      ? estadoLinea.maestroArticuloProveedor.esCombustible
      : null,
  }),
})

export const completarCargaMaestroArticuloProveedor = (
  estadoLinea,
  { proveedorId, articuloId, requestId, ficha, codigoDocumento },
) => {
  const maestro = estadoLinea.maestroArticuloProveedor
  if (
    maestro?.proveedorId !== proveedorId
    || maestro?.articuloId !== articuloId
    || maestro?.requestId !== requestId
  ) return estadoLinea
  const packCompraAnterior = obtenerPackCompraEfectivo(estadoLinea)
  const packVentaAnterior = estadoLinea.maestroArticuloProveedor?.packCantidad
  const actualizado = {
    ...estadoLinea,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO,
      proveedorId,
      articuloId,
      requestId,
      codigoProveedor: ficha.artic_proveed_id,
      packCompra: ficha.pack_compra,
      packCantidad: ficha.pack_cantidad,
      relacionExiste: ficha.relacion_existe,
      esCombustible: typeof ficha.es_combustible === 'boolean'
        ? ficha.es_combustible
        : estadoLinea.maestroArticuloProveedor.esCombustible,
    }),
  }
  if (!estadoLinea.codigoProveedorDecisionExplicita && codigoDocumento !== undefined) {
    actualizado.actualizacionArticuloProveedor = {
      ...actualizado.actualizacionArticuloProveedor,
      actualizarCodigoProveedor: permiteActualizarCodigoProveedor(compararCodigoProveedor({
        codigoDocumento, maestroArticuloProveedor: actualizado.maestroArticuloProveedor,
      })),
    }
  }
  // La necesidad de escribir en la relación es técnica y se deriva siempre de la decisión confirmada y del maestro
  // vigente (nunca de un flag histórico): crea la relación o difiere del valor registrado.
  if (actualizado.actualizacionArticuloProveedor.usarPackCompra === true) {
    const pack = actualizado.actualizacionArticuloProveedor.packCompra
    actualizado.actualizacionArticuloProveedor = {
      ...actualizado.actualizacionArticuloProveedor,
      actualizarPackCompra: cantidadSesValida(pack) && (!packCompraMaestroValido(actualizado)
        || decimalComparable(pack) !== decimalComparable(actualizado.maestroArticuloProveedor.packCompra)),
    }
  }
  if (!estadoLinea.packCompraDecisionExplicita
    && actualizado.actualizacionArticuloProveedor.usarPackCompra !== true
    && packCompraMaestroValido(actualizado)) {
    actualizado.actualizacionArticuloProveedor = {
      ...actualizado.actualizacionArticuloProveedor,
      packCompra: String(actualizado.maestroArticuloProveedor.packCompra),
      usarPackCompra: true,
      actualizarPackCompra: false,
    }
  }
  const cambiaronInsumosCantidad = decimalComparable(packCompraAnterior ?? '')
      !== decimalComparable(obtenerPackCompraEfectivo(actualizado) ?? '')
    || decimalComparable(packVentaAnterior ?? '')
      !== decimalComparable(actualizado.maestroArticuloProveedor.packCantidad ?? '')
  if (cambiaronInsumosCantidad) {
    actualizado.resolucionCantidad = cantidadEsOverrideOperador(actualizado)
      ? actualizado.resolucionCantidad : null
    actualizado.evaluacionCantidadKey = null
    actualizado.evaluacionCantidadRequestId = null
    actualizado.evaluandoCantidad = false
    actualizado.errorCantidad = ''
  }
  return actualizado
}

export const fallarCargaMaestroArticuloProveedor = (
  estadoLinea,
  { proveedorId, articuloId, requestId, error },
) => {
  const maestro = estadoLinea.maestroArticuloProveedor
  if (
    maestro?.proveedorId !== proveedorId
    || maestro?.articuloId !== articuloId
    || maestro?.requestId !== requestId
  ) return estadoLinea
  return {
    ...estadoLinea,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR,
      proveedorId,
      articuloId,
      requestId,
      error,
      esCombustible: typeof maestro.esCombustible === 'boolean'
        ? maestro.esCombustible
        : null,
    }),
  }
}

export const esMappingAprendido = (sugerencia) => (
  ORIGENES_MAPPING_APRENDIDO.has(sugerencia?.origen)
)

const origenSeleccionPersistido = (origenMatch) => ({
  CODIGO_PROVEEDOR: 'MAPPING_EXISTENTE',
  DESCRIPCION_APRENDIDA: 'MAPPING_EXISTENTE',
  BUSQUEDA_APROXIMADA: 'FUZZY',
  SELECCION_OPERADOR: 'BUSQUEDA_MANUAL',
}[origenMatch] ?? null)

export const crearEstadoRevision = ({
  datos,
  sugerencias,
  propuestasEconomicas = [],
  reglasEconomicasProveedor,
  reglasEconomicasDocumentales,
  reglasEconomicasHistoricas,
  reglasEconomicas = {},
  conciliacionEconomica = null,
  huellasEvidencia = {},
}) => {
  const tipoSugerido = sugerencias.tipo?.tipo ?? null
  const proveedorSugerido = sugerencias.proveedor?.proveedor ?? null
  const tipoPersistido = datos.tipoDocumento?.estadoResolucion === 'RESUELTO'
    && datos.tipoDocumento.codigoSesResuelto != null
  const proveedorPersistido = datos.proveedorResuelto?.estado === 'RESUELTO'
    && datos.proveedorResuelto.proveedorId != null
  const tipoPersistidoCoincide = tipoPersistido
    && tipoSugerido?.descripAbrev === datos.tipoDocumento.codigoSesResuelto
  const proveedorPersistidoCoincide = proveedorPersistido
    && proveedorSugerido?.id === datos.proveedorResuelto.proveedorId
  const tieneCapasEconomicas = reglasEconomicasProveedor !== undefined
    || reglasEconomicasDocumentales !== undefined || reglasEconomicasHistoricas !== undefined
  const reglasProveedor = tieneCapasEconomicas ? reglasEconomicasProveedor ?? {} : reglasEconomicas
  const reglasDocumento = reglasEconomicasDocumentales ?? {}
  const reglasHistoricas = reglasEconomicasHistoricas ?? {}

  return {
    datosDraft: resolverTotalesEstructuralesClaros(datos),
    // Evidencia documental PERSISTIDA tal como llegó del servidor (P7C-1E): interna, inmutable, separada
    // del borrador; sólo la usa el límite HTTP del pie v2 (datosRevisionPieV2). Nunca viaja.
    evidenciaPersistidaPieV2: capturarEvidenciaPersistidaPieV2(datos),
    // Huellas de la evidencia persistida de cada renglón, emitidas por el backend.
    huellasEvidencia: structuredClone(huellasEvidencia ?? {}),
    // Alícuotas de IVA de conceptos decididas por el operador (persistidas con origen OPERADOR).
    ivaConceptosDecididos: Object.fromEntries((datos.lineas ?? [])
      .filter((linea) => linea.tipoLinea === 'CONCEPTO' && linea.resolucionEconomica?.iva?.origen === 'OPERADOR'
        && typeof linea.resolucionEconomica.iva.alicuotaConfirmada === 'string')
      .map((linea) => [linea.numeroLinea, linea.resolucionEconomica.iva.alicuotaConfirmada])),
    propuestasEconomicas: structuredClone(propuestasEconomicas),
    reglasEconomicasProveedor: structuredClone(reglasProveedor),
    reglasEconomicasDocumentales: structuredClone(reglasDocumento),
    reglasEconomicasHistoricas: structuredClone(reglasHistoricas),
    reglasEconomicas: componerReglasEconomicasRevision({
      reglasProveedor,
      reglasHistoricas,
      reglasDocumento,
    }),
    reglasEconomicasTransitorias: {},
    // Reglas que aportó el perfil aprendido del proveedor (sólo procedencia: viajan como transitorias).
    reglasEconomicasPerfil: {},
    // Lo que materializó el perfil aprendido (para descartarlo si cambia el proveedor). null: nada.
    perfilLocalAplicado: null,
    conciliacionEconomica: structuredClone(conciliacionEconomica),
    resolucionCantidadDocumento: crearResolucionCantidadInicial(datos, proveedorSugerido),
    tipo: {
      sugerencia: sugerencias.tipo ?? null,
      seleccionado: tipoSugerido,
      confirmado: tipoPersistidoCoincide,
      resolucionPersistidaInconsistente: tipoPersistido && !tipoPersistidoCoincide,
    },
    proveedor: {
      sugerencia: sugerencias.proveedor ?? null,
      seleccionado: proveedorSugerido,
      confirmado: proveedorPersistidoCoincide,
      resolucionPersistidaInconsistente: proveedorPersistido && !proveedorPersistidoCoincide,
    },
  lineas: Object.fromEntries(datos.lineas.map((linea) => {
    const sugerencia = sugerencias.lineas?.find(
      (item) => item.numeroLinea === linea.numeroLinea,
    )?.sugerencia ?? null
    const resolucionPersistida = linea.tipoLinea === 'ARTICULO'
      && linea.resolucionArticulo?.estado === 'RESUELTO'
      && Number.isSafeInteger(linea.resolucionArticulo.articuloId)
      && linea.resolucionArticulo.articuloId > 0
    const seleccionPersistida = resolucionPersistida
      ? {
          articuloId: linea.resolucionArticulo.articuloId,
          codigoSes: linea.resolucionArticulo.codigoSes,
          descripcion: linea.resolucionArticulo.descripcionSes,
        }
      : null
    const origenPersistido = resolucionPersistida
      ? origenSeleccionPersistido(linea.resolucionArticulo.origenMatch)
      : null
    const mappingAprendido = esMappingAprendido(sugerencia)
    return [linea.numeroLinea, {
      tipoLinea: linea.tipoLinea,
      sugerencia,
      candidatos: [],
      seleccionado: seleccionPersistida ?? sugerencia?.articulo ?? null,
      confirmado: linea.tipoLinea === 'CONCEPTO' || (resolucionPersistida && origenPersistido != null)
        || mappingAprendido,
      mappingAprendido: resolucionPersistida
        ? origenPersistido === 'MAPPING_EXISTENTE'
        : mappingAprendido,
      origenSeleccion: origenPersistido ?? (mappingAprendido ? 'MAPPING_EXISTENTE' : null),
      reemplazoMappingAceptado: false,
      cargando: false,
      solicitado: false,
      requestKey: null,
      error: '',
      buscandoManual: false,
      mostrarAlternativas: false,
      maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
        esCombustible: typeof linea.resolucionArticulo?.esCombustible === 'boolean'
          ? linea.resolucionArticulo.esCombustible
          : null,
      }),
      actualizacionArticuloProveedor: {
        ...linea.actualizacionArticuloProveedor,
        actualizarCodigoProveedor:
          linea.actualizacionArticuloProveedor?.actualizarCodigoProveedor === true,
      },
      codigoProveedorDecisionExplicita: Object.hasOwn(linea.actualizacionArticuloProveedor ?? {}, 'actualizarCodigoProveedor'),
      packCompraDecisionExplicita: Object.hasOwn(linea.actualizacionArticuloProveedor ?? {}, 'actualizarPackCompra'),
      resolucionPresentacion: linea.resolucionPresentacion ?? null,
      resolucionCantidad: linea.resolucionCantidad ?? null,
      resolucionEconomicaConcepto: linea.tipoLinea === 'CONCEPTO'
        ? linea.resolucionEconomica ?? null
        : null,
      evaluacionCantidadKey: null,
      evaluacionCantidadRequestId: null,
      evaluandoCantidad: false,
      errorCantidad: '',
    }]
    })),
  }
}

export const seleccionarAsociacion = (estadoLinea, articulo, origenSeleccion = null) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  packCompraDecisionExplicita: false,
  seleccionado: articulo,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: articulo ? origenSeleccion : null,
  reemplazoMappingAceptado: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
  resolucionPresentacion: null,
  resolucionCantidad: estadoLinea.resolucionCantidad?.origen === 'OPERADOR'
    ? estadoLinea.resolucionCantidad
    : null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
})

const invalidarDependenciasArticuloAnterior = (estadoLinea, articulo, origenSeleccion) => {
  const actualizada = {
    ...estadoLinea,
    codigoProveedorDecisionExplicita: false,
    packCompraDecisionExplicita: false,
    seleccionado: articulo,
    confirmado: false,
    mappingAprendido: false,
    origenSeleccion: articulo ? origenSeleccion : null,
    reemplazoMappingAceptado: false,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    resolucionPresentacion: null,
    resolucionCantidad: null,
    evaluacionCantidadKey: null,
    evaluacionCantidadRequestId: null,
    evaluandoCantidad: false,
    errorCantidad: '',
  }
  delete actualizada.resolucionEconomica
  return actualizada
}

const invalidarEconomiaDeLinea = (datos, numeroLinea) => ({
  ...datos,
  lineas: datos.lineas.map((linea) => {
    if (linea.numeroLinea !== numeroLinea || linea.resolucionEconomica == null) return linea
    const actualizada = { ...linea }
    delete actualizada.resolucionEconomica
    return actualizada
  }),
})

export const seleccionarArticuloRevision = (
  estado,
  numeroLinea,
  articulo,
  origenSeleccion,
) => ({
  ...estado,
  lineas: {
    ...estado.lineas,
    [numeroLinea]: invalidarDependenciasArticuloAnterior(
      estado.lineas[numeroLinea],
      articulo,
      origenSeleccion,
    ),
  },
  datosDraft: invalidarEconomiaDeLinea(estado.datosDraft, numeroLinea),
  propuestasEconomicas: (estado.propuestasEconomicas ?? []).filter(
    (propuesta) => propuesta.numeroLinea !== Number(numeroLinea),
  ),
  conciliacionEconomica: null,
})

const invalidarCantidadDependienteDePack = (linea) => ({
  ...linea,
  resolucionCantidad: cantidadEsOverrideOperador(linea)
    ? linea.resolucionCantidad : null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
  evaluandoCantidad: false,
  errorCantidad: '',
})

export const cambiarPackCompraRevision = (estado, numeroLinea, packCompra) => {
  const lineaActual = estado.lineas[numeroLinea]
  if (lineaActual?.tipoLinea !== 'ARTICULO') return estado

  const decisionActualizada = actualizarDecisionPackCompra(lineaActual, packCompra)
  if (estado.resolucionCantidadDocumento?.semanticaCantidad !== 'PACK') {
    return {
      ...estado,
      lineas: { ...estado.lineas, [numeroLinea]: decisionActualizada },
    }
  }

  return {
    ...estado,
    lineas: {
      ...estado.lineas,
      [numeroLinea]: invalidarCantidadDependienteDePack(decisionActualizada),
    },
    datosDraft: invalidarEconomiaDeLinea(estado.datosDraft, numeroLinea),
    propuestasEconomicas: (estado.propuestasEconomicas ?? []).filter(
      (propuesta) => propuesta.numeroLinea !== Number(numeroLinea),
    ),
    conciliacionEconomica: null,
  }
}

export const confirmarAsociacion = (estadoLinea) => ({
  ...estadoLinea,
  confirmado: Boolean(estadoLinea.seleccionado),
})

// Rematch exacto tras cambiar de proveedor: reutiliza literalmente seleccionarArticuloRevision
// (mismas invalidaciones de maestro/Pack Compra/Cantidad SES/economía que ya aplica cualquier
// selección de artículo) y confirmarAsociacion (misma regla de "confirmado" que ya usan fuzzy y
// manual) — el mapping exacto sólo se distingue por origenSeleccion y por marcar
// mappingAprendido, con el mismo criterio ya existente en esMappingAprendido.
// También fija `sugerencia` con la misma forma que ya produce el backend para una resolución por
// mapping (proyectarSugerenciaArticulo): es el campo que el efecto de fuzzy en la página usa como
// guarda para no volver a pedir candidatos de una línea ya resuelta, y así no se duplica esa regla.
export const aplicarMapeoExactoRevision = (estado, numeroLinea, mapeo) => {
  const { articuloId, codigoSes, descripcion, origenMatch } = mapeo
  const articulo = { articuloId, codigoSes, descripcion }
  const actualizado = seleccionarArticuloRevision(estado, numeroLinea, articulo, 'MAPPING_EXISTENTE')
  return {
    ...actualizado,
    lineas: {
      ...actualizado.lineas,
      [numeroLinea]: {
        ...confirmarAsociacion(actualizado.lineas[numeroLinea]),
        mappingAprendido: esMappingAprendido({ origen: origenMatch }),
        sugerencia: { estado: 'SUGERIDO', origen: origenMatch, articulo },
      },
    },
  }
}

export const incorporarMapeosExactosProveedor = (estado, proveedorId, mapeos) => {
  if (estado.proveedor.seleccionado?.id !== proveedorId) return estado
  return mapeos.reduce(
    (acumulado, mapeo) => aplicarMapeoExactoRevision(acumulado, mapeo.numeroLinea, mapeo),
    estado,
  )
}

export const cambiarTipoLocal = (estado) => ({
  ...estado,
  tipo: {
    ...estado.tipo,
    confirmado: false,
    resolucionPersistidaInconsistente: false,
  },
})

export const iniciarCambioProveedorLocal = (estado) => ({
  ...estado,
  proveedor: {
    ...estado.proveedor,
    confirmado: false,
    resolucionPersistidaInconsistente: false,
  },
})

const resolucionCantidadTrasCambioProveedor = (resolucionCantidad) => {
  if (resolucionCantidad?.origen !== 'OPERADOR') return null
  const valorProvisional = resolucionCantidad.cantidadSesConfirmada
    ?? resolucionCantidad.cantidadSesPropuesta
  if (!cantidadSesValida(valorProvisional)) return null
  return {
    estado: 'AMBIGUA',
    cantidadSesPropuesta: valorProvisional,
    cantidadSesConfirmada: null,
    origen: 'OPERADOR',
    motivo: 'CAMBIO_PROVEEDOR_REQUIERE_CONFIRMACION',
  }
}

const invalidarLineaPorCambioProveedor = (linea) => {
  if (linea.tipoLinea !== 'ARTICULO') return linea
  const conservarIdentidad = ['FUZZY', 'BUSQUEDA_MANUAL'].includes(linea.origenSeleccion)
  const actualizada = {
    ...linea,
    sugerencia: null,
    candidatos: [],
    seleccionado: conservarIdentidad ? linea.seleccionado : null,
    confirmado: false,
    mappingAprendido: false,
    origenSeleccion: conservarIdentidad ? linea.origenSeleccion : null,
    reemplazoMappingAceptado: false,
    cargando: false,
    solicitado: false,
    requestKey: null,
    error: '',
    mostrarAlternativas: false,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    codigoProveedorDecisionExplicita: false,
    packCompraDecisionExplicita: false,
    resolucionCantidad: resolucionCantidadTrasCambioProveedor(linea.resolucionCantidad),
    evaluacionCantidadKey: null,
    evaluacionCantidadRequestId: null,
    evaluandoCantidad: false,
    errorCantidad: '',
  }
  delete actualizada.resolucionEconomica
  return actualizada
}

const invalidarEconomiaArticulos = (datos) => ({
  ...datos,
  lineas: datos.lineas.map((linea) => {
    if (linea.tipoLinea !== 'ARTICULO' || linea.resolucionEconomica == null) return linea
    const actualizada = { ...linea }
    delete actualizada.resolucionEconomica
    return actualizada
  }),
})

const reglasHistoricasCompatiblesConProveedor = (datos, proveedorId) => {
  const interpretacion = datos?.interpretacionEconomicaConfirmada
  if (interpretacion == null || proveedorId == null) return {}
  if (interpretacion.version === 2) {
    return interpretacion.snapshotHistorico?.proveedorId === proveedorId
      ? reglasEconomicasObjeto(interpretacion.snapshotHistorico.reglas) : {}
  }
  return datos.proveedorResuelto?.proveedorId === proveedorId
    ? reglasEconomicasObjeto(interpretacion.reglas) : {}
}

export const cambiarProveedorRevision = (estadoAnterior, proveedor) => {
  // Lo aprendido del proveedor anterior (columnas, agrupación y reglas PERFIL_LOCAL) se descarta; las
  // decisiones del operador y del documento quedan. El perfil del nuevo proveedor no se aplica acá: sólo
  // al recibir del backend un perfil compatible para él (GET /revision).
  const estado = descartarPerfilLocalRevision(estadoAnterior)
  const transitorias = reglasTransitoriasSinPerfil(estado)
  const origenCantidad = estado.resolucionCantidadDocumento?.origen
  const conservarSemantica = [
    RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  ].includes(origenCantidad)
  const reglasHistoricas = reglasHistoricasCompatiblesConProveedor(
    estado.datosDraft,
    proveedor?.id,
  )
  return {
    ...estado,
    datosDraft: invalidarEconomiaArticulos(estado.datosDraft),
    propuestasEconomicas: [],
    conciliacionEconomica: null,
    reglasEconomicasProveedor: {},
    reglasEconomicasHistoricas: structuredClone(reglasHistoricas),
    reglasEconomicasTransitorias: transitorias,
    reglasEconomicasPerfil: {},
    reglasEconomicas: componerReglasEconomicasRevision({
      reglasHistoricas,
      reglasDocumento: estado.reglasEconomicasDocumentales,
      overridesOperador: transitorias,
    }),
    resolucionCantidadDocumento: conservarSemantica
      ? {
          ...estado.resolucionCantidadDocumento,
          guardarComoDefaultProveedor: false,
        }
      : crearResolucionCantidadInicial({}, proveedor),
    proveedor: {
      sugerencia: null,
      seleccionado: proveedor,
      confirmado: false,
      resolucionPersistidaInconsistente: false,
    },
    lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
      numero,
      invalidarLineaPorCambioProveedor(linea),
    ])),
  }
}

// Tras confirmar Verificación Documental (por ejemplo, con el CUIT corregido), la sugerencia de
// proveedor que el backend recalcula por CUIT exacto reemplaza a la de la carga inicial, sólo si
// el operador todavía no confirmó un proveedor. La propuesta sigue requiriendo confirmación.
export const incorporarSugerenciaProveedorRevision = (estado, sugerencia) => {
  const proveedor = sugerencia?.proveedor ?? null
  if (estado.proveedor.confirmado || proveedor == null) return estado
  if (estado.proveedor.seleccionado?.id === proveedor.id) return estado
  const actualizado = cambiarProveedorRevision(estado, proveedor)
  return { ...actualizado, proveedor: { ...actualizado.proveedor, sugerencia } }
}

export const incorporarCandidatos = (estadoLinea, candidatos) => ({
  ...estadoLinea,
  candidatos: candidatos.slice(0, 5),
})

// Compatibilidad de caracterización V1. La UI productiva usa cambiarProveedorRevision.
export const cambiarProveedorLocal = (estado, proveedor) => {
  const origenCantidad = estado.resolucionCantidadDocumento?.origen
  const conservarCantidad = [
    RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  ].includes(origenCantidad)
  return {
    ...estado,
    resolucionCantidadDocumento: conservarCantidad
      ? {
          ...estado.resolucionCantidadDocumento,
          guardarComoDefaultProveedor: false,
        }
      : crearResolucionCantidadInicial({}, proveedor),
    proveedor: {
      sugerencia: null,
      seleccionado: proveedor,
      confirmado: false,
    },
    lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
      numero,
      {
        ...linea,
        sugerencia: null,
        candidatos: [],
        seleccionado: null,
        confirmado: linea.tipoLinea === 'CONCEPTO',
        mappingAprendido: false,
        origenSeleccion: null,
        reemplazoMappingAceptado: false,
        cargando: false,
        solicitado: false,
        requestKey: null,
        error: '',
        mostrarAlternativas: false,
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
        actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
        codigoProveedorDecisionExplicita: false,
        packCompraDecisionExplicita: false,
        resolucionCantidad: linea.resolucionCantidad?.origen === 'OPERADOR'
          ? linea.resolucionCantidad
          : null,
        evaluacionCantidadKey: null,
        evaluacionCantidadRequestId: null,
      },
    ])),
  }
}

export const reabrirSeleccionArticulo = (estadoLinea) => ({
  ...estadoLinea,
  confirmado: false,
  reemplazoMappingAceptado: false,
  mostrarAlternativas: true,
})

export const cambiarArticuloLocal = reabrirSeleccionArticulo

export const aceptarReemplazoMapping = (estadoLinea) => ({
  ...estadoLinea,
  reemplazoMappingAceptado: true,
})

export const reservarConfirmacion = (control) => {
  if (control.current) return false
  control.current = true
  return true
}

export const liberarConfirmacion = (control) => {
  control.current = false
}

export class RevisionDocumentoComprasStateError extends Error {
  constructor(message, code = null) {
    super(message)
    this.name = 'RevisionDocumentoComprasStateError'
    this.code = code
  }
}

// ── Evidencia documental persistida del pie v2 (P7C-1E) ──
// El borrador (datosDraft) es una proyección mutable para la UI: por ejemplo, reinterpretarColumnaDetalle
// reescribe estructuraColumnasDetalle, estructuraColumnasEconomicas y lineas[].extraido. El backend exige
// en el camino v2 que la evidencia sea EXACTAMENTE la persistida (PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA),
// así que en ese límite la evidencia sale de una copia tomada de lo que devolvió el servidor, y las
// decisiones del operador viajan en sus propios campos (interpretacionColumnasDetalleConfirmada, …).
// Misma lista que exigirEvidenciaPersistidaPieV2 en el backend.
export const CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2 = Object.freeze([
  'conceptosPieObservados', 'totalesExtraidos', 'ivaExtraido', 'tributosGlobalesExtraidos',
  'verificacionDocumental', 'estructuraColumnasDetalle', 'estructuraColumnasEconomicas',
])
export const CODIGOS_EVIDENCIA_PIE_V2 = Object.freeze({
  AUSENTE: 'EVIDENCIA_PERSISTIDA_AUSENTE',
  LINEA_INVALIDA: 'EVIDENCIA_PERSISTIDA_LINEA_INVALIDA',
  LINEA_DUPLICADA: 'EVIDENCIA_PERSISTIDA_LINEA_DUPLICADA',
  LINEA_FALTANTE: 'EVIDENCIA_PERSISTIDA_LINEA_FALTANTE',
  LINEA_SOBRANTE: 'EVIDENCIA_PERSISTIDA_LINEA_SOBRANTE',
})
const MENSAJE_EVIDENCIA_PIE_V2 = 'La evidencia del documento cargada no es consistente. Recargá la revisión.'
const errorEvidencia = (code) => new RevisionDocumentoComprasStateError(MENSAJE_EVIDENCIA_PIE_V2, code)
const congelarProfundo = (valor) => {
  if (valor != null && typeof valor === 'object' && !Object.isFrozen(valor)) {
    for (const contenido of Object.values(valor)) congelarProfundo(contenido)
    Object.freeze(valor)
  }
  return valor
}

// Copia inmutable de la evidencia persistida: { campos, lineas }.
//   campos  sólo las propiedades protegidas PRESENTES en los datos (ausente ≠ null: se conserva cuál era)
//   lineas  [{ numeroLinea, extraido? }] en el orden recibido (`extraido` sólo si estaba presente)
// No valida: las líneas se verifican al usarla (fallar cerrado en el límite HTTP, no al cargar).
export const capturarEvidenciaPersistidaPieV2 = (datos) => congelarProfundo({
  campos: Object.fromEntries(CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2
    .filter((campo) => datos != null && Object.hasOwn(datos, campo))
    .map((campo) => [campo, structuredClone(datos[campo])])),
  lineas: (Array.isArray(datos?.lineas) ? datos.lineas : []).map((linea) => ({
    numeroLinea: linea?.numeroLinea,
    ...(linea != null && Object.hasOwn(linea, 'extraido') ? { extraido: structuredClone(linea.extraido) } : {}),
  })),
})

// Una recarga (o una respuesta del servidor con los datos persistidos) reemplaza la copia. Con null la
// copia queda inválida hasta la próxima lectura: el límite v2 falla cerrado mientras tanto.
export const actualizarEvidenciaPersistidaPieV2 = (estado, datosPersistidos) => ({
  ...estado,
  evidenciaPersistidaPieV2: datosPersistidos == null ? null : capturarEvidenciaPersistidaPieV2(datosPersistidos),
})

const numeroLineaValido = (numero) => Number.isSafeInteger(numero) && numero > 0
const indicePorNumeroLinea = (lineas) => {
  const indice = new Map()
  for (const linea of lineas) {
    if (!numeroLineaValido(linea?.numeroLinea)) throw errorEvidencia(CODIGOS_EVIDENCIA_PIE_V2.LINEA_INVALIDA)
    if (indice.has(linea.numeroLinea)) throw errorEvidencia(CODIGOS_EVIDENCIA_PIE_V2.LINEA_DUPLICADA)
    indice.set(linea.numeroLinea, linea)
  }
  return indice
}

// Restituye en `datos` (copia) la evidencia persistida exacta: cada propiedad protegida de nivel superior y
// el `extraido` de cada línea, asociado por numeroLinea (nunca por posición). El conjunto de líneas del
// borrador debe ser exactamente el persistido. Lo demás (decisiones del operador) queda como está.
const restituirEvidenciaPersistidaPieV2 = (datos, evidencia) => {
  if (evidencia == null || typeof evidencia !== 'object' || evidencia.campos == null || typeof evidencia.campos !== 'object'
    || !Array.isArray(evidencia.lineas) || !Array.isArray(datos.lineas)) {
    throw errorEvidencia(CODIGOS_EVIDENCIA_PIE_V2.AUSENTE)
  }
  const persistidas = indicePorNumeroLinea(evidencia.lineas)
  const actuales = indicePorNumeroLinea(datos.lineas)
  for (const numero of actuales.keys()) if (!persistidas.has(numero)) throw errorEvidencia(CODIGOS_EVIDENCIA_PIE_V2.LINEA_FALTANTE)
  for (const numero of persistidas.keys()) if (!actuales.has(numero)) throw errorEvidencia(CODIGOS_EVIDENCIA_PIE_V2.LINEA_SOBRANTE)
  const resultado = { ...datos }
  for (const campo of CAMPOS_EVIDENCIA_DOCUMENTAL_PIE_V2) {
    if (Object.hasOwn(evidencia.campos, campo)) resultado[campo] = structuredClone(evidencia.campos[campo])
    else delete resultado[campo]
  }
  resultado.lineas = datos.lineas.map((linea) => {
    const persistida = persistidas.get(linea.numeroLinea)
    const restituida = { ...linea }
    if (Object.hasOwn(persistida, 'extraido')) restituida.extraido = structuredClone(persistida.extraido)
    else delete restituida.extraido
    return restituida
  })
  return resultado
}

// Documento V2 a confirmar con las decisiones de interpretación materializadas en una sola
// operación: snapshot completo de columnas y contrato del pie observado. Copia: el borrador no
// cambia. Una decisión pendiente lanza; nunca se completa desde la semántica OCR.
const datosConDecisionesConfirmadas = (estado) => {
  if (estado.datosDraft.schemaVersion !== 'compras_documento_v2') return estado.datosDraft
  const datos = { ...estado.datosDraft }
  const columnas = materializarColumnasDetalleConfirmadas(estado)
  if (columnas == null) delete datos.interpretacionColumnasDetalleConfirmada
  else datos.interpretacionColumnasDetalleConfirmada = columnas
  const pieObservado = materializarPieObservadoConfirmado(datos)
  if (pieObservado == null) delete datos.interpretacionPieObservadoConfirmada
  else datos.interpretacionPieObservadoConfirmada = pieObservado
  return datos
}

// Comprobaciones comunes a la confirmación (v1/v2) y a la preparación del pie v2: descuentos vigentes,
// revisión completa (sin exigir el pie) e identidades SES.
const exigirRevisionArmable = ({ documento, estado, duplicado }) => {
  if (interpretacionDescuentosConfirmadaNoVigente(estado.datosDraft)) {
    throw new RevisionDocumentoComprasStateError(MENSAJE_INTERPRETACION_DESCUENTOS_NO_VIGENTE)
  }
  if (reglaDescuentoAsociadoSinInterpretacion(estado)) {
    throw new RevisionDocumentoComprasStateError(MENSAJE_REGLA_DESCUENTO_SIN_INTERPRETACION)
  }
  const progreso = calcularProgresoRevision(estado, duplicado)
  if (!progreso.completa) {
    throw new RevisionDocumentoComprasStateError('La revisión todavía no está completa')
  }
  const mensajePack = mensajePackCompraPendiente(estado)
  if (mensajePack) throw new RevisionDocumentoComprasStateError(mensajePack)
  const tipo = estado.tipo.seleccionado
  const proveedor = estado.proveedor.seleccionado
  if (!tipo?.id || !tipo?.descripAbrev || !proveedor?.id || !documento?.updatedAt) {
    throw new RevisionDocumentoComprasStateError('La revisión no conserva identidades SES válidas')
  }
  return { tipo, proveedor }
}

export const construirPayloadConfirmacion = ({ documento, estado, duplicado }) => {
  const { tipo, proveedor } = exigirRevisionArmable({ documento, estado, duplicado })
  return armarPayloadRevision({ documento, estado, datos: datosConDecisionesConfirmadas(estado), tipo, proveedor })
}

// Datos de la revisión para el pie v2: columnas materializadas como en la confirmación, pero SIN el pie
// v1 (ni la interpretación observada ni sus resoluciones, que el camino v2 no usa) y SIN el bloque v2
// persistido (lo construye sólo el servidor). La evidencia documental NO sale del borrador (que la UI
// legado reproyecta) sino de la copia persistida (P7C-1E): el backend la exige idéntica. Las decisiones
// del operador (columnas confirmadas, cantidades, economía, …) siguen saliendo del estado actual.
const datosRevisionPieV2 = (estado) => {
  const datos = { ...estado.datosDraft }
  const columnas = materializarColumnasDetalleConfirmadas(estado)
  if (columnas == null) delete datos.interpretacionColumnasDetalleConfirmada
  else datos.interpretacionColumnasDetalleConfirmada = columnas
  delete datos.interpretacionPieObservadoConfirmada
  delete datos.resolucionesPieFactura
  delete datos.interpretacionPieV2
  return restituirEvidenciaPersistidaPieV2(datos, estado.evidenciaPersistidaPieV2)
}

// `revision` para POST /pie-v2/preparar y, luego, para confirmar-revision con `pieV2`: el mismo payload
// de confirmación (mismas comprobaciones y armado), sin exigir que el pie esté resuelto, sin `pieV2` y
// sin salida de contingencia. Sólo documentos OCR v2.
export const construirRevisionPreparacionPieV2 = ({ documento, estado, duplicado }) => {
  if (estado.datosDraft.schemaVersion !== 'compras_documento_v2') {
    throw new RevisionDocumentoComprasStateError('El pie v2 sólo está disponible para documentos OCR v2')
  }
  const { tipo, proveedor } = exigirRevisionArmable({ documento, estado, duplicado })
  return armarPayloadRevision({ documento, estado, datos: datosRevisionPieV2(estado), tipo, proveedor })
}

const armarPayloadRevision = ({ documento, estado, datos, tipo, proveedor }) => {
  const propuestasPorLinea = new Map((estado.propuestasEconomicas ?? []).map(
    (propuesta) => [propuesta.numeroLinea, propuesta],
  ))
  const lineasArticulo = estado.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const reglasEconomicasModificadas = Object.keys(
    estado.reglasEconomicasTransitorias ?? {},
  ).length > 0
  const payload = {
    updatedAt: documento.updatedAt,
    datos,
    tipoConfirmado: {
      tipoId: tipo.id,
      codigoSes: tipo.descripAbrev,
    },
    proveedorConfirmado: {
      proveedorId: proveedor.id,
    },
    articulosConfirmados: lineasArticulo
      .map((linea) => {
        const confirmacion = estado.lineas[linea.numeroLinea]
        if (
          !confirmacion?.confirmado
          || !confirmacion.seleccionado?.articuloId
          || !['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL'].includes(confirmacion.origenSeleccion)
        ) {
          throw new RevisionDocumentoComprasStateError('Todos los artículos deben estar confirmados')
        }
        const resolucionPresentacion = obtenerResolucionPresentacionEfectiva({
          lineaDocumento: linea,
          estadoLinea: confirmacion,
          resolucionCantidadDocumento: estado.resolucionCantidadDocumento,
        })
        const resolucionEconomicaPropuesta = confirmarResolucionEconomicaPropuesta(
          propuestasPorLinea.get(linea.numeroLinea),
        )
        const debeMaterializarEconomia = reglasEconomicasModificadas
          || linea.resolucionEconomica == null
        return {
          numeroLinea: linea.numeroLinea,
          articuloId: confirmacion.seleccionado.articuloId,
          esCombustible: typeof confirmacion.maestroArticuloProveedor?.esCombustible === 'boolean'
            ? confirmacion.maestroArticuloProveedor.esCombustible
            : null,
          origenSeleccion: confirmacion.origenSeleccion,
          reemplazoMappingAceptado: confirmacion.reemplazoMappingAceptado === true,
          actualizacionArticuloProveedor: actualizacionProveedorParaPayload(
            confirmacion.actualizacionArticuloProveedor,
          ),
          resolucionCantidad: resolucionCantidadConfirmable(confirmacion.resolucionCantidad),
          ...(resolucionPresentacion?.estado === 'CONFIRMADA'
            ? { resolucionPresentacion }
            : {}),
          ...(debeMaterializarEconomia && resolucionEconomicaPropuesta != null ? {
            resolucionEconomica: resolucionEconomicaPropuesta,
          } : {}),
        }
      }),
  }
  if (estado.datosDraft.schemaVersion === 'compras_documento_v2') {
    const absorbidosPayload = renglonesAbsorbidosRevision(estado.datosDraft)
    payload.conceptosEconomicosConfirmados = estado.datosDraft.lineas
      .filter((linea) => conceptoRequiereConfirmacionRevision(estado, linea, absorbidosPayload))
      .map((linea) => {
        const resolucionEconomica = resolucionEconomicaConceptoEfectiva(estado, linea)
        if (!resolucionConceptoConfirmada(resolucionEconomica)) {
          throw new RevisionDocumentoComprasStateError(
            `El concepto “${descripcionLineaPendiente(linea)}” requiere confirmación económica`,
          )
        }
        return {
          numeroLinea: linea.numeroLinea,
          resolucionEconomica: structuredClone(resolucionEconomica),
        }
      })
  }
  if (Object.keys(estado.reglasEconomicasTransitorias ?? {}).length > 0) {
    payload.reglasEconomicasTransitorias = structuredClone(
      estado.reglasEconomicasTransitorias,
    )
  }
  if (estado.resolucionCantidadDocumento != null) {
    payload.resolucionCantidadDocumento = estado.resolucionCantidadDocumento.version === 2
      ? {
          version: 2,
          semanticaCantidad: estado.resolucionCantidadDocumento.semanticaCantidad,
          ordenColumnaUnidadesPorPresentacion:
            estado.resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion ?? null,
        }
      : {
          semanticaCantidad: estado.resolucionCantidadDocumento.semanticaCantidad,
          guardarComoDefaultProveedor:
            estado.resolucionCantidadDocumento.guardarComoDefaultProveedor === true,
        }
  }
  return payload
}

export const CONFIRMACION_REVISION_ESTADOS = Object.freeze({
  INACTIVA: 'INACTIVA',
  GUARDANDO: 'GUARDANDO',
  PERSISTIDA: 'PERSISTIDA',
  CONFLICTO_VERSION: 'CONFLICTO_VERSION',
  CONFLICTO_MAPPING: 'CONFLICTO_MAPPING',
  DUPLICADO: 'DUPLICADO',
  ERROR: 'ERROR',
})

export const clasificarErrorConfirmacion = (error) => {
  const mensaje = typeof error?.message === 'string' ? error.message : ''
  if (error?.status === 409 && mensaje.includes('fue modificado')) {
    return { estado: CONFIRMACION_REVISION_ESTADOS.CONFLICTO_VERSION, mensaje }
  }
  if (error?.status === 409 && mensaje.includes('asociación aprendida')) {
    return { estado: CONFIRMACION_REVISION_ESTADOS.CONFLICTO_MAPPING, mensaje }
  }
  if (error?.status === 409 && (mensaje.includes('ya está registrado') || mensaje.includes('Ya existe un remito'))) {
    return {
      estado: CONFIRMACION_REVISION_ESTADOS.DUPLICADO,
      mensaje: 'Este comprobante ya está registrado.',
    }
  }
  return {
    estado: CONFIRMACION_REVISION_ESTADOS.ERROR,
    mensaje: error?.status === 409 && mensaje
      ? mensaje
      : 'No se pudo confirmar la revisión.',
  }
}

export const DUPLICADO_ESTADOS = Object.freeze({
  SIN_DATOS: 'SIN_DATOS',
  VERIFICANDO: 'VERIFICANDO',
  SIN_DUPLICADO: 'SIN_DUPLICADO',
  DUPLICADO: 'DUPLICADO',
  ERROR: 'ERROR',
})

export const crearEstadoDuplicado = (estado = DUPLICADO_ESTADOS.SIN_DATOS, extras = {}) => ({
  estado,
  comprobanteId: null,
  error: '',
  ...extras,
})

export const resolverEstadoDuplicado = ({ duplicado, comprobanteId }) => crearEstadoDuplicado(
  duplicado ? DUPLICADO_ESTADOS.DUPLICADO : DUPLICADO_ESTADOS.SIN_DUPLICADO,
  { comprobanteId },
)

export const calcularProgresoRevision = (
  { datosDraft, tipo, proveedor, lineas },
  duplicado = crearEstadoDuplicado(),
) => {
  const articulos = datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const confirmados = articulos.filter((linea) => lineas[linea.numeroLinea]?.confirmado).length
  const cantidadesConfirmables = articulos.filter((linea) => (
    resolucionCantidadConfirmable(lineas[linea.numeroLinea]?.resolucionCantidad) != null
  )).length
  return {
    articulos: articulos.length,
    confirmados,
    cantidadesConfirmables,
    completa: tipo.confirmado
      && proveedor.confirmado
      && confirmados === articulos.length
      && cantidadesConfirmables === articulos.length
      && conceptosEconomicosPuedenAvanzar({ datosDraft, lineas })
      && duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO,
  }
}

export const correspondenciaArticuloResuelta = (estadoLinea) => (
  estadoLinea?.confirmado === true
  && Number.isSafeInteger(Number(estadoLinea.seleccionado?.articuloId))
  && Number(estadoLinea.seleccionado.articuloId) > 0
  && ['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL'].includes(
    estadoLinea.origenSeleccion,
  )
)

export const correspondenciasArticulosPuedenAvanzar = ({ datosDraft, lineas }) => (
  datosDraft.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO')
    .every((linea) => correspondenciaArticuloResuelta(lineas[linea.numeroLinea]))
)

export const interpretacionCantidadPuedeAvanzar = (resolucionCantidadDocumento) => (
  resolucionCantidadDocumento?.version === 2
    ? ['UNIDADES', 'PRESENTACION', 'OTRA'].includes(
        resolucionCantidadDocumento.semanticaCantidad,
      ) && [
        RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
        RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
        RESOLUCION_CANTIDAD_ORIGENES.PERFIL_LOCAL,
      ].includes(resolucionCantidadDocumento.origen)
    : ['UNIDADES', 'PACK'].includes(resolucionCantidadDocumento?.semanticaCantidad)
      && resolucionCantidadDocumento?.origen !== RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR
)

// Todo artículo necesita un Pack Compra confirmado (UNIDADES = 1 o PACK = N). 0 / vacío es pendiente y no avanza.
export const lineasPackCompraPendiente = ({ datosDraft, lineas }) => datosDraft.lineas
  .filter((linea) => linea.tipoLinea === 'ARTICULO')
  .filter((linea) => obtenerPackCompraEfectivo(lineas[linea.numeroLinea]) == null)

export const packsCompraPuedenAvanzar = ({
  datosDraft, lineas, resolucionCantidadDocumento,
}) => {
  if (lineasPackCompraPendiente({ datosDraft, lineas }).length > 0) return false
  if (resolucionCantidadDocumento?.version === 2) {
    if (resolucionCantidadDocumento.semanticaCantidad !== 'PRESENTACION') return true
    return datosDraft.lineas
      .filter((linea) => linea.tipoLinea === 'ARTICULO')
      .every((linea) => obtenerResolucionPresentacionEfectiva({
        lineaDocumento: linea,
        estadoLinea: lineas[linea.numeroLinea],
        resolucionCantidadDocumento,
      })?.estado === 'CONFIRMADA')
  }
  return datosDraft.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO')
    .every((linea) => cantidadSesValida(String(
      obtenerPackCompraEfectivo(lineas[linea.numeroLinea]) ?? '',
    )))
}

const cantidadDocumentalPositivaMenorQueUno = (valor) => {
  const coincidencia = /^0\.(\d+)$/.exec(String(valor ?? '').trim())
  return coincidencia != null && /[1-9]/.test(coincidencia[1])
}

export const lineasCantidadNoConvencional = ({ datosDraft, lineas, resolucionCantidadDocumento }) => (
  resolucionCantidadDocumento?.semanticaCantidad === 'PACK'
    ? datosDraft.lineas.filter((linea) => (
        linea.tipoLinea === 'ARTICULO'
        && cantidadDocumentalPositivaMenorQueUno(linea.extraido?.cantidad)
        && lineas[linea.numeroLinea] != null
      ))
    : []
)

export const cantidadesNoConvencionalesPuedenAvanzar = (estado) => (
  lineasCantidadNoConvencional(estado).every((linea) => {
    const resolucion = estado.lineas[linea.numeroLinea]?.resolucionCantidad
    return resolucion?.estado === 'CONFIRMADA'
      && cantidadSesValida(String(resolucion.cantidadSesConfirmada ?? ''))
  })
)

export const cantidadesConvencionalesPuedenAvanzar = (estado) => {
  const noConvencionales = new Set(
    lineasCantidadNoConvencional(estado).map((linea) => linea.numeroLinea),
  )
  return estado.datosDraft.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO'
      && !noConvencionales.has(linea.numeroLinea))
    .every((linea) => (
      estado.lineas[linea.numeroLinea]?.evaluandoCantidad !== true
      && resolucionCantidadConfirmable(
        estado.lineas[linea.numeroLinea]?.resolucionCantidad,
      ) != null
    ))
}

export const columnasBonificacionRevision = (datos) => columnasEconomicasRevision(datos).filter(
  (columna) => ['DESCUENTO_IMPORTE', 'DESCUENTO_PORCENTAJE'].includes(columna.semantica),
)

export const bonificacionRequierePaso = (estado) => (
  columnasBonificacionRevision(estado?.datosDraft).length > 0
)

const valorEconomicoPropuestoValido = (valor) => (
  /^(?:0|[1-9]\d*)\.\d{6}$/.test(String(valor ?? ''))
)

export const evaluacionPrecioCostoConfirmable = ({ datosDraft, propuestasEconomicas }) => {
  const propuestas = new Map((propuestasEconomicas ?? []).map(
    (propuesta) => [propuesta.numeroLinea, propuesta],
  ))
  const articulos = (datosDraft?.lineas ?? []).filter(
    (linea) => linea.tipoLinea === 'ARTICULO',
  )
  return articulos.length > 0 && articulos.every((linea) => {
    const propuesta = propuestas.get(linea.numeroLinea)
    const precio = propuesta?.resolucionEconomica?.precioCosto
    return propuesta?.estado === 'PROPUESTA'
      && precio?.estado === 'PROPUESTA'
      && valorEconomicoPropuestoValido(precio.valorUnitarioSesPropuesto)
  })
}

export const precioCostoPuedeAvanzar = (estado) => {
  const tieneArticulos = (estado?.datosDraft?.lineas ?? [])
    .some((linea) => linea.tipoLinea === 'ARTICULO')
  if (tieneArticulos && !reglaPrecioCompleta(estado?.reglasEconomicas?.PRECIO_COSTO)) return false
  return (!tieneArticulos || evaluacionPrecioCostoConfirmable(estado))
    && conceptosEconomicosPuedenAvanzar(estado)
}

const decimalNoNegativoValido = (valor) => {
  const numero = Number(valor)
  return String(valor ?? '').trim() !== '' && Number.isFinite(numero) && numero >= 0
}

export const conceptoTieneContratoLegacySuficiente = (linea) => {
  const cantidad = Number(linea?.extraido?.cantidad)
  if (linea?.tipoLinea !== 'CONCEPTO' || !Number.isFinite(cantidad) || cantidad <= 0) return false
  const ivaImporte = Number(linea.extraido?.ivaImporte)
  const ivaAlicuotaObservada = String(linea.extraido?.ivaAlicuota ?? '').trim()
  const ivaAlicuota = Number(ivaAlicuotaObservada)
  if (Number.isFinite(ivaImporte) && ivaImporte > 0
    && (ivaAlicuotaObservada === '' || !Number.isFinite(ivaAlicuota) || ivaAlicuota < 0)) return false
  return decimalNoNegativoValido(linea.extraido?.precioUnitarioFinal)
    || decimalNoNegativoValido(linea.extraido?.netoLinea)
}

const resolucionConceptoConfirmada = (resolucion) => (
  resolucion?.precioCosto?.estado === 'CONFIRMADA'
  && valorEconomicoPropuestoValido(resolucion.precioCosto.valorUnitarioSesConfirmado)
  && resolucion.ajustePrecisionNeto?.estado === 'CONFIRMADA'
  && typeof resolucion.ajustePrecisionNeto.valorConfirmado === 'string'
  && resolucion.iva?.estado === 'CONFIRMADA'
  && valorEconomicoPropuestoValido(resolucion.iva.alicuotaConfirmada)
  && Number.isSafeInteger(resolucion.iva.ivaTipoIdConfirmado)
  && resolucion.iva.ivaTipoIdConfirmado > 0
)

// Concepto con una alícuota de IVA decidida por el operador (por ejemplo, propuesta de IA aplicada):
// aunque tenga contrato documental legacy, requiere su resolución económica verificada por SES.
export const conceptoConIvaDecidido = (estado, linea) => (
  typeof estado?.ivaConceptosDecididos?.[linea?.numeroLinea] === 'string'
)

const conceptoRequiereConfirmacionRevision = (estado, linea, absorbidos) => (
  linea?.tipoLinea === 'CONCEPTO'
  && !absorbidos.has(linea.numeroLinea)
  && (!conceptoTieneContratoLegacySuficiente(linea) || conceptoConIvaDecidido(estado, linea))
)

// Alícuotas decididas que SES debe usar al evaluar la economía (payload de evaluar-economia-revision).
export const construirIvaConceptosEconomia = (estado) => Object.entries(estado?.ivaConceptosDecididos ?? {})
  .filter(([, alicuota]) => typeof alicuota === 'string')
  .map(([numeroLinea, alicuota]) => ({ numeroLinea: Number(numeroLinea), alicuota }))
  .sort((a, b) => a.numeroLinea - b.numeroLinea)

export const resolucionEconomicaConceptoEfectiva = (estado, linea) => (
  estado?.lineas?.[linea.numeroLinea]?.resolucionEconomicaConcepto
  ?? linea.resolucionEconomica
  ?? null
)

export const conceptosEconomicosPuedenAvanzar = (estado) => (
  estado?.datosDraft?.schemaVersion !== 'compras_documento_v2'
  || (estado?.datosDraft?.lineas ?? [])
    .filter((linea) => linea.tipoLinea === 'CONCEPTO')
    .every((linea) => !conceptoRequiereConfirmacionRevision(estado, linea, renglonesAbsorbidosRevision(estado.datosDraft))
      || resolucionConceptoConfirmada(resolucionEconomicaConceptoEfectiva(estado, linea)))
)

export const confirmarConceptoEconomico = (estado, numeroLinea) => {
  const linea = estado?.datosDraft?.lineas?.find(
    (actual) => actual.numeroLinea === Number(numeroLinea) && actual.tipoLinea === 'CONCEPTO',
  )
  const propuesta = estado?.propuestasEconomicas?.find(
    (actual) => actual.numeroLinea === Number(numeroLinea),
  )
  const resolucion = confirmarResolucionEconomicaPropuesta(propuesta)
  if (linea == null || resolucion == null) return estado
  return {
    ...estado,
    lineas: {
      ...estado.lineas,
      [numeroLinea]: {
        ...estado.lineas[numeroLinea],
        resolucionEconomicaConcepto: resolucion,
      },
    },
  }
}

const descripcionLineaPendiente = (linea) => (
  linea?.extraido?.descripcion || `línea ${linea?.numeroLinea ?? ''}`.trim()
)

// Mensaje único para un Pack Compra sin resolver (0, vacío, PACK sin cantidad): lo usan el paso Presentación y toda
// precondición de confirmación (normal, pie V2, CONTINGENCIA). null si todos los artículos están resueltos.
export const mensajePackCompraPendiente = (estado) => {
  const sinPack = lineasPackCompraPendiente(estado)[0]
  if (!sinPack) return null
  return `Indicá si el proveedor factura “${descripcionLineaPendiente(sinPack)}” por Unidades o por Pack (con sus unidades).`
}

// Describe el primer pendiente que ya determina el gating de cada paso. Esta función no decide
// si se puede avanzar ni agrega obligaciones: sólo traduce a un mensaje concreto las mismas
// condiciones evaluadas por RevisionDocumentoComprasPage.
export const mensajePendientePasoWizard = ({
  paso,
  estado,
  duplicado,
  columnasDetalleOverrides = {},
}) => {
  if (paso === 'ENCABEZADO') {
    if (estado?.tipo?.confirmado !== true) return 'Confirmá el tipo de comprobante para continuar.'
    if (estado?.proveedor?.confirmado !== true) return 'Confirmá el proveedor para continuar.'
    if (duplicado?.estado === DUPLICADO_ESTADOS.DUPLICADO) {
      return 'El comprobante está marcado como duplicado. Resolvé ese control para continuar.'
    }
    return 'Esperá a que finalice el control de duplicados para continuar.'
  }

  if (paso === 'COLUMNAS_DETALLE') {
    const pendiente = preguntasColumnasDetalle(
      estado?.datosDraft, columnasDetalleOverrides,
    ).find((pregunta) => pregunta.requiereDecision && !pregunta.resuelta)
    if (!pendiente) return 'Completá la interpretación pendiente de las columnas del detalle.'
    if (pendiente.semantica === 'TRIBUTO_LINEA') {
      return `Completá qué tributo representa y cómo está expresada la columna “${pendiente.encabezado}”.`
    }
    return `Confirmá la interpretación de la columna “${pendiente.encabezado}”.`
  }

  if (paso === 'CORRESPONDENCIA_ARTICULOS') {
    const pendiente = estado?.datosDraft?.lineas?.find((linea) => (
      linea.tipoLinea === 'ARTICULO'
      && !correspondenciaArticuloResuelta(estado?.lineas?.[linea.numeroLinea])
    ))
    return pendiente
      ? `Confirmá la correspondencia SES de “${descripcionLineaPendiente(pendiente)}”.`
      : 'Confirmá todas las correspondencias de artículos para continuar.'
  }

  if (paso === 'PACK_COMPRA_ARTICULOS') {
    if (!interpretacionCantidadPuedeAvanzar(estado?.resolucionCantidadDocumento)) {
      return 'Confirmá qué representa la cantidad impresa en este comprobante.'
    }
    const mensajePack = mensajePackCompraPendiente(estado)
    if (mensajePack) return mensajePack
    if (!packsCompraPuedenAvanzar(estado)) {
      const pendiente = estado?.datosDraft?.lineas?.find((linea) => (
        linea.tipoLinea === 'ARTICULO'
        && obtenerResolucionPresentacionEfectiva({
          lineaDocumento: linea,
          estadoLinea: estado?.lineas?.[linea.numeroLinea],
          resolucionCantidadDocumento: estado?.resolucionCantidadDocumento,
        })?.estado !== 'CONFIRMADA'
      ))
      return pendiente
        ? `Confirmá la Presentación (Pack) de “${descripcionLineaPendiente(pendiente)}”.`
        : 'Confirmá las presentaciones de los artículos para continuar.'
    }
    const pendiente = estado?.datosDraft?.lineas?.find((linea) => (
      linea.tipoLinea === 'ARTICULO'
      && resolucionCantidadConfirmable(estado?.lineas?.[linea.numeroLinea]?.resolucionCantidad) == null
    ))
    return pendiente
      ? `Confirmá la Cantidad SES de “${descripcionLineaPendiente(pendiente)}”.`
      : 'Confirmá las cantidades SES para continuar.'
  }

  if (paso === 'CANTIDADES_NO_CONVENCIONALES') {
    const pendiente = lineasCantidadNoConvencional(estado).find((linea) => {
      const resolucion = estado?.lineas?.[linea.numeroLinea]?.resolucionCantidad
      return resolucion?.estado !== 'CONFIRMADA'
        || !cantidadSesValida(String(resolucion?.cantidadSesConfirmada ?? ''))
    })
    return pendiente
      ? `Confirmá la Cantidad SES de “${descripcionLineaPendiente(pendiente)}”.`
      : 'Confirmá las cantidades SES pendientes para continuar.'
  }

  if (paso === 'BONIFICACION') {
    const absorbidos = renglonesAbsorbidosRevision(estado?.datosDraft)
    const conceptoPendiente = estado?.datosDraft?.lineas?.find((linea) => (
      conceptoRequiereConfirmacionRevision(estado, linea, absorbidos)
      && !resolucionConceptoConfirmada(resolucionEconomicaConceptoEfectiva(estado, linea))
    ))
    if (conceptoPendiente) {
      const propuesta = estado?.propuestasEconomicas?.find(
        (actual) => actual.numeroLinea === conceptoPendiente.numeroLinea,
      )
      return propuesta?.estado === 'PROPUESTA'
        ? `Confirmá la economía del concepto “${descripcionLineaPendiente(conceptoPendiente)}”.`
        : `Revisá el concepto “${descripcionLineaPendiente(conceptoPendiente)}”: ${mensajeAmbiguedadEconomica(propuesta?.motivo)}`
    }
    if (!reglaPrecioCompleta(estado?.reglasEconomicas?.PRECIO_COSTO)) {
      return 'Completá la columna y la forma del Precio de costo.'
    }
    const ambigua = (estado?.propuestasEconomicas ?? []).find(
      (propuesta) => propuesta?.estado !== 'PROPUESTA',
    )
    return ambigua
      ? `Revisá el Precio de costo de la línea ${ambigua.numeroLinea}: ${mensajeAmbiguedadEconomica(ambigua.motivo)}`
      : 'Calculá y confirmá el Precio de costo de todos los artículos.'
  }

  if (paso === 'TOTALES_COMPROBANTE') {
    const conceptos = construirConceptosPieFactura(estado?.datosDraft)
    const total = conceptos.find(
      (concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE',
    )
    if (!total || !importeDecimalPieRepresentable(total.importe)) {
      return 'Confirmá un Total Final documental válido para continuar.'
    }
    const pendiente = conceptos.find((concepto) => {
      if (!importeMaterialPie(concepto.importe)) return false
      const resolucion = concepto.resolucion
      if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') return false
      if (resolucion?.tipoResolucion === 'TRIBUTO_SES') {
        return !(Number.isSafeInteger(resolucion.tributoSesId) && resolucion.tributoSesId > 0
          && Number.isSafeInteger(resolucion.tributosRolesID) && resolucion.tributosRolesID > 0)
      }
      return resolucion?.tipoResolucion !== 'ESTRUCTURAL'
    })
    if (pendiente) return `Resolvé el concepto “${pendiente.etiqueta}” para continuar.`
    const aparicionPendiente = preguntasPieObservado(estado?.datosDraft)
      .find((pregunta) => !pregunta.resuelta)
    return aparicionPendiente
      ? `Indicá qué representa “${aparicionPendiente.etiquetaObservada ?? `concepto ${aparicionPendiente.orden}`}” en el pie del comprobante.`
      : 'Confirmá un único Total Final documental para continuar.'
  }

  return 'Completá los datos pendientes de este paso para continuar.'
}

// Alias transitorio: el identificador interno del paso continúa siendo BONIFICACION, pero su
// obligación funcional es resolver Precio de costo, exista o no una bonificación documental.
export const bonificacionPuedeAvanzar = precioCostoPuedeAvanzar

export const establecerTipoFiscalArticuloRevision = (estado, numeroLinea, esCombustible) => {
  if (typeof esCombustible !== 'boolean' || estado.lineas[numeroLinea] == null) return estado
  return {
    ...estado,
    conciliacionEconomica: null,
    lineas: {
      ...estado.lineas,
      [numeroLinea]: {
        ...estado.lineas[numeroLinea],
        maestroArticuloProveedor: {
          ...estado.lineas[numeroLinea].maestroArticuloProveedor,
          esCombustible,
        },
      },
    },
  }
}

// `totalesResueltos`: por defecto el pie v1 (totalesComprobantePuedenAvanzar); con el pie v2, lo decide
// evaluarConfirmacionPieV2 (pieV2ReviewState).
export const resumenInterpretacionPuedeConfirmarse = (estado, { totalesResueltos = undefined } = {}) => {
  const articulos = estado.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const cantidadesCompletas = articulos.every((linea) => (
    resolucionCantidadConfirmable(estado.lineas[linea.numeroLinea]?.resolucionCantidad) != null
  ))
  return correspondenciasArticulosPuedenAvanzar(estado)
    && interpretacionCantidadPuedeAvanzar(estado.resolucionCantidadDocumento)
    && packsCompraPuedenAvanzar(estado)
    && cantidadesCompletas
    && precioCostoPuedeAvanzar(estado)
    && (totalesResueltos === undefined ? totalesComprobantePuedenAvanzar(estado.datosDraft) : totalesResueltos === true)
}

export const debeConfirmarSalida = (dirty) => Boolean(dirty)

// F5, recarga o cierre de pestaña/navegador: advertencia nativa sólo mientras haya cambios del
// operador sin confirmar. Devuelve la limpieza para usarse como efecto de React.
export const registrarAdvertenciaSalidaSinConfirmar = ({ dirty, destino = globalThis.window }) => {
  if (!debeConfirmarSalida(dirty) || typeof destino?.addEventListener !== 'function') return undefined
  const advertir = (evento) => {
    evento.preventDefault()
    evento.returnValue = ''
  }
  destino.addEventListener('beforeunload', advertir)
  return () => destino.removeEventListener('beforeunload', advertir)
}

export const etiquetaTributoObservado = ({ codigoObservado, descripcionObservada }) => {
  const partes = [codigoObservado, descripcionObservada]
    .map((valor) => typeof valor === 'string' ? valor.trim() : '')
    .filter(Boolean)
  return partes.length > 0 ? partes.join(' — ') : 'Tributo observado'
}

// Mensajes de advertencia OCR asociados a proveedorExtraido (p.ej. CUIT inválido). Expone sólo
// el texto para el operador, nunca el código interno ni el nombre de campo del JSON.
export const advertenciasProveedorExtraido = (datos) => (
  Array.isArray(datos?.advertencias)
    ? datos.advertencias
      .filter((advertencia) => typeof advertencia?.campo === 'string'
        && advertencia.campo.startsWith('proveedorExtraido.'))
      .map((advertencia) => String(advertencia?.mensaje ?? '').trim())
      .filter(Boolean)
    : []
)

export const TOTALES_DOCUMENTALES = Object.freeze([
  ['netoGravado', 'Neto gravado'],
  ['netoNoGravado', 'Neto no gravado'],
  ['exento', 'Exento'],
  ['iva', 'IVA'],
  ['total', 'Total'],
])

// Navegación del Wizard (Review OCR V2). Los tres primeros identificadores son pasos reales;
// 'REVIEW_V1_TRANSITORIO' mantiene temporalmente el resto del Review actual mientras sus próximos
// bloques todavía no fueron migrados al Wizard.
export const PASOS_WIZARD_REVISION = Object.freeze([
  'ENCABEZADO',
  // El matching de artículos va antes de interpretar columnas: las etapas con IA reciben las
  // asociaciones confirmadas y los conceptos marcados por el operador.
  'CORRESPONDENCIA_ARTICULOS',
  'COLUMNAS_DETALLE',
  'PACK_COMPRA_ARTICULOS',
  'CANTIDADES_NO_CONVENCIONALES',
  'BONIFICACION',
  'TOTALES_COMPROBANTE',
  'RESUMEN_INTERPRETACION',
])

export const verificacionDocumentalConfirmada = (datosDraft) =>
  datosDraft?.verificacionDocumental?.confirmada === true

export const verificacionDocumentalPuedeAvanzar = (datosDraft) =>
  verificacionDocumentalConfirmada(datosDraft)

export const actualizarVerificacionDocumental = (datosDraft, confirmada) => ({
  ...datosDraft,
  verificacionDocumental: { confirmada },
})

// Extrae el contrato explícito de correcciones documentales para PATCH verificacion-documental.
// Solo incluye campos editables desde Verificación; excluye campos de resolución SES.
export const extraerCorreccionesVerificacion = (datos) => {
  const encabezado = datos?.encabezado ?? {}
  const proveedor = datos?.proveedorExtraido ?? {}
  const lineasDocumentales = datos?.lineas ?? []

  return {
    encabezado: {
      fechaEmision: encabezado.fechaEmision ?? null,
      fechaVencimiento: encabezado.fechaVencimiento ?? null,
      puntoVenta: encabezado.puntoVenta ?? null,
      numero: encabezado.numero ?? null,
      periodoFiscal: encabezado.periodoFiscal ?? null,
    },
    proveedor: {
      razonSocial: proveedor.razonSocial ?? null,
      cuit: proveedor.cuit ?? null,
      cuitObservado: proveedor.cuitObservado ?? proveedor.cuit ?? null,
    },
    lineas: lineasDocumentales.map((linea) => ({
      numeroLinea: linea.numeroLinea,
      codigoProveedor: linea.extraido?.codigoProveedor ?? null,
      descripcion: linea.extraido?.descripcion ?? null,
      unidad: linea.extraido?.unidad ?? null,
      cantidad: linea.extraido?.cantidad ?? null,
      valoresEconomicosObservados: Array.isArray(linea.extraido?.valoresEconomicosObservados)
        ? linea.extraido.valoresEconomicosObservados.map((valor) => ({
            ordenColumna: valor.ordenColumna,
            valorObservado: valor.valorObservado ?? null,
            valorDecimal: valor.valorDecimal ?? null,
          }))
        : [],
      valoresColumnasDetalleObservados: Array.isArray(
        linea.extraido?.valoresColumnasDetalleObservados,
      )
        ? linea.extraido.valoresColumnasDetalleObservados.map((valor) => ({
            ordenColumna: valor.ordenColumna,
            valorObservado: valor.valorObservado ?? null,
            valorDecimal: valor.valorDecimal ?? null,
          }))
        : [],
    })),
    ...(Array.isArray(datos?.conceptosPieObservados)
      ? {
          pie: {
            conceptosPieObservados: datos.conceptosPieObservados.map((concepto) => ({
              orden: concepto.orden,
              etiquetaObservada: concepto.etiquetaObservada ?? null,
              valorObservado: concepto.valorObservado ?? null,
              valorDecimal: concepto.valorDecimal ?? null,
            })),
          },
        }
      : {}),
  }
}

export const pasosWizardRevision = (estado) => PASOS_WIZARD_REVISION.filter((paso) => (
  !(estado && paso === 'CANTIDADES_NO_CONVENCIONALES'
    && lineasCantidadNoConvencional(estado).length === 0)
))

export const pasoWizardInicial = () => 0

export const avanzarPasoWizard = (pasoActual, totalPasos) => (
  pasoActual < totalPasos - 1 ? pasoActual + 1 : pasoActual
)

export const retrocederPasoWizard = (pasoActual) => (
  pasoActual > 0 ? pasoActual - 1 : pasoActual
)

// Condición para que el Paso 1 (Encabezado) permita avanzar: reutiliza exactamente los mismos
// tres indicadores que ya usa calcularProgresoRevision (tipo/proveedor confirmados y ausencia
// de duplicado) — sin sus condiciones de artículos/cantidades, que pertenecen a pasos
// posteriores todavía no implementados. No es una regla de negocio nueva: es la misma
// combinación que hoy ya se muestra junta en las badges del footer de RevisionDocumentoComprasPage.
export const encabezadoRevisionPuedeAvanzar = ({ tipo, proveedor, duplicado }) => (
  tipo?.confirmado === true
  && proveedor?.confirmado === true
  && duplicado?.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO
)
