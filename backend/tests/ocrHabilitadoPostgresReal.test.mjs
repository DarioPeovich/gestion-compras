import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { CLAVE_IVA_ALICUOTA_PREDETERMINADA, CLAVE_OCR_HABILITADO as CLAVE, ParametrosError } from '../src/domain/parametros/catalogoParametros.js'
import { crearObtenerContextoEmpresa } from '../src/controllers/auth.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { CODIGOS_OCR, crearExigirOcrHabilitado } from '../src/middleware/exigirOcrHabilitado.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Habilitación del OCR sobre PostgreSQL REAL (Etapa 3.2). Opt-in:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/ocrHabilitadoPostgresReal.test.mjs
// Crean y destruyen SÓLO dos bases descartables (ses_parametros_ocr_a con la migración, ses_parametros_ocr_b sin la tabla). Nunca tocan compras_dev,
// compras_e2e ni otra base existente.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = Object.freeze({ a: 'ses_parametros_ocr_a', b: 'ses_parametros_ocr_b' })
const SQL_MIGRACION = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261202000000_parametros_empresa', 'migration.sql'), 'utf8')
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)

let admin
const dbs = {}
const servicio = (db) => crearServicioParametros({ db, registrar: () => {} })
const barrera = crearExigirOcrHabilitado({ crearServicio: servicio, registrar: () => {} })
const pasar = (db) => new Promise((resolve) => { barrera({ prismaEmpresa: db }, {}, (error) => resolve(error)) })
const resultado = (error) => {
  if (!error) return { paso: true }
  const res = { status(c) { this.codigo = c; return this }, json(c) { this.cuerpo = c; return this } }
  errorHandler(error, {}, res, () => {})
  return { paso: false, status: res.codigo, code: res.cuerpo.code }
}

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) {
    assert.match(nombre, /^ses_parametros_ocr_[ab]$/)
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
    await admin.$executeRawUnsafe(`CREATE DATABASE "${nombre}"`)
  }
  dbs.a = clienteDe(BASES.a)
  dbs.b = clienteDe(BASES.b)
  await dbs.a.$executeRawUnsafe(SQL_MIGRACION)
})

after(async () => {
  if (!HABILITADO) return
  await Promise.all(Object.values(dbs).map((db) => db.$disconnect()))
  for (const nombre of Object.values(BASES)) await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${nombre}" WITH (FORCE)`)
  await admin.$disconnect()
})

pg('sin inicializar (parámetro ausente) el acceso se bloquea: 503 OCR_NO_VERIFICABLE (fail-closed)', async () => {
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: false, status: 503, code: CODIGOS_OCR.NO_VERIFICABLE })
})

pg('la inicialización crea ocr.habilitado = true como booleano JSONB y habilita el acceso', async () => {
  const informe = await servicio(dbs.a).inicializar()
  assert.ok(informe.creados.includes(CLAVE))
  const [fila] = await dbs.a.$queryRaw`SELECT valor::text AS texto, jsonb_typeof(valor) AS tipo FROM compras_parametros WHERE clave = ${CLAVE}`
  assert.deepEqual({ texto: fila.texto, tipo: fila.tipo }, { texto: 'true', tipo: 'boolean' })
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: true })
})

pg('deshabilitar (nivel SUPERVISOR) bloquea con 403 OCR_DESHABILITADO; reactivar lo vuelve a habilitar; cada cambio rige en la petición siguiente', async () => {
  const svc = servicio(dbs.a)
  const [parametro] = (await svc.listar()).filter((p) => p.clave === CLAVE)
  await svc.actualizar(CLAVE, false, parametro.version)
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: false, status: 403, code: CODIGOS_OCR.DESHABILITADO })
  const [apagado] = (await svc.listar()).filter((p) => p.clave === CLAVE)
  await svc.actualizar(CLAVE, true, apagado.version)
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: true })
})

pg('el nivel EMPRESA no puede ver ni modificar el parámetro (sólo SUPERVISOR)', async () => {
  const svc = servicio(dbs.a)
  const visibles = (await svc.listar({ niveles: ['EMPRESA'] })).map((p) => p.clave)
  assert.deepEqual(visibles, [CLAVE_IVA_ALICUOTA_PREDETERMINADA])
  await assert.rejects(svc.actualizar(CLAVE, false, new Date(), { niveles: ['EMPRESA'] }), (error) => error instanceof ParametrosError)
})

pg('deshabilitar no toca ninguna otra fila: el parámetro de IVA y el resto del almacén permanecen idénticos', async () => {
  const antes = await dbs.a.$queryRaw`SELECT clave, valor::text AS texto FROM compras_parametros WHERE clave <> ${CLAVE} ORDER BY clave`
  const svc = servicio(dbs.a)
  const [parametro] = (await svc.listar()).filter((p) => p.clave === CLAVE)
  await svc.actualizar(CLAVE, false, parametro.version)
  const despues = await dbs.a.$queryRaw`SELECT clave, valor::text AS texto FROM compras_parametros WHERE clave <> ${CLAVE} ORDER BY clave`
  assert.deepEqual(despues, antes)
  const [apagado] = (await svc.listar()).filter((p) => p.clave === CLAVE)
  await svc.actualizar(CLAVE, true, apagado.version)
})

pg('valor almacenado inválido (no booleano) → 503 fail-closed; fila eliminada → 503; restaurada → habilita', async () => {
  await dbs.a.$executeRawUnsafe(`UPDATE compras_parametros SET valor = '"si"'::jsonb WHERE clave = '${CLAVE}'`)
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: false, status: 503, code: CODIGOS_OCR.NO_VERIFICABLE })
  await dbs.a.$executeRawUnsafe(`DELETE FROM compras_parametros WHERE clave = '${CLAVE}'`)
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: false, status: 503, code: CODIGOS_OCR.NO_VERIFICABLE })
  await servicio(dbs.a).inicializar()
  assert.deepEqual(resultado(await pasar(dbs.a)), { paso: true })
})

pg('base sin la tabla de parámetros (migración no aplicada) → 503 fail-closed', async () => {
  assert.deepEqual(resultado(await pasar(dbs.b)), { paso: false, status: 503, code: CODIGOS_OCR.NO_VERIFICABLE })
})

pg('el contexto de la empresa entrega ocr.habilitado al frontend (true/false) y, sin la tabla, parametros null', async () => {
  const contexto = async (db) => {
    let cuerpo
    await crearObtenerContextoEmpresa({ obtenerPrisma: () => db, registrar: () => {} })({ contextoEmpresa: { empresaId: 'e', razonSocial: 'E', cuit: '1', postgresDatabase: 'x', windevApiUrl: 'http://x' } }, { json: (c) => { cuerpo = c } })
    return cuerpo
  }
  assert.equal((await contexto(dbs.a)).parametros[CLAVE], true)
  const svc = servicio(dbs.a)
  const [parametro] = (await svc.listar()).filter((p) => p.clave === CLAVE)
  await svc.actualizar(CLAVE, false, parametro.version)
  assert.equal((await contexto(dbs.a)).parametros[CLAVE], false)
  const sinTabla = await contexto(dbs.b)
  assert.equal(sinTabla.parametros, null)
  assert.ok(sinTabla.parametrosError)
})
