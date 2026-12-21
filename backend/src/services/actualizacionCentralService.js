import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Actualización de SES Central desde su administración (documento 10, sección 21.9, 6D.3): lo que la versión instalada declara y comprueba para que el ejecutor
// del anfitrión pueda elegirla. Sólo LEE ses_global: nunca aplica migraciones.

// El contrato que esta versión de Central declara al ejecutor (despliegue/ejecutor/actualizacionCentral.mjs). Una imagen que no lo declara —anterior a 6D.3—
// no puede elegirse como destino desde la interfaz. `protocolosEjecutor`: los protocolos del ejecutor con los que sabe trabajar (su consulta de admisión
// y de la operación); `consultaOperacion`: expone la consulta de la propia actualización para ver el resultado al volver. Subir `contrato` sólo si cambia el sentido.
export const CONTRATO_ACTUALIZACION_CENTRAL = Object.freeze({ contrato: 1, protocolosEjecutor: Object.freeze([6]), consultaOperacion: true })

// Las migraciones que incluye este paquete para ses_global: nombre y checksum (SHA-256 del migration.sql, el mismo que guarda Prisma).
export const leerCatalogoGlobal = (carpeta) => readdirSync(carpeta, { withFileTypes: true })
  .filter((entrada) => entrada.isDirectory() && existsSync(join(carpeta, entrada.name, 'migration.sql')))
  .map((entrada) => ({ nombre: entrada.name, checksum: createHash('sha256').update(readFileSync(join(carpeta, entrada.name, 'migration.sql'))).digest('hex') }))
  .sort((a, b) => (a.nombre < b.nombre ? -1 : 1))

// El historial de Prisma de ses_global contra el catálogo del paquete: mismos nombres y mismo contenido. Informe estructurado; `compatible` sólo si no hay
// pendientes, desconocidas, fallidas ni de contenido distinto. Una base sin historial legible no es compatible.
export const compararHistorial = (filas, catalogo) => {
  const fallidas = filas.filter((f) => !f.finished_at && !f.rolled_back_at).map((f) => f.migration_name).sort()
  const aplicadas = filas.filter((f) => f.finished_at && !f.rolled_back_at)
  const delCatalogo = new Map(catalogo.map((m) => [m.nombre, m.checksum]))
  const nombresAplicadas = new Set(aplicadas.map((f) => f.migration_name))
  const desconocidas = aplicadas.filter((f) => !delCatalogo.has(f.migration_name)).map((f) => f.migration_name).sort()
  const pendientes = catalogo.map((m) => m.nombre).filter((nombre) => !nombresAplicadas.has(nombre)).sort()
  const distintas = aplicadas.filter((f) => delCatalogo.has(f.migration_name) && delCatalogo.get(f.migration_name) !== f.checksum).map((f) => f.migration_name).sort()
  return {
    compatible: catalogo.length > 0 && fallidas.length === 0 && desconocidas.length === 0 && pendientes.length === 0 && distintas.length === 0,
    aplicadas: aplicadas.length, catalogo: catalogo.length, pendientes, desconocidas, fallidas, distintas,
  }
}

// `db`: ses_global (sólo se consulta _prisma_migrations). Devuelve el informe que lee el ejecutor.
export const verificarCentral = async ({ db, carpetaMigraciones, version }) => {
  const catalogo = leerCatalogoGlobal(carpetaMigraciones)
  let filas
  try {
    filas = await db.$queryRawUnsafe('SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations')
  } catch {
    throw new Error('ses_global no tiene el historial de migraciones de Prisma.')
  }
  return { ok: true, ...CONTRATO_ACTUALIZACION_CENTRAL, protocolosEjecutor: [...CONTRATO_ACTUALIZACION_CENTRAL.protocolosEjecutor], version, migraciones: compararHistorial(filas, catalogo) }
}
