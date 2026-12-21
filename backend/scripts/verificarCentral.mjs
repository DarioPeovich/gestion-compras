import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import prismaGlobal from '../src/config/prismaGlobal.js'
import { VERSION_BACKEND } from '../src/config/versionBackend.js'
import { verificarCentral } from '../src/services/actualizacionCentralService.js'

// Prevalidación de una versión de SES Central antes de instalarla (documento 10, sección 21.9, 6D.3). La corre el ejecutor del anfitrión con la imagen candidata:
//
//   node --env-file=<configuración> scripts/verificarCentral.mjs
//
// Sólo lee ses_global (el historial de migraciones) y declara el contrato de actualización de Central: no aplica migraciones, no escribe nada.
// Responde siempre un JSON por la salida estándar: el informe, o { ok: false, error } si no pudo comprobar.
const rutaBackend = resolve(fileURLToPath(import.meta.url), '..', '..')
// VERSION.json lo escribe el empaquetador: ahí está la versión de la imagen.
const rutaVersion = resolve(rutaBackend, '..', 'VERSION.json')
let codigoSalida = 0
try {
  const version = existsSync(rutaVersion) ? JSON.parse(readFileSync(rutaVersion, 'utf8')).version : VERSION_BACKEND
  console.log(JSON.stringify(await verificarCentral({ db: prismaGlobal, carpetaMigraciones: join(rutaBackend, 'prisma', 'global', 'migrations'), version }), null, 2))
} catch (error) {
  codigoSalida = 1
  console.log(JSON.stringify({ ok: false, error: error?.message ?? 'No se pudo verificar ses_global.' }))
} finally {
  await prismaGlobal.$disconnect()
}
process.exitCode = codigoSalida
