import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

// Restauración manual de un respaldo (empresa o ses_global). Nunca es automática. Advierte que no recupera HFSQL ni archivos externos.
//
//   node --env-file=<configuración> scripts/restaurarBase.mjs --database <base> --respaldo <archivo.dump> [--execute --confirm-database <base> --confirm-respaldo <archivo.dump>]
//
// Requiere SES_BACKUP_DIR (carpeta absoluta fuera del paquete) y SES detenido. Sin --execute sólo informa el plan.
const { codigoSalida, informe, error, respaldo } = await ejecutarCLI('restaurar', process.argv.slice(2), { rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') })
if (error) {
  console.error(error)
  if (respaldo) console.error(`Respaldo: ${respaldo}`)
} else {
  console.log(JSON.stringify(informe, null, 2))
}
process.exit(codigoSalida)
