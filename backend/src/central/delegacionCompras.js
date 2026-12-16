// Las operaciones que dependen de SES Compras (parámetros, cuyo catálogo es de la versión comercial, y mantenimiento, cuyo registro de
// peticiones en curso vive en su proceso) se reenvían a su backend. Se reenvía la cookie de sesión: Compras autentica y autoriza contra la
// misma ses_global. No se reenvía Origin (la llamada es entre servidores).
export const CODIGO_COMPRAS_NO_DISPONIBLE = 'COMPRAS_NO_DISPONIBLE'
const MENSAJE = 'SES Compras no está disponible. Esta operación necesita que esté en ejecución.'

export const validarUrlCompras = (comprasUrl, variable = 'SES_COMPRAS_URL') => {
  const base = String(comprasUrl ?? '').trim().replace(/\/+$/, '')
  if (!/^https?:\/\/[^/]+$/i.test(base)) throw new Error(`${variable} debe ser la dirección de la instancia de SES Compras, sin ruta (por ejemplo http://127.0.0.1:3001)`)
  return base
}

// Llamada a la API de una instancia con la sesión del Supervisor. Devuelve el estado y el cuerpo JSON; falla si la instancia no responde.
export const crearLlamadaCompras = ({ fetchImpl = fetch, tiempoMaximoMs = 30_000 } = {}) => async (base, req, { metodo = req.method, ruta = req.originalUrl, cuerpo } = {}) => {
  const conCuerpo = metodo !== 'GET' && metodo !== 'HEAD' && cuerpo !== undefined
  const respuesta = await fetchImpl(`${base}${ruta}`, {
    method: metodo,
    headers: { cookie: req.headers.cookie ?? '', ...(conCuerpo ? { 'content-type': 'application/json' } : {}) },
    body: conCuerpo ? JSON.stringify(cuerpo) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(tiempoMaximoMs),
  })
  // Una respuesta que no es JSON no es del backend de Compras (por ejemplo, un intermediario informando que está caído).
  return { status: respuesta.status, cuerpo: await respuesta.json() }
}

export const respuestaNoDisponible = (res) => res.status(503).json({ ok: false, error: MENSAJE, code: CODIGO_COMPRAS_NO_DISPONIBLE })

export const crearDelegacionCompras = ({ comprasUrl, fetchImpl = fetch, tiempoMaximoMs = 30_000, registrar = (detalle) => console.error('[central] SES Compras no disponible:', detalle) }) => {
  const base = validarUrlCompras(comprasUrl)
  const llamar = crearLlamadaCompras({ fetchImpl, tiempoMaximoMs })

  return async (req, res) => {
    try {
      const { status, cuerpo } = await llamar(base, req, { cuerpo: req.body })
      res.status(status).json(cuerpo)
    } catch (error) {
      registrar(String(error?.cause?.code ?? error?.message ?? error))
      respuestaNoDisponible(res)
    }
  }
}
