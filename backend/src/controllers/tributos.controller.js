const construirUrlTributos = (windevApiUrl) => {
  if (typeof windevApiUrl !== 'string' || windevApiUrl.trim() === '') {
    throw new Error('windevApiUrl empresarial no está configurada')
  }

  let url
  try {
    url = new URL(windevApiUrl)
  } catch {
    throw new Error('windevApiUrl empresarial no tiene un formato válido')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('windevApiUrl empresarial debe utilizar HTTP o HTTPS')
  }

  const rutaBase = url.pathname.replace(/\/+$/, '')
  url.pathname = `${rutaBase}/apicompras/tributos`
  return url.toString()
}

// =============================================================================
// GET /api/tributos
// =============================================================================
export const getTributos = async (req, res, next) => {
  try {
    const response = await fetch(construirUrlTributos(req.contextoEmpresa.windevApiUrl))
    const data = await response.json()
    res.json({ ok: true, data: data || [] })
  } catch (error) {
    next(error)
  }
}
