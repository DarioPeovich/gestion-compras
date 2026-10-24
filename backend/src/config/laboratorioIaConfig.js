// Laboratorio IA (experimental, sólo lectura). Deshabilitado salvo SES_LABORATORIO_IA_HABILITADO=true:
// sin la bandera, sus endpoints responden 404 como si no existieran.

export const ENV_LABORATORIO_IA_HABILITADO = 'SES_LABORATORIO_IA_HABILITADO'

export const laboratorioIaHabilitado = (env = process.env) => env[ENV_LABORATORIO_IA_HABILITADO] === 'true'
