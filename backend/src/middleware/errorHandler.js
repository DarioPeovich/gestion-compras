import { IA_ERRORES_PUBLICOS, esCodigoPublicoIA } from '../services/iaContextualOperacion.js'

export const errorHandler = (err, req, res, next) => {
  // Únicamente los códigos públicos autorizados exponen código y mensaje en 5xx; el mensaje se
  // toma del contrato (nunca de err.message). Se procesan antes del log: no generan segundo log
  // con stack (el evento seguro ya lo registró el servicio). El resto conserva el comportamiento.
  if (esCodigoPublicoIA(err.code) && err.name === 'IAContextualPublicaError') {
    const { status, mensaje } = IA_ERRORES_PUBLICOS[err.code]
    return res.status(status).json({ ok: false, error: mensaje, code: err.code })
  }

  // Reserva de trabajo por factura: 4xx de dominio con código estable y datos mínimos (titular, momento de adquisición, vencimiento).
  if (err.name === 'ReservaDocumentoError') {
    return res.status(err.status).json({ ok: false, error: err.message, code: err.code, ...(err.detalle ?? {}) })
  }

  // Mantenimiento por empresa: código estable y mensaje propios, también en 503.
  if (err.name === 'MantenimientoError') {
    return res.status(err.status).json({ ok: false, error: err.message, code: err.code, ...(err.detalle ?? {}) })
  }

  // Parámetros por empresa: el código estable y el mensaje (propio del servicio, sin datos sensibles) viajan al cliente en 4xx y 5xx; el servicio ya
  // registró la inconsistencia, de modo que no se genera un segundo log con stack.
  if (err.name === 'ParametrosError') {
    return res.status(err.status).json({ ok: false, error: err.message, code: err.code })
  }

  // Rechazos de dominio de Tesorería: con el código estable el cliente distingue, p. ej., cuándo debe confirmar un saldo bancario negativo.
  if (err.name === 'TesoreriaError') {
    return res.status(err.status).json({ ok: false, error: err.message, ...(err.code ? { code: err.code } : {}), ...(err.detalle ?? {}) })
  }

  console.error(err.stack)

  const status = err.status || 500
  const message = status >= 500
    ? 'Error interno del servidor'
    : err.message || 'Error interno del servidor'

  // El código estable de los rechazos de dominio de Documentos de Compras viaja al cliente: con él distingue los estados del documento
  // (sin interpretación vigente, desactualizada, etc.). Sólo para esa clase y en 4xx: ni otros errores ni los 5xx exponen su código.
  const codigoDeDominio = err.name === 'DocumentosComprasError' && status < 500 && typeof err.code === 'string'

  res.status(status).json({
    ok: false,
    error: message,
    ...(codigoDeDominio ? { code: err.code } : {})
  })
}
