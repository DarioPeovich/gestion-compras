import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { accessSync, constants, existsSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync, chmodSync, createReadStream, mkdirSync, rmSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'

import { PrismaClient } from '@prisma/client'

import { construirDatabaseUrl } from '../config/prismaEmpresaManager.js'
import { validarPostgresDatabase } from '../utils/postgresDatabase.js'
import { crearDocumentStorage } from './documentStorage.js'
import { ejecutarInicializacionParametros } from './inicializacionParametrosEmpresas.js'

// Etapa 2 del despliegue (documento 10, sección 18): actualización de una base y restauración de un respaldo, por script.
//
//  - actualizarEmpresa / actualizarGlobal: si no hay migraciones ni parámetros pendientes terminan sin cambios ni respaldo; si los hay,
//    respaldan (obligatorio: sin respaldo no se toca nada), aplican las migraciones de Prisma, inicializan los parámetros que faltan
//    (nunca sobrescriben valores) y verifican. Sin --execute sólo informan el plan.
//  - restaurarBase: procedimiento independiente, nunca automático. Crea una base NUEVA, restaura allí el respaldo con pg_restore y, si salió bien,
//    la intercambia con la original por renombrado (la original se conserva como <base>_previa_<fecha>; eliminarla requiere autorización expresa).
//    Si algo falla, la base original no se toca. Usa permisos administrativos de PostgreSQL (SES_PG_ADMIN_URL) sólo para crear y renombrar.
//
//  - respaldar: respaldo a pedido de una base, haya o no algo que actualizar.
//
// El respaldo de una empresa incluye sus documentos PDF (carpeta <respaldo>.dump.documentos/), comprobados contra compras_documentos.
// La restauración sólo agrega los PDF que faltan: nunca sobrescribe ni elimina, y ante un PDF existente distinto no restaura la base.
//
// SES debe estar detenido (responsabilidad del Supervisor); como protección se rechaza la operación si hay otras conexiones a la base.
// No recupera modificaciones de HFSQL (WinDev).

export class ErrorActualizacion extends Error {
  constructor(mensaje, detalle = {}) {
    super(mensaje)
    this.name = 'ErrorActualizacion'
    Object.assign(this, detalle)
  }
}

export const ADVERTENCIAS_RESTAURACION = Object.freeze([
  'La restauración reemplaza TODA la base por el contenido del respaldo: se pierden las operaciones registradas después de esa fecha.',
  'La base actual no se elimina: queda renombrada como <base>_previa_<fecha>. Eliminarla requiere autorización expresa.',
  'Requiere SES_PG_ADMIN_URL (permisos administrativos de PostgreSQL) sólo durante la restauración.',
  'De los documentos PDF sólo se agregan los que faltan (nunca se sobrescriben ni se eliminan); no recupera modificaciones hechas en HFSQL (WinDev), que pueden quedar inconsistentes con la base restaurada.',
  'SES debe estar detenido durante la restauración.',
])

const MAXIMO_SALIDA = 4000

// ───────────────────────── procesos externos ─────────────────────────
// Los procesos hijos no heredan PGHOST, PGPORT, PGSERVICE, etc.: el destino se define sólo con lo que SES les pasa.
const heredado = () => Object.fromEntries(Object.entries(process.env).filter(([clave]) => !/^PG/i.test(clave)))

export const ejecutarProceso = (comando, argumentos, { env = {}, cwd } = {}) => new Promise((resolver) => {
  let salida = ''
  const agregar = (dato) => { salida = (salida + dato).slice(-MAXIMO_SALIDA) }
  let proceso
  try {
    proceso = spawn(comando, argumentos, { env: { ...heredado(), ...env }, cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  } catch (error) {
    resolver({ codigo: -1, salida: error.message })
    return
  }
  proceso.stdout.on('data', agregar)
  proceso.stderr.on('data', agregar)
  proceso.on('error', (error) => resolver({ codigo: -1, salida: error.message }))
  proceso.on('close', (codigo) => resolver({ codigo: codigo ?? -1, salida }))
})

const binario = (nombre, env = process.env) => join(env.SES_PG_BIN_DIR ?? '', nombre)

// Destino único: SES usa una instancia PostgreSQL por TCP (postgresql://usuario:clave@host:puerto/base). Se interpreta una sola vez y de ese
// mismo resultado salen la conexión de Prisma, la de prisma migrate y los argumentos de pg_dump, pg_restore y psql. No se admiten sockets
// ni otros parámetros de conexión (sólo ?schema=public): ante cualquier otra forma se rechaza en lugar de adivinar.
export const destinoDe = (url) => {
  let u
  try { u = new URL(url) } catch { throw new ErrorActualizacion('La URL de conexión a PostgreSQL no es válida.') }
  if (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:') throw new ErrorActualizacion('La URL de conexión debe usar postgresql://')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const base = decodeURIComponent(u.pathname.replace(/^\//, ''))
  if (!host || !u.username || base === '' || base.includes('/')) throw new ErrorActualizacion('La URL de conexión debe tener la forma postgresql://usuario:clave@host:puerto/base.')
  for (const [clave, valor] of u.searchParams) {
    if (!(clave === 'schema' && valor === 'public')) throw new ErrorActualizacion(`La URL de conexión tiene un parámetro no admitido por los procedimientos de mantenimiento: ${clave}. Sólo se admite ?schema=public.`)
  }
  return { host, port: u.port || '5432', usuario: decodeURIComponent(u.username), clave: decodeURIComponent(u.password), base }
}

const urlDeDestino = (d, extra = {}) => {
  const u = new URL('postgresql://localhost')
  u.hostname = d.host.includes(':') ? `[${d.host}]` : d.host
  u.port = d.port
  u.username = encodeURIComponent(d.usuario)
  u.password = encodeURIComponent(d.clave)
  u.pathname = `/${encodeURIComponent(d.base)}`
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v)
  return u.toString()
}

const argumentosPg = (d) => ['--host', d.host, '--port', d.port, '--username', d.usuario, '--dbname', d.base]
const mostrarDestino = (d) => ({ host: d.host, puerto: d.port, usuario: d.usuario, base: d.base })

// Normaliza el objetivo: el nombre de la base debe ser el de la URL y toda conexión sale de esa única interpretación.
export const normalizarObjetivo = (objetivo) => {
  const destino = destinoDe(objetivo.url)
  if (destino.base !== objetivo.database) throw new ErrorActualizacion(`El destino no coincide: se pidió la base «${objetivo.database}» pero la configuración apunta a «${destino.base}». No se hizo ningún cambio.`)
  return { ...objetivo, destino, url: urlDeDestino(destino) }
}

const ident = (nombre) => `"${String(nombre).replace(/"/g, '""')}"`
const SQL_INSTANCIA = "SELECT coalesce(inet_server_port()::text, '') || '|' || system_identifier::text AS token FROM pg_control_system()"
const SQL_IDENTIDAD = "SELECT current_database() || '|' || coalesce(inet_server_port()::text, '') || '|' || (SELECT system_identifier::text FROM pg_control_system()) AS token"

// Comprueba, antes de modificar nada, que Prisma (conexión del script) y las herramientas de PostgreSQL (pg_dump, pg_restore, psql) llegan a la
// misma instancia y a la misma base. Devuelve la identidad de la instalación (system_identifier), que se guarda en el manifiesto del respaldo.
const verificarDestino = async ({ db, objetivo, ejecutar, env, cwd }) => {
  const [{ token }] = await db.$queryRawUnsafe(SQL_IDENTIDAD)
  const r = await ejecutar(binario('psql', env), ['-X', '-At', ...argumentosPg(objetivo.destino), '-c', SQL_IDENTIDAD], { env: { PGPASSWORD: objetivo.destino.clave }, cwd })
  if (r.codigo !== 0) throw new ErrorActualizacion(`No se pudo verificar el destino con psql: ${r.salida.trim()}`)
  const [base, puerto, instalacion] = String(token).split('|')
  if (r.salida.trim() !== token || base !== objetivo.database) {
    throw new ErrorActualizacion('El destino no coincide: Prisma y las herramientas de PostgreSQL no llegan a la misma instancia y base, o la base no es la indicada. No se hizo ningún cambio.')
  }
  return { instalacion, puerto }
}

// ───────────────────────── base de datos ─────────────────────────
export const conectarBase = (url) => {
  const u = new URL(url)
  u.searchParams.set('connection_limit', '1') // una sola conexión: el control de conexiones activas no cuenta las propias
  return new PrismaClient({ datasources: { db: { url: u.toString() } } })
}

export const leerMigracionesDelPaquete = (carpeta) => readdirSync(carpeta, { withFileTypes: true })
  .filter((entrada) => entrada.isDirectory() && existsSync(join(carpeta, entrada.name, 'migration.sql')))
  .map((entrada) => entrada.name)
  .sort()

// Devuelve los nombres de migraciones aplicadas, o null si no se pueden leer (sin tabla de Prisma).
const leerAplicadasOpcional = async (db) => {
  try {
    const filas = await db.$queryRawUnsafe('SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations')
    return filas.filter((f) => f.finished_at && !f.rolled_back_at).map((f) => f.migration_name).sort()
  } catch {
    return null
  }
}

export const leerEstadoMigraciones = async (db, carpetaMigraciones) => {
  const delPaquete = leerMigracionesDelPaquete(carpetaMigraciones)
  let filas
  try {
    filas = await db.$queryRawUnsafe('SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations')
  } catch {
    throw new ErrorActualizacion('La base no tiene la tabla de migraciones de Prisma: no es una instalación migrada. Para una instalación nueva usar el procedimiento de INSTALACION.md.')
  }
  const fallidas = filas.filter((f) => !f.finished_at && !f.rolled_back_at).map((f) => f.migration_name)
  if (fallidas.length > 0) throw new ErrorActualizacion(`La base tiene migraciones fallidas sin resolver: ${fallidas.join(', ')}. Resolverlas antes de actualizar.`)
  const aplicadas = filas.filter((f) => f.finished_at && !f.rolled_back_at).map((f) => f.migration_name).sort()
  const desconocidas = aplicadas.filter((nombre) => !delPaquete.includes(nombre))
  if (desconocidas.length > 0) throw new ErrorActualizacion(`La base tiene migraciones que este paquete no incluye (${desconocidas.join(', ')}): es más nueva que el paquete.`)
  return { aplicadas, pendientes: delPaquete.filter((nombre) => !aplicadas.includes(nombre)) }
}

export const contarConexionesAjenas = async (db) => {
  const [{ n }] = await db.$queryRawUnsafe('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()')
  return n
}

const exigirSinConexiones = async (db, database) => {
  const n = await contarConexionesAjenas(db)
  if (n > 0) throw new ErrorActualizacion(`Hay ${n} conexión(es) activa(s) a ${database}: detener SES (y cerrar otras herramientas) antes de continuar.`)
}

const parametrosDe = async (db, database, ejecutar) => {
  const argumentos = ['--database', database, ...(ejecutar ? ['--execute', '--confirm-database', database] : [])]
  const { resultados } = await ejecutarInicializacionParametros(argumentos, { obtenerDb: () => db })
  const [resultado] = resultados
  if (resultado.error) throw new ErrorActualizacion(`No se pudieron leer los parámetros de ${database}: ${resultado.error}`)
  return resultado
}

// ───────────────────────── documentos (PDF) ─────────────────────────
const carpetaDocumentosDe = (archivo) => `${archivo}.documentos`

const almacenEn = (raiz) => {
  if (!raiz || !isAbsolute(raiz)) throw new ErrorActualizacion('SES_DOCUMENT_STORAGE_ROOT debe estar configurada con una ruta absoluta para respaldar o restaurar los documentos.')
  return crearDocumentStorage({ root: raiz })
}

// Ruta física de un documento de la empresa; una clave o empresa inválida detiene la operación.
const rutaDocumento = (almacen, empresaId, storageKey) => {
  try {
    return almacen.resolvePath({ empresaId, storageKey })
  } catch (error) {
    throw new ErrorActualizacion(`Referencia documental inválida (${storageKey}): ${error.message}`)
  }
}

// 'falta' | 'igual' | 'distinto'
const compararArchivo = async (ruta, sha256) => {
  let info
  try { info = statSync(ruta) } catch (error) {
    if (error.code === 'ENOENT') return 'falta'
    throw new ErrorActualizacion(`No se puede leer el documento ${ruta}: ${error.message}`)
  }
  return info.isFile() && await sha256DeArchivo(ruta) === sha256 ? 'igual' : 'distinto'
}

export const leerDocumentos = async (db) => {
  const [{ existe }] = await db.$queryRawUnsafe("SELECT to_regclass('public.compras_documentos') IS NOT NULL AS existe")
  if (!existe) return []
  const filas = await db.$queryRawUnsafe('SELECT pdf_storage_key, pdf_sha256 FROM compras_documentos ORDER BY pdf_storage_key')
  return filas.map((f) => ({ storageKey: f.pdf_storage_key, sha256: f.pdf_sha256 }))
}

const resumen = (lista) => `${lista.slice(0, 10).join('; ')}${lista.length > 10 ? ` (y ${lista.length - 10} más)` : ''}`

// Copia al respaldo los PDF que la base referencia y comprueba cada uno. Si alguno falta o no coincide, el respaldo completo falla.
// `referencias`: las leídas de la instantánea del respaldo en caliente; sin ellas se leen de la base.
const respaldarDocumentos = async ({ db, objetivo, carpeta, env, referencias = null }) => {
  const archivos = referencias ?? await leerDocumentos(db)
  const empresaId = objetivo.empresa?.id ?? null
  if (archivos.length === 0) return { empresaId, archivos }
  if (!empresaId) throw new ErrorActualizacion('No se pudo identificar la empresa para respaldar sus documentos.')
  const origen = almacenEn(env.SES_DOCUMENT_STORAGE_ROOT)
  mkdirSync(carpeta, { mode: 0o700 })
  const copia = almacenEn(carpeta)
  const problemas = []
  for (const { storageKey, sha256 } of archivos) {
    const sourcePath = rutaDocumento(origen, empresaId, storageKey)
    if (!existsSync(sourcePath)) { problemas.push(`falta ${storageKey}`); continue }
    try {
      const copiado = await copia.put({ empresaId, storageKey, sourcePath })
      if (copiado.sha256 !== sha256) problemas.push(`${storageKey} no coincide con el SHA-256 registrado`)
    } catch (error) {
      problemas.push(`no se pudo copiar ${storageKey}: ${error.cause?.message ?? error.message}`)
    }
  }
  if (problemas.length > 0) throw new ErrorActualizacion(`El respaldo falló (documentos): ${resumen(problemas)}`)
  return { empresaId, archivos }
}

// Antes de restaurar: la copia del respaldo tiene que estar íntegra y se informa qué falta y qué difiere en el almacenamiento actual.
const compararDocumentos = async ({ manifiesto, archivo, objetivo, env }) => {
  const { empresaId, archivos } = manifiesto.documentos
  if (empresaId !== objetivo.empresa?.id) throw new ErrorActualizacion('Los documentos del respaldo pertenecen a otra identificación de empresa. No se hizo ningún cambio.')
  const copia = almacenEn(carpetaDocumentosDe(archivo))
  const destino = almacenEn(env.SES_DOCUMENT_STORAGE_ROOT)
  const faltantes = []
  const conflictos = []
  for (const { storageKey, sha256 } of archivos) {
    const origen = rutaDocumento(copia, empresaId, storageKey)
    if (await compararArchivo(origen, sha256) !== 'igual') throw new ErrorActualizacion(`La copia de documentos del respaldo está incompleta o alterada (${storageKey}). No se hizo ningún cambio.`)
    const estado = await compararArchivo(rutaDocumento(destino, empresaId, storageKey), sha256)
    if (estado === 'falta') faltantes.push({ empresaId, storageKey, sourcePath: origen })
    else if (estado === 'distinto') conflictos.push(storageKey)
  }
  return { total: archivos.length, faltantes, conflictos, destino }
}

// ───────────────────────── respaldo ─────────────────────────
const sha256DeArchivo = (ruta) => new Promise((resolver, rechazar) => {
  const hash = createHash('sha256')
  createReadStream(ruta).on('data', (d) => hash.update(d)).on('error', rechazar).on('end', () => resolver(hash.digest('hex')))
})

// Tiempo máximo que la transacción exportadora puede mantener abierta la instantánea (el volcado de una base grande).
const TIEMPO_MAXIMO_INSTANTANEA = 60 * 60_000

const sello = (fecha) => fecha.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

export const crearRespaldo = async ({
  objetivo, carpeta, version, aplicadas = null, instalacion = null, ahora = () => new Date(), ejecutar = ejecutarProceso, env = process.env, db = null, enCaliente = false,
}) => {
  try { accessSync(carpeta, constants.W_OK) } catch { throw new ErrorActualizacion(`La carpeta de respaldos no existe o no se puede escribir: ${carpeta}`) }
  const fecha = ahora()
  const archivo = join(carpeta, `${objetivo.database}_${sello(fecha)}.dump`)
  const carpetaDocumentos = carpetaDocumentosDe(archivo)
  if (existsSync(archivo) || existsSync(carpetaDocumentos)) throw new ErrorActualizacion(`Ya existe un respaldo con ese nombre: ${archivo}`)
  const destino = objetivo.destino ?? destinoDe(objetivo.url)
  const entorno = { PGPASSWORD: destino.clave }
  const quitar = () => { try { unlinkSync(archivo) } catch { /* no se creó */ } }

  const comandoDump = (snapshot) => [binario('pg_dump', env), ['--format=custom', '--no-owner', '--file', archivo, ...(snapshot ? ['--snapshot', snapshot] : []), ...argumentosPg(destino)], { env: entorno }]
  // Respaldo en caliente de una empresa (documento 10, sección 21.7): los usuarios siguen operando. Una transacción exporta una instantánea, de la que salen
  // las referencias documentales, las migraciones y el volcado de pg_dump (--snapshot). Esa transacción sigue abierta hasta que pg_dump termina; si algo
  // falla se revierte y se cierra. Sin esto (actualizaciones, traslados, restauraciones y ses_global) el volcado es el de siempre.
  let referencias = null
  let dump
  try {
    if (enCaliente && objetivo.tipo === 'empresa') {
      if (!db) throw new ErrorActualizacion('El respaldo en caliente requiere la conexión a la base.')
      dump = await db.$transaction(async (tx) => {
        const [{ snapshot }] = await tx.$queryRawUnsafe('SELECT pg_export_snapshot() AS snapshot')
        referencias = await leerDocumentos(tx)
        // Dentro de la transacción no se prueba y falla: un error de SQL la dejaría abortada.
        const [{ existe }] = await tx.$queryRawUnsafe("SELECT to_regclass('public._prisma_migrations') IS NOT NULL AS existe")
        aplicadas = existe ? await leerAplicadasOpcional(tx) : null
        return ejecutar(...comandoDump(snapshot))
      }, { isolationLevel: 'RepeatableRead', maxWait: 10_000, timeout: TIEMPO_MAXIMO_INSTANTANEA })
    } else {
      dump = await ejecutar(...comandoDump(null))
    }
  } catch (error) {
    quitar()
    if (error instanceof ErrorActualizacion) throw error
    throw new ErrorActualizacion(`El respaldo falló (instantánea de la base): ${error.message}`)
  }
  if (dump.codigo !== 0) { quitar(); throw new ErrorActualizacion(`El respaldo falló (pg_dump): ${dump.salida.trim()}`) }
  const lista = await ejecutar(binario('pg_restore', env), ['--list', archivo], { env: entorno })
  if (lista.codigo !== 0 || lista.salida.trim() === '') { quitar(); throw new ErrorActualizacion(`El respaldo no pasó la verificación (pg_restore --list): ${lista.salida.trim()}`) }
  try { chmodSync(archivo, 0o600) } catch { /* sistemas sin permisos POSIX */ }

  let documentos = null
  if (objetivo.tipo === 'empresa') {
    try {
      documentos = await respaldarDocumentos({ db, objetivo, carpeta: carpetaDocumentos, env, referencias })
    } catch (error) {
      quitar()
      rmSync(carpetaDocumentos, { recursive: true, force: true })
      throw error
    }
  }

  const manifiesto = {
    formato: 1,
    tipo: objetivo.tipo,
    base: objetivo.database,
    instalacion,
    empresa: objetivo.empresa ? { razonSocial: objetivo.empresa.razonSocial, cuit: objetivo.empresa.cuit } : null,
    archivo: basename(archivo),
    sha256: await sha256DeArchivo(archivo),
    bytes: statSync(archivo).size,
    creadoEn: fecha.toISOString(),
    versionPaquete: version,
    migracionesAplicadas: aplicadas ? aplicadas.length : null,
    ultimaMigracion: aplicadas?.length ? aplicadas[aplicadas.length - 1] : null,
    ...(documentos ? { documentos } : {}),
  }
  writeFileSync(`${archivo}.json`, `${JSON.stringify(manifiesto, null, 2)}\n`)
  return { archivo, manifiesto }
}

// Comprueba que el respaldo es el que se dice y no cambió: manifiesto presente, base y tipo coherentes, SHA-256 igual.
export const verificarRespaldo = async (archivo, objetivo) => {
  if (!existsSync(archivo)) throw new ErrorActualizacion(`No existe el respaldo: ${archivo}`)
  const rutaManifiesto = `${archivo}.json`
  if (!existsSync(rutaManifiesto)) throw new ErrorActualizacion('Falta el manifiesto del respaldo (.json junto al archivo): no se puede identificar ni verificar.')
  let manifiesto
  try { manifiesto = JSON.parse(readFileSync(rutaManifiesto, 'utf8')) } catch { throw new ErrorActualizacion('El manifiesto del respaldo no es un JSON válido.') }
  if (manifiesto.formato !== 1 || manifiesto.archivo !== basename(archivo)) throw new ErrorActualizacion('El manifiesto no corresponde a este archivo de respaldo.')
  if (manifiesto.tipo !== objetivo.tipo || manifiesto.base !== objetivo.database) {
    throw new ErrorActualizacion(`El respaldo es de ${manifiesto.tipo} «${manifiesto.base}», no de ${objetivo.tipo} «${objetivo.database}».`)
  }
  if (objetivo.tipo === 'empresa' && manifiesto.empresa?.cuit !== objetivo.empresa?.cuit) {
    throw new ErrorActualizacion('El respaldo pertenece a otra empresa (el CUIT del manifiesto no coincide con el de la base indicada).')
  }
  if (typeof manifiesto.instalacion !== 'string' || !/^[0-9]+$/.test(manifiesto.instalacion)) {
    throw new ErrorActualizacion('El manifiesto no identifica la instalación de PostgreSQL de origen.')
  }
  if (await sha256DeArchivo(archivo) !== manifiesto.sha256) throw new ErrorActualizacion('El respaldo está alterado o incompleto: su SHA-256 no coincide con el manifiesto.')
  return manifiesto
}

// ───────────────────────── actualización ─────────────────────────
const migrar = async (objetivo, rutaBackend, ejecutar) => {
  const prisma = join(rutaBackend, 'node_modules', 'prisma', 'build', 'index.js')
  const r = await ejecutar(process.execPath, [prisma, 'migrate', 'deploy', '--schema', objetivo.esquema], { cwd: rutaBackend, env: { [objetivo.variableUrl]: objetivo.url } })
  if (r.codigo !== 0) throw new ErrorActualizacion(`La migración falló (prisma migrate deploy): ${r.salida.trim()}`)
}

export const actualizar = async ({
  objetivo: objetivoPedido, ejecutar = false, carpetaRespaldos, carpetaMigraciones, rutaBackend, version, conectar = conectarBase, ejecutarComando = ejecutarProceso, ahora, env,
}) => {
  const objetivo = normalizarObjetivo(objetivoPedido)
  const db = conectar(objetivo.url)
  const informe = { tipo: objetivo.tipo, base: objetivo.database, empresa: objetivo.empresa, destino: mostrarDestino(objetivo.destino), modo: ejecutar ? 'EXECUTE' : 'PLAN' }
  try {
    const estado = await leerEstadoMigraciones(db, carpetaMigraciones)
    informe.migracionesPendientes = estado.pendientes
    // Con migraciones pendientes los parámetros se inicializan después de migrarlas: aún no se pueden evaluar.
    const previo = objetivo.tipo === 'empresa' && estado.pendientes.length === 0 ? await parametrosDe(db, objetivo.database, false) : null
    const parametrosFaltantes = previo?.faltantes ?? []
    const tesoreriaFaltante = previo?.tesoreria.faltantes ?? []
    informe.parametrosFaltantes = parametrosFaltantes
    informe.tesoreriaFaltante = tesoreriaFaltante
    if (estado.pendientes.length === 0 && parametrosFaltantes.length === 0 && tesoreriaFaltante.length === 0) return { ...informe, estado: 'SIN_CAMBIOS' }
    if (!ejecutar) return { ...informe, estado: 'PLAN' }

    const { instalacion } = await verificarDestino({ db, objetivo, ejecutar: ejecutarComando, env, cwd: rutaBackend })
    await exigirSinConexiones(db, objetivo.database)
    const { archivo, manifiesto } = await crearRespaldo({ objetivo, carpeta: carpetaRespaldos, version, aplicadas: estado.aplicadas, instalacion, ahora, ejecutar: ejecutarComando, env, db })
    informe.respaldo = archivo
    informe.sha256 = manifiesto.sha256
    try {
      if (estado.pendientes.length > 0) await migrar(objetivo, rutaBackend, ejecutarComando)
      if (objetivo.tipo === 'empresa') {
        const r = await parametrosDe(db, objetivo.database, true)
        informe.parametrosCreados = r.creados ?? []
        informe.tesoreriaCreada = r.tesoreria.creados ?? []
        if (!r.consistente) throw new ErrorActualizacion(`Los parámetros quedaron inconsistentes (faltantes: ${r.faltantes.join(', ') || '-'}; inválidos: ${r.invalidos.join(', ') || '-'}).`)
      }
      const despues = await leerEstadoMigraciones(db, carpetaMigraciones)
      if (despues.pendientes.length > 0) throw new ErrorActualizacion(`Quedaron migraciones pendientes: ${despues.pendientes.join(', ')}.`)
    } catch (error) {
      error.respaldo = archivo
      throw error
    }
    return { ...informe, estado: 'ACTUALIZADA' }
  } finally {
    await db.$disconnect()
  }
}

// ───────────────────────── respaldo a pedido ─────────────────────────
export const respaldar = async ({
  objetivo: objetivoPedido, carpetaRespaldos, rutaBackend, version, conectar = conectarBase, ejecutarComando = ejecutarProceso, ahora, env, enCaliente = false,
}) => {
  const objetivo = normalizarObjetivo(objetivoPedido)
  const db = conectar(objetivo.url)
  try {
    const { instalacion } = await verificarDestino({ db, objetivo, ejecutar: ejecutarComando, env, cwd: rutaBackend })
    // Única excepción al control de conexiones (documento 10, sección 21.7): el respaldo a pedido de ses_global, que SES siempre tiene en uso. pg_dump toma una
    // instantánea consistente y la base no tiene documentos. La actualización y la restauración (de cualquier base) conservan el control.
    // Con `enCaliente` (el respaldo a pedido desde SES Central) tampoco se exige para una empresa: el volcado sale de una instantánea consistente.
    if (objetivo.tipo !== 'global' && !enCaliente) await exigirSinConexiones(db, objetivo.database)
    const aplicadas = await leerAplicadasOpcional(db)
    const { archivo, manifiesto } = await crearRespaldo({ objetivo, carpeta: carpetaRespaldos, version, aplicadas, instalacion, ahora, ejecutar: ejecutarComando, env, db, enCaliente })
    return {
      tipo: objetivo.tipo, base: objetivo.database, empresa: objetivo.empresa, destino: mostrarDestino(objetivo.destino), estado: 'RESPALDADA',
      respaldo: archivo, sha256: manifiesto.sha256, documentos: manifiesto.documentos?.archivos.length ?? 0,
    }
  } finally {
    await db.$disconnect()
  }
}

// ───────────────────────── restauración ─────────────────────────
const selloCorto = (fecha) => fecha.toISOString().replace(/\D/g, '').slice(0, 14)
const hayBase = async (adm, nombre) => (await adm.$queryRawUnsafe('SELECT 1 AS x FROM pg_database WHERE datname = $1', nombre)).length > 0

export const restaurar = async ({
  objetivo: objetivoPedido, archivo, ejecutar = false, confirmaBase, confirmaRespaldo, urlAdmin, rutaBackend, conectar = conectarBase,
  ejecutarComando = ejecutarProceso, ahora = () => new Date(), env, verificarTemporal = null,
}) => {
  const objetivo = normalizarObjetivo(objetivoPedido)
  const manifiesto = await verificarRespaldo(archivo, objetivo)
  const informe = {
    tipo: objetivo.tipo, base: objetivo.database, empresa: objetivo.empresa, destino: mostrarDestino(objetivo.destino), respaldo: archivo, creadoEn: manifiesto.creadoEn,
    versionDelRespaldo: manifiesto.versionPaquete, empresaDelRespaldo: manifiesto.empresa, advertencias: ADVERTENCIAS_RESTAURACION, modo: ejecutar ? 'EXECUTE' : 'PLAN',
  }
  let documentos = null
  if (objetivo.tipo === 'empresa') {
    if (manifiesto.documentos?.archivos.length > 0) {
      documentos = await compararDocumentos({ manifiesto, archivo, objetivo, env: env ?? process.env })
      informe.documentos = { enRespaldo: documentos.total, aAgregar: documentos.faltantes.length, conflictos: documentos.conflictos }
    } else {
      informe.documentos = manifiesto.documentos ? { enRespaldo: 0 } : 'el respaldo no incluye documentos'
    }
  }
  if (!ejecutar) return { ...informe, estado: 'PLAN' }
  if (confirmaBase !== objetivo.database) throw new ErrorActualizacion('Para restaurar, --confirm-database debe coincidir exactamente con la base.')
  if (confirmaRespaldo !== basename(archivo)) throw new ErrorActualizacion('Para restaurar, --confirm-respaldo debe coincidir exactamente con el nombre del archivo de respaldo.')
  if (!urlAdmin) throw new ErrorActualizacion('Falta SES_PG_ADMIN_URL: la restauración necesita permisos administrativos de PostgreSQL para crear y renombrar bases (ver INSTALACION.md, sección 9).')

  if (documentos?.conflictos.length > 0) {
    throw new ErrorActualizacion(`Conflicto de documentos: hay archivos existentes que no coinciden con el SHA-256 del respaldo (${resumen(documentos.conflictos)}). No se restauró la base ni se modificó ningún archivo.`)
  }

  const admin = destinoDe(urlAdmin)
  const sufijo = selloCorto(ahora())
  const nueva = `${objetivo.database}_nueva_${sufijo}`
  const previa = `${objetivo.database}_previa_${sufijo}`
  validarPostgresDatabase(previa) // el nombre de la base conservada no puede exceder 63 caracteres
  validarPostgresDatabase(nueva)

  const db = conectar(objetivo.url)
  const adm = conectar(urlDeDestino({ ...admin, base: 'postgres' }))
  let creada = false
  let intercambiada = false
  try {
    // Todas las comprobaciones se hacen antes de modificar nada.
    const { instalacion, puerto } = await verificarDestino({ db, objetivo, ejecutar: ejecutarComando, env, cwd: rutaBackend })
    if (manifiesto.instalacion !== instalacion) {
      throw new ErrorActualizacion('El respaldo pertenece a otra instalación de PostgreSQL (otro servidor): este procedimiento no restaura respaldos de otro servidor. No se hizo ningún cambio.')
    }
    const [{ token }] = await adm.$queryRawUnsafe(SQL_INSTANCIA)
    if (token !== `${puerto}|${instalacion}`) throw new ErrorActualizacion('SES_PG_ADMIN_URL apunta a otra instancia de PostgreSQL distinta de la de la base a restaurar. No se hizo ningún cambio.')
    await exigirSinConexiones(db, objetivo.database)
    for (const nombre of [nueva, previa]) if (await hayBase(adm, nombre)) throw new ErrorActualizacion(`Ya existe una base llamada ${nombre}. No se hizo ningún cambio.`)
    await db.$disconnect()

    // 1) Base nueva, con el mismo propietario que la actual (el usuario habitual de SES); 2) restauración allí con las herramientas nativas.
    await adm.$executeRawUnsafe(`CREATE DATABASE ${ident(nueva)} OWNER ${ident(objetivo.destino.usuario)} TEMPLATE template0`)
    creada = true
    const destinoNuevo = { ...objetivo.destino, base: nueva }
    const r = await ejecutarComando(binario('pg_restore', env), ['--no-owner', '--exit-on-error', '--single-transaction', ...argumentosPg(destinoNuevo), archivo], { env: { PGPASSWORD: destinoNuevo.clave } })
    if (r.codigo !== 0) throw new ErrorActualizacion(`La restauración falló; la base original no se modificó. ${r.salida.trim()}`)

    // 3) Verificación de la base nueva antes de sustituir nada.
    const nuevaDb = conectar(urlDeDestino(destinoNuevo))
    try {
      const aplicadas = await leerAplicadasOpcional(nuevaDb)
      if (manifiesto.migracionesAplicadas != null && aplicadas?.length !== manifiesto.migracionesAplicadas) {
        throw new ErrorActualizacion('La base restaurada no coincide con el respaldo (migraciones aplicadas distintas); la base original no se modificó.')
      }
      // Verificaciones adicionales de quien llama (la restauración desde SES Central, 6D.2) sobre la base temporal, antes de sustituir nada.
      if (verificarTemporal) await verificarTemporal({ db: nuevaDb, manifiesto, documentos })
    } finally {
      await nuevaDb.$disconnect()
    }

    // Los PDF que faltan se agregan antes de sustituir la base, para que ésta nunca referencie archivos ausentes. put() nunca sobrescribe.
    for (const { empresaId, storageKey, sourcePath } of documentos?.faltantes ?? []) {
      try {
        await documentos.destino.put({ empresaId, storageKey, sourcePath })
      } catch (error) {
        throw new ErrorActualizacion(`No se pudo reponer el documento ${storageKey}; la base original no se modificó. ${error.cause?.message ?? error.message}`)
      }
    }

    // 4) Sustitución por renombrado, en una sola transacción: la original se conserva como «previa». Si falla, no cambia ninguna.
    await adm.$transaction([
      adm.$executeRawUnsafe(`ALTER DATABASE ${ident(objetivo.database)} RENAME TO ${ident(previa)}`),
      adm.$executeRawUnsafe(`ALTER DATABASE ${ident(nueva)} RENAME TO ${ident(objetivo.database)}`),
    ])
    intercambiada = true
    return { ...informe, estado: 'RESTAURADA', basePrevia: previa }
  } catch (error) {
    // La base original sigue intacta; sólo se retira la base nueva que esta misma ejecución creó.
    if (creada && !intercambiada) {
      try { await adm.$executeRawUnsafe(`DROP DATABASE ${ident(nueva)} WITH (FORCE)`) } catch { error.message += ` (quedó la base temporal ${nueva}: eliminarla manualmente)` }
    }
    throw error
  } finally {
    await db.$disconnect()
    await adm.$disconnect()
  }
}

// ───────────────────────── línea de comandos ─────────────────────────
const VALORES = new Set(['--database', '--confirm-database', '--respaldo', '--confirm-respaldo'])

export const leerArgumentos = (argv) => {
  const opciones = { ejecutar: false }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--execute') opciones.ejecutar = true
    else if (VALORES.has(a) && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) { opciones[a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[i + 1]; i += 1 } else throw new ErrorActualizacion(`Argumento no válido o sin valor: ${a}`)
  }
  return opciones
}

const nombreBaseGlobal = (env) => {
  if (!env.SES_GLOBAL_DATABASE_URL) throw new ErrorActualizacion('SES_GLOBAL_DATABASE_URL no está configurada')
  return decodeURIComponent(new URL(env.SES_GLOBAL_DATABASE_URL).pathname.slice(1))
}

const leerVersion = (rutaBackend) => {
  const ruta = resolve(rutaBackend, '..', 'VERSION.json')
  return existsSync(ruta) ? JSON.parse(readFileSync(ruta, 'utf8')).version : 'desarrollo'
}

const carpetaDeRespaldos = (env, rutaBackend) => {
  const carpeta = env.SES_BACKUP_DIR
  if (!carpeta || !isAbsolute(carpeta)) throw new ErrorActualizacion('SES_BACKUP_DIR debe estar configurada con una ruta absoluta, fuera del paquete.')
  const paquete = resolve(rutaBackend, '..')
  const rel = relative(paquete, resolve(carpeta))
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) throw new ErrorActualizacion('SES_BACKUP_DIR no puede estar dentro del paquete de producción.')
  return carpeta
}

// Lee el estado de mantenimiento a través de to_jsonb: funciona también antes de migrar ses_global (las columnas todavía no existen).
const buscarEmpresaGlobal = async (database) => {
  const { default: prismaGlobal } = await import('../config/prismaGlobal.js')
  try {
    const [empresa] = await prismaGlobal.$queryRawUnsafe(
      `SELECT e.id::text AS id, e.razon_social AS "razonSocial", e.cuit,
              to_jsonb(e) ->> 'mantenimiento_bloqueo_desde' AS "mantenimientoBloqueoDesde",
              to_jsonb(e) ->> 'mantenimiento_listo_en' AS "mantenimientoListoEn"
         FROM ses_empresas e WHERE e.postgres_database = $1`,
      database,
    )
    return empresa ?? null
  } finally {
    await prismaGlobal.$disconnect()
  }
}

// `modo`: 'empresa' | 'global' | 'restaurar' | 'respaldar'. Devuelve { codigoSalida, informe | error }.
export const ejecutarCLI = async (modo, argv, { env = process.env, rutaBackend, buscarEmpresa = buscarEmpresaGlobal, ...deps } = {}) => {
  try {
    const opciones = leerArgumentos(argv)
    const nombreGlobal = nombreBaseGlobal(env)
    const carpetaRespaldos = carpetaDeRespaldos(env, rutaBackend)
    const version = leerVersion(rutaBackend)
    const comunes = { carpetaRespaldos, version, rutaBackend, env, ...deps }
    const prismaDir = join(rutaBackend, 'prisma')

    const objetivoGlobal = () => ({ tipo: 'global', database: nombreGlobal, url: env.SES_GLOBAL_DATABASE_URL, esquema: join(prismaDir, 'global', 'schema.prisma'), variableUrl: 'SES_GLOBAL_DATABASE_URL', empresa: null })
    const objetivoEmpresa = async (database) => {
      validarPostgresDatabase(database)
      if (database === nombreGlobal) throw new ErrorActualizacion('Esa es la base global: usar el procedimiento global.')
      const registrada = await buscarEmpresa(database)
      if (!registrada) throw new ErrorActualizacion(`La base «${database}» no está registrada como empresa en ses_global.`)
      const { mantenimientoBloqueoDesde, mantenimientoListoEn, ...empresa } = registrada
      // Una empresa con mantenimiento anunciado puede tener SES en ejecución: sólo se modifica su base después de la confirmación del Supervisor.
      if (opciones.ejecutar && mantenimientoBloqueoDesde != null && mantenimientoListoEn == null) {
        throw new ErrorActualizacion(`La empresa de «${database}» tiene un mantenimiento anunciado sin confirmar: esperar a que no queden peticiones y confirmarlo (o cancelarlo) antes de continuar.`)
      }
      return { tipo: 'empresa', database, url: construirDatabaseUrl(database), esquema: join(prismaDir, 'schema.prisma'), variableUrl: 'DATABASE_URL', empresa }
    }

    let informe
    if (modo === 'global') {
      if (opciones.database) throw new ErrorActualizacion('La actualización global no admite --database: actúa sobre la base de SES_GLOBAL_DATABASE_URL.')
      if (opciones.ejecutar && opciones.confirmDatabase !== nombreGlobal) throw new ErrorActualizacion(`Para ejecutar, --confirm-database debe ser «${nombreGlobal}».`)
      informe = await actualizar({ ...comunes, objetivo: objetivoGlobal(), ejecutar: opciones.ejecutar, carpetaMigraciones: join(prismaDir, 'global', 'migrations') })
    } else if (modo === 'empresa') {
      if (!opciones.database) throw new ErrorActualizacion('Indicá --database <base de la empresa>.')
      if (opciones.ejecutar && opciones.confirmDatabase !== opciones.database) throw new ErrorActualizacion('Para ejecutar, --confirm-database debe coincidir exactamente con --database.')
      informe = await actualizar({ ...comunes, objetivo: await objetivoEmpresa(opciones.database), ejecutar: opciones.ejecutar, carpetaMigraciones: join(prismaDir, 'migrations') })
    } else if (modo === 'respaldar') {
      if (!opciones.database) throw new ErrorActualizacion('Indicá --database <base> (una empresa o ses_global).')
      if (opciones.ejecutar || opciones.respaldo) throw new ErrorActualizacion('El respaldo a pedido sólo admite --database.')
      const objetivo = opciones.database === nombreGlobal ? objetivoGlobal() : await objetivoEmpresa(opciones.database)
      informe = await respaldar({ ...comunes, objetivo })
    } else {
      if (!opciones.database || !opciones.respaldo) throw new ErrorActualizacion('Indicá --database <base> y --respaldo <archivo .dump>.')
      const objetivo = opciones.database === nombreGlobal ? objetivoGlobal() : await objetivoEmpresa(opciones.database)
      informe = await restaurar({ ...comunes, objetivo, archivo: resolve(opciones.respaldo), ejecutar: opciones.ejecutar, confirmaBase: opciones.confirmDatabase, confirmaRespaldo: opciones.confirmRespaldo, urlAdmin: env.SES_PG_ADMIN_URL })
    }
    return { codigoSalida: 0, informe }
  } catch (error) {
    if (error instanceof ErrorActualizacion || error instanceof TypeError) return { codigoSalida: 1, error: error.message, respaldo: error.respaldo ?? null }
    throw error
  }
}
