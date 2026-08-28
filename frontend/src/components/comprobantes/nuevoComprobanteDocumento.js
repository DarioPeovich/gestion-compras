export const agregarDocumentoAlPayload = (payload, documentoId) => {
  const id = typeof documentoId === 'string' ? documentoId.trim() : ''
  return id ? { ...payload, documento_id: id } : payload
}

export const CODIGO_CONFLICTO_CIERRE_DOCUMENTO = 'DOCUMENTO_CIERRE_CONFLICTO'

export const esConflictoCierreDocumento = (status, codigo, documentoId) =>
  status === 409
  && codigo === CODIGO_CONFLICTO_CIERRE_DOCUMENTO
  && typeof documentoId === 'string'
  && documentoId.trim() !== ''

export const completarRegistroExitoso = ({ resultado, onRegistrado, onCancelar }) => {
  if (typeof onRegistrado === 'function') {
    onRegistrado(resultado)
    return
  }
  onCancelar()
}
