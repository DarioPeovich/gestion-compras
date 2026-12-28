import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { CODIGOS_PARAMETROS, ParametrosError, crearCatalogoParametros } from '../src/domain/parametros/catalogoParametros.js'
import { ejecutarInicializacionParametros } from '../src/services/inicializacionParametrosEmpresas.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Pruebas sobre PostgreSQL REAL de la parametrización (Etapa 1). Se EXCLUYEN de la ejecución normal: requieren
//   SES_PARAMETROS_PG_REAL=1 y DATABASE_URL (servidor con permiso CREATE DATABASE), p. ej.:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/parametrosPostgresReal.test.mjs
// Crean y destruyen SÓLO tres bases descartables con nombres fijos (ses_parametros_test_a/_b/_c); nunca tocan compras_dev, compras_e2e
// ni otras bases. A y B reciben la migración de parámetros (sin el resto del historial: la tabla es independiente); C queda SIN la tabla.
// Todos los parámetros son FICTICIOS.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = Object.freeze({ a: 'ses_parametros_test_a', b: 'ses_parametros_test_b', c: 'ses_parametros_test_c' })
const NOMBRE_PERMITIDO = /^ses_parametros_test_[abc]$/
const SQL_MIGRACION = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261202000000_parametros_empresa', 'migration.sql'), 'utf8')

// La inicialización por empresa también verifica los registros base de Tesorería: A y B necesitan sus tablas (independientes del resto).
const SENTENCIAS_TESORERIA = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261227002000_tesoreria_base', 'migration.sql'), 'utf8')
  .replace(/^--.*$/gm, '').split(';').map((sentencia) => sentencia.trim()).filter(Boolean)
// La caja nueva se crea con su medio habilitado: hace falta también esa tabla.
const SENTENCIA_MEDIOS = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261228001000_medios_pago_multiples', 'migration.sql'), 'utf8')
  .match(/CREATE TABLE "compras_cuentas_medios_pago"[^;]+;/)[0]

const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })

const base = { nombre: 'Parámetro ficticio', descripcion: 'Sólo para pruebas.', seccion: 'Pruebas', nivelAcceso: 'EMPRESA' }
const DEFINICIONES = [
  { ...base, clave: 'prueba.activo', tipo: 'booleano', valorPredeterminado: true },
  { ...base, clave: 'prueba.cantidad', tipo: 'entero', minimo: 1, maximo: 10, valorPredeterminado: 3 },
  { ...base, clave: 'prueba.tasa', tipo: 'decimal', decimales: 2, minimo: 0, maximo: 100, valorPredeterminado: 10.55 },
  { ...base, clave: 'prueba.texto', tipo: 'texto', longitudMaxima: 40, valorPredeterminado: 'Ñandú — acentuación y símbolos "€" \\ /', nivelAcceso: 'SUPERVISOR' },
  { ...base, clave: 'prueba.modo', tipo: 'seleccion', opciones: ['A', 'B'], valorPredeterminado: 'A' },
]
const catalogo = crearCatalogoParametros(DEFINICIONES)
const registro = []
const nuevoServicio = (db, extra = {}) => crearServicioParametros({ db, catalogo, registrar: (e) => registro.push(e), ...extra })

let admin
const dbs = {}

const recrearBase = async (nombre) => {
  assert.match(nombre, NOMBRE_PERMITIDO)
  await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
}

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) await recrearBase(nombre)
  for (const clave of Object.keys(BASES)) dbs[clave] = clienteDe(BASES[clave])
  for (const clave of ['a', 'b']) for (const sql of [SQL_MIGRACION, ...SENTENCIAS_TESORERIA, SENTENCIA_MEDIOS]) await dbs[clave].$executeRawUnsafe(sql)
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
})

