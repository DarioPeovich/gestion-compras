import {
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  aplicarEvaluacionEconomicaRevision,
  cambiarSemanticaCantidadDocumento,
  columnasDetallePuedenAvanzar,
  correspondenciaArticuloResuelta,
  correspondenciasArticulosPuedenAvanzar,
  decimalPositivoCanonico6,
  packCompraMaestroValido,
  packVentaCanonico,
  preguntasColumnasDetalle,
  resolucionCantidadConfirmable,
} from './revisionDocumentoComprasState.js'

// IA contextual POR ETAPAS de Review V2 (columnas → cantidad y presentación → economía del detalle).
// Cada resultado vive sólo en memoria de la sesión, asociado a la clave de los insumos con que se
// pidió: si cambia una decisión anterior, deja de ser vigente y no puede aplicarse. Aplicar una
// propuesta nunca reemplaza una decisión que el operador ya tomó: la contradicción se informa.

export const ETAPAS_IA = Object.freeze(['COLUMNAS', 'CANTIDAD', 'ECONOMIA', 'PIE'])

// Paso del Wizard donde se ofrece cada etapa.
export const PASO_ETAPA_IA = Object.freeze({
  COLUMNAS: 'COLUMNAS_DETALLE',
  CANTIDAD: 'PACK_COMPRA_ARTICULOS',
  ECONOMIA: 'BONIFICACION',
  PIE: 'TOTALES_COMPROBANTE',
})

// ── Insumos ──

const articulosAsociados = (estado) => (estado?.datosDraft?.lineas ?? []).flatMap((linea) => {
  if (linea.tipoLinea !== 'ARTICULO') return []
  const estadoLinea = estado.lineas?.[linea.numeroLinea]
  const articuloId = Number(estadoLinea?.seleccionado?.articuloId)
  const maestro = estadoLinea?.maestroArticuloProveedor
  const packVenta = packVentaCanonico(estadoLinea)
  if (!correspondenciaArticuloResuelta(estadoLinea) || packVenta == null
    || maestro?.estado !== MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO || maestro.articuloId !== articuloId) return []
  return [{
    numeroLinea: linea.numeroLinea,
    articuloId,
    esCombustible: typeof maestro.esCombustible === 'boolean' ? maestro.esCombustible : null,
    packVenta,
    unidadesPorPresentacion: packCompraMaestroValido(estadoLinea)
      ? decimalPositivoCanonico6(maestro.packCompra)
      : null,
  }]
})

// Columnas confirmadas por el operador (decisiones del Paso de columnas). Para la etapa de columnas
// se envían sólo las que el operador ya decidió; para las siguientes, la interpretación completa.
const columnasConfirmadas = (datos, decisiones, { completas }) => {
  const preguntas = preguntasColumnasDetalle(datos, decisiones)
  return preguntas
    .filter((pregunta) => (completas ? pregunta.semantica != null : pregunta.aceptada && pregunta.semantica != null))
    .map((pregunta) => ({
      ordenColumna: pregunta.ordenColumna,
      semantica: pregunta.semantica,
      tributo: pregunta.semantica === 'TRIBUTO_LINEA' && pregunta.decisionTributaria?.destino && pregunta.decisionTributaria?.magnitud
        ? { destino: pregunta.decisionTributaria.destino, magnitud: pregunta.decisionTributaria.magnitud }
        : null,
    }))
}

const cantidadConfirmada = (estado) => {
  const resolucion = estado?.resolucionCantidadDocumento
  if (resolucion?.version !== 2) return null
  const lineas = []
  for (const linea of estado.datosDraft.lineas.filter((item) => item.tipoLinea === 'ARTICULO')) {
    const confirmable = resolucionCantidadConfirmable(estado.lineas[linea.numeroLinea]?.resolucionCantidad)
    if (confirmable == null) return null
    lineas.push({
      numeroLinea: linea.numeroLinea,
      cantidadSes: decimalPositivoCanonico6(confirmable.cantidadSesConfirmada),
    })
  }
  return {
    semanticaCantidad: resolucion.semanticaCantidad,
    ordenColumnaUnidadesPorPresentacion: resolucion.ordenColumnaUnidadesPorPresentacion ?? null,
    lineas,
  }
}

