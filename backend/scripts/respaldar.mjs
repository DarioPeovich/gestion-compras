import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

// Respaldo a pedido de una base. El de una empresa incluye sus documentos PDF.
//
//   node --env-file=<configuración> scripts/respaldar.mjs --database <base de empresa | ses_global>
//
// Requiere SES_BACKUP_DIR (carpeta absoluta fuera del paquete), SES_DOCUMENT_STORAGE_ROOT (empresas con documentos) y SES detenido.
const { codigoSalida, informe, error } = await ejecutarCLI('respaldar', process.argv.slice(2), { rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') })
if (error) console.error(error)
else console.log(JSON.stringify(informe, null, 2))
process.exit(codigoSalida)
