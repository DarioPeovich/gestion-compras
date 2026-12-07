// Los usuarios de SES Compras son independientes de los de WinDev. El campo entero «usuario_id» de comprobantes y remitos, y el «usuarioId» del
// contrato WinDev, no pueden representar el UUID de la sesión: llevan este valor fijo, que no identifica a nadie y nunca se toma de la petición.
// El operador real se guarda en «creado_por_usuario_id» (UUID de ses_usuarios) y se informa a WinDev por su login («usuarioNombre»), siempre desde
// la sesión autenticada. La columna admite nulos sólo por los registros anteriores: toda registración nueva exige la identidad.
export const USUARIO_ID_SIN_EQUIVALENTE = 1

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const sesionIdentificaOperador = (auth) => UUID.test(auth?.usuarioId ?? '')

export const ERROR_OPERADOR_NO_IDENTIFICADO = 'No se pudo identificar al operador de la sesión'
