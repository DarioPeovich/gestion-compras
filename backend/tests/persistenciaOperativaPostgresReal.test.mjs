import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { crearEjecucionesEconomicasOperativasRepositorioPg } from '../src/services/ejecucionesEconomicasOperativasRepositorioPg.js'
import { familiaDeEjecucion } from '../src/services/laboratorio2HidratacionService.js'
import { FAMILIA_FISCAL_AUTONOMA_SIN_PACK } from '../src/services/laboratorio2Service.js'
import { matchingOperativoRepositorioPg } from '../src/services/matchingOperativoRepositorioPg.js'

// Etapa 1 de la consolidación de persistencia operativa sobre PostgreSQL REAL (docs/01-Backend/11-…). Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/persistenciaOperativaPostgresReal.test.mjs
// Crean y destruyen SÓLO tres bases descartables con nombres fijos (ses_persistencia_op_a, _b y _c); nunca tocan compras_dev, compras_e2e ni otra base.
// A y B reciben TODAS las migraciones con `prisma migrate deploy`; C recibe primero todas MENOS la nueva (copia temporal) y luego la nueva, para
// comprobar que es aditiva. Todos los datos son FICTICIOS.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const RAIZ = join(import.meta.dirname, '..')
const MIGRACION_NUEVA = '20261204000000_persistencia_operativa_postgresql'
const BASES = Object.freeze({ a: 'ses_persistencia_op_a', b: 'ses_persistencia_op_b', c: 'ses_persistencia_op_c' })
const TABLAS_NUEVAS = ['compras_documentos_matching_operativo', 'compras_ejecuciones_economicas_operativas']
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre, opciones = {}) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } }, ...opciones })
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const USUARIO = '99999999-9999-4999-8999-999999999999'
const D1 = '22222222-2222-4222-8222-222222222222'
const D2 = '44444444-4444-4444-8444-444444444444'
const D3 = '33333333-3333-4333-8333-333333333333'
const SHA = 'a'.repeat(64)
const SHA_OTRO = 'b'.repeat(64)

let admin
let tmp
const dbs = {}
const consultasA = []

const migrar = (nombre, { schema = join(RAIZ, 'prisma', 'schema.prisma') } = {}) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', schema], {
    cwd: RAIZ, env: { ...process.env, DATABASE_URL: urlDe(nombre) }, encoding: 'utf8',
  })
  assert.equal(r.status, 0, `migrate deploy sobre ${nombre} falló: ${(r.stdout ?? '').slice(-600)} ${(r.stderr ?? '').slice(-600)}`)
  return r.stdout
}

const reloj = { t: Date.parse('2026-12-04T10:00:00.000Z') }
const repo = crearEjecucionesEconomicasOperativasRepositorioPg({
  familiaDeEjecucion,
  esFamiliaOperativa: (familia) => familia === FAMILIA_FISCAL_AUTONOMA_SIN_PACK,
  ahora: () => new Date(reloj.t),
})
const en = (ms) => { reloj.t = Date.parse('2026-12-04T10:00:00.000Z') + ms }

const crearDocumento = (db, id, sha = SHA) => db.compras_documentos.create({
  data: { id, clase: 'COMPROBANTE_COMPRAS', origen: 'PDF_SUBIDO', pdf_storage_key: `pruebas/${id}.pdf`, pdf_nombre_original: 'f.pdf', pdf_size_bytes: 1n, pdf_sha256: sha, pdf_page_count: 1, creado_por_usuario_id: USUARIO },
})
const contenidoEjecucion = (extra = {}, sha = SHA) => ({
  tipo: 'OPERATIVA',
  versiones: { instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, pdfSha256: sha },
  solicitud: { modelo: 'terra-low', texto: 'Ñandú — renglón 1' },
  ...extra,
})
const nuevaEjecucion = (db, { documentoId = D1, sha = SHA, contenido = contenidoEjecucion({}, sha) } = {}) => db.$transaction((tx) => repo.crear({
  tx, empresaId: EMPRESA, usuarioId: USUARIO, documento: { id: documentoId, pdf: { sha256: sha, nombre: 'f.pdf' } }, contenido,
}))
const completar = (db, ejecucion, cambios = {}) => db.$transaction((tx) => repo.actualizar({
  tx, empresaId: EMPRESA, documentoId: ejecucion.documento.id, ejecucionId: ejecucion.ejecucionId, cambios: () => ({ estado: 'COMPLETADA', respuestaOriginal: { ok: true }, ...cambios }),
}))
const matchingDe = (documentoId, extra = {}) => ({
  version: 'matching_presentaciones_integral_5_v1',
  documento: { documentoId, pdfSha256: SHA },
  renglones: [{ numeroLinea: 1, articuloSesId: 501, matchingCorrecto: true, evidenciaRenglonSha256: 'c'.repeat(64), vigencia: { vigente: true, motivo: null } }],
  invalidadas: [],
  ...extra,
})

