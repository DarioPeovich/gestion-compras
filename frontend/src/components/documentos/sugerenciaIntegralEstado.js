import {
  evaluarInterpretacionDescuentos,
  interpretacionDescuentosEstructuraValida,
} from '../../utils/descuentosComercialesAbsorbidos.js'
import {
  MAESTRO_ARTICULO_PROVEEDOR_ESTADOS,
  RESOLUCION_CANTIDAD_ORIGENES,
  RevisionDocumentoComprasStateError,
  aplicarEvaluacionEconomicaRevision,
  claveEvaluacionCantidad,
  confirmarResolucionEconomicaPropuesta,
  construirClaveInsumosSugerencia,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoMaestroArticuloProveedor,
  datosMaestrosArticulosSeleccionadosListos,
  decimalPositivoCanonico6,
  packCompraMaestroValido,
  packVentaCanonico,
  reinterpretarColumnaDetalle,
  totalesComprobantePuedenAvanzar,
} from './revisionDocumentoComprasState.js'

// Interpretación INTEGRAL propuesta por la IA y verificada por SES, en el estado de Review.
//
// La sugerencia es transitoria: vive en `estado.sugerenciaIntegral`, fuera de datosDraft, reglas,
// resoluciones y conciliación. Registrarla o descartarla no cambia nada más. Aceptarla transforma
// el estado en un único paso y sin red: aplica juntos clasificación de renglones, columnas,
// cantidad/presentación, asociaciones de descuentos, reglas, propuestas calculadas por SES y pie.
// Después el operador recorre el Wizard y confirma; sólo la confirmación persiste. Nunca se aplican
// metadatos del proveedor de IA, razonamiento, usage, controles ni texto libre.

export const ESTADO_INTEGRAL_APLICABLE = 'APLICABLE_INTEGRAL'

const iguales = (izquierda, derecha) => {
  if (izquierda === derecha) return true
  if (izquierda == null || derecha == null || typeof izquierda !== 'object' || typeof derecha !== 'object') return false
  if (Array.isArray(izquierda) !== Array.isArray(derecha)) return false
  const claves = Object.keys(izquierda)
  return claves.length === Object.keys(derecha).length
    && claves.every((clave) => Object.hasOwn(derecha, clave) && iguales(izquierda[clave], derecha[clave]))
}
const sinPropiedades = (objeto, claves) => {
  const copia = { ...objeto }
  for (const clave of claves) delete copia[clave]
  return copia
}
const rechazar = (mensaje) => {
  throw new RevisionDocumentoComprasStateError(mensaje)
}

// ── Solicitud ──
// Datos LOCALES que SES necesita (nunca se envían a la IA): por renglón con artículo seleccionado y
// maestro cargado, el artículo y los datos de su maestro para calcular la Cantidad SES.
export const construirPayloadInterpretacionIntegral = (estado) => ({
  proveedorId: Number(estado?.proveedor?.seleccionado?.id),
  articulos: (estado?.datosDraft?.lineas ?? []).flatMap((linea) => {
    const estadoLinea = estado.lineas?.[linea.numeroLinea]
    const articuloId = Number(estadoLinea?.seleccionado?.articuloId)
    const maestro = estadoLinea?.maestroArticuloProveedor
    const packVenta = packVentaCanonico(estadoLinea)
    if (!Number.isSafeInteger(articuloId) || articuloId <= 0 || packVenta == null
      || maestro?.estado !== MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO || maestro.articuloId !== articuloId) {
      return []
    }
    return [{
      numeroLinea: linea.numeroLinea,
      articuloId,
      esCombustible: typeof maestro.esCombustible === 'boolean' ? maestro.esCombustible : null,
      packVenta,
      unidadesPorPresentacion: packCompraMaestroValido(estadoLinea)
        ? decimalPositivoCanonico6(estadoLinea.maestroArticuloProveedor.packCompra)
        : null,
    }]
  }),
})

// El análisis se ofrece para documentos V2 con la Verificación Documental confirmada, proveedor
// seleccionado y los maestros de los artículos seleccionados ya cargados.
export const puedeAnalizarFacturaIntegral = (estado) => {
  const datos = estado?.datosDraft
  return datos?.schemaVersion === 'compras_documento_v2'
    && datos?.verificacionDocumental?.confirmada === true
    && Number.isSafeInteger(Number(estado?.proveedor?.seleccionado?.id))
    && datosMaestrosArticulosSeleccionadosListos(estado)
}

