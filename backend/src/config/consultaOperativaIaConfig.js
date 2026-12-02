// Habilitación de la consulta económica a la IA del circuito operativo («Procesar factura»). Es independiente de las banderas del Laboratorio IA:
// apagar lo experimental no la apaga, y encenderla no habilita ninguna consulta experimental. Apagada por omisión; sólo el valor exacto `true`.
// No reemplaza los demás controles (sesión y empresa, reserva, vinculaciones, concurrencia y credencial).
export const ENV_CONSULTA_IA_OPERATIVA_HABILITADA = 'SES_CONSULTA_IA_OPERATIVA_HABILITADA'

export const consultaIaOperativaHabilitada = (env = process.env) => env[ENV_CONSULTA_IA_OPERATIVA_HABILITADA] === 'true'
