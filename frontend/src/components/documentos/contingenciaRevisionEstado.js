import {
  DUPLICADO_ESTADOS,
  RevisionDocumentoComprasStateError,
  actualizacionProveedorParaPayload,
  cantidadSesValida,
  construirConceptosPieFactura,
  correspondenciasArticulosPuedenAvanzar,
  materializarColumnasDetalleConfirmadas,
  materializarPieObservadoConfirmado,
  obtenerResolucionPresentacionEfectiva,
} from './revisionDocumentoComprasState.js'

// Salida CONTINGENCIA de Review: el operador decide continuar en NuevoComprobante con la
// interpretación económica incompleta. Review no intenta interpretar más: envía al backend sólo
// decisiones seguras (lista blanca) y nunca economía, reglas, asociaciones ni datos de una
// sugerencia de IA. No requiere haber llamado a la IA.

export const MOTIVOS_CONTINGENCIA = Object.freeze({
  IA_NO_HABILITADA: 'IA_NO_HABILITADA',
  IA_NO_DISPONIBLE: 'IA_NO_DISPONIBLE',
  IA_PARCIAL: 'IA_PARCIAL',
  IA_NO_APLICABLE: 'IA_NO_APLICABLE',
  DECISION_OPERADOR: 'DECISION_OPERADOR',
})

// Motivo cerrado según lo que ocurrió en la pantalla (la decisión siempre es del operador).
export const motivoContingencia = ({ iaIntegralHabilitada, interfazIntegral }) => {
  if (!iaIntegralHabilitada) return MOTIVOS_CONTINGENCIA.IA_NO_HABILITADA
  if (interfazIntegral?.error) return MOTIVOS_CONTINGENCIA.IA_NO_DISPONIBLE
  if (interfazIntegral?.diagnostico?.estado === 'PARCIAL') return MOTIVOS_CONTINGENCIA.IA_PARCIAL
  if (interfazIntegral?.diagnostico?.estado === 'NO_APLICABLE') return MOTIVOS_CONTINGENCIA.IA_NO_APLICABLE
  return MOTIVOS_CONTINGENCIA.DECISION_OPERADOR
}

// Cantidad SES que la contingencia puede conservar: sólo la ya confirmada y válida. A diferencia
// del selector general de Review, una PROPUESTA del evaluador no se eleva a confirmada: queda
// pendiente para el ingreso, igual que una AMBIGUA, ausente o inválida.
export const resolucionCantidadConfirmadaParaContingencia = (resolucion) => (
  resolucion?.estado === 'CONFIRMADA' && cantidadSesValida(resolucion.cantidadSesConfirmada)
    ? { ...resolucion }
    : null
)