// Todo lo que interviene en la evidencia, la verificación y el cálculo: si cambia, la sugerencia
// deja de ser vigente y no puede aplicarse.
export const construirClaveInsumosIntegral = (estado, documentoId) => JSON.stringify({
  base: construirClaveInsumosSugerencia(estado, documentoId),
  local: estado ? construirPayloadInterpretacionIntegral(estado) : null,
  clasificacion: estado?.datosDraft?.clasificacionRenglonesConfirmada ?? null,
})

// ── Registro y descarte (no tocan nada más) ──
export const registrarSugerenciaIntegral = (estado, sugerencia) => ({
  ...estado,
  sugerenciaIntegral: structuredClone(sugerencia),
})

export const descartarSugerenciaIntegral = (estado) => sinPropiedades(estado, ['sugerenciaIntegral'])

export const sugerenciaIntegralVigente = (estado, documentoId) => (
  estado?.sugerenciaIntegral != null
  && estado.sugerenciaIntegral.claveInsumos === construirClaveInsumosIntegral(estado, documentoId)
)

export const invalidarSugerenciaIntegralObsoleta = (estado, documentoId) => (
  estado?.sugerenciaIntegral == null || sugerenciaIntegralVigente(estado, documentoId)
    ? estado
    : descartarSugerenciaIntegral(estado)
)

// Sólo una propuesta APLICABLE_INTEGRAL, obtenida con los insumos vigentes, queda registrada.
export const registrarSugerenciaIntegralVigente = (estado, respuesta, claveInsumos, documentoId) => (
  respuesta?.estado === ESTADO_INTEGRAL_APLICABLE && respuesta?.aplicable === true
    && construirClaveInsumosIntegral(estado, documentoId) === claveInsumos
    ? registrarSugerenciaIntegral(estado, { ...respuesta, claveInsumos })
    : estado
)

// ── Aceptación atómica ──
const RESOLUCION_ARTICULO_NO_APLICA = Object.freeze({
  estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})
const RESOLUCION_ARTICULO_PENDIENTE = Object.freeze({
  estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})
const ORIGENES_SELECCION = ['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL']

// 1. Clasificación de renglones: la decisión aplicada es del operador; la evidencia no cambia.
const aplicarClasificacion = ({ datos, lineas, clasificacion }) => {
  const contratoActual = new Map((datos.clasificacionRenglonesConfirmada?.renglones ?? [])
    .map((renglon) => [renglon.numeroLinea, renglon]))
  const porNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
  if (!Array.isArray(clasificacion) || clasificacion.length !== datos.lineas.length) {
    rechazar('La clasificación propuesta no cubre todos los renglones')
  }
  const renglones = []
  for (const propuesta of clasificacion) {
    const linea = porNumero.get(propuesta?.numeroLinea)
    if (linea === undefined || !['ARTICULO', 'CONCEPTO'].includes(propuesta.tipoLinea)) {
      rechazar('La clasificación propuesta no corresponde al documento')
    }
    const documental = contratoActual.get(linea.numeroLinea)?.tipoLineaDocumental ?? linea.tipoLinea
    if (propuesta.tipoLineaDocumental !== documental || typeof propuesta.huellaEvidencia !== 'string') {
      rechazar('La clasificación propuesta se calculó sobre otro documento')
    }
    if (propuesta.tipoLinea !== documental) {
      renglones.push({
        numeroLinea: linea.numeroLinea,
        tipoLinea: propuesta.tipoLinea,
        tipoLineaDocumental: documental,
        huellaEvidencia: propuesta.huellaEvidencia,
        origen: 'OPERADOR',
      })
    }
    // Ninguna resolución económica previa sobrevive: se recalcula con la nueva interpretación.
    const actualizada = sinPropiedades(linea, ['resolucionEconomica'])
    if (propuesta.tipoLinea === linea.tipoLinea) {
      porNumero.set(linea.numeroLinea, actualizada)
      continue
    }
    const estadoLinea = lineas[linea.numeroLinea]
    if (propuesta.tipoLinea === 'CONCEPTO') {
      // Un artículo reclasificado como concepto no conserva matching, cantidad ni economía de artículo.
      porNumero.set(linea.numeroLinea, {
        ...sinPropiedades(actualizada, ['resolucionCantidad', 'resolucionPresentacion', 'actualizacionArticuloProveedor']),
        tipoLinea: 'CONCEPTO',
        resolucionArticulo: { ...RESOLUCION_ARTICULO_NO_APLICA },
      })
      lineas[linea.numeroLinea] = {
        ...sinPropiedades(estadoLinea, ['resolucionEconomica']),
        tipoLinea: 'CONCEPTO',
        seleccionado: null,
        confirmado: true,
        mappingAprendido: false,
        origenSeleccion: null,
        reemplazoMappingAceptado: false,
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
        actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
        resolucionCantidad: null,
        resolucionPresentacion: null,
        evaluacionCantidadKey: null,
        evaluacionCantidadRequestId: null,
      }
    } else {
      // Un concepto sólo pasa a artículo con un artículo SES ya seleccionado y verificado.
      if (!Number.isSafeInteger(Number(estadoLinea?.seleccionado?.articuloId))
        || !ORIGENES_SELECCION.includes(estadoLinea?.origenSeleccion)) {
        rechazar(`El renglón ${linea.numeroLinea} requiere un artículo SES asociado para aplicarse como artículo`)
      }
      porNumero.set(linea.numeroLinea, {
        ...actualizada,
        tipoLinea: 'ARTICULO',
        resolucionArticulo: { ...RESOLUCION_ARTICULO_PENDIENTE },
      })
      lineas[linea.numeroLinea] = {
        ...sinPropiedades(estadoLinea, ['resolucionEconomicaConcepto']),
        tipoLinea: 'ARTICULO',
      }
    }
  }
  const siguiente = { ...datos, lineas: datos.lineas.map((linea) => porNumero.get(linea.numeroLinea)) }
  return renglones.length === 0
    ? sinPropiedades(siguiente, ['clasificacionRenglonesConfirmada'])
    : { ...siguiente, clasificacionRenglonesConfirmada: { version: 1, renglones } }
}

