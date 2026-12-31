// Recuperación de una confirmación cuya respuesta no llegó (documento 14, sección 28): un único pedido por pestaña, ligado a la sesión
// autenticada, la empresa y el operador. Sólo guarda lo necesario para identificarlo y reenviarlo.
import { obtenerSesion } from '../../services/authService.js'

export const CLAVE_PENDIENTE = 'ses.ordenPago.pendiente'

export const obtenerAlcance = async () => {
  const { usuario } = await obtenerSesion()
  if (!usuario?.sesionId || !usuario.id || !usuario.empresaId) throw new Error('No se pudo verificar la sesión')
  return { sesionId: usuario.sesionId, empresaId: usuario.empresaId, usuarioId: usuario.id }
}
export const mismoAlcance = (a, b) => a?.sesionId === b.sesionId && a.empresaId === b.empresaId && a.usuarioId === b.usuarioId

export const leerPendiente = () => {
  try {
    const pedido = JSON.parse(globalThis.sessionStorage.getItem(CLAVE_PENDIENTE))
    return typeof pedido?.cuerpo === 'string' && pedido.alcance ? pedido : null
  } catch {
    return null
  }
}
// Lanza si el navegador no permite guardar: sin esa protección no se envía.
export const guardarPendiente = (pedido) => globalThis.sessionStorage.setItem(CLAVE_PENDIENTE, JSON.stringify(pedido))
export const borrarPendiente = () => {
  try {
    globalThis.sessionStorage.removeItem(CLAVE_PENDIENTE)
  } catch {
    // Si no se puede borrar, reintentar el mismo pedido devuelve el resultado ya guardado.
  }
}

// Un resultado debe identificar el acto original y contener los datos de la rama que se registró.
export const resultadoValido = (resultado, pedido) => {
  const { operacionId, medios } = JSON.parse(pedido.cuerpo)
  const { confirmacion, ordenPago, saldos } = resultado ?? {}
  if (resultado?.ok !== true || resultado.operacionId !== operacionId || confirmacion?.id !== operacionId
    || !Array.isArray(confirmacion.documentos) || !Array.isArray(saldos)) return false

  if (!medios?.length) return ordenPago == null
  return Number.isSafeInteger(ordenPago?.id) && ordenPago.id > 0 && typeof ordenPago.numero === 'string' && Boolean(ordenPago.numero.trim())
    && ordenPago.importe === pedido.resumen.neto && Array.isArray(ordenPago.medios) && ordenPago.medios.length === medios.length
}

// Rechazos propios del acto: el servidor resolvió que no lo registró. Un reenvío de algo ya registrado devuelve su resultado, salvo por permisos.
const RECHAZOS_DEL_ACTO = new Set([
  'DATO_INVALIDO', 'NO_ENCONTRADO', 'SALDOS_CAMBIARON', 'IMPORTE_EXCEDE_SALDO', 'DOCUMENTO_NO_ELEGIBLE', 'DISTRIBUCION_NO_REPRESENTABLE',
  'CREDITOS_SUPERAN_DEBITOS', 'MEDIOS_NO_COINCIDEN', 'MEDIO_NO_HABILITADO', 'SALDO_INSUFICIENTE', 'CONFIRMAR_SALDO_NEGATIVO',
  'CUENTA_SIN_APERTURA', 'CUENTA_DE_OTRA_TESORERIA', 'FECHA_ANTERIOR', 'SIN_RESPONSABLE', 'SIN_NUMERACION',
])
// `reintento`: ya hubo un envío sin respuesta, así que un rechazo de autorización, de sesión o ajeno al acto no prueba que no se registró.
export const permiteCorregir = ({ status, data }, reintento) => {
  if (data?.ok !== false || typeof data.error !== 'string' || !(status >= 400)) return false
  return RECHAZOS_DEL_ACTO.has(data.code) || (!reintento && status < 500)
}
