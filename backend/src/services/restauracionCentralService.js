import { existsSync } from 'node:fs'
import { join } from 'node:path'

import prismaGlobal from '../config/prismaGlobal.js'
import { ejecutarCLI, ErrorActualizacion, leerDocumentos } from './actualizacionBasesService.js'
import { BLOQUEO_POR_TRASLADO, ESTADOS_MANTENIMIENTO, estadoMantenimiento, tomarEmpresaSinTraslado } from './mantenimientoEmpresaService.js'

// Restauración de una empresa desde SES Central (documento 10, sección 21.8, 6D.2). Sólo une lo existente: la restauración de `restaurar` (base temporal,
// pg_restore de transacción única, reposición de PDF sin sobrescribir ni borrar e intercambio atómico por renombrado, con la original conservada como
// _previa_<fecha>) y el cerrojo y la retirada persistente de la confirmación de mantenimiento que ya usa el traslado de empresas (sección 20.9).
// Agrega, antes de sustituir la base: la compatibilidad exacta con las migraciones de la instancia comercial asignada y la coincidencia de las
// referencias documentales con el manifiesto. No aplica migraciones, no cambia de instancia, no restaura ses_global y no borra nada.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
// Sólo un nombre de archivo de la carpeta de respaldos: nunca una ruta.
export const NOMBRE_RESPALDO = /^[A-Za-z0-9][A-Za-z0-9_.-]*\.dump$/
// El cerrojo de la empresa dura lo que la transacción: admite bases grandes, como el traslado.
const PLAZO_MAXIMO_MS = 4 * 60 * 60_000
const CAMPOS = { id: true, razonSocial: true, cuit: true, postgresDatabase: true, activa: true, instanciaId: true, mantenimientoBloqueoDesde: true, mantenimientoListoEn: true }

// El nombre de la base global es «ses_global» o el de SES_GLOBAL_DATABASE_URL; sin distinguir mayúsculas, porque PostgreSQL pliega los identificadores sin comillas.
const esBaseGlobal = (base, env) => {
  const nombre = String(base ?? '').trim().toLowerCase()
  if (nombre === 'ses_global') return true
  try { return nombre === decodeURIComponent(new URL(env.SES_GLOBAL_DATABASE_URL).pathname.slice(1)).toLowerCase() } catch { return false }
}

export const MENSAJE_AUTENTICACION_ADMIN = 'PostgreSQL rechazó la credencial administrativa del ejecutor (falló la autenticación). Revisá el archivo de esa credencial en el servidor '
  + 'y que su clave coincida con la del usuario administrativo de PostgreSQL (INSTALACION-DOCKER, sección 21). No se sustituyó la base.'

// ¿Es un rechazo de la autenticación de PostgreSQL para el usuario administrativo de SES_PG_ADMIN_URL? Prisma lo informa como P1000 («Authentication failed … credentials
// for `usuario`»); otras herramientas, como «password authentication failed» (28P01). Sólo se mira el nombre del usuario, nunca la clave. Un rechazo de otro usuario
// (el de la base de la empresa) no se confunde con éste.
export const esFalloAutenticacionAdmin = (error, env) => {
  const texto = String(error?.message ?? '')
  if (!(error?.code === 'P1000' || /authentication failed|autenticaci[oó]n fall|28P01/i.test(texto))) return false
  let usuario = ''
  try { usuario = decodeURIComponent(new URL(env?.SES_PG_ADMIN_URL ?? '').username) } catch { /* sin usuario identificable */ }
  if (usuario === '') return true
  // Coincidencia EXACTA con el usuario que informa el error: «ses_admin_app» no es «ses_admin», aunque lo contenga.
  return usuariosDelError(texto).includes(usuario)
}