// 3. Cantidad SES calculada por SES: confirmada en el estado de la línea con la clave vigente, para
// que la evaluación automática no la reemplace.
const aplicarCantidades = ({ datos, lineas, resolucionCantidadDocumento, lineasPropuesta }) => {
  const porNumero = new Map((lineasPropuesta ?? []).map((linea) => [linea.numeroLinea, linea]))
  for (const linea of datos.lineas.filter((item) => item.tipoLinea === 'ARTICULO')) {
    const propuesta = porNumero.get(linea.numeroLinea)
    if (propuesta == null || typeof propuesta.cantidadSes !== 'string') {
      rechazar(`Falta la Cantidad SES calculada del renglón ${linea.numeroLinea}`)
    }
    const conPresentacion = {
      ...lineas[linea.numeroLinea],
      resolucionPresentacion: propuesta.presentacion == null ? null : { estado: 'CONFIRMADA', ...propuesta.presentacion },
    }
    lineas[linea.numeroLinea] = {
      ...conPresentacion,
      resolucionCantidad: {
        estado: 'CONFIRMADA',
        cantidadSesPropuesta: propuesta.cantidadSes,
        cantidadSesConfirmada: propuesta.cantidadSes,
        origen: 'EVALUADOR',
        motivo: null,
      },
      evaluacionCantidadKey: claveEvaluacionCantidad(
        linea, conPresentacion, resolucionCantidadDocumento.semanticaCantidad, resolucionCantidadDocumento,
      ),
      evaluacionCantidadRequestId: null,
      evaluandoCantidad: false,
      errorCantidad: '',
    }
  }
}

