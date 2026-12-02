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

// Cómo terminó una registración, según la respuesta de POST /comprobantes/registrar. Sólo es EXITO con la integración APLICADA o NO_REQUIERE.
// `status`/`data` nulos: no llegó respuesta (corte de red) o no se pudo leer.
export const RESULTADOS_REGISTRO = Object.freeze({
  EXITO: 'EXITO',
  PENDIENTE: 'PENDIENTE', // registrado en Compras, integración sin confirmar
  ERROR_INTEGRACION: 'ERROR_INTEGRACION', // confirmado: no se registró
  RECHAZADO: 'RECHAZADO', // validación o regla del servidor: no se registró
  INCIERTO: 'INCIERTO', // no se sabe si se registró
})

export const clasificarRegistro = ({ status = null, data = null } = {}) => {
  if (status == null || data == null || typeof data !== 'object' || typeof data.ok !== 'boolean') return RESULTADOS_REGISTRO.INCIERTO
  const respuestaCorrecta = status >= 200 && status < 300
  if (respuestaCorrecta && data.ok) {
    return status === 202 || data.estadoIntegracion === 'PENDIENTE' ? RESULTADOS_REGISTRO.PENDIENTE : RESULTADOS_REGISTRO.EXITO
  }
  if (data.estadoIntegracion === 'ERROR') return RESULTADOS_REGISTRO.ERROR_INTEGRACION
  if (status === 500 || status === 504) return RESULTADOS_REGISTRO.INCIERTO
  return RESULTADOS_REGISTRO.RECHAZADO
}

export const mensajeErrorIntegracion = (data) => [
  'El comprobante NO se registró.',
  data?.error || 'Falló la integración con SES Gestión Ventas.',
  data?.detalle ? `Causa: ${data.detalle}` : null,
  data?.operacionID ? `Referencia de la operación: ${data.operacionID}` : null,
].filter(Boolean).join('\n')

export const MENSAJE_RESULTADO_INCIERTO = [
  'No se pudo confirmar si el comprobante quedó registrado.',
  'Antes de volver a intentarlo, verificá si fue registrado. Si no podés comprobarlo, comunicate con el responsable del sistema.',
].join('\n')
