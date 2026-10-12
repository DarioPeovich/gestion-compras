import {
  descripcionReglaPrecio,
  descripcionReglaTributo,
  etiquetaSemanticaColumnaDetalle,
} from './revisionDocumentoComprasState.js'

// Proyección de presentación (sin React) de la interpretación integral. Sólo muestra decisiones
// estructuradas y valores calculados por SES; nunca datos crudos, razonamiento ni controles de la IA.

const ETIQUETA_ROL = Object.freeze({ ARTICULO: 'Artículo', CONCEPTO: 'Concepto', DESCUENTO_COMERCIAL: 'Descuento comercial' })
const ETIQUETA_CANTIDAD = Object.freeze({
  UNIDADES: 'La cantidad impresa está en unidades SES',
  PRESENTACION: 'La cantidad impresa está en presentaciones: SES la multiplica por las unidades de cada una',
})
const ETIQUETA_PIE = Object.freeze({
  ESTRUCTURAL: 'Total o subtotal del comprobante',
  TRIBUTO: 'Tributo',
  INFORMACION_ADICIONAL: 'Información adicional (no suma)',
})
const ETIQUETA_CONCEPTO_ESTRUCTURAL = Object.freeze({
  NETO_GRAVADO: 'Neto gravado',
  NETO_NO_GRAVADO: 'Neto no gravado',
  EXENTO: 'Exento',
  IVA_TOTAL: 'IVA',
  TOTAL_COMPROBANTE: 'Total del comprobante',
})

const lineaPorNumero = (datos, numeroLinea) => (datos?.lineas ?? []).find((linea) => linea.numeroLinea === numeroLinea)
const descripcionLinea = (datos, numeroLinea) => lineaPorNumero(datos, numeroLinea)?.extraido?.descripcion
  || `Renglón ${numeroLinea}`

export const resumirSugerenciaIntegral = ({ sugerencia, datos }) => {
  const propuesta = sugerencia?.propuesta ?? null
  const columnas = new Map((datos?.estructuraColumnasDetalle ?? []).map((columna) => [columna.ordenColumna, columna]))
  const absorbidos = new Map((propuesta?.agrupaciones?.grupos ?? []).flatMap((grupo) => grupo.renglonesAbsorbidos
    .map((renglon) => [renglon.numeroLinea, grupo.articuloNumeroLinea])))
  const cantidades = new Map((propuesta?.lineas ?? []).map((linea) => [linea.numeroLinea, linea]))
  const propuestas = new Map((sugerencia?.propuestasEconomicas ?? []).map((item) => [item.numeroLinea, item]))

  const renglones = (sugerencia?.clasificacionRenglones ?? []).map((renglon) => {
    const economia = propuestas.get(renglon.numeroLinea)
    const asociado = absorbidos.get(renglon.numeroLinea) ?? null
    return {
      numeroLinea: renglon.numeroLinea,
      descripcion: descripcionLinea(datos, renglon.numeroLinea),
      rol: ETIQUETA_ROL[asociado != null ? 'DESCUENTO_COMERCIAL' : renglon.tipoLinea],
      reclasificado: renglon.tipoLinea !== renglon.tipoLineaDocumental,
      tipoDocumental: ETIQUETA_ROL[renglon.tipoLineaDocumental],
      descuentoDe: asociado,
      cantidadSes: cantidades.get(renglon.numeroLinea)?.cantidadSes ?? null,
      costoUnitarioSes: economia?.estado === 'PROPUESTA'
        ? economia.resolucionEconomica?.precioCosto?.valorUnitarioSesPropuesto ?? null : null,
    }
  })

  return {
    renglones,
    columnas: (propuesta?.columnasDetalle ?? []).map((columna) => ({
      ordenColumna: columna.ordenColumna,
      encabezado: columnas.get(columna.ordenColumna)?.encabezadoObservado ?? `Columna ${columna.ordenColumna}`,
      semantica: columna.semantica === 'NO_APLICA' ? 'No participa' : etiquetaSemanticaColumnaDetalle(columna.semantica),
    })),
    cantidad: propuesta?.resolucionCantidadDocumento == null
      ? null
      : ETIQUETA_CANTIDAD[propuesta.resolucionCantidadDocumento.semanticaCantidad] ?? null,
    precioCosto: propuesta?.reglasEconomicas?.PRECIO_COSTO
      ? descripcionReglaPrecio(propuesta.reglasEconomicas.PRECIO_COSTO) : null,
    impuestosLinea: ['IMP_INTERNO', 'ICL', 'IDC']
      .map((destino) => (propuesta?.reglasEconomicas?.[destino]
        ? descripcionReglaTributo(destino, propuesta.reglasEconomicas[destino]) : null))
      .filter(Boolean),
    pie: (sugerencia?.interpretacionPieObservado?.conceptos ?? []).map((concepto) => ({
      orden: concepto.orden,
      etiqueta: concepto.etiquetaObservada ?? `Concepto ${concepto.orden}`,
      decision: concepto.clasificacion === 'ESTRUCTURAL'
        ? ETIQUETA_CONCEPTO_ESTRUCTURAL[concepto.conceptoEstructural] ?? ETIQUETA_PIE.ESTRUCTURAL
        : ETIQUETA_PIE[concepto.clasificacion],
    })),
    pendientes: (sugerencia?.obligacionesPendientes ?? []).map((item) => ({
      codigo: item.codigo, mensaje: item.mensaje, renglones: item.renglones ?? [],
    })),
    bloqueos: (sugerencia?.bloqueos ?? []).map((item) => ({ codigo: item.codigo, mensaje: item.mensaje })),
    advertencias: (sugerencia?.advertencias ?? []).map((item) => ({ codigo: item.codigo, mensaje: item.mensaje })),
  }
}