const pg = (nombre, fn) => test(nombre, { skip: HABILITADO ? false : 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)
const limpiar = (db) => db.compras_parametros.deleteMany()
const valoresDe = async (db) => Object.fromEntries((await db.compras_parametros.findMany({ orderBy: { clave: 'asc' } })).map((f) => [f.clave, f.valor]))

pg('la tabla tiene exactamente los cuatro campos aprobados', async () => {
  const columnas = await dbs.a.$queryRaw`SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'compras_parametros' ORDER BY ordinal_position`
  assert.deepEqual(columnas.map((c) => [c.column_name, c.data_type]), [['clave', 'character varying'], ['valor', 'jsonb'], ['created_at', 'timestamp with time zone'], ['updated_at', 'timestamp with time zone']])
})

pg('persiste y recupera los cinco tipos (JSONB) sin alterar los valores', async () => {
  await limpiar(dbs.a)
  const servicio = nuevoServicio(dbs.a)
  await servicio.inicializar()
  assert.deepEqual(await valoresDe(dbs.a), Object.fromEntries(DEFINICIONES.map((d) => [d.clave, d.valorPredeterminado])))
  const tipos = await dbs.a.$queryRaw`SELECT clave, jsonb_typeof(valor) AS tipo FROM compras_parametros ORDER BY clave`
  assert.deepEqual(Object.fromEntries(tipos.map((t) => [t.clave, t.tipo])), { 'prueba.activo': 'boolean', 'prueba.cantidad': 'number', 'prueba.modo': 'string', 'prueba.tasa': 'number', 'prueba.texto': 'string' })
  assert.equal(await servicio.obtener('prueba.tasa'), 10.55, 'el decimal conserva su valor')
  assert.equal(await servicio.obtener('prueba.texto'), DEFINICIONES[3].valorPredeterminado, 'el texto conserva acentos y símbolos')
  assert.equal(await servicio.obtener('prueba.activo'), true)
  const modificado = await servicio.actualizar('prueba.tasa', 99.99, (await servicio.listar()).find((p) => p.clave === 'prueba.tasa').version)
  assert.equal(modificado.valor, 99.99)
  assert.equal(await servicio.obtener('prueba.tasa'), 99.99)
})

pg('la inicialización es idempotente, preserva valores, informa inválidos y conserva obsoletos', async () => {
  await limpiar(dbs.a)
  const servicio = nuevoServicio(dbs.a)
  assert.equal((await servicio.inicializar()).creados.length, DEFINICIONES.length)
  const version = (await servicio.listar()).find((p) => p.clave === 'prueba.cantidad').version
  await servicio.actualizar('prueba.cantidad', 7, version)
  await dbs.a.$executeRaw`UPDATE compras_parametros SET valor = '"ZZ"'::jsonb WHERE clave = 'prueba.modo'`
  await dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.vieja', '{"x": [1, 2]}'::jsonb)`
  const antes = await dbs.a.compras_parametros.findMany({ orderBy: { clave: 'asc' } })
  const informe = await servicio.inicializar()
  const despues = await dbs.a.compras_parametros.findMany({ orderBy: { clave: 'asc' } })
  assert.deepEqual(despues, antes, 'una nueva inicialización no cambia ninguna fila (valores, created_at ni updated_at)')
  assert.deepEqual(informe.creados, [])
  assert.deepEqual(informe.invalidos.map((i) => i.clave), ['prueba.modo'])
  assert.deepEqual(informe.obsoletos, ['prueba.vieja'])
  assert.equal(informe.consistente, false)
  const valores = await valoresDe(dbs.a)
  assert.equal(valores['prueba.cantidad'], 7)
  assert.equal(valores['prueba.modo'], 'ZZ')
  assert.deepEqual(valores['prueba.vieja'], { x: [1, 2] })
  assert.equal(registro.some((e) => e.evento === 'PARAMETROS_INCONSISTENTES'), true)
})

pg('dos inicializaciones simultáneas no fallan ni duplican filas', async () => {
  await limpiar(dbs.a)
  const resultados = await Promise.all([nuevoServicio(dbs.a).inicializar(), nuevoServicio(dbs.a).inicializar(), nuevoServicio(dbs.a).inicializar()])
  assert.equal(resultados.every((r) => r.consistente), true)
  assert.equal(await dbs.a.compras_parametros.count(), DEFINICIONES.length)
})

pg('un parámetro nuevo en el catálogo se incorpora sin cambios de esquema', async () => {
  await limpiar(dbs.a)
  await nuevoServicio(dbs.a).inicializar()
  const columnasAntes = await dbs.a.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'compras_parametros' ORDER BY ordinal_position`
  const ampliado = crearCatalogoParametros([...DEFINICIONES, { ...base, clave: 'prueba.nuevo', tipo: 'entero', valorPredeterminado: 5 }])
  const servicio = crearServicioParametros({ db: dbs.a, catalogo: ampliado, registrar: () => {} })
  assert.deepEqual((await servicio.verificar()).faltantes, ['prueba.nuevo'])
  assert.deepEqual((await servicio.inicializar()).creados, ['prueba.nuevo'])
  assert.equal(await servicio.obtener('prueba.nuevo'), 5)
  assert.deepEqual(await dbs.a.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'compras_parametros' ORDER BY ordinal_position`, columnasAntes)
})

