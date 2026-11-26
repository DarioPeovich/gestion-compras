// Reserva exclusiva de trabajo por factura (infraestructura de las interfaces operativas de Laboratorio 2).
//
// Decisión funcional: la reserva vence tras 30 minutos de INACTIVIDAD del operador. La renovación responde a actividad real (la pantalla
// renueva ante acciones del operador; no hay latido periódico). Si el navegador se cierra o se desconecta, la reserva vence sola.
//
// SES_RESERVA_DOCUMENTO_EXIGIDA: mientras no se active (por omisión), una mutación SIN token de reserva sigue funcionando como hasta
// ahora (las pantallas originales todavía no adquieren reserva). Una mutación CON token siempre se valida, esté o no activada la
// exigencia. La exigencia se activa cuando el cliente operativo adquiera la reserva.

export const ENV_RESERVA_DOCUMENTO_EXIGIDA = 'SES_RESERVA_DOCUMENTO_EXIGIDA'
export const ENV_RESERVA_VENCIMIENTO_MS = 'SES_RESERVA_DOCUMENTO_VENCIMIENTO_MS'

export const VENCIMIENTO_RESERVA_POR_OMISION_MS = 30 * 60 * 1000

export const reservaDocumentoExigida = (env = process.env) => env[ENV_RESERVA_DOCUMENTO_EXIGIDA] === 'true'

const entero = (valor, porOmision, minimo) => {
  const numero = Number(valor)
  return typeof valor === 'string' && /^\d+$/.test(valor.trim()) && Number.isSafeInteger(numero) && numero >= minimo ? numero : porOmision
}

export const temporizacionReservaDocumento = (env = process.env) => ({
  vencimientoMs: entero(env[ENV_RESERVA_VENCIMIENTO_MS], VENCIMIENTO_RESERVA_POR_OMISION_MS, 1),
})
