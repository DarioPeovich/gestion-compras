import { fetchWinDev } from './windevHttp.js'

export const construirUrlIvaTipos = (windevApiUrl) => {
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
  url.pathname = `${rutaBase}/apicompras/iva-tipos`
  return url.toString()
}

export const obtenerTiposIva = async ({ windevApiUrl, fetchImpl = fetchWinDev }) => {
  const response = await fetchImpl(construirUrlIvaTipos(windevApiUrl))
  const data = await response.json()
  if (!Array.isArray(data)) {
    throw new Error('El catálogo empresarial de IVA no está disponible')
  }
  return data
}

export default Object.freeze({ obtenerTiposIva })
