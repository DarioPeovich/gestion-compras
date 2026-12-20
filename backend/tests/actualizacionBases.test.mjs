import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { PrismaClient } from '@prisma/client'

import {
  actualizar, crearRespaldo, destinoDe, ejecutarCLI, ejecutarProceso, leerArgumentos, normalizarObjetivo, respaldar, restaurar, verificarRespaldo,
} from '../src/services/actualizacionBasesService.js'
import { ejecutarInicializacionParametros } from '../src/services/inicializacionParametrosEmpresas.js'

// Etapa 2: actualización y restauración por script. Unitarias con ejecutores simulados + integración sobre bases PostgreSQL DESCARTABLES
// (prefijo ses_act2_, creadas y borradas por la prueba, sólo en un PostgreSQL local). No toca ninguna base existente.

const RAIZ = resolve(fileURLToPath(import.meta.url), '..', '..')
const BIN_WINDOWS = 'C:\\Program Files\\PostgreSQL\\17\\bin'
const ENV_PG = { ...process.env, ...(process.env.SES_PG_BIN_DIR || !existsSync(BIN_WINDOWS) ? {} : { SES_PG_BIN_DIR: BIN_WINDOWS }) }
const TEMP = mkdtempSync(join(tmpdir(), 'ses-act2-'))
const EMPRESA = { razonSocial: 'Empresa descartable', cuit: '20111111112' }

const migracion = (carpeta, nombre, sql) => {
  mkdirSync(join(carpeta, 'migrations', nombre), { recursive: true })
  writeFileSync(join(carpeta, 'migrations', nombre, 'migration.sql'), sql)
}
// Copia el esquema y las migraciones reales a una carpeta temporal y le agrega migraciones propias de la prueba.
const crearVersion = (origen, nombre, extras = []) => {
  const carpeta = join(TEMP, nombre)
  mkdirSync(carpeta, { recursive: true })
  copyFileSync(join(origen, 'schema.prisma'), join(carpeta, 'schema.prisma'))
  cpSync(join(origen, 'migrations'), join(carpeta, 'migrations'), { recursive: true })
  for (const [n, sql] of extras) migracion(carpeta, n, sql)
  return { esquema: join(carpeta, 'schema.prisma'), migraciones: join(carpeta, 'migrations') }
}

