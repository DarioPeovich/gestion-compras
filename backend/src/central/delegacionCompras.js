// Las operaciones que dependen de SES Compras (parámetros, cuyo catálogo es de la versión comercial, y mantenimiento, cuyo registro de
// peticiones en curso vive en su proceso) se reenvían a su backend. Se reenvía la cookie de sesión: Compras autentica y autoriza contra la
// misma ses_global. No se reenvía Origin (la llamada es entre servidores).
export const CODIGO_COMPRAS_NO_DISPONIBLE = 'COMPRAS_NO_DISPONIBLE'
const MENSAJE = 'SES Compras no está disponible. Esta operación necesita que esté en ejecución.'

export const validarUrlCompras = (comprasUrl) => {
  const base = String(comprasUrl ?? '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^/]+$/i.test(base)) throw new Error('SES_COMPRAS_URL debe ser la dirección de SES Compras, sin ruta (por ejemplo http://127.0.0.1:3001)')
  return base
}

export const crearDelegacionCompras = ({ comprasUrl, fetchImpl = fetch, tiempoMaximoMs = 30_000, registrar = (detalle) => console.error('[central] SES Compras no disponible:', detalle) }) => {
  const base = validarUrlCompras(comprasUrl)

  return async (req, res) => {
    const conCuerpo = req.method !== 'GET' && req.method !== 'HEAD' && req.body !== undefined
    try {
      const respuesta = await fetchImpl(`${base}${req.originalUrl}`, {
        method: req.method,
        headers: {
          cookie: req.headers.cookie ?? '',
          ...(conCuerpo ? { 'content-type': 'application/json' } : {}),
        },
        body: conCuerpo ? JSON.stringify(req.body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(tiempoMaximoMs),
      })
      // Una respuesta que no es JSON no es del backend de Compras (por ejemplo, un intermediario informando que está caído).
      const cuerpo = await respuesta.json()
      res.status(respuesta.status).json(cuerpo)
    } catch (error) {
      registrar(String(error?.cause?.code ?? error?.message ?? error))
      res.status(503).json({ ok: false, error: MENSAJE, code: CODIGO_COMPRAS_NO_DISPONIBLE })
    }
  }
}
