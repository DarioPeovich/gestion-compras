import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

import prismaGlobal from '../src/config/prismaGlobal.js'
import { ErrorTraslado, trasladarEmpresa } from '../src/services/trasladoEmpresaService.js'

// Actualiza UNA empresa activa y la traslada a otra instancia comercial (documento 10, sección 20.9). Ejecutar con la imagen de la versión
// DESTINO, con la empresa ya confirmada en mantenimiento (una inactiva no la necesita) y la instancia destino en ejecución:
//
//   node --env-file=<configuración> scripts/trasladarEmpresa.mjs --database <base> --instancia <A|B> [--execute --confirm-database <base>]
//
// Sin --execute sólo informa el plan. Requiere SES_GLOBAL_DATABASE_URL, DATABASE_URL, SES_BACKUP_DIR, SES_DOCUMENT_STORAGE_ROOT y
// SES_INSTANCIA_A_URL / SES_INSTANCIA_B_URL. No habilita la empresa: eso se hace después desde SES Central.
const argumentos = process.argv.slice(2)
const valor = (nombre) => { const i = argumentos.indexOf(nombre); return i >= 0 ? argumentos[i + 1] : undefined }

let codigoSalida = 0
try {
  const conValor = ['--database', '--instancia', '--confirm-database']
  const extra = argumentos.find((a, i) => a !== '--execute' && !conValor.includes(a) && !conValor.includes(argumentos[i - 1]))
  if (extra) throw new ErrorTraslado(`Argumento no válido: ${extra}`)
  const informe = await trasladarEmpresa(
    { database: valor('--database'), instanciaId: valor('--instancia'), ejecutar: argumentos.includes('--execute'), confirmaBase: valor('--confirm-database') },
    { rutaBackend: resolve(fileURLToPath(import.meta.url), '..', '..') },
  )
  console.log(JSON.stringify(informe, null, 2))
} catch (error) {
  codigoSalida = 1
  console.error(error instanceof ErrorTraslado ? error.message : error)
  if (error.respaldo) console.error(`Respaldo: ${error.respaldo}`)
  if (error.distribucionSuspendida) console.error('La distribución quedó suspendida: requiere una nueva aprobación de la versión.')
  console.error(error.confirmacionRetirada
    ? 'La empresa sigue bloqueada y sin confirmar, y ese mantenimiento ya no se puede cancelar: confirmarla de nuevo en SES Central antes de repetir, restaurar o habilitar.'
    : 'No se cambió el estado de mantenimiento.')
} finally {
  await prismaGlobal.$disconnect()
}
// Sin process.exit(): en Windows aborta Node si queda una conexión de fetch cerrándose.
process.exitCode = codigoSalida
