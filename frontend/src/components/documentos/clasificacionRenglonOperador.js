import {
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoMaestroArticuloProveedor,
} from './revisionDocumentoComprasState.js'

// Reclasificación de un renglón por el operador durante la correspondencia de artículos, en ambos
// sentidos: «No es un artículo» (artículo → concepto) y «Es un artículo» (concepto → artículo). El
// OCR puede equivocarse: su clasificación no es definitiva. La evidencia documental (`extraido`) no
// cambia; la decisión viaja en el contrato general `clasificacionRenglonesConfirmada`, con la huella
// de la evidencia que emite el backend (`huellasEvidencia` de la revisión, actualizada al confirmar la
// Verificación Documental). El backend vuelve a verificarla al confirmar. Nada se persiste antes.

const RESOLUCION_ARTICULO_NO_APLICA = Object.freeze({
  estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})
const RESOLUCION_ARTICULO_PENDIENTE = Object.freeze({
  estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})

const sinPropiedades = (objeto, claves) => {
  const copia = { ...objeto }
  for (const clave of claves) delete copia[clave]
  return copia
}

const renglonesConfirmados = (datos) => datos?.clasificacionRenglonesConfirmada?.renglones ?? []

const conRenglones = (datos, renglones) => (renglones.length === 0
  ? sinPropiedades(datos, ['clasificacionRenglonesConfirmada'])
  : { ...datos, clasificacionRenglonesConfirmada: { version: 1, renglones } })

// Tipo que informó el documento (OCR), aunque el operador ya lo haya reclasificado.
export const tipoLineaDocumental = (datos, numeroLinea) => renglonesConfirmados(datos)
  .find((renglon) => renglon.numeroLinea === numeroLinea)?.tipoLineaDocumental
  ?? datos?.lineas?.find((linea) => linea.numeroLinea === numeroLinea)?.tipoLinea
  ?? null

export const renglonReclasificadoPorOperador = (datos, numeroLinea) => renglonesConfirmados(datos)
  .some((renglon) => renglon.numeroLinea === numeroLinea)

// Compatibilidad con el nombre anterior (sentido artículo → concepto).
export const renglonMarcadoComoConcepto = (datos, numeroLinea) => renglonesConfirmados(datos)
  .some((renglon) => renglon.numeroLinea === numeroLinea && renglon.tipoLinea === 'CONCEPTO')

export class ReclasificacionRenglonError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ReclasificacionRenglonError'
  }
}

const estadoLineaComoConcepto = (estadoLinea) => ({
  ...sinPropiedades(estadoLinea, ['resolucionEconomica']),
  tipoLinea: 'CONCEPTO',
  seleccionado: null,
  confirmado: true,
  mappingAprendido: false,
  origenSeleccion: null,
  reemplazoMappingAceptado: false,
  buscandoManual: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
  resolucionCantidad: null,
  resolucionPresentacion: null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
})

const estadoLineaComoArticulo = (estadoLinea) => ({
  ...sinPropiedades(estadoLinea, ['resolucionEconomicaConcepto']),
  tipoLinea: 'ARTICULO',
  // El operador decide de nuevo: vuelve, a lo sumo, a la sugerencia original sin confirmar.
  seleccionado: estadoLinea?.sugerencia?.articulo ?? null,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: null,
  reemplazoMappingAceptado: false,
  candidatos: [],
  mostrarAlternativas: true,
  solicitado: false,
  cargando: false,
  requestKey: null,
  error: '',
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
})

// Reclasifica el renglón al tipo indicado. Volver al tipo documental quita la decisión; pasar al
// otro tipo la registra con la huella vigente emitida por el backend.
export const reclasificarRenglon = (estado, numeroLinea, tipoLinea) => {
  if (!['ARTICULO', 'CONCEPTO'].includes(tipoLinea)) return estado
  const actual = estado.datosDraft.lineas.find((item) => item.numeroLinea === numeroLinea)
  if (actual === undefined || actual.tipoLinea === tipoLinea) return estado
  const documental = tipoLineaDocumental(estado.datosDraft, numeroLinea)
  const otrosRenglones = renglonesConfirmados(estado.datosDraft).filter((renglon) => renglon.numeroLinea !== numeroLinea)
  let renglones = otrosRenglones
  if (tipoLinea !== documental) {
    const huellaEvidencia = estado.huellasEvidencia?.[numeroLinea]
    if (typeof huellaEvidencia !== 'string' || !/^[0-9a-f]{64}$/.test(huellaEvidencia)) {
      throw new ReclasificacionRenglonError('No se pudo identificar la evidencia del renglón. Volvé a cargar la revisión.')
    }
    renglones = [...otrosRenglones, { numeroLinea, tipoLinea, tipoLineaDocumental: documental, huellaEvidencia, origen: 'OPERADOR' }]
      .sort((a, b) => a.numeroLinea - b.numeroLinea)
  }
  const estadoLinea = estado.lineas[numeroLinea]
  const original = estadoLinea?.renglonDocumentalOriginal
  let linea
  if (tipoLinea === documental && original != null) {
    linea = structuredClone(original)
  } else if (tipoLinea === 'CONCEPTO') {
    linea = {
      ...sinPropiedades(actual, ['resolucionCantidad', 'resolucionPresentacion', 'actualizacionArticuloProveedor', 'resolucionEconomica']),
      tipoLinea: 'CONCEPTO',
      resolucionArticulo: { ...RESOLUCION_ARTICULO_NO_APLICA },
    }
  } else {
    linea = {
      ...sinPropiedades(actual, ['resolucionEconomica']),
      tipoLinea: 'ARTICULO',
      resolucionArticulo: { ...RESOLUCION_ARTICULO_PENDIENTE },
    }
  }
  const siguienteLinea = tipoLinea === 'CONCEPTO' ? estadoLineaComoConcepto(estadoLinea) : estadoLineaComoArticulo(estadoLinea)
  return {
    ...estado,
    datosDraft: conRenglones({
      ...estado.datosDraft,
      lineas: estado.datosDraft.lineas.map((item) => (item.numeroLinea === numeroLinea ? linea : item)),
    }, renglones),
    lineas: {
      ...estado.lineas,
      [numeroLinea]: {
        ...siguienteLinea,
        // El renglón documental se conserva en memoria para poder volver exactamente a él.
        renglonDocumentalOriginal: tipoLinea === documental ? null : (original ?? structuredClone(actual)),
      },
    },
  }
}

export const marcarRenglonComoConcepto = (estado, numeroLinea) => reclasificarRenglon(estado, numeroLinea, 'CONCEPTO')
export const marcarRenglonComoArticulo = (estado, numeroLinea) => reclasificarRenglon(estado, numeroLinea, 'ARTICULO')
