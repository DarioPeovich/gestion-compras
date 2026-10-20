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
  // Pie v2 (P7C-1C): { requerido, vigente }. Un documento que usa el pie v2 sólo continúa al ingreso con
  // un pie v2 persistido vigente; si no, debe pasar por confirmar-revision (aunque la revisión documental
  // ya estuviera persistida y lista para registrar por el camino anterior).
  pieV2 = null,
}) => (
  documento?.estado === 'PENDIENTE'
  && documento?.listoParaRegistrar === true
  && revisionPersistida === true
  && dirty === false
  && progreso?.completa === true
  && (pieV2?.requerido !== true || pieV2.vigente === true)
)

export const mensajeErrorIngresoDocumento = (error) => {
  const mensaje = typeof error?.message === 'string' ? error.message.trim() : ''
  return mensaje || 'No se pudo preparar el comprobante desde el documento.'
}

export const detalleErrorIngresoDocumento = (error) => {
  const mensaje = mensajeErrorIngresoDocumento(error)
  const codigo = String(error?.codigo ?? '').trim()
  if (codigo === 'MONEDA_NO_SOPORTADA' || /moneda.+no est[aá] soportada/i.test(mensaje)) {
    return {
      mensaje,
      accionRevision: 'Corregir moneda en revisión',
      ayuda: 'En el paso Encabezado, abrí “Editar datos”, corregí Moneda y confirmá nuevamente la interpretación.',
    }
  }
  // Pie V2: el motivo es de la interpretación del pie confirmada en Review (nunca se completa acá).
  if (/^PIE_V2_/.test(codigo)) {
    return {
      mensaje,
      accionRevision: 'Revisar totales del comprobante',
      ayuda: 'Volvé a la revisión, paso Totales del comprobante, y confirmá nuevamente la interpretación del pie.',
    }
  }
  if (codigo === 'IVA_BASE_REQUERIDA' || /base imponible/i.test(mensaje)) {
    return {
      mensaje,
      accionRevision: 'Revisar IVA',
      ayuda: 'Volvé a la revisión y comprobá la interpretación del IVA antes de reintentar.',
    }
  }
  return { mensaje, accionRevision: 'Volver a revisión', ayuda: '' }
}

export const mensajesAdvertenciasPrecarga = (dto) => (
  Array.isArray(dto?.advertencias)
    ? [...new Set(dto.advertencias
      .map((advertencia) => String(advertencia?.mensaje ?? '').trim())
      .filter(Boolean))]
    : []
)
