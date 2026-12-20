import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

import prismaGlobal from '../src/config/prismaGlobal.js'
import { ErrorActualizacion } from '../src/services/actualizacionBasesService.js'
import { respaldarDesdeCentral } from '../src/services/respaldosCentralService.js'

// Respaldo a pedido solicitado por SES Central (documento 10, sección 21.7, 6D.1). Usa el procedimiento de respaldar.mjs.
//
//   node --env-file=<configuración> scripts/respaldarDesdeCentral.mjs --empresa <id>   (la empresa debe estar confirmada para mantenimiento)
//   node --env-file=<configuración> scripts/respaldarDesdeCentral.mjs --global         (ses_global, con SES funcionando)
const argumentos = process.argv.slice(2)
let codigoSalida = 0
try {
  const global = argumentos.length === 1 && argumentos[0] === '--global'
  const empresaId = argumentos.length === 2 && argumentos[0] === '--empresa' ? argumentos[1] : undefined
  if (!global && !empresaId) throw new ErrorActualizacion('Usar --empresa <id> o --global.')
  const informe = await respaldarDesdeCentral({ empresaId, global, rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') })
  console.log(JSON.stringify(informe, null, 2))
} catch (error) {
  codigoSalida = 1
  console.error(error instanceof ErrorActualizacion ? error.message : error)
} finally {
  await prismaGlobal.$disconnect()
}
process.exitCode = codigoSalida