const instantaneaEsquema = async (db) => {
  const excluidas = [...TABLAS_NUEVAS, '_prisma_migrations']
  const columnas = await db.$queryRaw`SELECT table_name, column_name, data_type, is_nullable, column_default, character_maximum_length, numeric_precision, datetime_precision
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name <> ALL(${excluidas}) ORDER BY table_name, column_name`
  const restricciones = await db.$queryRaw`SELECT c.conrelid::regclass::text AS tabla, c.conname, pg_get_constraintdef(c.oid) AS definicion
    FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public' AND c.conrelid::regclass::text <> ALL(${excluidas}) ORDER BY 1, 2`
  const indices = await db.$queryRaw`SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename <> ALL(${excluidas}) ORDER BY 1, 2`
  const filas = []
  for (const { table_name: t } of await db.$queryRaw`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name <> ALL(${excluidas}) ORDER BY 1`) {
    filas.push([t, (await db.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${t}"`))[0].n])
  }
  return JSON.stringify({ columnas, restricciones, indices, filas })
}

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) {
    assert.match(nombre, /^ses_persistencia_op_[abc]$/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
  }
  tmp = mkdtempSync(join(tmpdir(), 'ses-persistencia-op-'))
  migrar(BASES.a)
  migrar(BASES.b)
  // Base C: historial completo MENOS la migración nueva (copia temporal del esquema y de las migraciones), luego la nueva.
  const copia = join(tmp, 'prisma')
  cpSync(join(RAIZ, 'prisma', 'migrations'), join(copia, 'migrations'), { recursive: true })
  rmSync(join(copia, 'migrations', MIGRACION_NUEVA), { recursive: true, force: true })
  writeFileSync(join(copia, 'schema.prisma'), readFileSync(join(RAIZ, 'prisma', 'schema.prisma'), 'utf8'))
  migrar(BASES.c, { schema: join(copia, 'schema.prisma') })
  dbs.a = clienteDe(BASES.a, { log: [{ emit: 'event', level: 'query' }] })
  dbs.a.$on('query', (e) => consultasA.push(e.query))
  dbs.b = clienteDe(BASES.b)
  dbs.c = clienteDe(BASES.c)
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
  rmSync(tmp, { recursive: true, force: true })
})

pg('migración aditiva: aplicada sobre una base con el historial anterior no altera ninguna tabla, columna, restricción, índice ni fila existente', async () => {
  const antes = await instantaneaEsquema(dbs.c)
  const existentes = (await dbs.c.$queryRaw`SELECT to_regclass('compras_documentos_matching_operativo')::text AS m, to_regclass('compras_ejecuciones_economicas_operativas')::text AS e`)[0]
  assert.deepEqual(existentes, { m: null, e: null })
  const salida = migrar(BASES.c)
  assert.match(salida, new RegExp(MIGRACION_NUEVA))
  assert.equal(await instantaneaEsquema(dbs.c), antes)
  assert.match(migrar(BASES.c), /No pending migrations/)
  for (const tabla of TABLAS_NUEVAS) assert.equal((await dbs.c.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "${tabla}"`))[0].n, 0)
})

pg('el esquema Prisma coincide con la base migrada (sin deriva entre schema.prisma y las migraciones)', () => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'diff', '--from-url', urlDe(BASES.a), '--to-schema-datamodel', join(RAIZ, 'prisma', 'schema.prisma'), '--exit-code'], {
    cwd: RAIZ, env: process.env, encoding: 'utf8',
  })
  assert.equal(r.status, 0, `deriva detectada (exit ${r.status}): ${(r.stdout ?? '').slice(-800)} ${(r.stderr ?? '').slice(-400)}`)
})

pg('migración: columnas, tipos, precisión temporal (3), JSONB, claves foráneas con cascade, índices y restricciones documentadas', async () => {
  const columnas = await dbs.a.$queryRaw`SELECT table_name, column_name, data_type, udt_name, is_nullable, character_maximum_length, datetime_precision, column_default
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY(${TABLAS_NUEVAS}) ORDER BY table_name, ordinal_position`
  const de = (tabla) => columnas.filter((c) => c.table_name === tabla).map((c) => [c.column_name, c.udt_name, c.character_maximum_length, c.datetime_precision, c.is_nullable])
  assert.deepEqual(de('compras_documentos_matching_operativo'), [
    ['documento_id', 'uuid', null, null, 'NO'], ['version_contrato', 'varchar', 80, null, 'NO'], ['pdf_sha256', 'bpchar', 64, null, 'NO'],
    ['contenido_json', 'jsonb', null, null, 'NO'], ['created_at', 'timestamptz', null, 3, 'NO'], ['updated_at', 'timestamptz', null, 3, 'NO'],
  ])
  assert.deepEqual(de('compras_ejecuciones_economicas_operativas'), [
    ['ejecucion_id', 'uuid', null, null, 'NO'], ['documento_id', 'uuid', null, null, 'NO'], ['version_registro', 'varchar', 80, null, 'NO'],
    ['familia', 'varchar', 80, null, 'NO'], ['estado', 'varchar', 20, null, 'NO'], ['pdf_sha256', 'bpchar', 64, null, 'NO'],
    ['prompt_version', 'varchar', 120, null, 'NO'], ['esquema_version', 'varchar', 120, null, 'NO'], ['contenido_json', 'jsonb', null, null, 'NO'],
    ['created_at', 'timestamptz', null, 3, 'NO'], ['updated_at', 'timestamptz', null, 3, 'NO'],
  ])
  assert.ok(columnas.every((c) => c.column_default == null), 'sin valores por defecto de fecha ni de ningún campo')
  const fks = await dbs.a.$queryRaw`SELECT conrelid::regclass::text AS tabla, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE contype = 'f' AND conrelid::regclass::text = ANY(${TABLAS_NUEVAS}) ORDER BY 1`
  assert.equal(fks.length, 2)
  for (const fk of fks) assert.match(fk.def, /REFERENCES compras_documentos\(id\) ON UPDATE RESTRICT ON DELETE CASCADE/)
  const indices = (await dbs.a.$queryRaw`SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'compras_ejecuciones_economicas_operativas' ORDER BY indexname`)
  assert.deepEqual(indices.map((i) => i.indexname), [
    'compras_ejecuciones_economicas_operativas_pkey', 'ix_ejecuciones_economicas_operativas_listado', 'ix_ejecuciones_economicas_operativas_vigente',
  ])
  assert.match(indices[1].indexdef, /\(documento_id, created_at DESC\)/)
  assert.match(indices[2].indexdef, /\(documento_id, familia, pdf_sha256, estado, created_at DESC\)/)
  const matchingIdx = await dbs.a.$queryRaw`SELECT indexname FROM pg_indexes WHERE tablename = 'compras_documentos_matching_operativo'`
  assert.deepEqual(matchingIdx.map((i) => i.indexname), ['compras_documentos_matching_operativo_pkey'], 'sin índice redundante')
  const checks = (await dbs.a.$queryRaw`SELECT conname FROM pg_constraint WHERE contype = 'c' AND conrelid::regclass::text = ANY(${TABLAS_NUEVAS}) ORDER BY 1`).map((c) => c.conname)
  assert.equal(checks.length, 7 + 13)
})

pg('matching: guardar y obtener conservan íntegra la estructura JSONB; created_at se conserva y updated_at avanza', async () => {
  await crearDocumento(dbs.a, D1)
  assert.equal(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }), null)
  const contenido = matchingDe(D1, {
    renglones: [
      { numeroLinea: 1, articuloSesId: 501, matchingCorrecto: true, descripcion: 'Ñandú “ácido” 100 %', cantidad: '1234.500000', nulo: null, vacio: {}, lista: [], anidado: { a: [1, 2.5, -3, true, null, 'x'] } },
      { numeroLinea: 2, articuloSesId: 502, matchingCorrecto: false },
    ],
    invalidadas: [{ numeroLinea: 3, motivo: 'ARTICULO_CAMBIADO' }],
  })
  const t1 = new Date('2026-12-04T10:00:00.111Z')
  await dbs.a.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D1, contenido, fecha: t1 }))
  assert.deepEqual(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }), contenido)
  const t2 = new Date('2026-12-04T10:05:00.222Z')
  const segundo = matchingDe(D1, { renglones: [], invalidadas: [] })
  await dbs.a.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D1, contenido: segundo, fecha: t2 }))
  assert.deepEqual(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }), segundo)
  const fila = await dbs.a.compras_documentos_matching_operativo.findUnique({ where: { documento_id: D1 } })
  assert.equal(fila.created_at.getTime(), t1.getTime())
  assert.equal(fila.updated_at.getTime(), t2.getTime())
  assert.equal(fila.version_contrato, contenido.version)
  assert.equal(fila.pdf_sha256, SHA)
  assert.equal((await dbs.a.compras_documentos_matching_operativo.count()), 1, '1:1: una sola fila por documento')
})

pg('matching: sin documento padre se rechaza por integridad referencial; el repositorio valida identidad antes de tocar la base', async () => {
  await assert.rejects(
    dbs.a.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D2, contenido: matchingDe(D2), fecha: new Date() })),
    (error) => error.code === 'P2003' || /foreign key/i.test(error.message),
  )
  await assert.rejects(
    dbs.a.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D1, contenido: matchingDe(D2), fecha: new Date() })),
    (error) => error.status === 422,
  )
})

const insertarMatchingCrudo = (db, { documento = D1, version = 'v1', sha = SHA, json, creada = '2026-12-04T10:00:00Z', actualizada = '2026-12-04T10:00:00Z' } = {}) => db.$executeRawUnsafe(
  `INSERT INTO compras_documentos_matching_operativo (documento_id, version_contrato, pdf_sha256, contenido_json, created_at, updated_at) VALUES ($1::uuid, $2, $3, $4::jsonb, $5::timestamptz, $6::timestamptz)`,
  documento, version, sha, JSON.stringify(json ?? { version, documento: { documentoId: documento, pdfSha256: sha } }), creada, actualizada,
)

pg('matching: las restricciones de la base rechazan JSON no objeto, identidad, huella, versión y fechas inconsistentes (aun sin pasar por el repositorio)', async () => {
  await crearDocumento(dbs.a, D2)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  const casos = [
    [/ck_matching_operativo_/, { json: [1, 2] }],
    ['ck_matching_operativo_documento_json', { json: { version: 'v1', documento: { documentoId: D1, pdfSha256: SHA } }, documento: D2 }],
    ['ck_matching_operativo_documento_json', { json: { version: 'v1' } }], // clave ausente en el JSON: NO satisface la restricción
    ['ck_matching_operativo_sha256_formato', { sha: SHA.toUpperCase(), json: { version: 'v1', documento: { documentoId: D1, pdfSha256: SHA.toUpperCase() } } }],
    ['ck_matching_operativo_sha256_formato', { sha: 'abc', json: { version: 'v1', documento: { documentoId: D1, pdfSha256: 'abc' } } }],
    ['ck_matching_operativo_sha256_json', { json: { version: 'v1', documento: { documentoId: D1, pdfSha256: SHA_OTRO } } }],
    ['ck_matching_operativo_version_json', { json: { version: 'v2', documento: { documentoId: D1, pdfSha256: SHA } } }],
    ['ck_matching_operativo_version_no_vacia', { version: ' ', json: { version: ' ', documento: { documentoId: D1, pdfSha256: SHA } } }],
    ['ck_matching_operativo_fechas', { creada: '2026-12-04T10:00:01Z', actualizada: '2026-12-04T10:00:00Z' }],
  ]
  for (const [restriccion, datos] of casos) {
    await assert.rejects(insertarMatchingCrudo(dbs.a, datos), (error) => (restriccion instanceof RegExp ? restriccion.test(error.message) : error.message.includes(restriccion)), String(restriccion))
  }
  assert.equal(await dbs.a.compras_documentos_matching_operativo.count(), 0)
  await insertarMatchingCrudo(dbs.a, { version: 'cualquier-version-futura' })
  assert.equal(await dbs.a.compras_documentos_matching_operativo.count(), 1, 'una versión nueva y compatible no exige alterar las restricciones')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
})

pg('ejecuciones: crear, actualizar, obtener y listar conservan el registro completo en JSONB y las fechas con precisión de milisegundos', async () => {
  en(1)
  const inicial = await nuevaEjecucion(dbs.a)
  assert.equal(inicial.estado, 'INICIADA')
  assert.equal(inicial.creadaEn, '2026-12-04T10:00:00.001Z')
  const fila = await dbs.a.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: inicial.ejecucionId } })
  assert.equal(fila.created_at.getTime(), Date.parse(inicial.creadaEn))
  assert.equal(fila.updated_at.getTime(), Date.parse(inicial.actualizadaEn))
  assert.equal(fila.familia, FAMILIA_FISCAL_AUTONOMA_SIN_PACK)
  assert.deepEqual(await repo.obtener({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, ejecucionId: inicial.ejecucionId }), inicial)

  en(5000)
  const completa = await completar(dbs.a, inicial, {
    respuestaOriginal: { modelo: 'terra-low', tokens: { entrada: 1200, salida: 340 }, costoUsd: '0.004100', texto: 'Ñandú “ok” — 100 %', nulo: null, lista: [1, 2, { z: [] }] },
    metricas: { duracionMs: 1830, costo: { estimadoUsd: '0.004100' } },
    confirmacionReview: { confirmadaEn: '2026-12-04T10:00:05.000Z', decisiones: { 1: { aceptada: true } } },
  })
  assert.equal(completa.estado, 'COMPLETADA')
  assert.equal(completa.creadaEn, inicial.creadaEn)
  assert.equal(completa.actualizadaEn, '2026-12-04T10:00:05.000Z')
  const leida = await repo.obtener({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, ejecucionId: inicial.ejecucionId })
  assert.deepEqual(leida, completa)
  const f2 = await dbs.a.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: inicial.ejecucionId } })
  assert.equal(f2.estado, 'COMPLETADA')
  assert.equal(f2.created_at.getTime(), fila.created_at.getTime(), 'created_at no cambia')
  assert.equal(f2.updated_at.getTime(), Date.parse(completa.actualizadaEn))
  assert.equal((await dbs.a.compras_ejecuciones_economicas_operativas.count()), 1, 'actualizar nunca crea otra ejecución')
  const lista = await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 })
  assert.deepEqual(lista, [completa])
})

pg('ejecuciones: obtener y listar no cruzan empresa ni documento (defensa sobre el contenido)', async () => {
  const [ejecucion] = await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 })
  const OTRA = '55555555-5555-4555-8555-555555555555'
  await assert.rejects(repo.obtener({ db: dbs.a, empresaId: OTRA, documentoId: D1, ejecucionId: ejecucion.ejecucionId }), (e) => e.status === 404)
  await assert.rejects(repo.obtener({ db: dbs.a, empresaId: EMPRESA, documentoId: D2, ejecucionId: ejecucion.ejecucionId }), (e) => e.status === 404)
  await assert.rejects(repo.obtener({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, ejecucionId: '66666666-6666-4666-8666-666666666666' }), (e) => e.status === 404)
  assert.deepEqual(await repo.listar({ db: dbs.a, empresaId: OTRA, documentoId: D1 }), [])
  assert.deepEqual(await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D2 }), [])
})

pg('ejecuciones: las restricciones de la base rechazan estado REVISADA, JSON y columnas divergentes y fechas invertidas (aun sin pasar por el repositorio)', async () => {
  const base = async () => {
    en(9000)
    const e = await nuevaEjecucion(dbs.a, { documentoId: D2, sha: SHA })
    const { contenido_json: json } = await dbs.a.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: e.ejecucionId } })
    await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas WHERE ejecucion_id = $1::uuid', e.ejecucionId)
    return json
  }
  const insertar = (json, col = {}) => dbs.a.$executeRawUnsafe(
    `INSERT INTO compras_ejecuciones_economicas_operativas (ejecucion_id, documento_id, version_registro, familia, estado, pdf_sha256, prompt_version, esquema_version, contenido_json, created_at, updated_at)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::timestamptz, $11::timestamptz)`,
    col.ejecucion ?? json.ejecucionId, col.documento ?? json.documento.id, col.version ?? json.version, col.familia ?? FAMILIA_FISCAL_AUTONOMA_SIN_PACK, col.estado ?? json.estado,
    col.sha ?? json.versiones.pdfSha256, col.prompt ?? json.versiones.instrucciones, col.esquema ?? json.versiones.esquema, JSON.stringify(col.json ?? json),
    col.creada ?? '2026-12-04T10:00:00Z', col.actualizada ?? '2026-12-04T10:00:00Z',
  )
  const json = await base()
  await insertar(json)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas WHERE documento_id = $1::uuid', D2)
  const casos = [
    ['ck_ejecuciones_operativas_estado', { estado: 'REVISADA', json: { ...json, estado: 'REVISADA' } }],
    [/ck_ejecuciones_operativas_/, { json: ['x'] }],
    ['ck_ejecuciones_operativas_ejecucion_json', { ejecucion: '77777777-7777-4777-8777-777777777777' }],
    ['ck_ejecuciones_operativas_ejecucion_json', { json: { ...json, ejecucionId: undefined } }], // clave ausente en el JSON
    ['ck_ejecuciones_operativas_documento_json', { documento: D1 }],
    ['ck_ejecuciones_operativas_sha256_formato', { sha: SHA.toUpperCase(), json: { ...json, versiones: { ...json.versiones, pdfSha256: SHA.toUpperCase() }, documento: { ...json.documento, pdf: { sha256: SHA.toUpperCase() } } } }],
    // Huella: columna, versiones.pdfSha256 y documento.pdf.sha256 deben coincidir las tres.
    ['ck_ejecuciones_operativas_sha256_documento_json', { sha: SHA_OTRO, json: { ...json, versiones: { ...json.versiones, pdfSha256: SHA_OTRO } } }], // la columna y versiones coinciden; documento.pdf.sha256 no
    ['ck_ejecuciones_operativas_sha256_documento_json', { json: { ...json, documento: { ...json.documento, pdf: { sha256: SHA_OTRO } } } }], // documento diverge de versiones y de la columna
    ['ck_ejecuciones_operativas_sha256_documento_json', { json: { ...json, documento: { ...json.documento, pdf: {} } } }], // documento.pdf.sha256 ausente
    ['ck_ejecuciones_operativas_sha256_documento_json', { json: { ...json, documento: { ...json.documento, pdf: { sha256: null } } } }], // documento.pdf.sha256 nulo
    ['ck_ejecuciones_operativas_sha256_json', { sha: SHA_OTRO, json: { ...json, documento: { ...json.documento, pdf: { sha256: SHA_OTRO } } } }], // la columna y documento coinciden; versiones no
    ['ck_ejecuciones_operativas_sha256_json', { json: { ...json, versiones: { ...json.versiones, pdfSha256: SHA_OTRO } } }], // versiones diverge de documento y de la columna
    ['ck_ejecuciones_operativas_sha256_json', { json: { ...json, versiones: { ...json.versiones, pdfSha256: undefined } } }], // versiones.pdfSha256 ausente
    ['ck_ejecuciones_operativas_sha256_json', { json: { ...json, versiones: { ...json.versiones, pdfSha256: null } } }], // versiones.pdfSha256 nulo
    ['ck_ejecuciones_operativas_version_json', { version: 'OTRA' }],
    ['ck_ejecuciones_operativas_estado_json', { estado: 'FALLIDA' }],
    ['ck_ejecuciones_operativas_prompt_json', { prompt: 'OTRO_PROMPT' }],
    ['ck_ejecuciones_operativas_esquema_json', { esquema: 'OTRO_ESQUEMA' }],
    ['ck_ejecuciones_operativas_textos_no_vacios', { familia: '  ' }],
    ['ck_ejecuciones_operativas_fechas', { creada: '2026-12-04T10:00:02Z', actualizada: '2026-12-04T10:00:01Z' }],
  ]
  for (const [restriccion, col] of casos) {
    await assert.rejects(insertar(json, col), (error) => (restriccion instanceof RegExp ? restriccion.test(error.message) : error.message.includes(restriccion)), String(restriccion))
  }
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { documento_id: D2 } }), 0)
})

pg('ejecuciones: el repositorio rechaza antes de persistir familia desconocida/no operativa, estado REVISADA, huella y empresa inconsistentes', async () => {
  const antes = await dbs.a.compras_ejecuciones_economicas_operativas.count()
  const intentos = [
    () => nuevaEjecucion(dbs.a, { contenido: contenidoEjecucion({ versiones: { instrucciones: 'PROMPT_INEXISTENTE', esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, pdfSha256: SHA } }) }),
    () => nuevaEjecucion(dbs.a, { sha: SHA.toUpperCase() }),
    () => nuevaEjecucion(dbs.a, { documentoId: 'no-uuid' }),
    // Huellas divergentes (ambas sintácticamente válidas), ausentes o nulas.
    () => nuevaEjecucion(dbs.a, { contenido: contenidoEjecucion({}, SHA_OTRO) }), // versiones.pdfSha256 ≠ documento.pdf.sha256
    () => nuevaEjecucion(dbs.a, { sha: SHA_OTRO, contenido: contenidoEjecucion({}, SHA) }),
    () => nuevaEjecucion(dbs.a, { contenido: contenidoEjecucion({ versiones: { instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } }) }),
    () => nuevaEjecucion(dbs.a, { contenido: contenidoEjecucion({ versiones: { instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, esquema: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, pdfSha256: null } }) }),
    () => dbs.a.$transaction((tx) => repo.crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: { id: D1, pdf: {} }, contenido: contenidoEjecucion() })),
    () => dbs.a.$transaction((tx) => repo.crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: { id: D1, pdf: { sha256: null } }, contenido: contenidoEjecucion() })),
  ]
  for (const intento of intentos) await assert.rejects(intento(), (e) => e.status === 422 || e.status === 400)
  const ejecucion = (await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 }))[0]
  await assert.rejects(completar(dbs.a, ejecucion, { estado: 'REVISADA' }), (e) => e.status === 422)
  // actualizar tampoco admite divergencias de huella (ambas válidas) ni su eliminación.
  await assert.rejects(completar(dbs.a, ejecucion, { versiones: { ...ejecucion.versiones, pdfSha256: SHA_OTRO } }), (e) => e.status === 422)
  await assert.rejects(completar(dbs.a, ejecucion, { documento: { ...ejecucion.documento, pdf: { ...ejecucion.documento.pdf, sha256: SHA_OTRO } } }), (e) => e.status === 422)
  await assert.rejects(completar(dbs.a, ejecucion, { versiones: { ...ejecucion.versiones, pdfSha256: undefined } }), (e) => e.status === 422)
  await assert.rejects(completar(dbs.a, ejecucion, { documento: { ...ejecucion.documento, id: D2 } }), (e) => e.status === 422)
  await assert.rejects(completar(dbs.a, ejecucion, { ejecucionId: '66666666-6666-4666-8666-666666666666' }), (e) => e.status === 422)
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count(), antes)
})

pg('ejecuciones: crear ignora los intentos de `contenido` de sustituir campos autoritativos y persiste JSON y columnas coherentes con UNA fecha', async () => {
  const OTRO = '99999999-9999-4999-8999-999999999999'
  en(8000)
  const creada = await nuevaEjecucion(dbs.a, {
    contenido: contenidoEjecucion({
      version: 'OTRA_VERSION', ejecucionId: OTRO, estado: 'COMPLETADA', creadaEn: '2020-01-01T00:00:00.000Z', actualizadaEn: '2021-01-01T00:00:00.000Z',
      empresaId: OTRO, documento: { id: D2, pdf: { sha256: SHA_OTRO } },
    }),
  })
  const fila = await dbs.a.compras_ejecuciones_economicas_operativas.findUnique({ where: { ejecucion_id: creada.ejecucionId } })
  assert.notEqual(creada.ejecucionId, OTRO)
  assert.equal(fila.documento_id, D1)
  assert.equal(fila.estado, 'INICIADA')
  assert.equal(fila.version_registro, 'LABORATORIO_IA_EJECUCION_1')
  assert.equal(fila.pdf_sha256, SHA)
  assert.equal(fila.contenido_json.empresaId, EMPRESA)
  assert.equal(fila.contenido_json.documento.id, D1)
  assert.equal(fila.contenido_json.estado, 'INICIADA')
  assert.equal(fila.created_at.toISOString(), fila.contenido_json.creadaEn)
  assert.equal(fila.updated_at.toISOString(), fila.contenido_json.actualizadaEn)
  assert.equal(fila.created_at.getTime(), fila.updated_at.getTime())
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { ejecucion_id: OTRO } }), 0)
})

pg('ejecuciones: la selección de la vigente es la COMPLETADA más reciente de la familia y el PDF; INICIADA, FALLIDA, otro PDF y updated_at no la desplazan', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas')
  const vigente = (extra = {}) => repo.obtenerVigente({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, pdfSha256: SHA, ...extra })
  assert.equal(await vigente(), null)

  en(1000); const e1 = await completar(dbs.a, await nuevaEjecucion(dbs.a))
  en(2000); const e2 = await completar(dbs.a, await nuevaEjecucion(dbs.a))
  assert.equal((await vigente()).ejecucionId, e2.ejecucionId, 'la COMPLETADA más reciente')

  en(3000); await nuevaEjecucion(dbs.a) // INICIADA más nueva
  en(3500); await completar(dbs.a, await nuevaEjecucion(dbs.a), { estado: 'FALLIDA', error: { codigo: 'X' } }) // FALLIDA más nueva
  assert.equal((await vigente()).ejecucionId, e2.ejecucionId, 'INICIADA y FALLIDA no desplazan a una COMPLETADA')

  en(4000); await completar(dbs.a, await nuevaEjecucion(dbs.a, { sha: SHA_OTRO })) // otro PDF más nuevo
  assert.equal((await vigente()).ejecucionId, e2.ejecucionId, 'otro PDF no desplaza')
  assert.equal((await vigente({ pdfSha256: SHA_OTRO })).documento.pdf.sha256, SHA_OTRO)
  assert.equal(await vigente({ familia: 'OTRA_FAMILIA' }), null, 'otra familia no coincide')

  // updated_at NO determina la vigencia: modificar la más antigua mucho después no la vuelve vigente.
  en(60000); await db_touch(e1)
  assert.equal((await vigente()).ejecucionId, e2.ejecucionId, 'updated_at no interviene')

  // La selección no valida ni retrocede: una COMPLETADA más nueva e inválida sigue siendo la vigente (la verificación posterior es del servicio).
  en(5000); const e3 = await completar(dbs.a, await nuevaEjecucion(dbs.a), { respuestaOriginal: null, validacion: { valida: false } })
  assert.equal((await vigente()).ejecucionId, e3.ejecucionId, 'sin retroceder a otra ejecución')
  assert.equal((await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 })).length, 6, 'el historial completo se conserva')
  const orden = (await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 })).map((e) => e.creadaEn)
  assert.deepEqual(orden, [...orden].sort().reverse(), 'listado de la más reciente a la más antigua por created_at')
  assert.ok(e1.ejecucionId)
})

const db_touch = (ejecucion) => completar(dbs.a, ejecucion, { nota: 'modificada tarde' })

pg('ejecuciones: ante fechas de creación idénticas no hay segunda clave de orden (la consulta ordena sólo por created_at)', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas')
  en(7000)
  const a = await completar(dbs.a, await nuevaEjecucion(dbs.a))
  const b = await completar(dbs.a, await nuevaEjecucion(dbs.a))
  assert.equal(a.creadaEn, b.creadaEn)
  consultasA.length = 0
  const elegida = await repo.obtenerVigente({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, pdfSha256: SHA })
  assert.ok([a.ejecucionId, b.ejecucionId].includes(elegida.ejecucionId))
  const sql = consultasA.find((q) => /compras_ejecuciones_economicas_operativas/.test(q) && /ORDER BY/.test(q))
  assert.match(sql, /ORDER BY [^,]*"created_at" DESC/)
  assert.doesNotMatch(sql, /ORDER BY [^]*?DESC\s*,/, 'sin desempate adicional')
  assert.doesNotMatch(sql.split('ORDER BY')[1], /updated_at/)
  assert.match(sql, /"estado" = \$|estado.*=/)
})

pg('transacciones: las escrituras usan el cliente transaccional recibido; un rollback no deja nada y el commit publica ambas escrituras a la vez', async () => {
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas')
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo')
  await assert.rejects(dbs.a.$transaction(async (tx) => {
    await matchingOperativoRepositorioPg.guardar({ tx, documentoId: D1, contenido: matchingDe(D1), fecha: new Date() })
    en(100); await repo.crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: { id: D1, pdf: { sha256: SHA } }, contenido: contenidoEjecucion() })
    assert.ok(await matchingOperativoRepositorioPg.obtener({ db: tx, documentoId: D1 }), 'visible dentro de la transacción')
    throw new Error('rollback inducido')
  }), /rollback inducido/)
  assert.equal(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }), null)
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count(), 0)
  await dbs.a.$transaction(async (tx) => {
    await matchingOperativoRepositorioPg.guardar({ tx, documentoId: D1, contenido: matchingDe(D1), fecha: new Date() })
    en(200); await repo.crear({ tx, empresaId: EMPRESA, usuarioId: null, documento: { id: D1, pdf: { sha256: SHA } }, contenido: contenidoEjecucion() })
  })
  assert.ok(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D1 }))
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count(), 1)
})

pg('ejecuciones: dos actualizaciones concurrentes de la misma ejecución se serializan (la fila se bloquea) y ninguna se pierde', async () => {
  const [ejecucion] = await repo.listar({ db: dbs.a, empresaId: EMPRESA, documentoId: D1 })
  const agregar = (clave) => dbs.a.$transaction((tx) => repo.actualizar({
    tx, empresaId: EMPRESA, documentoId: D1, ejecucionId: ejecucion.ejecucionId,
    cambios: (actual) => ({ decisiones: { ...actual.decisiones, [clave]: true } }),
  }))
  en(300)
  await Promise.all([agregar('a'), agregar('b'), agregar('c'), agregar('d')])
  const final = await repo.obtener({ db: dbs.a, empresaId: EMPRESA, documentoId: D1, ejecucionId: ejecucion.ejecucionId })
  assert.deepEqual(Object.keys(final.decisiones).sort(), ['a', 'b', 'c', 'd'])
})

pg('eliminación en cascada: borrar el documento elimina su matching y sus ejecuciones y conserva el aprendizaje por proveedor', async () => {
  const proveedor = await dbs.a.compras_proveedores.create({ data: { razon_social: 'Proveedor ficticio SA', cuit: '30111111112' } })
  await dbs.a.compras_articulos_mapeo_codigo_proveedor.create({ data: { proveedor_id: proveedor.id, codigo_proveedor: 'A-1', codigo_normalizado: 'A1', hfsql_articulos_id: 501, confirmado_por: USUARIO } })
  await dbs.a.compras_articulos_mapeo_descripcion_proveedor.create({ data: { proveedor_id: proveedor.id, descripcion_proveedor: 'Artículo uno', descripcion_normalizada: 'ARTICULO UNO', hfsql_articulos_id: 501, confirmado_por: USUARIO } })
  await dbs.a.compras_perfil_interpretacion_factura.create({ data: { proveedor_id: proveedor.id, categoria: 'FACTURA', version_contrato: 1, cuit: '30111111112', perfil_json: { ok: true }, hash_canonico: 'd'.repeat(64), documento_origen_id: D1 } })
  await dbs.a.compras_documentos.update({ where: { id: D1 }, data: { proveedor_id: proveedor.id } })
  await crearDocumento(dbs.a, '77777777-7777-4777-8777-777777777777')
  en(400); await nuevaEjecucion(dbs.a, { documentoId: '77777777-7777-4777-8777-777777777777' })

  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { documento_id: D1 } }), 1)
  await dbs.a.compras_documentos.delete({ where: { id: D1 } })
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { documento_id: D1 } }), 0)
  assert.equal(await dbs.a.compras_documentos_matching_operativo.count({ where: { documento_id: D1 } }), 0)
  assert.equal(await dbs.a.compras_ejecuciones_economicas_operativas.count({ where: { documento_id: '77777777-7777-4777-8777-777777777777' } }), 1, 'otro documento intacto')
  assert.equal(await dbs.a.compras_articulos_mapeo_codigo_proveedor.count({ where: { proveedor_id: proveedor.id } }), 1)
  assert.equal(await dbs.a.compras_articulos_mapeo_descripcion_proveedor.count({ where: { proveedor_id: proveedor.id } }), 1)
  assert.equal(await dbs.a.compras_perfil_interpretacion_factura.count({ where: { proveedor_id: proveedor.id } }), 1)
})

pg('aislamiento multiempresa: dos bases con el MISMO UUID de documento no se cruzan en lectura, escritura, selección ni borrado', async () => {
  for (const db of [dbs.a, dbs.b]) await crearDocumento(db, D3, SHA)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_ejecuciones_economicas_operativas WHERE documento_id = $1::uuid', D3)
  await dbs.a.$executeRawUnsafe('DELETE FROM compras_documentos_matching_operativo WHERE documento_id = $1::uuid', D3)
  const matchA = matchingDe(D3, { renglones: [{ numeroLinea: 1, articuloSesId: 111, matchingCorrecto: true }] })
  const matchB = matchingDe(D3, { renglones: [{ numeroLinea: 1, articuloSesId: 222, matchingCorrecto: true }] })
  await dbs.a.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D3, contenido: matchA, fecha: new Date('2026-12-04T11:00:00.000Z') }))
  assert.equal(await matchingOperativoRepositorioPg.obtener({ db: dbs.b, documentoId: D3 }), null, 'B no ve el matching de A')
  await dbs.b.$transaction((tx) => matchingOperativoRepositorioPg.guardar({ tx, documentoId: D3, contenido: matchB, fecha: new Date('2026-12-04T11:00:00.000Z') }))
  assert.deepEqual(await matchingOperativoRepositorioPg.obtener({ db: dbs.a, documentoId: D3 }), matchA)
  assert.deepEqual(await matchingOperativoRepositorioPg.obtener({ db: dbs.b, documentoId: D3 }), matchB)

  en(5000); const ea = await completar(dbs.a, await nuevaEjecucion(dbs.a, { documentoId: D3 }), { marca: 'A' })
  assert.deepEqual(await repo.listar({ db: dbs.b, empresaId: EMPRESA, documentoId: D3 }), [], 'B no ve las ejecuciones de A')
  en(6000); const eb = await completar(dbs.b, await nuevaEjecucion(dbs.b, { documentoId: D3 }), { marca: 'B' })
  const vigente = (db) => repo.obtenerVigente({ db, empresaId: EMPRESA, documentoId: D3, familia: FAMILIA_FISCAL_AUTONOMA_SIN_PACK, pdfSha256: SHA })
  assert.equal((await vigente(dbs.a)).marca, 'A')
  assert.equal((await vigente(dbs.b)).marca, 'B')
  await assert.rejects(repo.obtener({ db: dbs.b, empresaId: EMPRESA, documentoId: D3, ejecucionId: ea.ejecucionId }), (e) => e.status === 404)
  assert.ok(eb.ejecucionId !== ea.ejecucionId)

  await dbs.a.compras_documentos.delete({ where: { id: D3 } })
  assert.equal(await dbs.a.compras_documentos_matching_operativo.count({ where: { documento_id: D3 } }), 0)
  assert.deepEqual(await matchingOperativoRepositorioPg.obtener({ db: dbs.b, documentoId: D3 }), matchB, 'borrar en A no toca B')
  assert.equal((await vigente(dbs.b)).marca, 'B')
})
