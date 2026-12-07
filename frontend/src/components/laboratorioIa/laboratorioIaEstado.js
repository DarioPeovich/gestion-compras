// Laboratorio IA (experimental): habilitación y estado LOCAL de las correcciones de matching. El estado React no viaja al
// circuito productivo; al reabrir sólo se reconstruyen las asociaciones respaldadas por confirmaciones experimentales vigentes.

// Sólo en el servidor de desarrollo de Vite: un build de producción nunca lo muestra, tampoco con VITE_LABORATORIO_IA_HABILITADO=true. Un
// VITE_LABORATORIO_IA_HABILITADO=false explícito lo oculta también en desarrollo (para igualar la configuración del backend, SES_LABORATORIO_IA_HABILITADO).
// Sólo oculta: la protección real es la del backend.
export const laboratorioIaHabilitado = (env = import.meta.env) => env?.DEV === true && env?.VITE_LABORATORIO_IA_HABILITADO !== 'false'

// Review V2 (revisión manual alternativa, experimental): sólo en desarrollo, sin depender de la bandera del laboratorio.
export const reviewV2Habilitada = (env = import.meta.env) => env?.DEV === true

const DESCONOCIDO = null
const texto = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)
const primero = (...valores) => valores.find((valor) => valor !== undefined && valor !== null && valor !== '') ?? DESCONOCIDO

// Artículo SES a partir de un resultado del buscador (respuesta de WinDev).
export const articuloDesdeBusqueda = (articulo) => {
  const articuloId = Number(articulo?.articulos_id)
  if (!Number.isSafeInteger(articuloId) || articuloId <= 0) return null
  return {
    articuloId,
    codigoSes: String(primero(articulo.cod_ses, articulo.codigo_ses, articuloId)),
    descripcionSes: texto(articulo.descripcion),
  }
}

// Correcciones por renglón: { [numeroLinea]: { articuloId, codigoSes, descripcionSes } }.
export const corregirMatchingLocal = (correcciones, numeroLinea, articulo) => (
  articulo == null ? correcciones : { ...correcciones, [numeroLinea]: { ...articulo } }
)
export const descartarCorreccionLocal = (correcciones, numeroLinea) => Object.fromEntries(
  Object.entries(correcciones).filter(([clave]) => clave !== String(numeroLinea)),
)

// Artículo efectivo de un renglón: la corrección local, si existe; si no, el matching del documento.
export const articuloEfectivo = (renglon, correcciones) => {
  const correccion = correcciones?.[renglon.numeroLinea]
  if (correccion != null) return { ...correccion, origen: 'CORRECCION_LOCAL' }
  const resolucion = renglon.resolucionArticulo
  if (resolucion?.articuloId == null) return null
  return {
    articuloId: resolucion.articuloId,
    codigoSes: resolucion.codigoSes ?? String(resolucion.articuloId),
    descripcionSes: resolucion.descripcionSes ?? null,
    origen: 'DOCUMENTO',
  }
}

const booleano = (valor) => (typeof valor === 'boolean' ? valor : DESCONOCIDO)

// Datos maestros de la ficha de WinDev. Lo que no viene es desconocido (null); el precio de costo no
// se toma: no es información para la IA.
export const datosMaestrosDesdeFicha = (respuesta) => {
  const lista = Array.isArray(respuesta) ? respuesta : respuesta == null ? [] : [respuesta]
  const ficha = lista[0]
  if (ficha == null || typeof ficha !== 'object') return null
  return {
    alicuotaIva: primero(ficha.alicuota_iva),
    esCombustible: booleano(ficha.es_combustible),
    rubro: primero(ficha.rubro, ficha.rubro_descripcion, ficha.rubros_descripcion),
    subrubro: primero(ficha.sub_rubro, ficha.subrubro, ficha.subrubro_descripcion, ficha.subrubros_descripcion),
    packVenta: primero(ficha.pack_cantidad),
    packCompra: primero(ficha.pack_compra),
    relacionProveedor: booleano(ficha.relacion_existe),
    codigoProveedor: primero(ficha.artic_proveed_id, ficha.cod_proveedor, ficha.codigo_proveedor),
  }
}

export const ETIQUETAS_ESTADO_MATCHING = Object.freeze({
  RESUELTO: ['Asociado', 'success'],
  PENDIENTE: ['Sin asociar', 'warning'],
  NO_APLICA: ['No aplica', 'default'],
})
