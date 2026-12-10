import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

// Actualización de la base de UNA empresa: respaldo previo, migraciones de Prisma y parámetros nuevos (sin modificar valores existentes).
//
//   node --env-file=<configuración> scripts/actualizarEmpresa.mjs --database <base> [--execute --confirm-database <base>]
//
// Requiere SES_BACKUP_DIR (carpeta absoluta fuera del paquete) y SES detenido. Sin --execute sólo informa el plan.
const { codigoSalida, informe, error, respaldo } = await ejecutarCLI('empresa', process.argv.slice(2), { rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') })
if (error) {
  console.error(error)
  if (respaldo) console.error(`Respaldo: ${respaldo}`)
} else {
  console.log(JSON.stringify(informe, null, 2))
}
process.exit(codigoSalida)
