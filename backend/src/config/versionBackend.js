import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { backendRuntime } from './backendRuntime.js'

// Versión en ejecución: la del paquete (VERSION.json) o, en desarrollo, la huella del código.
// VERSION.json lo escribe el empaquetador al final, así que no es un archivo que el paquete deba copiar.
const rutaVersion = resolve(fileURLToPath(import.meta.url), '..', '..', '..', '..', 'VERSION.json')
export const VERSION_BACKEND = existsSync(rutaVersion) ? JSON.parse(readFileSync(rutaVersion, 'utf8')).version : backendRuntime.codigo

// Protecciones de traslado que incorpora este código (documento 10, sección 20.9). Las informa /api/status de cada instancia y el traslado las
// exige en origen y destino. No es la versión comercial: sólo cambia si cambian las garantías que el traslado necesita.
export const PROTECCIONES_TRASLADO = 2
