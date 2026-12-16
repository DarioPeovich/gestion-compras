import express from 'express'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Producción: Express sirve el frontend compilado bajo el mismo origen que la API. En desarrollo lo sirve Vite y esto no se monta.
export const DIRECTORIO_FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'frontend', 'dist')

const SIN_CACHE = 'no-cache'

// SES Compras se publica bajo este prefijo (documento 10, sección 20.7). Su backend lo acepta él mismo: funciona igual detrás de SES Central,
// que reenvía la ruta sin cambiarla, y accediendo directamente.
export const BASE_COMPRAS = '/compras'
const PREFIJO_COMPRAS = /^\/compras(?=\/|\?|$)/i

export const quitarPrefijoCompras = (req, res, next) => {
  if (PREFIJO_COMPRAS.test(req.url)) {
    const resto = req.url.replace(PREFIJO_COMPRAS, '')
    req.url = resto.startsWith('/') ? resto : `/${resto}`
    req.conPrefijoCompras = true
  }
  next()
}

export const montarFrontend = (app, { env = process.env, directorio = DIRECTORIO_FRONTEND, indice = 'index.html', base = '' } = {}) => {
  if (env.NODE_ENV !== 'production' || !existsSync(join(directorio, indice))) return false

  // index.html no se cachea para que una versión nueva se tome al recargar.
  app.use(express.static(directorio, {
    index: false,
    redirect: false,
    setHeaders: (res, ruta) => { if (ruta.endsWith('.html')) res.setHeader('Cache-Control', SIN_CACHE) },
  }))

  // Rutas de React (entrada directa o recarga). La API y los archivos de /assets inexistentes siguen respondiendo como siempre.
  app.use((req, res, next) => {
    const ruta = req.path.toLowerCase()
    const reservada = ruta === '/api' || ruta.startsWith('/api/') || ruta.startsWith('/assets/')
    if (reservada || (req.method !== 'GET' && req.method !== 'HEAD')) return next()
    // La aplicación compilada con prefijo sólo funciona bajo él: una entrada sin prefijo (marcador anterior) se redirige.
    if (base && !req.conPrefijoCompras) return res.redirect(302, `${base}${req.url}`)
    res.sendFile(indice, { root: directorio, headers: { 'Cache-Control': SIN_CACHE } }, (error) => { if (error) next(error) })
  })
  return true
}