const totalImpresoConfirmado = (datos) => {
  const total = construirConceptosPieFactura(datos)
    .find((concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  return total?.resolucion?.tipoResolucion === 'ESTRUCTURAL'
    && total.resolucion.conceptoEstructural === 'TOTAL_COMPROBANTE'
    ? total.importe
    : null
}

// Qué se conserva y qué queda pendiente, para explicarlo antes de confirmar.
export const resumenContingencia = (estado) => {
  const datos = estado?.datosDraft
  const articulos = (datos?.lineas ?? []).filter((linea) => linea.tipoLinea === 'ARTICULO')
  const descripcion = (linea) => estado.lineas?.[linea.numeroLinea]?.seleccionado?.descripcion
    || String(linea.extraido?.descripcion ?? '').trim() || `Renglón ${linea.numeroLinea}`
  const conCantidad = []
  const sinCantidad = []
  for (const linea of articulos) {
    const resolucion = resolucionCantidadConfirmadaParaContingencia(estado.lineas?.[linea.numeroLinea]?.resolucionCantidad)
    const fila = { numeroLinea: linea.numeroLinea, descripcion: descripcion(linea) }
    if (resolucion?.estado === 'CONFIRMADA') conCantidad.push({ ...fila, cantidadSes: resolucion.cantidadSesConfirmada })
    else sinCantidad.push(fila)
  }
  const renglonesPendientes = (datos?.lineas ?? [])
    .filter((linea) => linea.tipoLinea === 'CONCEPTO')
    .map((linea) => ({
      numeroLinea: linea.numeroLinea,
      descripcion: String(linea.extraido?.descripcion ?? '').trim() || `Renglón ${linea.numeroLinea}`,
      importe: linea.extraido?.netoLinea ?? null,
    }))
  const piePendiente = construirConceptosPieFactura(datos ?? {})
    .filter((concepto) => !concepto.claveConcepto.startsWith('ESTRUCTURAL:')
      && concepto.resolucion?.tipoResolucion !== 'INFORMACION_ADICIONAL'
      && !(concepto.resolucion?.tipoResolucion === 'TRIBUTO_SES'
        && Number.isSafeInteger(concepto.resolucion.tributoSesId) && concepto.resolucion.tributoSesId > 0))
    .map((concepto) => ({ claveConcepto: concepto.claveConcepto, importe: concepto.importe }))
  return {
    conCantidad,
    sinCantidad,
    articulos: articulos.length,
    renglonesPendientes,
    piePendiente,
    totalImpreso: datos ? totalImpresoConfirmado(datos) : null,
  }
}

// Condiciones mínimas para que el ingreso tenga una precarga útil y el registro una referencia.
export const motivoNoPuedeContinuarEnContingencia = (estado, duplicado) => {
  const datos = estado?.datosDraft
  if (datos?.schemaVersion !== 'compras_documento_v2') return 'La contingencia sólo está disponible para documentos OCR v2.'
  if (datos.verificacionDocumental?.confirmada !== true) return 'Confirmá primero la Verificación Documental.'
  if (estado.tipo?.confirmado !== true || estado.proveedor?.confirmado !== true) {
    return 'Confirmá el tipo de comprobante y el proveedor.'
  }
  if (!correspondenciasArticulosPuedenAvanzar(estado)) return 'Asociá cada artículo a un artículo SES.'
  if (duplicado?.estado !== DUPLICADO_ESTADOS.SIN_DUPLICADO) return 'Verificá que el comprobante no esté duplicado.'
  if (totalImpresoConfirmado(datos) == null) return 'Confirmá el total impreso del comprobante en el paso de totales.'
  return null
}

const sinPropiedades = (objeto, claves) => {
  const copia = { ...objeto }
  for (const clave of claves) delete copia[clave]
  return copia
}

// Decisión documental no económica: se envía sólo si está completa; si no, se omite.
const materializarOpcional = (materializar) => {
  try {
    return materializar()
  } catch (error) {
    if (error instanceof RevisionDocumentoComprasStateError) return null
    throw error
  }
}

export const construirPayloadContingencia = ({ documento, estado, duplicado, motivos }) => {
  const motivo = motivoNoPuedeContinuarEnContingencia(estado, duplicado)
  if (motivo !== null) throw new RevisionDocumentoComprasStateError(motivo)
  if (!documento?.updatedAt) throw new RevisionDocumentoComprasStateError('La revisión no conserva su versión')
  // Lista blanca: sin economía, reglas, asociaciones ni sugerencias.
  const base = sinPropiedades(estado.datosDraft, [
    'interpretacionEconomicaConfirmada', 'interpretacionDescuentosConfirmada', 'resultadoRevision',
  ])
  const datos = {
    ...base,
    lineas: base.lineas.map((linea) => sinPropiedades(linea, ['resolucionEconomica'])),
  }
  const columnas = materializarOpcional(() => materializarColumnasDetalleConfirmadas(estado))
  if (columnas == null) delete datos.interpretacionColumnasDetalleConfirmada
  else datos.interpretacionColumnasDetalleConfirmada = columnas
  const pieObservado = materializarOpcional(() => materializarPieObservadoConfirmado(datos))
  if (pieObservado == null) delete datos.interpretacionPieObservadoConfirmada
  else datos.interpretacionPieObservadoConfirmada = pieObservado

  const resolucionCantidadDocumento = estado.resolucionCantidadDocumento
  const payload = {
    updatedAt: documento.updatedAt,
    datos,
    tipoConfirmado: { tipoId: estado.tipo.seleccionado.id, codigoSes: estado.tipo.seleccionado.descripAbrev },
    proveedorConfirmado: { proveedorId: estado.proveedor.seleccionado.id },
    articulosConfirmados: datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea) => {
      const estadoLinea = estado.lineas[linea.numeroLinea]
      // Cantidad SES sólo si está confirmada; si no, queda pendiente para el ingreso.
      const resolucionCantidad = resolucionCantidadConfirmadaParaContingencia(estadoLinea.resolucionCantidad)
      const presentacion = resolucionCantidad == null ? null : obtenerResolucionPresentacionEfectiva({
        lineaDocumento: linea, estadoLinea, resolucionCantidadDocumento,
      })
      return {
        numeroLinea: linea.numeroLinea,
        articuloId: estadoLinea.seleccionado.articuloId,
        esCombustible: typeof estadoLinea.maestroArticuloProveedor?.esCombustible === 'boolean'
          ? estadoLinea.maestroArticuloProveedor.esCombustible
          : null,
        origenSeleccion: estadoLinea.origenSeleccion,
        reemplazoMappingAceptado: estadoLinea.reemplazoMappingAceptado === true,
        actualizacionArticuloProveedor: actualizacionProveedorParaPayload(estadoLinea.actualizacionArticuloProveedor),
        resolucionCantidad: resolucionCantidad ?? null,
        ...(presentacion?.estado === 'CONFIRMADA' ? { resolucionPresentacion: presentacion } : {}),
      }
    }),
    salidaRevision: { estado: 'CONTINGENCIA', motivosContingencia: [...new Set(motivos)] },
  }
  if (resolucionCantidadDocumento?.version === 2
    && ['UNIDADES', 'PRESENTACION', 'OTRA'].includes(resolucionCantidadDocumento.semanticaCantidad)) {
    payload.resolucionCantidadDocumento = {
      version: 2,
      semanticaCantidad: resolucionCantidadDocumento.semanticaCantidad,
      ordenColumnaUnidadesPorPresentacion: resolucionCantidadDocumento.ordenColumnaUnidadesPorPresentacion ?? null,
    }
  } else if (['UNIDADES', 'PACK'].includes(resolucionCantidadDocumento?.semanticaCantidad)) {
    payload.resolucionCantidadDocumento = {
      semanticaCantidad: resolucionCantidadDocumento.semanticaCantidad,
      guardarComoDefaultProveedor: resolucionCantidadDocumento.guardarComoDefaultProveedor === true,
    }
  }
  return payload
}
