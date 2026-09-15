export const rutaRevisionDocumentoCompras = (documentoId) => (
  `/documentos-compras/${encodeURIComponent(String(documentoId ?? '').trim())}/revisar`
)

export const rutaIngresoDocumentoCompras = (documentoId) => (
  `/documentos-compras/${encodeURIComponent(String(documentoId ?? '').trim())}/ingresar`
)

export const revisionDocumentalPersistida = ({ documento, datos }) => (
  documento?.estado === 'PENDIENTE'
  && datos?.tipoDocumento?.estadoResolucion === 'RESUELTO'
  && datos?.tipoDocumento?.codigoSesResuelto != null
  && datos?.proveedorResuelto?.estado === 'RESUELTO'
  && datos?.proveedorResuelto?.proveedorId != null
  && Array.isArray(datos?.lineas)
  && datos.lineas.every((linea) => (
    linea.tipoLinea === 'CONCEPTO'
      ? linea.resolucionArticulo?.estado === 'NO_APLICA'
      : linea.tipoLinea === 'ARTICULO'
        && linea.resolucionArticulo?.estado === 'RESUELTO'
        && linea.resolucionArticulo?.articuloId != null
  ))
)

export const puedeContinuarIngresoDocumento = ({
  documento,
  revisionPersistida,
  dirty,
  progreso,
}) => (
  documento?.estado === 'PENDIENTE'
  && documento?.listoParaRegistrar === true
  && revisionPersistida === true
  && dirty === false
  && progreso?.completa === true
)

export const mensajeErrorIngresoDocumento = (error) => {
  const mensaje = typeof error?.message === 'string' ? error.message.trim() : ''
  return mensaje || 'No se pudo preparar el comprobante desde el documento.'
}

export const mensajesAdvertenciasPrecarga = (dto) => (
  Array.isArray(dto?.advertencias)
    ? dto.advertencias
      .map((advertencia) => String(advertencia?.mensaje ?? '').trim())
      .filter(Boolean)
    : []
)