pg('la consulta no inicializa: sobre una base vacía falla y no inserta nada', async () => {
  await limpiar(dbs.a)
  await assert.rejects(nuevoServicio(dbs.a).obtener('prueba.activo'), (e) => e.code === CODIGOS_PARAMETROS.AUSENTE)
  assert.equal(await dbs.a.compras_parametros.count(), 0)
})

pg('control de concurrencia: de dos escrituras simultáneas con la misma versión, una gana y la otra recibe 409', async () => {
  await limpiar(dbs.a)
  const servicio = nuevoServicio(dbs.a)
  await servicio.inicializar()
  const version = (await servicio.listar()).find((p) => p.clave === 'prueba.cantidad').version
  const resultados = await Promise.allSettled([servicio.actualizar('prueba.cantidad', 4, version), servicio.actualizar('prueba.cantidad', 8, version)])
  assert.equal(resultados.filter((r) => r.status === 'fulfilled').length, 1)
  const rechazada = resultados.find((r) => r.status === 'rejected')
  assert.ok(rechazada.reason instanceof ParametrosError)
  assert.equal(rechazada.reason.code, CODIGOS_PARAMETROS.MODIFICADO)
  assert.equal(rechazada.reason.status, 409)
  const ganadora = resultados.find((r) => r.status === 'fulfilled').value
  assert.equal(await servicio.obtener('prueba.cantidad'), ganadora.valor)
  // La versión devuelta se puede usar de inmediato: la fecha con milisegundos se guarda y se compara sin pérdida.
  const siguiente = await servicio.actualizar('prueba.cantidad', 9, ganadora.version)
  assert.equal(siguiente.valor, 9)
  assert.ok(new Date(siguiente.version) > new Date(ganadora.version))
  await assert.rejects(servicio.actualizar('prueba.cantidad', 2, ganadora.version), (e) => e.code === CODIGOS_PARAMETROS.MODIFICADO)
})

pg('aislamiento entre empresas: cada base conserva sus propios valores y una no inicializada no hereda nada', async () => {
  await limpiar(dbs.a); await limpiar(dbs.b)
  const a = nuevoServicio(dbs.a)
  const b = nuevoServicio(dbs.b)
  await a.inicializar()
  await assert.rejects(b.obtener('prueba.cantidad'), (e) => e.code === CODIGOS_PARAMETROS.AUSENTE, 'B no ve los parámetros de A')
  await b.inicializar()
  await a.actualizar('prueba.cantidad', 8, (await a.listar()).find((p) => p.clave === 'prueba.cantidad').version)
  assert.equal(await a.obtener('prueba.cantidad'), 8)
  assert.equal(await b.obtener('prueba.cantidad'), 3, 'modificar A no afecta a B')
  const versionB = (await b.listar()).find((p) => p.clave === 'prueba.cantidad').version
  await b.actualizar('prueba.cantidad', 5, versionB)
  assert.equal(await a.obtener('prueba.cantidad'), 8, 'modificar B no afecta a A')
})