// Requisitos de cada etapa: el matching completo y las etapas anteriores confirmadas.
export const motivoEtapaNoDisponible = (estado, etapa, decisionesColumnas = {}) => {
  if (estado?.datosDraft?.schemaVersion !== 'compras_documento_v2') return 'Disponible sólo para documentos OCR v2.'
  if (estado.datosDraft.verificacionDocumental?.confirmada !== true) return 'Confirmá la Verificación Documental primero.'
  if (!Number.isSafeInteger(Number(estado.proveedor?.seleccionado?.id))) return 'Confirmá el proveedor primero.'
  if (!correspondenciasArticulosPuedenAvanzar(estado)) return 'Asociá todos los artículos primero.'
  const articulos = articulosAsociados(estado)
  const esperados = estado.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').length
  if (articulos.length !== esperados) return 'Esperá a que se carguen los datos maestros de los artículos.'
  if (etapa === 'COLUMNAS') return null
  if (!columnasDetallePuedenAvanzar(estado.datosDraft, decisionesColumnas)) return 'Confirmá la interpretación de columnas primero.'
  if (etapa === 'CANTIDAD') return null
  if (cantidadConfirmada(estado) == null) return 'Confirmá la cantidad y presentación primero.'
  return null
}

export const construirPayloadEtapa = (estado, etapa, decisionesColumnas = {}) => ({
  etapa,
  proveedorId: Number(estado.proveedor.seleccionado.id),
  articulos: articulosAsociados(estado),
  clasificacionRenglones: (estado.datosDraft.clasificacionRenglonesConfirmada?.renglones ?? [])
    .map((renglon) => ({ numeroLinea: renglon.numeroLinea, tipoLinea: renglon.tipoLinea, huellaEvidencia: renglon.huellaEvidencia })),
  columnas: etapa === 'COLUMNAS'
    ? (columnasConfirmadas(estado.datosDraft, decisionesColumnas, { completas: false }).length === 0
        ? null
        : columnasConfirmadas(estado.datosDraft, decisionesColumnas, { completas: false }))
    : columnasConfirmadas(estado.datosDraft, decisionesColumnas, { completas: true }),
  cantidad: etapa === 'COLUMNAS' ? null : cantidadConfirmada(estado),
})

// Clave de vigencia: los insumos exactos de la solicitud (documento, matching, decisiones previas).
export const claveInsumosEtapa = (documentoId, payload) => JSON.stringify({ documentoId, payload })

// ── Resultados en memoria ──

export const registrarResultadoEtapa = (estado, etapa, resultado, clave) => ({
  ...estado,
  iaEtapas: { ...(estado.iaEtapas ?? {}), [etapa]: { resultado, clave } },
})

export const descartarResultadoEtapa = (estado, etapa) => {
  const iaEtapas = { ...(estado.iaEtapas ?? {}) }
  delete iaEtapas[etapa]
  return { ...estado, iaEtapas }
}

export const resultadoEtapa = (estado, etapa) => estado?.iaEtapas?.[etapa] ?? null

// Vigente sólo si los insumos actuales son los mismos con que se pidió.
export const resultadoEtapaVigente = (estado, etapa, documentoId, decisionesColumnas = {}) => {
  const registrado = resultadoEtapa(estado, etapa)
  if (registrado == null) return false
  if (motivoEtapaNoDisponible(estado, etapa, decisionesColumnas) !== null) return false
  return registrado.clave === claveInsumosEtapa(documentoId, construirPayloadEtapa(estado, etapa, decisionesColumnas))
}

export const resultadoEtapaAplicable = (registrado) => registrado?.resultado?.propuesta != null
  && registrado.resultado.estado !== 'NO_APLICABLE'

// ── Aplicación ──

// Columnas: devuelve las decisiones a aplicar (semántica y tributo con magnitud documental) y las
// omitidas por contradecir una decisión ya tomada por el operador.
export const decisionesColumnasDesdePropuesta = (resultado, decisionesActuales = {}) => {
  const aplicar = []
  const omitidas = []
  for (const columna of resultado?.propuesta?.columnas ?? []) {
    const actual = decisionesActuales[columna.ordenColumna]
    const propuesta = { semantica: columna.semantica, tributo: columna.tributo?.magnitud ? columna.tributo : null }
    if (actual?.semantica != null && (actual.semantica !== propuesta.semantica
      || (actual.tributo?.destino && propuesta.tributo && (actual.tributo.destino !== propuesta.tributo.destino
        || actual.tributo.magnitud !== propuesta.tributo.magnitud)))) {
      omitidas.push(columna.ordenColumna)
      continue
    }
    aplicar.push({ ordenColumna: columna.ordenColumna, ...propuesta })
  }
  return { aplicar, omitidas }
}

// Cantidad: elige la semántica propuesta (SES recalcula con su evaluador al aplicarla). Una
// semántica distinta ya elegida por el operador no se reemplaza.
export const aplicarPropuestaCantidad = (estado, resultado) => {
  const propuesta = resultado?.propuesta?.resolucionCantidadDocumento
  if (propuesta == null) return { estado, omitida: false }
  const actual = estado.resolucionCantidadDocumento
  if (actual?.version === 2 && actual.origen === 'OPERADOR'
    && (actual.semanticaCantidad !== propuesta.semanticaCantidad
      || (actual.ordenColumnaUnidadesPorPresentacion ?? null) !== propuesta.ordenColumnaUnidadesPorPresentacion)) {
    return { estado, omitida: true }
  }
  const siguiente = cambiarSemanticaCantidadDocumento(estado, propuesta.semanticaCantidad)
  return {
    estado: {
      ...siguiente,
      resolucionCantidadDocumento: {
        ...siguiente.resolucionCantidadDocumento,
        ordenColumnaUnidadesPorPresentacion: propuesta.ordenColumnaUnidadesPorPresentacion,
      },
    },
    omitida: false,
  }
}

