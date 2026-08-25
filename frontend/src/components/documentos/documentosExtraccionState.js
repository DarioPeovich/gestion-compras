export const ESTADO_EXTRACCION = Object.freeze({
  SIN_EXTRAER: 'SIN_EXTRAER',
  EXTRAYENDO: 'EXTRAYENDO',
  LISTO: 'LISTO',
  ERROR: 'ERROR',
})

export const resolverEstadoExtraccion = (documento, estadoLocal) => {
  if (estadoLocal === ESTADO_EXTRACCION.EXTRAYENDO) return ESTADO_EXTRACCION.EXTRAYENDO
  if (estadoLocal === ESTADO_EXTRACCION.ERROR) return ESTADO_EXTRACCION.ERROR
  if (documento?.tieneJson) return ESTADO_EXTRACCION.LISTO
  return ESTADO_EXTRACCION.SIN_EXTRAER
}

export const puedeRegistrarDocumento = (documento, estadoLocal) => (
  documento?.estado === 'PENDIENTE'
  && resolverEstadoExtraccion(documento, estadoLocal) === ESTADO_EXTRACCION.LISTO
)

export const reservarExtraccion = (extraccionesEnCurso, documentoId) => {
  if (extraccionesEnCurso.has(documentoId)) return false
  extraccionesEnCurso.add(documentoId)
  return true
}
