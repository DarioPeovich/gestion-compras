import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

// Actualización de ses_global (base compartida): respaldo previo y migraciones de Prisma.
//
//   node --env-file=<configuración> scripts/actualizarGlobal.mjs [--execute --confirm-database <ses_global>]
//
// Requiere SES_BACKUP_DIR (carpeta absoluta fuera del paquete) y SES detenido. Sin --execute sólo informa el plan.
const { codigoSalida, informe, error, respaldo } = await ejecutarCLI('global', process.argv.slice(2), { rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') })
if (error) {
  console.error(error)
  if (respaldo) console.error(`Respaldo: ${respaldo}`)
} else {
  console.log(JSON.stringify(informe, null, 2))
}
process.exit(codigoSalida)
