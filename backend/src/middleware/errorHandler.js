import { IA_ERRORES_PUBLICOS, esCodigoPublicoIA } from '../services/iaContextualOperacion.js'

export const errorHandler = (err, req, res, next) => {
  // Únicamente los códigos públicos autorizados exponen código y mensaje en 5xx; el mensaje se
  // toma del contrato (nunca de err.message). Se procesan antes del log: no generan segundo log
  // con stack (el evento seguro ya lo registró el servicio). El resto conserva el comportamiento.
  if (esCodigoPublicoIA(err.code) && err.name === 'IAContextualPublicaError') {
    const { status, mensaje } = IA_ERRORES_PUBLICOS[err.code]
    return res.status(status).json({ ok: false, error: mensaje, code: err.code })
  }

  console.error(err.stack)

  const status = err.status || 500
  const message = status >= 500
    ? 'Error interno del servidor'
    : err.message || 'Error interno del servidor'

  res.status(status).json({
    ok: false,
    error: message
  })
}
