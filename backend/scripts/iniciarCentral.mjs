import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Arranque productivo de SES Central, con las mismas reglas que iniciarProduccion.mjs.
//
//   node --env-file=<ruta absoluta de la configuración> scripts/iniciarCentral.mjs
process.env.NODE_ENV = 'production'

const frontend = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'frontend', 'dist-central', 'central.html')
if (!existsSync(frontend)) {
  console.error(`[central] Falta el frontend compilado en ${frontend}. Ejecutar desde un paquete de producción.`)
  process.exit(1)
}

const rutaVersion = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'VERSION.json')
if (existsSync(rutaVersion)) console.log(`[central] Versión ${JSON.parse(readFileSync(rutaVersion, 'utf8')).version}`)

await import('../central.js')
