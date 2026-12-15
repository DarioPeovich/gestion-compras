import express from 'express'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Producción: Express sirve el frontend compilado bajo el mismo origen que la API. En desarrollo lo sirve Vite y esto no se monta.
export const DIRECTORIO_FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'frontend', 'dist')

const SIN_CACHE = 'no-cache'

export const montarFrontend = (app, { env = process.env, directorio = DIRECTORIO_FRONTEND, indice = 'index.html' } = {}) => {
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
    res.sendFile(indice, { root: directorio, headers: { 'Cache-Control': SIN_CACHE } }, (error) => { if (error) next(error) })
  })
  return true
}
