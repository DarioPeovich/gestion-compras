import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Arranque productivo: fija NODE_ENV=production (diga lo que diga la configuración), exige el frontend compilado e informa la versión.
// No ejecuta migraciones ni inicializa parámetros.
//
//   node --env-file=<ruta absoluta de la configuración> scripts/iniciarProduccion.mjs
process.env.NODE_ENV = 'production'

const { DIRECTORIO_FRONTEND } = await import('../src/config/frontendEstatico.js')
if (!existsSync(join(DIRECTORIO_FRONTEND, 'index.html'))) {
  console.error(`[backend] Falta el frontend compilado en ${DIRECTORIO_FRONTEND}. Ejecutar desde un paquete de producción.`)
  process.exit(1)
}

const rutaVersion = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'VERSION.json')
if (existsSync(rutaVersion)) console.log(`[backend] Versión ${JSON.parse(readFileSync(rutaVersion, 'utf8')).version}`)

await import('../index.js')