// Los usuarios que nombra un error de autenticación: Prisma («credentials for `usuario`») o PostgreSQL («for user "usuario"»).
const usuariosDelError = (texto) => [...texto.matchAll(/credentials for [`"']([^`"']+)[`"']|for user [`"']([^`"']+)[`"']|usuario [`"']([^`"']+)[`"']/gi)]
  .map((m) => m[1] ?? m[2] ?? m[3])

const resumen = (lista) => `${lista.slice(0, 8).join(', ')}${lista.length > 8 ? ` (y ${lista.length - 8} más)` : ''}`

// `catalogo`: [{ nombre, checksum }] de las migraciones del paquete que ejecuta la instancia comercial asignada (lo lee el ejecutor del contenedor en marcha).
// El historial de Prisma de la base restaurada tiene que coincidir exactamente con él: mismos nombres y mismo contenido (checksum), sin migraciones
// fallidas, pendientes ni desconocidas. Si no se puede verificar, no se sustituye. No depende de la versión de Central ni de la del respaldo.
export const verificarCompatibilidad = async (db, catalogo) => {
  const sinVerificar = (motivo) => new ErrorActualizacion(`No se pudo verificar la compatibilidad de la base restaurada con la instancia asignada: ${motivo}. No se sustituyó la base.`)
  const valido = Array.isArray(catalogo) && catalogo.length > 0
    && catalogo.every((m) => m && typeof m.nombre === 'string' && m.nombre !== '' && typeof m.checksum === 'string' && /^[0-9a-f]{64}$/.test(m.checksum))
  if (!valido) throw sinVerificar('no se obtuvo un catálogo de migraciones válido de la instancia')
  if (new Set(catalogo.map((m) => m.nombre)).size !== catalogo.length) throw sinVerificar('el catálogo de migraciones de la instancia tiene nombres repetidos')
  let filas
  try {
    filas = await db.$queryRawUnsafe('SELECT migration_name, checksum, finished_at, rolled_back_at FROM _prisma_migrations')
  } catch {
    throw sinVerificar('la base restaurada no tiene el historial de migraciones de Prisma')
  }
  const fallidas = filas.filter((f) => !f.finished_at && !f.rolled_back_at).map((f) => f.migration_name)
  if (fallidas.length > 0) throw new ErrorActualizacion(`La base del respaldo tiene migraciones fallidas sin resolver (${resumen(fallidas)}). No se sustituyó la base.`)
  const aplicadas = filas.filter((f) => f.finished_at && !f.rolled_back_at)
  const nombresAplicadas = new Set(aplicadas.map((f) => f.migration_name))
  const delCatalogo = new Map(catalogo.map((m) => [m.nombre, m.checksum]))
  const desconocidas = aplicadas.filter((f) => !delCatalogo.has(f.migration_name)).map((f) => f.migration_name).sort()
  const pendientes = catalogo.map((m) => m.nombre).filter((n) => !nombresAplicadas.has(n)).sort()
  if (desconocidas.length > 0 || pendientes.length > 0) {
    throw new ErrorActualizacion(`La base del respaldo no es compatible con la instancia asignada: `
      + `${desconocidas.length > 0 ? `tiene migraciones que la instancia no incluye (${resumen(desconocidas)}); ` : ''}`
      + `${pendientes.length > 0 ? `le faltan migraciones que la instancia exige (${resumen(pendientes)}); ` : ''}`
      + 'no se aplican migraciones al restaurar. No se sustituyó la base.')
  }
  const distintas = aplicadas.filter((f) => delCatalogo.get(f.migration_name) !== f.checksum).map((f) => f.migration_name).sort()
  if (distintas.length > 0) throw new ErrorActualizacion(`Las migraciones de la base del respaldo difieren en contenido de las de la instancia asignada (${resumen(distintas)}). No se sustituyó la base.`)
}

// Las referencias documentales de la base restaurada tienen que ser exactamente las del manifiesto (los PDF de esas referencias ya se comprobaron
// íntegros en la copia del respaldo, y los que faltan en el almacenamiento se reponen sin sobrescribir). Sin ese dato, no se sustituye.
export const verificarReferenciasDocumentales = async (db, manifiesto) => {
  const clave = ({ storageKey, sha256 }) => `${storageKey}|${sha256}`
  const esperadas = new Set((manifiesto.documentos?.archivos ?? []).map(clave))
  const reales = new Set((await leerDocumentos(db)).map(clave))
  const sinRespaldo = [...reales].filter((c) => !esperadas.has(c))
  const sinReferencia = [...esperadas].filter((c) => !reales.has(c))
  if (sinRespaldo.length > 0 || sinReferencia.length > 0) {
    throw new ErrorActualizacion('Las referencias documentales de la base restaurada no coinciden con el manifiesto del respaldo '
      + `(${sinRespaldo.length} sin documento respaldado, ${sinReferencia.length} del manifiesto sin referencia en la base). No se sustituyó la base.`)
  }
}

export const restaurarDesdeCentral = async ({
  empresaId, archivo, catalogo, env = process.env, rutaBackend, db = prismaGlobal, ejecutar = ejecutarCLI, dependencias = {},
}) => {
  if (!UUID.test(String(empresaId ?? ''))) throw new ErrorActualizacion('Identificador de empresa no válido.')
  if (typeof archivo !== 'string' || !NOMBRE_RESPALDO.test(archivo)) throw new ErrorActualizacion('Nombre de respaldo no válido.')
  if (!env.SES_BACKUP_DIR) throw new ErrorActualizacion('SES_BACKUP_DIR no está configurada.')
  const ruta = join(env.SES_BACKUP_DIR, archivo)
  if (!existsSync(ruta)) throw new ErrorActualizacion('El respaldo no existe en la carpeta de respaldos.')

  const buscarFila = (cliente) => cliente.sesEmpresa.findUnique({ where: { id: empresaId }, select: CAMPOS })
  const avance = {}
  const procedimiento = async (tx) => {
    let empresa = await buscarFila(tx)
    if (!empresa) throw new ErrorActualizacion('La empresa no existe.')
    if (!empresa.activa) throw new ErrorActualizacion(`${empresa.razonSocial} está inactiva: no se restaura desde esta pantalla.`)
    // ses_global (la base compartida por Central y las dos instancias) sólo se restaura con el procedimiento manual: se rechaza antes de tomar cerrojos o tocar nada,
    // aunque una fila de empresa estuviera configurada con ese nombre de base.
    if (esBaseGlobal(empresa.postgresDatabase, env)) {
      throw new ErrorActualizacion('ses_global no se restaura desde SES Central: es la base compartida por Central y las instancias comerciales. Usá el procedimiento manual de restauración.')
    }
    // Desde acá no se confirma, no se cancela ni empieza un traslado u otra restauración de esta empresa. Se vuelve a leer con el cerrojo tomado.
    if (!(await tomarEmpresaSinTraslado(tx, empresa.id))) throw new ErrorActualizacion('Hay otro traslado u otra operación de mantenimiento en curso sobre la empresa.')
    empresa = await buscarFila(tx)
    const { estado } = estadoMantenimiento(empresa)
    if (estado !== ESTADOS_MANTENIMIENTO.LISTO) {
      throw new ErrorActualizacion(`La empresa no está confirmada para mantenimiento (estado ${estado}): anunciarlo, esperar las peticiones en curso y confirmarlo antes de restaurar.`)
    }
    const base = empresa.postgresDatabase
    // La fila leída con el mantenimiento confirmado: los procedimientos existentes la siguen viendo así aunque se retire la confirmación.
    const buscarEmpresa = async () => ({
      id: empresa.id, razonSocial: empresa.razonSocial, cuit: empresa.cuit,
      mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: empresa.mantenimientoListoEn,
    })
    const verificarTemporal = async ({ db: temporal, manifiesto }) => {
      await verificarCompatibilidad(temporal, catalogo)
      await verificarReferenciasDocumentales(temporal, manifiesto)
    }
    const opciones = { env, rutaBackend, buscarEmpresa, verificarTemporal, ...dependencias }
    const argumentos = ['--database', base, '--respaldo', ruta]

    // 1) El plan valida identidad, integridad y documentos del respaldo sin modificar nada ni retirar la confirmación: un pedido rechazado no deja la empresa bloqueada.
    const plan = await ejecutar('restaurar', argumentos, opciones)
    if (plan.codigoSalida !== 0) throw new ErrorActualizacion(plan.error)

    // 2) Retirar la confirmación deja sin efecto cualquier habilitación pedida hasta ahora. Se confirma en ses_global de inmediato (fuera de la transacción),
    // de modo que subsiste aunque todo lo demás falle: la empresa sólo vuelve a operar con una nueva confirmación y una habilitación expresa del Supervisor.
    const { count } = await db.sesEmpresa.updateMany({
      where: { id: empresa.id, instanciaId: empresa.instanciaId, mantenimientoBloqueoDesde: empresa.mantenimientoBloqueoDesde, mantenimientoListoEn: empresa.mantenimientoListoEn },
      data: { mantenimientoBloqueoDesde: BLOQUEO_POR_TRASLADO, mantenimientoListoEn: null },
    })
    if (count !== 1) throw new ErrorActualizacion('La empresa o su mantenimiento cambiaron: volvé a consultar su estado.')
    avance.confirmacionRetirada = true

    // 3) La restauración existente, con la verificación adicional sobre la base temporal antes del intercambio. Si PostgreSQL rechaza la credencial administrativa
    // (la única que se usa para crear y renombrar bases) se informa con un mensaje propio, sin ningún dato de la credencial.
    let resultado
    try {
      resultado = await ejecutar('restaurar', [...argumentos, '--execute', '--confirm-database', base, '--confirm-respaldo', archivo], opciones)
    } catch (error) {
      if (esFalloAutenticacionAdmin(error, env)) throw new ErrorActualizacion(MENSAJE_AUTENTICACION_ADMIN)
      throw error
    }
    if (resultado.codigoSalida !== 0) throw new ErrorActualizacion(resultado.error)
    avance.intercambiada = true

    // 4) Sólo con el intercambio hecho se devuelve una confirmación nueva (la empresa sigue bloqueada, sin posibilidad de cancelar el mantenimiento).
    const { count: devuelta } = await tx.sesEmpresa.updateMany({
      where: { id: empresa.id, activa: true, instanciaId: empresa.instanciaId, postgresDatabase: base, mantenimientoBloqueoDesde: BLOQUEO_POR_TRASLADO, mantenimientoListoEn: null },
      data: { mantenimientoListoEn: new Date() },
    })
    if (devuelta !== 1) throw new ErrorActualizacion('La empresa o su mantenimiento cambiaron durante la restauración: confirmá de nuevo el mantenimiento antes de habilitarla.')
    const { informe } = resultado
    return {
      estado: 'RESTAURADA', empresa: empresa.razonSocial, base, instancia: empresa.instanciaId, archivo, basePrevia: informe.basePrevia, creadoEn: informe.creadoEn,
      versionDelRespaldo: informe.versionDelRespaldo ?? null, documentos: informe.documentos ?? null,
    }
  }

  try {
    return await db.$transaction(procedimiento, { maxWait: 10_000, timeout: PLAZO_MAXIMO_MS })
  } catch (error) {
    error.confirmacionRetirada = avance.confirmacionRetirada === true
    error.intercambiada = avance.intercambiada === true
    throw error
  }
}