// ───────────────────────── unitarias (sin base de datos) ─────────────────────────
describe('actualización: lógica con ejecutores simulados', () => {
  const carpetaRespaldos = join(TEMP, 'unit-respaldos')
  mkdirSync(carpetaRespaldos, { recursive: true })
  for (const n of ['20260101000000_a', '20260102000000_b']) migracion(join(TEMP, 'unit-migraciones', '..', 'unit-migraciones-base'), n, 'SELECT 1;')
  const migrDir = join(TEMP, 'unit-migraciones-base', 'migrations')
  const IDENTIDAD = 'ses_act2_unit|5432|7000'
  const esIdentidad = (a) => a.includes('-At')
  const objetivo = { tipo: 'global', database: 'ses_act2_unit', url: 'postgresql://u:p@localhost:5432/ses_act2_unit', esquema: 'x', variableUrl: 'SES_GLOBAL_DATABASE_URL', empresa: null }
  const fakeDb = ({ filas, conexiones = 0 }) => ({
    $queryRawUnsafe: async (sql) => (sql.includes('pg_stat_activity') ? [{ n: conexiones }] : sql.includes('pg_control_system') ? [{ token: IDENTIDAD }] : filas),
    $disconnect: async () => {},
  })
  const fila = (migration_name, finished_at = new Date(), rolled_back_at = null) => ({ migration_name, finished_at, rolled_back_at })
  const comandos = () => { const llamadas = []; return { llamadas, ejecutar: async (c, a) => { llamadas.push([c, ...a]); return esIdentidad(a) ? { codigo: 0, salida: `${IDENTIDAD}\n` } : { codigo: 0, salida: 'x' } } } }
  const comunes = (extra) => ({ objetivo, carpetaRespaldos, carpetaMigraciones: migrDir, rutaBackend: RAIZ, version: 'test', env: ENV_PG, ...extra })

  test('sin migraciones pendientes termina sin cambios ni respaldo ni comandos', async () => {
    const { llamadas, ejecutar } = comandos()
    const r = await actualizar(comunes({ ejecutar: true, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a'), fila('20260102000000_b')] }) }))
    assert.equal(r.estado, 'SIN_CAMBIOS')
    assert.equal(llamadas.length, 0)
    assert.equal(readdirSync(carpetaRespaldos).length, 0)
  })

  test('sin --execute sólo informa el plan: no respalda ni migra', async () => {
    const { llamadas, ejecutar } = comandos()
    const r = await actualizar(comunes({ ejecutar: false, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a')] }) }))
    assert.deepEqual([r.estado, r.migracionesPendientes], ['PLAN', ['20260102000000_b']])
    assert.equal(llamadas.length, 0)
  })

  test('si el respaldo falla no se migra y no queda archivo', async () => {
    const llamadas = []
    const ejecutar = async (c, a) => { llamadas.push([c, ...a]); return esIdentidad(a) ? { codigo: 0, salida: `${IDENTIDAD}\n` } : { codigo: 1, salida: 'sin espacio' } }
    await assert.rejects(actualizar(comunes({ ejecutar: true, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a')] }) })), /respaldo falló.*sin espacio/s)
    assert.equal(llamadas.length, 2, 'sólo la verificación del destino y el intento de respaldo')
    assert.ok(llamadas[1].includes('--format=custom'))
    assert.equal(readdirSync(carpetaRespaldos).length, 0)
  })

  test('el respaldo que no pasa pg_restore --list se rechaza', async () => {
    const ejecutar = async (c, a) => (a[0] === '--list' ? { codigo: 1, salida: 'archivo dañado' } : { codigo: 0, salida: '' })
    await assert.rejects(crearRespaldo({ objetivo, carpeta: carpetaRespaldos, version: 't', ejecutar, env: ENV_PG }), /verificación/)
    assert.equal(readdirSync(carpetaRespaldos).length, 0)
  })

  test('rechaza conexiones activas, migraciones fallidas y bases más nuevas que el paquete', async () => {
    const { llamadas, ejecutar } = comandos()
    await assert.rejects(actualizar(comunes({ ejecutar: true, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a')], conexiones: 2 }) })), /2 conexión/)
    await assert.rejects(actualizar(comunes({ ejecutar: true, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a'), fila('20260102000000_b', null)] }) })), /fallidas/)
    await assert.rejects(actualizar(comunes({ ejecutar: true, ejecutarComando: ejecutar, conectar: () => fakeDb({ filas: [fila('20260101000000_a'), fila('20260109000000_futura')] }) })), /más nueva/)
    assert.ok(llamadas.every(([, ...a]) => esIdentidad(a)), 'no se ejecutó ningún respaldo ni migración')
  })

  test('una base sin tabla de Prisma no se actualiza', async () => {
    const db = { $queryRawUnsafe: async () => { throw new Error('relation does not exist') }, $disconnect: async () => {} }
    await assert.rejects(actualizar(comunes({ ejecutar: true, conectar: () => db })), /no es una instalación migrada/)
  })

  test('destino único: sólo se admite postgresql://usuario:clave@host:puerto/base (y ?schema=public)', () => {
    assert.deepEqual(destinoDe('postgresql://u:p%40@[::1]:5433/base_x?schema=public'), { host: '::1', port: '5433', usuario: 'u', clave: 'p@', base: 'base_x' })
    for (const url of ['postgresql://u:p@/base?host=/var/run/postgresql', 'postgresql://u:p@h/base?sslmode=require', 'postgresql://u:p@h/base?host=otro', 'postgresql://h/base', 'postgresql://u:p@h/', 'mysql://u:p@h/b', 'no es una url']) {
      assert.throws(() => destinoDe(url), /no admitido|no es válida|debe usar|debe tener la forma/, url)
    }
    const normal = normalizarObjetivo({ ...objetivo, url: 'postgresql://u:p@localhost/ses_act2_unit?schema=public' })
    assert.equal(normal.url, 'postgresql://u:p@localhost:5432/ses_act2_unit')
    const urlConPorcentajes = 'postgresql://u%2540:p%253a@localhost/ses_act2_unit'
    const normalConPorcentajes = normalizarObjetivo({ ...objetivo, url: urlConPorcentajes })
    assert.deepEqual(destinoDe(normalConPorcentajes.url), destinoDe(urlConPorcentajes))
    assert.throws(() => normalizarObjetivo({ ...objetivo, url: 'postgresql://u:p@localhost:5432/otra_base' }), /El destino no coincide.*otra_base/)
  })

  test('argumentos y configuración: validaciones previas a cualquier acción', async () => {
    assert.throws(() => leerArgumentos(['--database']), /sin valor/)
    assert.throws(() => leerArgumentos(['--otra', 'x']), /no válido/)
    const env = { SES_GLOBAL_DATABASE_URL: 'postgresql://u:p@localhost:5432/ses_act2_global', DATABASE_URL: 'postgresql://u:p@localhost:5432/x', SES_BACKUP_DIR: carpetaRespaldos }
    const cli = (modo, argv, extra = {}) => ejecutarCLI(modo, argv, { env, rutaBackend: RAIZ, buscarEmpresa: async () => null, ...extra })
    const error = async (modo, argv, patron, extra) => { const r = await cli(modo, argv, extra); assert.equal(r.codigoSalida, 1); assert.match(r.error, patron) }
    await error('global', ['--database', 'x'], /no admite --database/)
    await error('global', ['--execute', '--confirm-database', 'otra'], /confirm-database debe ser/)
    await error('empresa', [], /Indicá --database/)
    await error('empresa', ['--database', 'ses_act2_global'], /base global/)
    await error('empresa', ['--database', 'compras_x'], /no está registrada/)
    await error('empresa', ['--database', 'compras_x', '--execute'], /confirm-database debe coincidir/, { buscarEmpresa: async () => EMPRESA })
    await error('empresa', ['--database', 'mal-nombre'], /letras, números/)
    await error('restaurar', ['--database', 'compras_x'], /--respaldo/)
    await error('global', [], /SES_BACKUP_DIR/, { env: { ...env, SES_BACKUP_DIR: undefined } })
    await error('global', [], /SES_BACKUP_DIR/, { env: { ...env, SES_BACKUP_DIR: 'relativa' } })
    await error('global', [], /dentro del paquete/, { env: { ...env, SES_BACKUP_DIR: join(RAIZ, '..', 'respaldos') } })
  })

  test('manifiesto: falta, base distinta, empresa distinta y archivo alterado', async () => {
    const archivo = join(carpetaRespaldos, 'ses_act2_unit_manual.dump')
    writeFileSync(archivo, 'contenido')
    await assert.rejects(verificarRespaldo(archivo, objetivo), /Falta el manifiesto/)
    const manifiesto = { formato: 1, tipo: 'global', base: 'ses_act2_unit', empresa: null, archivo: basename(archivo), sha256: 'a'.repeat(64) }
    writeFileSync(`${archivo}.json`, JSON.stringify(manifiesto))
    await assert.rejects(verificarRespaldo(archivo, objetivo), /no identifica la instalación/)
    manifiesto.instalacion = '7000'
    writeFileSync(`${archivo}.json`, JSON.stringify(manifiesto))
    await assert.rejects(verificarRespaldo(archivo, objetivo), /alterado/)
    await assert.rejects(verificarRespaldo(archivo, { ...objetivo, database: 'otra' }), /no de global «otra»/)
    writeFileSync(`${archivo}.json`, JSON.stringify({ ...manifiesto, tipo: 'empresa', base: 'ses_act2_unit', empresa: EMPRESA }))
    await assert.rejects(verificarRespaldo(archivo, { ...objetivo, tipo: 'empresa', empresa: { ...EMPRESA, cuit: '20999999991' } }), /otra empresa/)
  })
})

// ───────────────────────── integración (PostgreSQL local, bases descartables) ─────────────────────────
const urlBase = process.env.DATABASE_URL
const local = urlBase && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(urlBase).hostname)
const hayPg = local && existsSync(join(ENV_PG.SES_PG_BIN_DIR ?? '', 'pg_dump.exe')) || (local && spawnSync('pg_dump', ['--version']).status === 0)

describe('actualización y restauración sobre bases descartables', { skip: !hayPg && 'requiere DATABASE_URL local y pg_dump/pg_restore' }, () => {
  // Cada ejecución crea sus propias bases (nombre único) y al final elimina SÓLO las que creó con éxito: nunca una preexistente.
  const SUFIJO = randomBytes(5).toString('hex')
  const BASE_EMP = `ses_act2_${SUFIJO}_emp`
  const BASE_GLOBAL = `ses_act2_${SUFIJO}_glo`
  const creadas = []
  const urlDe = (nombre) => { const u = new URL(urlBase); u.pathname = `/${nombre}`; return u.toString() }
  const respaldos = join(TEMP, 'respaldos')
  let admin
  let v1; let v2; let v3; let g1; let g2
  const clientes = []
  const cliente = (nombre) => { const c = new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } }); clientes.push(c); return c }
  const objetivoEmpresa = (esquema) => ({ tipo: 'empresa', database: BASE_EMP, url: urlDe(BASE_EMP), esquema, variableUrl: 'DATABASE_URL', empresa: EMPRESA })
  const objetivoGlobal = (esquema) => ({ tipo: 'global', database: BASE_GLOBAL, url: urlDe(BASE_GLOBAL), esquema, variableUrl: 'SES_GLOBAL_DATABASE_URL', empresa: null })
  const migrarBase = (esquema, variable, nombre) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', esquema], {
      cwd: RAIZ, env: { ...process.env, [variable]: urlDe(nombre) }, encoding: 'utf8',
    })
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.slice(-600))
  }
  // Estado observable de una base: tablas, migraciones y parámetros.
  const foto = async (nombre) => {
    const c = new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
    try {
      return await leerFoto(c)
    } finally {
      await c.$disconnect()
      await new Promise((r) => setTimeout(r, 300))
    }
  }
  const leerFoto = async (c) => {
    const tablas = (await c.$queryRawUnsafe("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1")).map((f) => f.table_name)
    const migraciones = (await c.$queryRawUnsafe('SELECT migration_name, finished_at IS NOT NULL AS ok FROM _prisma_migrations ORDER BY 1')).map((f) => `${f.migration_name}:${f.ok}`)
    const parametros = tablas.includes('compras_parametros') ? (await c.$queryRawUnsafe('SELECT clave, valor::text AS valor FROM compras_parametros ORDER BY 1')).map((f) => `${f.clave}=${f.valor}`) : []
    return { tablas, migraciones, parametros }
  }
  // Bases derivadas de BASE_EMP en la instancia (temporales «_nueva_» y conservadas «_previa_»).
  const derivadas = async (marca) => (await admin.$queryRawUnsafe('SELECT datname FROM pg_database WHERE datname LIKE $1', `${BASE_EMP}\\_${marca}\\_%`)).map((f) => f.datname)
  const archivosDeRespaldo = () => readdirSync(respaldos).filter((n) => n.endsWith('.dump'))
  const comunesEmp = (version, extra = {}) => ({ objetivo: objetivoEmpresa(version.esquema), carpetaRespaldos: respaldos, carpetaMigraciones: version.migraciones, rutaBackend: RAIZ, version: 'v-test', env: ENV_PG, ...extra })

  before(async () => {
    mkdirSync(respaldos, { recursive: true })
    admin = cliente('postgres')
    for (const n of [BASE_EMP, BASE_GLOBAL]) {
      assert.match(n, /^ses_act2_[0-9a-f]{10}_(emp|glo)$/)
      await admin.$executeRawUnsafe(`CREATE DATABASE "${n}"`) // si ya existiera falla: nunca se pisa ni se registra para borrar
      creadas.push(n)
    }
    const real = join(RAIZ, 'prisma')
    v1 = crearVersion(real, 'emp-v1')
    v2 = crearVersion(real, 'emp-v2', [['20261210000000_act2_tabla_nueva', 'CREATE TABLE "act2_nueva" ("id" INTEGER PRIMARY KEY);']])
    v3 = crearVersion(real, 'emp-v3', [
      ['20261210000000_act2_tabla_nueva', 'CREATE TABLE "act2_nueva" ("id" INTEGER PRIMARY KEY);'],
      ['20261210000100_act2_falla', 'SELECT * FROM "tabla_que_no_existe";'],
    ])
    g1 = crearVersion(join(real, 'global'), 'glo-v1')
    g2 = crearVersion(join(real, 'global'), 'glo-v2', [['20261210000000_act2_global_nueva', 'CREATE TABLE "act2_global_nueva" ("id" INTEGER PRIMARY KEY);']])
    // Empresa en la versión 1, con parámetros: uno con valor propio y otro faltante.
    migrarBase(v1.esquema, 'DATABASE_URL', BASE_EMP)
    migrarBase(g1.esquema, 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    const emp = cliente(BASE_EMP)
    await ejecutarInicializacionParametros(['--database', BASE_EMP, '--execute', '--confirm-database', BASE_EMP], { obtenerDb: () => emp })
    await emp.$executeRawUnsafe(`UPDATE compras_parametros SET valor = '"10.5"'::jsonb WHERE clave = 'comprobantes.iva_alicuota_predeterminada'`)
    await emp.$executeRawUnsafe(`DELETE FROM compras_parametros WHERE clave = 'ocr.habilitado'`)
    await emp.$disconnect()
    clientes.splice(clientes.indexOf(emp), 1)
    await new Promise((r) => setTimeout(r, 300))
  })

  after(async () => {
    for (const c of clientes) await c.$disconnect().catch(() => {})
    const limpio = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    for (const n of creadas) await limpio.$executeRawUnsafe(`DROP DATABASE "${n}" WITH (FORCE)`)
    await limpio.$disconnect()
    rmSync(TEMP, { recursive: true, force: true })
  })

  let inicial

  test('sin --execute informa el plan y no cambia nada', async () => {
    inicial = await foto(BASE_EMP)
    const r = await actualizar(comunesEmp(v2, { ejecutar: false }))
    assert.equal(r.estado, 'PLAN')
    assert.deepEqual(r.migracionesPendientes, ['20261210000000_act2_tabla_nueva'])
    assert.equal(archivosDeRespaldo().length, 0)
    assert.deepEqual(await foto(BASE_EMP), inicial)
  })

  test('si el respaldo no se puede hacer, no se migra ni se inicializa nada', async () => {
    await assert.rejects(actualizar(comunesEmp(v2, { ejecutar: true, carpetaRespaldos: join(TEMP, 'no-existe') })), /carpeta de respaldos/)
    const dumpFalla = async (comando, args, opciones) => (args.includes('--format=custom') ? { codigo: 1, salida: 'sin espacio en disco' } : ejecutarProceso(comando, args, opciones))
    await assert.rejects(actualizar(comunesEmp(v2, { ejecutar: true, ejecutarComando: dumpFalla })), /respaldo falló.*sin espacio/s)
    await assert.rejects(actualizar(comunesEmp(v2, { ejecutar: true, env: { ...ENV_PG, SES_PG_BIN_DIR: join(TEMP, 'sin-binarios') } })), /verificar el destino/)
    assert.equal(archivosDeRespaldo().length, 0)
    assert.deepEqual(await foto(BASE_EMP), inicial)
  })

  test('con otras conexiones activas se rechaza antes de respaldar', async () => {
    const extra = cliente(BASE_EMP)
    await extra.$queryRawUnsafe('SELECT 1')
    await assert.rejects(actualizar(comunesEmp(v2, { ejecutar: true })), /conexión\(es\) activa/)
    assert.equal(archivosDeRespaldo().length, 0)
    await extra.$disconnect()
    clientes.splice(clientes.indexOf(extra), 1)
    await new Promise((r) => setTimeout(r, 300))
    assert.deepEqual(await foto(BASE_EMP), inicial)
  })

  let respaldoFallido
  test('una migración con una tabla nueva y otra que falla: se informa el respaldo y la restauración recupera estructura y datos', async () => {
    let error
    try { await actualizar(comunesEmp(v3, { ejecutar: true })) } catch (e) { error = e }
    assert.ok(error, 'debía fallar')
    assert.match(error.message, /migración falló/)
    respaldoFallido = error.respaldo
    assert.ok(existsSync(respaldoFallido) && existsSync(`${respaldoFallido}.json`), 'el respaldo existe y tiene manifiesto')
    // Estado dañado: la tabla nueva quedó creada y hay una migración fallida; además se agregan cambios posteriores.
    const dañada = await foto(BASE_EMP)
    assert.ok(dañada.tablas.includes('act2_nueva'))
    assert.ok(dañada.migraciones.some((m) => m.endsWith(':false')))
    const c = cliente(BASE_EMP)
    await c.$executeRawUnsafe(`UPDATE compras_parametros SET valor = '"99"'::jsonb WHERE clave = 'comprobantes.iva_alicuota_predeterminada'`)
    await c.$executeRawUnsafe('CREATE TABLE act2_posterior (x INTEGER)')
    await c.$disconnect(); clientes.splice(clientes.indexOf(c), 1); await new Promise((r) => setTimeout(r, 300))

    const objetivo = objetivoEmpresa(v1.esquema)
    // La restauración exige confirmación explícita y nunca es automática.
    const plan = await restaurar({ objetivo, archivo: respaldoFallido, ejecutar: false, carpetaRespaldos: respaldos, env: ENV_PG })
    assert.equal(plan.estado, 'PLAN')
    assert.ok(plan.advertencias.some((a) => /HFSQL/.test(a) && /PDF/.test(a)))
    await assert.rejects(restaurar({ objetivo, archivo: respaldoFallido, ejecutar: true, urlAdmin: urlBase, confirmaBase: 'otra', confirmaRespaldo: basename(respaldoFallido), carpetaRespaldos: respaldos, env: ENV_PG }), /--confirm-database/)
    await assert.rejects(restaurar({ objetivo, archivo: respaldoFallido, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: 'otro.dump', carpetaRespaldos: respaldos, env: ENV_PG }), /--confirm-respaldo/)
    assert.ok((await foto(BASE_EMP)).tablas.includes('act2_posterior'), 'sin confirmación no se tocó la base')

    // Sin la configuración administrativa no se restaura (y no se toca nada).
    await assert.rejects(restaurar({ objetivo, archivo: respaldoFallido, ejecutar: true, urlAdmin: undefined, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoFallido), env: ENV_PG }), /SES_PG_ADMIN_URL/)

    // Un fallo DURANTE la carga (pg_restore ya empezó a escribir en la base nueva) deja intacta la base original y retira la base temporal.
    const conCambios = await foto(BASE_EMP)
    const bytes = readFileSync(respaldoFallido)
    const truncado = join(TEMP, 'truncado.dump')
    writeFileSync(truncado, bytes.subarray(0, Math.floor(bytes.length * 0.6)))
    const cargaCortada = async (comando, args, opciones) => (args.includes('--single-transaction') ? ejecutarProceso(comando, [...args.slice(0, -1), truncado], opciones) : ejecutarProceso(comando, args, opciones))
    await assert.rejects(restaurar({ objetivo, archivo: respaldoFallido, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoFallido), env: ENV_PG, ejecutarComando: cargaCortada }), /La restauración falló; la base original no se modificó/)
    assert.deepEqual(await foto(BASE_EMP), conCambios, 'tras el fallo la base original conserva íntegramente su estado')
    assert.deepEqual(await derivadas('nueva'), [], 'la base temporal se retiró')
    assert.deepEqual(await derivadas('previa'), [], 'no se creó ninguna base «previa»')

    // Restauración correcta: base nueva + renombrado; la original se conserva.
    const r = await restaurar({ objetivo, archivo: respaldoFallido, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoFallido), env: ENV_PG })
    assert.equal(r.estado, 'RESTAURADA')
    assert.match(r.basePrevia, new RegExp(`^${BASE_EMP}_previa_\\d{14}$`))
    creadas.push(r.basePrevia) // se creó por renombrado en esta ejecución: la limpieza final la elimina
    const restaurada = await foto(BASE_EMP)
    assert.deepEqual(restaurada, inicial, 'tablas, migraciones y parámetros idénticos al estado anterior')
    assert.ok(!restaurada.tablas.includes('act2_nueva') && !restaurada.tablas.includes('act2_posterior'))
    assert.ok(restaurada.parametros.includes('comprobantes.iva_alicuota_predeterminada="10.5"'))
    assert.deepEqual(await foto(r.basePrevia), conCambios, 'la base anterior se conserva tal como estaba (con sus cambios posteriores)')
    assert.deepEqual(await derivadas('nueva'), [])
    // SES puede operar con la base restaurada: mismo propietario que la original y escritura con el usuario habitual.
    const duenos = await admin.$queryRawUnsafe('SELECT datname, pg_get_userbyid(datdba) AS dueno FROM pg_database WHERE datname IN ($1, $2)', BASE_EMP, r.basePrevia)
    assert.equal(new Set(duenos.map((d) => d.dueno)).size, 1)
    const escritor = cliente(BASE_EMP)
    await escritor.$executeRawUnsafe(`UPDATE compras_parametros SET updated_at = now() WHERE clave = 'comprobantes.iva_alicuota_predeterminada'`)
    await escritor.$disconnect(); clientes.splice(clientes.indexOf(escritor), 1); await new Promise((res) => setTimeout(res, 300))
  })

  let respaldoOk
  test('actualización correcta: respalda, migra, inicializa el parámetro faltante y conserva el valor existente', async () => {
    const antes = archivosDeRespaldo().length
    const r = await actualizar(comunesEmp(v2, { ejecutar: true }))
    assert.equal(r.estado, 'ACTUALIZADA')
    assert.deepEqual(r.parametrosCreados, ['ocr.habilitado'])
    respaldoOk = r.respaldo
    assert.equal(archivosDeRespaldo().length, antes + 1)
    const manifiesto = JSON.parse(readFileSync(`${respaldoOk}.json`, 'utf8'))
    assert.equal(manifiesto.base, BASE_EMP)
    assert.equal(manifiesto.empresa.cuit, EMPRESA.cuit)
    assert.equal(manifiesto.versionPaquete, 'v-test')
    const despues = await foto(BASE_EMP)
    assert.ok(despues.tablas.includes('act2_nueva'))
    assert.ok(despues.parametros.includes('comprobantes.iva_alicuota_predeterminada="10.5"'), 'el valor existente se conserva')
    assert.ok(despues.parametros.some((p) => p.startsWith('ocr.habilitado=')))
  })

  test('segunda ejecución: sin cambios y sin respaldo nuevo', async () => {
    const antes = archivosDeRespaldo().length
    const foto1 = await foto(BASE_EMP)
    const r = await actualizar(comunesEmp(v2, { ejecutar: true }))
    assert.equal(r.estado, 'SIN_CAMBIOS')
    assert.equal(archivosDeRespaldo().length, antes)
    assert.deepEqual(await foto(BASE_EMP), foto1)
  })

  test('sólo falta un parámetro (sin migraciones pendientes): respalda y lo inicializa', async () => {
    const c = cliente(BASE_EMP)
    await c.$executeRawUnsafe(`DELETE FROM compras_parametros WHERE clave = 'ocr.habilitado'`)
    await c.$disconnect(); clientes.splice(clientes.indexOf(c), 1); await new Promise((r) => setTimeout(r, 300))
    const antes = archivosDeRespaldo().length
    const r = await actualizar(comunesEmp(v2, { ejecutar: true }))
    assert.deepEqual([r.estado, r.parametrosCreados], ['ACTUALIZADA', ['ocr.habilitado']])
    assert.equal(archivosDeRespaldo().length, antes + 1)
  })

  test('actualización global: procedimiento propio, respaldo y migración; la segunda vez sin cambios', async () => {
    const antes = archivosDeRespaldo().length
    const r = await actualizar({ ...comunesEmp(g2), objetivo: objetivoGlobal(g2.esquema), ejecutar: true })
    assert.equal(r.estado, 'ACTUALIZADA')
    assert.equal(r.parametrosFaltantes.length, 0)
    assert.ok((await foto(BASE_GLOBAL)).tablas.includes('act2_global_nueva'))
    assert.equal(archivosDeRespaldo().length, antes + 1)
    const otra = await actualizar({ ...comunesEmp(g2), objetivo: objetivoGlobal(g2.esquema), ejecutar: true })
    assert.equal(otra.estado, 'SIN_CAMBIOS')
    assert.equal(archivosDeRespaldo().length, antes + 1)
  })

  test('restauración: rechaza respaldo de otra base, alterado o sin manifiesto', async () => {
    const objetivo = objetivoEmpresa(v1.esquema)
    // Respaldo de la base global usado contra la empresa.
    const global = archivosDeRespaldo().map((n) => join(respaldos, n)).find((n) => basename(n).startsWith(BASE_GLOBAL))
    await assert.rejects(restaurar({ objetivo, archivo: global, ejecutar: false, carpetaRespaldos: respaldos, env: ENV_PG }), /no de empresa/)
    // Archivo alterado.
    const copia = join(respaldos, `${BASE_EMP}_copia_alterada.dump`)
    copyFileSync(respaldoOk, copia)
    writeFileSync(`${copia}.json`, readFileSync(`${respaldoOk}.json`, 'utf8').replace(basename(respaldoOk), basename(copia)))
    writeFileSync(copia, Buffer.concat([readFileSync(copia), Buffer.from('x')]))
    await assert.rejects(restaurar({ objetivo, archivo: copia, ejecutar: false, carpetaRespaldos: respaldos, env: ENV_PG }), /alterado/)
    // Sin manifiesto.
    const sinManifiesto = join(respaldos, `${BASE_EMP}_sin_manifiesto.dump`)
    copyFileSync(respaldoOk, sinManifiesto)
    await assert.rejects(restaurar({ objetivo, archivo: sinManifiesto, ejecutar: false, carpetaRespaldos: respaldos, env: ENV_PG }), /Falta el manifiesto/)
  })

  test('discrepancia de destino: se rechaza antes de modificar nada y el plan muestra empresa y destino', async () => {
    // Hay trabajo pendiente (falta un parámetro): sin trabajo la actualización termina antes de verificar el destino.
    const previo = cliente(BASE_EMP)
    await previo.$executeRawUnsafe(`DELETE FROM compras_parametros WHERE clave = 'ocr.habilitado'`)
    await previo.$disconnect(); clientes.splice(clientes.indexOf(previo), 1); await new Promise((res) => setTimeout(res, 300))
    const antes = await foto(BASE_EMP)
    const respaldosAntes = readdirSync(respaldos).length
    const sinCambios = async (promesa, patron) => {
      await assert.rejects(promesa, patron)
      assert.deepEqual(await foto(BASE_EMP), antes)
      assert.equal(readdirSync(respaldos).length, respaldosAntes, 'no se creó ningún respaldo')
    }
    // a) La base pedida no es la de la configuración (la URL apunta a otra base de la misma instancia).
    const otraBase = { ...objetivoEmpresa(v1.esquema), url: urlDe(BASE_GLOBAL) }
    await sinCambios(actualizar({ ...comunesEmp(v2, { ejecutar: true }), objetivo: otraBase }), /El destino no coincide/)
    await sinCambios(restaurar({ objetivo: otraBase, archivo: respaldoOk, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoOk), carpetaRespaldos: respaldos, env: ENV_PG }), /El destino no coincide/)
    // b) Parámetros de conexión que cambiarían el destino según la herramienta: no se admiten.
    const conSocket = { ...objetivoEmpresa(v1.esquema), url: `${urlDe(BASE_EMP)}?host=/var/run/postgresql` }
    await sinCambios(actualizar({ ...comunesEmp(v2, { ejecutar: true }), objetivo: conSocket }), /no admitido/)
    // c) Prisma y psql llegan a destinos distintos: la verificación cruzada lo detecta antes del respaldo.
    const otroDestino = async (comando, args, opciones) => (args.includes('-At') ? { codigo: 0, salida: `${BASE_EMP}|5432|1234\n` } : ejecutarProceso(comando, args, opciones))
    await sinCambios(actualizar(comunesEmp(v2, { ejecutar: true, ejecutarComando: otroDestino })), /Prisma y las herramientas de PostgreSQL no llegan a la misma instancia/)
    await sinCambios(restaurar({ objetivo: objetivoEmpresa(v1.esquema), archivo: respaldoOk, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoOk), carpetaRespaldos: respaldos, env: ENV_PG, ejecutarComando: otroDestino }), /no llegan a la misma instancia/)
    // d) Un respaldo de otra instalación de PostgreSQL no se restaura.
    const ajeno = join(respaldos, `${BASE_EMP}_otra_instalacion.dump`)
    copyFileSync(respaldoOk, ajeno)
    const manifiesto = JSON.parse(readFileSync(`${respaldoOk}.json`, 'utf8'))
    writeFileSync(`${ajeno}.json`, JSON.stringify({ ...manifiesto, archivo: basename(ajeno), instalacion: '1' }))
    const total = readdirSync(respaldos).length
    await assert.rejects(restaurar({ objetivo: objetivoEmpresa(v1.esquema), archivo: ajeno, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(ajeno), carpetaRespaldos: respaldos, env: ENV_PG }), /otra instalación de PostgreSQL/)
    assert.deepEqual(await foto(BASE_EMP), antes)
    assert.equal(readdirSync(respaldos).length, total)
    // El plan informa empresa y destino efectivo (sin la clave).
    const plan = await restaurar({ objetivo: objetivoEmpresa(v1.esquema), archivo: respaldoOk, ejecutar: false, carpetaRespaldos: respaldos, env: ENV_PG })
    assert.deepEqual(plan.empresa, EMPRESA)
    assert.equal(plan.destino.base, BASE_EMP)
    assert.ok(plan.destino.host && plan.destino.puerto && !JSON.stringify(plan).includes(new URL(urlBase).password || '\u0000'))
  })

  test('restauración con SES conectado: se rechaza sin tocar la base', async () => {
    const extra = cliente(BASE_EMP)
    await extra.$queryRawUnsafe('SELECT 1')
    const antes = await foto(BASE_EMP)
    await assert.rejects(restaurar({ objetivo: objetivoEmpresa(v1.esquema), archivo: respaldoOk, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(respaldoOk), carpetaRespaldos: respaldos, env: ENV_PG }), /conexión\(es\) activa/)
    await extra.$disconnect(); clientes.splice(clientes.indexOf(extra), 1); await new Promise((r) => setTimeout(r, 300))
    assert.deepEqual(await foto(BASE_EMP), antes)
  })

  test('línea de comandos de punta a punta (empresa registrada simulada, base real descartable)', async () => {
    // Una nueva versión del paquete real: la base ya está al día respecto de las migraciones reales salvo `act2_nueva`, que el paquete real no conoce.
    const env = { ...ENV_PG, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlDe('postgres'), SES_BACKUP_DIR: respaldos }
    const r = await ejecutarCLI('empresa', ['--database', BASE_EMP], { env, rutaBackend: RAIZ, buscarEmpresa: async () => EMPRESA })
    // El paquete real no incluye la migración de la prueba: la base es "más nueva" y se rechaza de forma controlada.
    assert.equal(r.codigoSalida, 1)
    assert.match(r.error, /más nueva que el paquete/)
  })

  // ── documentos (PDF) junto con la base de la empresa ──
  const EMPRESA_DOCS = { ...EMPRESA, id: randomUUID() }
  const raizDocs = join(TEMP, 'almacen')
  const envDocs = { ...ENV_PG, SES_DOCUMENT_STORAGE_ROOT: raizDocs }
  const documentos = []
  const rutaDoc = (d) => join(raizDocs, EMPRESA_DOCS.id, ...d.storageKey.split('/'))
  const comunesDocs = (extra = {}) => ({ ...comunesEmp(v2, { env: envDocs, ...extra }), objetivo: { ...objetivoEmpresa(v2.esquema), empresa: EMPRESA_DOCS } })
  const sql = async (consulta, ...valores) => {
    const c = cliente(BASE_EMP)
    try { return await c.$queryRawUnsafe(consulta, ...valores) } finally {
      await c.$disconnect(); clientes.splice(clientes.indexOf(c), 1); await new Promise((r) => setTimeout(r, 300))
    }
  }
  const insertar = (d) => sql(`INSERT INTO compras_documentos (id, clase, origen, pdf_nombre_original, pdf_storage_key, pdf_size_bytes, pdf_sha256, pdf_page_count, creado_por_usuario_id)
    VALUES ($1::uuid, 'COMPROBANTE_COMPRAS', 'PDF_SUBIDO', 'prueba.pdf', $2, $3, $4, 1, $5::uuid) RETURNING 1 AS ok`, d.id, d.storageKey, d.contenido.length, d.sha256, randomUUID())
  const cantidad = async () => (await sql('SELECT count(*)::int AS n FROM compras_documentos'))[0].n
  const restaurarDocs = (archivo, extra = {}) => restaurar({
    ...comunesDocs(), archivo, ejecutar: true, urlAdmin: urlBase, confirmaBase: BASE_EMP, confirmaRespaldo: basename(archivo), ...extra,
  })
  const enRespaldo = (archivo, d) => join(`${archivo}.documentos`, EMPRESA_DOCS.id, ...d.storageKey.split('/'))
  let respaldoDocs

  test('respaldo a pedido: la empresa incluye sus PDF, comprobados contra la base', async () => {
    for (const texto of ['primer documento', 'segundo documento']) {
      const id = randomUUID()
      const d = { id, storageKey: `documentos/2026/12/${id}.pdf`, contenido: Buffer.from(`%PDF ${texto}`) }
      d.sha256 = createHash('sha256').update(d.contenido).digest('hex')
      mkdirSync(join(raizDocs, EMPRESA_DOCS.id, 'documentos', '2026', '12'), { recursive: true })
      writeFileSync(rutaDoc(d), d.contenido)
      await insertar(d)
      documentos.push(d)
    }
    const r = await respaldar(comunesDocs())
    respaldoDocs = r.respaldo
    assert.deepEqual([r.estado, r.documentos], ['RESPALDADA', 2])
    for (const d of documentos) assert.deepEqual(readFileSync(enRespaldo(respaldoDocs, d)), d.contenido)
    const manifiesto = JSON.parse(readFileSync(`${respaldoDocs}.json`, 'utf8'))
    assert.equal(manifiesto.documentos.empresaId, EMPRESA_DOCS.id)
    assert.equal(manifiesto.documentos.archivos.length, 2)
  })

  test('un PDF ausente o distinto hace fallar el respaldo, sin dejar archivos, y no se migra', async () => {
    const [d] = documentos
    const antes = readdirSync(respaldos).length
    const despues = async (patron) => {
      await new Promise((r) => setTimeout(r, 1100)) // nombre de respaldo distinto
      await assert.rejects(respaldar(comunesDocs()), patron)
      assert.equal(readdirSync(respaldos).length, antes)
    }
    rmSync(rutaDoc(d))
    await despues(/falta documentos/)
    writeFileSync(rutaDoc(d), 'otro contenido')
    await despues(/no coincide con el SHA-256/)
    await sql("DELETE FROM compras_parametros WHERE clave = 'ocr.habilitado' RETURNING 1 AS ok")
    await assert.rejects(actualizar(comunesDocs({ ejecutar: true })), /documentos/)
    assert.equal((await sql("SELECT count(*)::int AS n FROM compras_parametros WHERE clave = 'ocr.habilitado'"))[0].n, 0, 'sin respaldo no se inicializó nada')
    writeFileSync(rutaDoc(d), d.contenido)
    const r = await actualizar(comunesDocs({ ejecutar: true }))
    assert.equal(r.estado, 'ACTUALIZADA')
    assert.equal(JSON.parse(readFileSync(`${r.respaldo}.json`, 'utf8')).documentos.archivos.length, 2, 'la actualización también respalda los PDF')
  })

  test('restauración: con un PDF existente distinto informa el conflicto y no cambia la base ni los archivos', async () => {
    const [uno, dos] = documentos
    writeFileSync(rutaDoc(uno), 'contenido modificado')
    rmSync(rutaDoc(dos))
    const plan = await restaurarDocs(respaldoDocs, { ejecutar: false })
    assert.deepEqual(plan.documentos, { enRespaldo: 2, aAgregar: 1, conflictos: [uno.storageKey] })
    const previas = await derivadas('previa')
    await assert.rejects(restaurarDocs(respaldoDocs), /Conflicto de documentos/)
    assert.deepEqual(await derivadas('previa'), previas)
    assert.deepEqual(await derivadas('nueva'), [])
    assert.equal(readFileSync(rutaDoc(uno), 'utf8'), 'contenido modificado', 'no se sobrescribe')
    assert.ok(!existsSync(rutaDoc(dos)), 'tampoco se agregan los faltantes')
    writeFileSync(rutaDoc(uno), uno.contenido)
  })

  test('restauración: copia del respaldo alterada se rechaza', async () => {
    const [uno] = documentos
    writeFileSync(enRespaldo(respaldoDocs, uno), 'alterado')
    await assert.rejects(restaurarDocs(respaldoDocs, { ejecutar: false }), /copia de documentos del respaldo está incompleta o alterada/)
    writeFileSync(enRespaldo(respaldoDocs, uno), uno.contenido)
  })

  test('restauración: repone el registro y el PDF eliminados, sin borrar los posteriores', async () => {
    const [, dos] = documentos
    await sql('DELETE FROM compras_documentos WHERE id = $1::uuid RETURNING 1 AS ok', dos.id)
    rmSync(rutaDoc(dos), { force: true })
    const posterior = join(raizDocs, EMPRESA_DOCS.id, 'documentos', '2026', '12', `${randomUUID()}.pdf`)
    writeFileSync(posterior, 'documento posterior al respaldo')
    const r = await restaurarDocs(respaldoDocs)
    assert.equal(r.estado, 'RESTAURADA')
    creadas.push(r.basePrevia)
    assert.equal(await cantidad(), 2)
    assert.deepEqual(readFileSync(rutaDoc(dos)), dos.contenido)
    assert.ok(existsSync(posterior), 'no se elimina nada')
  })

  test('línea de comandos: respaldar no depende de que haya algo que actualizar', async () => {
    const env = { ...envDocs, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlDe('postgres'), SES_BACKUP_DIR: respaldos }
    const cli = (argv) => ejecutarCLI('respaldar', argv, { env, rutaBackend: RAIZ, buscarEmpresa: async () => EMPRESA_DOCS })
    await new Promise((r) => setTimeout(r, 1100))
    const r = await cli(['--database', BASE_EMP])
    assert.equal(r.codigoSalida, 0, r.error)
    assert.equal(r.informe.documentos, 2)
    assert.match((await cli([])).error, /Indicá --database/)
    assert.match((await cli(['--database', BASE_EMP, '--execute'])).error, /sólo admite --database/)
    const global = await cli(['--database', BASE_GLOBAL])
    assert.deepEqual([global.codigoSalida, global.informe.documentos], [0, 0])
  })

  // ── respaldo en caliente de una empresa (documento 10, sección 21.7): instantánea PostgreSQL + PDF, con usuarios operando ──
  describe('respaldo en caliente', () => {
    const esperar = () => new Promise((r) => setTimeout(r, 1100)) // nombre de respaldo distinto
    const nuevoDoc = (texto) => {
      const id = randomUUID()
      const d = { id, storageKey: `documentos/2026/12/${id}.pdf`, contenido: Buffer.from(`%PDF ${texto}`) }
      d.sha256 = createHash('sha256').update(d.contenido).digest('hex')
      return d
    }
    const esPgDump = (binario) => String(binario).toLowerCase().includes('pg_dump')
    // Un ejecutor que deja correr el comando real y, antes de pg_dump (ya tomada la instantánea), hace `durante`.
    const conEvento = (durante) => async (binario, argumentos, opciones) => {
      if (esPgDump(binario)) await durante(argumentos)
      return ejecutarProceso(binario, argumentos, opciones)
    }
    const clavesEnDump = (archivo) => {
      const r = spawnSync(join(ENV_PG.SES_PG_BIN_DIR ?? '', 'pg_restore'), ['--data-only', '--table=compras_documentos', '-f', '-', archivo], { encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      return [...r.stdout.matchAll(/documentos\/2026\/12\/[0-9a-f-]{36}\.pdf/g)].map((m) => m[0]).sort()
    }
    const listaDe = (r) => JSON.parse(readFileSync(`${r.respaldo}.json`, 'utf8')).documentos.archivos.map((a) => a.storageKey).sort()
    const carpetaDeCopia = (r) => join(`${r.respaldo}.documentos`, EMPRESA_DOCS.id, 'documentos', '2026', '12')
    const sesionesEnTransaccion = async () => (await admin.$queryRawUnsafe("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND state LIKE 'idle in transaction%'", BASE_EMP))[0].n

    test('con conexiones activas: el respaldo común se rechaza y el de a pedido en caliente procede', async () => {
      assert.equal(await cantidad(), 2)
      const usuario = cliente(BASE_EMP)
      await usuario.$queryRawUnsafe('SELECT 1') // otra conexión abierta, como un usuario operando
      await esperar()
      await assert.rejects(respaldar(comunesDocs()), /conexión\(es\) activa\(s\)/)
      const antes = archivosDeRespaldo()
      await esperar()
      const r = await respaldar(comunesDocs({ enCaliente: true }))
      assert.equal(r.estado, 'RESPALDADA')
      assert.equal(r.documentos, 2)
      assert.equal(archivosDeRespaldo().length, antes.length + 1)
      for (const previo of antes) assert.ok(existsSync(join(respaldos, previo)), 'los respaldos anteriores se conservan')
      assert.equal(await sesionesEnTransaccion(), 0, 'la transacción exportadora se cerró')
    })

    test('un documento dado de alta después de la instantánea no entra, y el dump, el manifiesto y los PDF coinciden', async () => {
      const posterior = nuevoDoc('alta concurrente')
      mkdirSync(join(raizDocs, EMPRESA_DOCS.id, 'documentos', '2026', '12'), { recursive: true })
      await esperar()
      const r = await respaldar(comunesDocs({
        enCaliente: true,
        ejecutarComando: conEvento(async () => { writeFileSync(rutaDoc(posterior), posterior.contenido); await insertar(posterior) }),
      }))
      assert.equal(await cantidad(), 3, 'el alta se hizo mientras corría el respaldo')
      const enDump = clavesEnDump(r.respaldo)
      const enManifiesto = listaDe(r)
      const copiados = readdirSync(carpetaDeCopia(r)).map((n) => `documentos/2026/12/${n}`).sort()
      assert.deepEqual(enDump, enManifiesto)
      assert.deepEqual(copiados, enManifiesto)
      assert.equal(enDump.length, 2)
      assert.ok(!enDump.includes(posterior.storageKey), 'el documento posterior no está en el respaldo')
      assert.deepEqual(enManifiesto, documentos.map((d) => d.storageKey).sort())
      // Se conserva en la base: no se tocó el flujo comercial.
      await sql('DELETE FROM compras_documentos WHERE id = $1::uuid RETURNING 1 AS ok', posterior.id)
      rmSync(rutaDoc(posterior), { force: true })
    })

    test('un documento requerido que desaparece durante el respaldo lo aborta, sin dejar archivos, y se puede reintentar', async () => {
      const [, dos] = documentos
      const antes = readdirSync(respaldos).sort()
      await esperar()
      await assert.rejects(respaldar(comunesDocs({
        enCaliente: true,
        ejecutarComando: conEvento(async () => { await sql('DELETE FROM compras_documentos WHERE id = $1::uuid RETURNING 1 AS ok', dos.id); rmSync(rutaDoc(dos)) }),
      })), /falta documentos/)
      assert.deepEqual(readdirSync(respaldos).sort(), antes, 'ni el dump, ni el manifiesto, ni la carpeta de PDF de ese intento')
      assert.equal(await sesionesEnTransaccion(), 0)
      // Reintento: la base ya no tiene ese documento y el respaldo es coherente.
      await esperar()
      const r = await respaldar(comunesDocs({ enCaliente: true }))
      assert.deepEqual(listaDe(r), [documentos[0].storageKey])
      assert.deepEqual(clavesEnDump(r.respaldo), listaDe(r))
      // Se repone el documento para no alterar lo que sigue.
      await insertar(dos); writeFileSync(rutaDoc(dos), dos.contenido)
    })

    test('un PDF faltante desde antes o con otro contenido es un fallo controlado, sin respaldo inválido', async () => {
      const [uno] = documentos
      const antes = readdirSync(respaldos).sort()
      rmSync(rutaDoc(uno))
      await esperar()
      await assert.rejects(respaldar(comunesDocs({ enCaliente: true })), /falta documentos/)
      writeFileSync(rutaDoc(uno), 'otro contenido')
      await esperar()
      await assert.rejects(respaldar(comunesDocs({ enCaliente: true })), /no coincide con el SHA-256/)
      writeFileSync(rutaDoc(uno), uno.contenido)
      assert.deepEqual(readdirSync(respaldos).sort(), antes)
    })

    test('si pg_dump falla, la transacción exportadora se cierra y no queda ningún archivo', async () => {
      const antes = readdirSync(respaldos).sort()
      await esperar()
      await assert.rejects(respaldar(comunesDocs({ enCaliente: true, ejecutarComando: async (b, a, o) => (esPgDump(b) ? { codigo: 1, salida: 'falla simulada' } : ejecutarProceso(b, a, o)) })), /falla simulada/)
      assert.deepEqual(readdirSync(respaldos).sort(), antes)
      assert.equal(await sesionesEnTransaccion(), 0)
    })

    test('ses_global sigue respaldándose con SES funcionando, y la actualización conserva el control de conexiones', async () => {
      const usuario = cliente(BASE_GLOBAL)
      await usuario.$queryRawUnsafe('SELECT 1')
      await esperar()
      const r = await respaldar({ ...comunesEmp(v2, { env: envDocs }), objetivo: objetivoGlobal(g2.esquema), enCaliente: true })
      assert.deepEqual([r.estado, r.documentos], ['RESPALDADA', 0])
      const empresaConexion = cliente(BASE_EMP)
      await empresaConexion.$queryRawUnsafe('SELECT 1')
      await assert.rejects(actualizar(comunesDocs({ ejecutar: true })), /conexión\(es\) activa\(s\)/)
    })
  })
})
