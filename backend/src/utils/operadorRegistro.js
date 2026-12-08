// El operador de comprobantes y remitos sale siempre de la sesión autenticada, nunca de la petición (documento 12, D13).
// «creado_por_usuario_id» guarda su UUID de ses_usuarios; «usuario_id» y el contrato WinDev llevan el número del usuario GroupWare vinculado.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const sesionIdentificaOperador = (auth) =>
  UUID.test(auth?.usuarioId ?? '') && Number.isInteger(auth.windevUserId) && auth.windevUserId > 0

// «Apellido, Nombre», como graba Gestión Ventas en StockMov.usuario_apellido_Nombre (50 caracteres). Los datos se copian de GroupWare al
// vincular; si no tiene ninguno, el login evita enviar un nombre vacío.
const LARGO_NOMBRE_OPERADOR = 50

export const nombreOperador = (auth) => {
  const completo = [auth.apellido, auth.nombre].map((parte) => String(parte ?? '').trim()).filter(Boolean).join(', ')
  return (completo || String(auth.login)).slice(0, LARGO_NOMBRE_OPERADOR).trimEnd()
}

export const ERROR_OPERADOR_NO_IDENTIFICADO = 'No se pudo identificar al operador de la sesión'
