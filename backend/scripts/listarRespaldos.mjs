import { resolve } from 'node:path'

import { listarRespaldos } from '../src/services/respaldosCentralService.js'

// Lista de los respaldos de SES_BACKUP_DIR, de sólo lectura (documento 10, sección 21.7, 6D.1). La usa el ejecutor de SES Central.
//
//   node --env-file=<configuración> scripts/listarRespaldos.mjs
let codigoSalida = 0
try {
  if (process.argv.length > 2) throw new Error('No admite argumentos.')
  if (!process.env.SES_BACKUP_DIR) throw new Error('SES_BACKUP_DIR no está configurada.')
  console.log(JSON.stringify(listarRespaldos({ carpeta: resolve(process.env.SES_BACKUP_DIR) }), null, 2))
} catch (error) {
  codigoSalida = 1
  console.error(error.message)
}
process.exitCode = codigoSalida
