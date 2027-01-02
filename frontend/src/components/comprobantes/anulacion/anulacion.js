// Anulación y reversión desde Comprobantes (documento 14, sección 29.7).
export const CAUSAS = [
  { valor: 'DEVOLUCION_RECIBIDA', nombre: 'Devolución recibida', explicacion: 'El dinero salió y ya se recuperó el importe completo en las cuentas originales.' },
  { valor: 'REGISTRO_ERRONEO', nombre: 'Registro erróneo', explicacion: 'El dinero nunca salió: se corrige el registro.' },
]
export const ACCIONES = { orden: 'Anular orden', anticipo: 'Anular anticipo', aplicacion: 'Revertir aplicación de créditos' }

// El acto conjunto se deshace completo por su confirmación; la orden directa y el anticipo, por su orden.
export const rutaAnulacion = ({ pagoId, confirmacionId }) => (confirmacionId ? `confirmaciones/${confirmacionId}/anulacion` : `${pagoId}/anulacion`)
export const clavePendiente = (ruta) => `ses.anulacion.pendiente:${ruta}`

// Un resultado debe identificar el pedido enviado y el acto que se quiso deshacer.
export const resultadoDeAnulacionValido = (resultado, pedido) => {
  const { operacionId } = JSON.parse(pedido.cuerpo)
  const { pagoId, confirmacionId } = pedido.acto
  if (resultado?.ok !== true || resultado.operacionId !== operacionId || !Array.isArray(resultado.saldos)) return false
  const { anulacion, ordenPago } = resultado
  if (confirmacionId && (anulacion?.confirmacionId !== confirmacionId.toLowerCase() || !Array.isArray(anulacion.documentos))) return false
  if (!pagoId) return ordenPago == null
  return ordenPago?.id === pagoId && ordenPago.estado === 'ANULADA'
}