pg('la base rechaza una clave vacía o con espacios y un valor JSON nulo', async () => {
  await limpiar(dbs.a)
  await assert.rejects(dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('', '1'::jsonb)`)
  await assert.rejects(dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES (' x', '1'::jsonb)`)
  await assert.rejects(dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.nula', 'null'::jsonb)`)
})

pg('sin la migración aplicada, el servicio informa ALMACEN_NO_DISPONIBLE y no usa predeterminados', async () => {
  const servicio = nuevoServicio(dbs.c)
  await assert.rejects(servicio.obtener('prueba.activo'), (e) => e.code === CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE)
  await assert.rejects(servicio.inicializar(), (e) => e.code === CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE)
  await assert.rejects(servicio.verificar(), (e) => e.code === CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE)
})

const ejecutarScript = (...argumentos) => spawnSync(process.execPath, ['scripts/inicializarParametros.mjs', ...argumentos], {
  cwd: join(import.meta.dirname, '..'), encoding: 'utf8', env: { ...process.env },
})

pg('el script independiente verifica una base migrada, falla sin confirmación y avisa si falta la tabla', async () => {
  await limpiar(dbs.a)
  const verificacion = ejecutarScript('--database', BASES.a)
  // El catálogo real tiene dos parámetros (IVA predeterminado y OCR): una base migrada pero sin inicializar es inconsistente (falta) y la verificación no escribe.
  assert.equal(verificacion.status, 1, verificacion.stderr)
  const [resultado] = JSON.parse(verificacion.stdout)
  assert.equal(resultado.modo, 'VERIFICACION')
  assert.equal(resultado.consistente, false)
  assert.deepEqual(resultado.faltantes, ['comprobantes.iva_alicuota_predeterminada', 'ocr.habilitado'])
  assert.equal(await dbs.a.compras_parametros.count(), 0)
  const sinConfirmar = ejecutarScript('--database', BASES.a, '--execute')
  assert.equal(sinConfirmar.status, 1)
  assert.match(sinConfirmar.stderr, /--confirm-database/)
  const sinTabla = ejecutarScript('--database', BASES.c)
  assert.equal(sinTabla.status, 1)
  assert.equal(JSON.parse(sinTabla.stdout)[0].error, CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE)
})

pg('las fechas son timestamptz(3): una fila con el valor por defecto de la base se puede versionar y editar sin pérdida', async () => {
  const precision = await dbs.a.$queryRaw`SELECT column_name, datetime_precision::int AS p FROM information_schema.columns WHERE table_name = 'compras_parametros' AND column_name IN ('created_at', 'updated_at') ORDER BY column_name`
  assert.deepEqual(precision.map((c) => [c.column_name, c.p]), [['created_at', 3], ['updated_at', 3]])
  await limpiar(dbs.a)
  await dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.cantidad', '4'::jsonb)`
  const servicio = nuevoServicio(dbs.a)
  const fila = (await servicio.listar()).find((p) => p.clave === 'prueba.cantidad')
  assert.equal(fila.estado, 'VALIDO')
  const resultado = await servicio.actualizar('prueba.cantidad', 6, fila.version)
  assert.equal(resultado.valor, 6, 'la versión de una fila escrita con now() coincide al volver a compararla')
  await assert.rejects(servicio.actualizar('prueba.cantidad', 7, fila.version), (e) => e.code === CODIGOS_PARAMETROS.MODIFICADO)
})

// Recorrido completo de escritura del script de inicialización (función exportable) con un catálogo FICTICIO sobre bases descartables.
const dependenciasScript = (extra = {}) => ({
  obtenerDb: (nombre) => ({ [BASES.a]: dbs.a, [BASES.b]: dbs.b, [BASES.c]: dbs.c })[nombre],
  listarBasesActivas: async () => [BASES.a, BASES.b],
  catalogo,
  registrar: (e) => registro.push(e),
  ...extra,
})
const inicializarA = ['--database', BASES.a, '--execute', '--confirm-database', BASES.a]

pg('script (función): verificación sin escribir; escritura con confirmación; repetición idempotente; códigos de salida', async () => {
  await limpiar(dbs.a)
  const verificacion = await ejecutarInicializacionParametros(['--database', BASES.a], dependenciasScript())
  assert.equal(verificacion.codigoSalida, 1, 'faltan parámetros')
  assert.equal(verificacion.resultados[0].faltantes.length, DEFINICIONES.length)
  assert.equal(await dbs.a.compras_parametros.count(), 0, 'la verificación no escribe')
  await assert.rejects(ejecutarInicializacionParametros(['--database', BASES.a, '--execute'], dependenciasScript()), /--confirm-database/)
  assert.equal(await dbs.a.compras_parametros.count(), 0, 'sin confirmación no escribe')

  const escritura = await ejecutarInicializacionParametros(inicializarA, dependenciasScript())
  assert.equal(escritura.codigoSalida, 0)
  assert.equal(escritura.resultados[0].creados.length, DEFINICIONES.length)
  assert.deepEqual(await valoresDe(dbs.a), Object.fromEntries(DEFINICIONES.map((d) => [d.clave, d.valorPredeterminado])))

  const antes = await dbs.a.compras_parametros.findMany({ orderBy: { clave: 'asc' } })
  const repeticion = await ejecutarInicializacionParametros(inicializarA, dependenciasScript())
  assert.equal(repeticion.codigoSalida, 0)
  assert.deepEqual(repeticion.resultados[0].creados, [])
  assert.deepEqual(await dbs.a.compras_parametros.findMany({ orderBy: { clave: 'asc' } }), antes, 'la repetición no cambia ninguna fila')
  assert.equal((await ejecutarInicializacionParametros(['--database', BASES.a], dependenciasScript())).codigoSalida, 0, 'la verificación posterior es consistente')
})

pg('script (función): preserva valores modificados, informa inválidos sin corregirlos y conserva obsoletos', async () => {
  await limpiar(dbs.a)
  await ejecutarInicializacionParametros(inicializarA, dependenciasScript())
  const servicio = nuevoServicio(dbs.a)
  await servicio.actualizar('prueba.cantidad', 9, (await servicio.listar()).find((p) => p.clave === 'prueba.cantidad').version)
  await dbs.a.$executeRaw`UPDATE compras_parametros SET valor = '"ZZ"'::jsonb WHERE clave = 'prueba.modo'`
  await dbs.a.$executeRaw`INSERT INTO compras_parametros (clave, valor) VALUES ('prueba.vieja', '{"x": 1}'::jsonb)`
  const resultado = await ejecutarInicializacionParametros(inicializarA, dependenciasScript())
  assert.equal(resultado.codigoSalida, 1, 'un valor inválido deja la base inconsistente')
  assert.deepEqual(resultado.resultados[0].invalidos.map((i) => i.clave), ['prueba.modo'])
  assert.deepEqual(resultado.resultados[0].obsoletos, ['prueba.vieja'])
  const valores = await valoresDe(dbs.a)
  assert.equal(valores['prueba.cantidad'], 9)
  assert.equal(valores['prueba.modo'], 'ZZ')
  assert.deepEqual(valores['prueba.vieja'], { x: 1 })
})

pg('script (función): varias empresas, aislamiento, parámetro nuevo sin migración y base sin tabla sin afectar a las demás', async () => {
  await limpiar(dbs.a); await limpiar(dbs.b)
  const todas = ['--empresas-activas', '--execute', '--confirm-all']
  await assert.rejects(ejecutarInicializacionParametros(['--empresas-activas', '--execute'], dependenciasScript()), /--confirm-all/)
  assert.equal(await dbs.a.compras_parametros.count() + await dbs.b.compras_parametros.count(), 0)
  const primera = await ejecutarInicializacionParametros(todas, dependenciasScript())
  assert.equal(primera.codigoSalida, 0)
  assert.deepEqual(primera.resultados.map((r) => r.database), [BASES.a, BASES.b])
  assert.equal(await dbs.a.compras_parametros.count(), DEFINICIONES.length)
  assert.equal(await dbs.b.compras_parametros.count(), DEFINICIONES.length)

  const servicioA = nuevoServicio(dbs.a)
  await servicioA.actualizar('prueba.cantidad', 8, (await servicioA.listar()).find((p) => p.clave === 'prueba.cantidad').version)
  const ampliado = crearCatalogoParametros([...DEFINICIONES, { ...base, clave: 'prueba.nuevo', tipo: 'entero', valorPredeterminado: 5 }])
  const nueva = await ejecutarInicializacionParametros(todas, dependenciasScript({ catalogo: ampliado }))
  assert.equal(nueva.codigoSalida, 0)
  assert.deepEqual(nueva.resultados.map((r) => r.creados), [['prueba.nuevo'], ['prueba.nuevo']], 'el parámetro nuevo se incorpora sin migración')
  assert.equal((await valoresDe(dbs.a))['prueba.cantidad'], 8, 'el valor modificado de A se preserva')
  assert.equal((await valoresDe(dbs.b))['prueba.cantidad'], 3, 'B conserva su propio valor')

  const conSinTabla = await ejecutarInicializacionParametros(todas, dependenciasScript({ listarBasesActivas: async () => [BASES.a, BASES.c, BASES.b] }))
  assert.equal(conSinTabla.codigoSalida, 1)
  assert.deepEqual(conSinTabla.resultados.map((r) => r.error ?? 'ok'), ['ok', CODIGOS_PARAMETROS.ALMACEN_NO_DISPONIBLE, 'ok'], 'una base sin la tabla se informa y no frena a las demás')
})