export const aceptarSugerenciaIntegral = (estado, sugerenciaExterna = undefined, { documentoId } = {}) => {
  const registrada = estado?.sugerenciaIntegral
  if (registrada == null || typeof registrada !== 'object') rechazar('No hay una propuesta registrada para aplicar')
  if (sugerenciaExterna !== undefined && !iguales(sugerenciaExterna, registrada)) {
    rechazar('La propuesta aplicada no coincide con la propuesta registrada')
  }
  if (registrada.estado !== ESTADO_INTEGRAL_APLICABLE || registrada.aplicable !== true) {
    rechazar('Sólo una interpretación integral verificada puede aplicarse')
  }
  if (estado.datosDraft?.schemaVersion !== 'compras_documento_v2') rechazar('La propuesta sólo se aplica a documentos OCR v2')
  if (registrada.claveInsumos !== construirClaveInsumosIntegral(estado, documentoId)) {
    rechazar('Los datos cambiaron desde el análisis. Volvé a analizar la factura.')
  }
  const propuesta = registrada.propuesta
  const cantidad = propuesta?.resolucionCantidadDocumento
  if (propuesta?.origen !== 'IA' || propuesta.confirmada !== false || propuesta.pendientes?.length !== 0
    || cantidad?.version !== 2 || !Array.isArray(propuesta.columnasDetalle)
    || !Array.isArray(propuesta.resolucionesPie) || propuesta.reglasEconomicas?.PRECIO_COSTO == null) {
    rechazar('La propuesta no tiene la forma de una interpretación completa')
  }

  const lineas = structuredClone(estado.lineas)
  let datos = aplicarClasificacion({
    datos: structuredClone(estado.datosDraft), lineas, clasificacion: registrada.clasificacionRenglones,
  })
  // 2. Columnas: exactamente la transformación del Paso 2 del Wizard.
  for (const columna of propuesta.columnasDetalle) {
    datos = reinterpretarColumnaDetalle(datos, columna.ordenColumna, columna.semantica)
  }
  const resolucionCantidadDocumento = {
    version: 2,
    semanticaCantidad: cantidad.semanticaCantidad,
    ordenColumnaUnidadesPorPresentacion: cantidad.ordenColumnaUnidadesPorPresentacion,
    origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  }
  aplicarCantidades({ datos, lineas, resolucionCantidadDocumento, lineasPropuesta: propuesta.lineas })
  // 4-5. Asociaciones de descuentos y pie.
  datos = propuesta.agrupaciones == null
    ? sinPropiedades(datos, ['interpretacionDescuentosConfirmada'])
    : { ...datos, interpretacionDescuentosConfirmada: structuredClone(propuesta.agrupaciones) }
  datos = { ...datos, resolucionesPieFactura: structuredClone(propuesta.resolucionesPie) }
  const pieObservado = registrada.interpretacionPieObservado
  datos = pieObservado?.conceptos?.length > 0
    ? { ...datos, interpretacionPieObservadoConfirmada: structuredClone(pieObservado) }
    : sinPropiedades(datos, ['interpretacionPieObservadoConfirmada'])

  // 6. Reglas y propuestas calculadas por SES (invalida conciliación y resoluciones previas).
  let siguiente = aplicarEvaluacionEconomicaRevision({
    ...sinPropiedades(estado, ['sugerenciaIntegral', 'sugerenciaContextual', 'advertenciasAplicadas']),
    datosDraft: datos,
    lineas,
    resolucionCantidadDocumento,
  }, {
    reglasEconomicasTransitorias: structuredClone(propuesta.reglasEconomicas),
    propuestasEconomicas: structuredClone(registrada.propuestasEconomicas),
  })
  const propuestasPorLinea = new Map((registrada.propuestasEconomicas ?? [])
    .map((item) => [item.numeroLinea, item]))
  const lineasConConceptosConfirmados = { ...siguiente.lineas }
  for (const linea of siguiente.datosDraft.lineas.filter((item) => item.tipoLinea === 'CONCEPTO')) {
    const resolucion = confirmarResolucionEconomicaPropuesta(propuestasPorLinea.get(linea.numeroLinea))
    if (resolucion == null) continue
    lineasConConceptosConfirmados[linea.numeroLinea] = {
      ...lineasConConceptosConfirmados[linea.numeroLinea],
      resolucionEconomicaConcepto: resolucion,
    }
  }
  siguiente = { ...siguiente, lineas: lineasConConceptosConfirmados }

  // Verificaciones locales sobre el resultado: si algo no cierra, no se aplica nada.
  for (const [destino, regla] of Object.entries(propuesta.reglasEconomicas)) {
    if (!iguales(siguiente.reglasEconomicas?.[destino], regla)) {
      rechazar('Las reglas vigentes del proveedor contradicen la interpretación propuesta')
    }
  }
  if (propuesta.agrupaciones != null && (!interpretacionDescuentosEstructuraValida(propuesta.agrupaciones)
    || evaluarInterpretacionDescuentos(siguiente.datosDraft).invalidos.length > 0)) {
    rechazar('Las asociaciones de descuentos propuestas no son válidas para el documento')
  }
  if (!totalesComprobantePuedenAvanzar(siguiente.datosDraft)) {
    rechazar('Las decisiones del pie propuestas no son válidas para el documento')
  }
  const advertencias = (Array.isArray(registrada.advertencias) ? registrada.advertencias : [])
    .filter((item) => typeof item?.codigo === 'string' && typeof item?.mensaje === 'string')
    .map((item) => ({
      codigo: item.codigo,
      mensaje: item.mensaje,
      renglones: (Array.isArray(item.renglones) ? item.renglones : []).filter(Number.isSafeInteger),
    }))
  return advertencias.length === 0 ? siguiente : {
    ...siguiente,
    advertenciasIntegralesAplicadas: { claveInsumos: construirClaveInsumosIntegral(siguiente, documentoId), advertencias },
  }
}

// Advertencias de la interpretación aplicada, sólo mientras sus insumos sigan vigentes.
export const advertenciasIntegralesVigentes = (estado, documentoId) => {
  const guardadas = estado?.advertenciasIntegralesAplicadas
  return guardadas != null && guardadas.claveInsumos === construirClaveInsumosIntegral(estado, documentoId)
    ? guardadas.advertencias
    : []
}