const iguales = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// Economía: reglas propuestas como decisiones transitorias del operador y asociaciones de
// descuentos. SES recalcula las propuestas económicas con su evaluador al aplicarlas. Una regla ya
// decidida por el operador con otro contenido no se reemplaza.
export const aplicarPropuestaEconomia = (estado, resultado) => {
  const propuesta = resultado?.propuesta
  if (propuesta == null) return { estado, omitidas: [] }
  const omitidas = []
  const transitorias = { ...(estado.reglasEconomicasTransitorias ?? {}) }
  for (const [destino, regla] of Object.entries(propuesta.reglasEconomicas ?? {})) {
    if (transitorias[destino] != null && !iguales(transitorias[destino], regla)) {
      omitidas.push(destino)
      continue
    }
    transitorias[destino] = structuredClone(regla)
  }
  // Alícuotas de IVA de conceptos verificadas por SES: aplicarlas es la decisión del operador.
  const ivaConceptosDecididos = { ...(estado.ivaConceptosDecididos ?? {}) }
  for (const { numeroLinea, alicuota } of propuesta.ivaConceptos ?? []) {
    const actual = ivaConceptosDecididos[numeroLinea]
    if (actual != null && actual !== alicuota) {
      omitidas.push(`IVA del renglón ${numeroLinea}`)
      continue
    }
    ivaConceptosDecididos[numeroLinea] = alicuota
  }
  let datosDraft = estado.datosDraft
  const actuales = datosDraft.interpretacionDescuentosConfirmada ?? null
  if (propuesta.agrupaciones != null) {
    if (actuales != null && !iguales(actuales.grupos, propuesta.agrupaciones.grupos)) omitidas.push('DESCUENTOS')
    else datosDraft = { ...datosDraft, interpretacionDescuentosConfirmada: structuredClone(propuesta.agrupaciones) }
  }
  const siguiente = aplicarEvaluacionEconomicaRevision({ ...estado, datosDraft, ivaConceptosDecididos }, {
    reglasEconomicasTransitorias: transitorias,
    propuestasEconomicas: [],
  })
  return { estado: siguiente, omitidas }
}

// Pie: aplica en memoria las dos caras de una misma decisión (resolución SES y vínculo con el
// importe impreso). Si el operador ya eligió otra cosa, no la reemplaza y la informa como omitida.
export const aplicarPropuestaPie = (estado, resultado) => {
  const propuesta = resultado?.propuesta
  if (propuesta == null) return { estado, omitidas: [] }
  const omitidas = []
  const datos = estado.datosDraft
  const actualesResolucion = new Map((datos.resolucionesPieFactura ?? []).map((item) => [item.claveConcepto, item]))
  const resoluciones = []
  for (const item of propuesta.resolucionesPieFactura ?? []) {
    const actual = actualesResolucion.get(item.claveConcepto)
    if (actual != null && !iguales(actual, item)) {
      omitidas.push(item.claveConcepto)
      resoluciones.push(actual)
    } else {
      resoluciones.push(structuredClone(item))
    }
    actualesResolucion.delete(item.claveConcepto)
  }
  resoluciones.push(...actualesResolucion.values())

  const propuestaObservada = propuesta.interpretacionPieObservadoConfirmada
  let interpretacion = propuestaObservada == null ? datos.interpretacionPieObservadoConfirmada : structuredClone(propuestaObservada)
  const actualObservada = datos.interpretacionPieObservadoConfirmada
  if (actualObservada?.version === 1 && propuestaObservada?.version === 1) {
    const porOrden = new Map((propuestaObservada.conceptos ?? []).map((item) => [item.orden, item]))
    for (const actual of actualObservada.conceptos ?? []) {
      const sugerida = porOrden.get(actual.orden)
      if (sugerida != null && !iguales(actual, sugerida)) {
        omitidas.push(`importe impreso ${actual.orden}`)
        porOrden.set(actual.orden, actual)
      }
    }
    interpretacion = { version: 1, conceptos: [...porOrden.values()].sort((a, b) => a.orden - b.orden) }
  }
  return {
    estado: {
      ...estado,
      datosDraft: {
        ...datos,
        resolucionesPieFactura: resoluciones,
        interpretacionPieObservadoConfirmada: interpretacion,
      },
    },
    omitidas: [...new Set(omitidas)],
  }
}
