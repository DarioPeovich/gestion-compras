import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

import prismaGlobal from '../src/config/prismaGlobal.js'
import { ErrorActualizacion } from '../src/services/actualizacionBasesService.js'
import { restaurarDesdeCentral } from '../src/services/restauracionCentralService.js'

// Restauración de una empresa solicitada por SES Central (documento 10, sección 21.8, 6D.2). Usa la restauración de restaurarBase.mjs.
//
//   node --env-file=<configuración> scripts/restaurarDesdeCentral.mjs --empresa <id> --respaldo <archivo.dump> --catalogo <json>
//
// Requiere la empresa confirmada para mantenimiento y SES_PG_ADMIN_URL en el entorno (la inyecta el ejecutor del anfitrión; nunca se imprime).
// Siempre responde un JSON por la salida estándar: el informe, o { ok: false, error, confirmacionRetirada, intercambiada } si falló.
const argumentos = process.argv.slice(2)
let codigoSalida = 0
try {
  const valor = (nombre) => {
    const i = argumentos.indexOf(nombre)
    return i >= 0 ? argumentos[i + 1] : undefined
  }
  if (argumentos.length !== 6 || !['--empresa', '--respaldo', '--catalogo'].every((n) => argumentos.filter((a) => a === n).length === 1)) {
    throw new ErrorActualizacion('Usar --empresa <id> --respaldo <archivo.dump> --catalogo <json>.')
  }
  let catalogo
  try { catalogo = JSON.parse(valor('--catalogo')) } catch { throw new ErrorActualizacion('El catálogo de migraciones de la instancia no es un JSON válido.') }
  const informe = await restaurarDesdeCentral({
    empresaId: valor('--empresa'), archivo: valor('--respaldo'), catalogo, rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..'),
  })
  console.log(JSON.stringify(informe, null, 2))
} catch (error) {
  codigoSalida = 1
  if (!(error instanceof ErrorActualizacion || error instanceof TypeError)) console.error(error)
  console.log(JSON.stringify({ ok: false, error: error instanceof ErrorActualizacion || error instanceof TypeError ? error.message : 'La restauración falló por un error inesperado.', confirmacionRetirada: error?.confirmacionRetirada === true, intercambiada: error?.intercambiada === true }))
} finally {
  await prismaGlobal.$disconnect()
}
process.exitCode = codigoSalida
