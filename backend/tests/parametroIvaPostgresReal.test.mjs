import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { after, before } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { CATALOGO_PARAMETROS, CLAVE_IVA_ALICUOTA_PREDETERMINADA as CLAVE, CODIGOS_PARAMETROS as C, ParametrosError } from '../src/domain/parametros/catalogoParametros.js'
import { crearObtenerContextoEmpresa } from '../src/controllers/auth.controller.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'

// Parámetro de IVA predeterminado sobre PostgreSQL REAL (Etapa 3.1). Opt-in, igual que las demás pruebas de parámetros:
//   $env:SES_PARAMETROS_PG_REAL='1'; node --env-file=.env --test tests/parametroIvaPostgresReal.test.mjs
// Crean y destruyen SÓLO dos bases descartables (ses_parametros_iva_a con la migración, ses_parametros_iva_b sin la tabla). El catálogo de IVA es un doble.

const HABILITADO = process.env.SES_PARAMETROS_PG_REAL === '1' && Boolean(process.env.DATABASE_URL)
const BASES = Object.freeze({ a: 'ses_parametros_iva_a', b: 'ses_parametros_iva_b' })
const SQL_MIGRACION = readFileSync(join(import.meta.dirname, '..', 'prisma', 'migrations', '20261202000000_parametros_empresa', 'migration.sql'), 'utf8')
const urlDe = (nombre) => { const url = new URL(process.env.DATABASE_URL); url.pathname = `/${nombre}`; return url.toString() }
const clienteDe = (nombre) => new PrismaClient({ datasources: { db: { url: urlDe(nombre) } } })
const pg = (nombre, fn) => test(nombre, { skip: !HABILITADO && 'requiere SES_PARAMETROS_PG_REAL=1 y DATABASE_URL' }, fn)

let admin
const dbs = {}
const opciones = (porcentajes) => async () => porcentajes
const servicio = (db, resolverOpciones) => crearServicioParametros({ db, resolverOpciones, registrar: () => {} })

before(async () => {
  if (!HABILITADO) return
  admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  for (const nombre of Object.values(BASES)) {
    assert.match(nombre, /^ses_parametros_iva_[ab]$/)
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

pg('la inicialización con el catálogo REAL crea el parámetro con "21" como texto JSONB y es idempotente', async () => {
  const informe = await servicio(dbs.a).inicializar()
  assert.deepEqual(informe.creados, [CLAVE, 'ocr.habilitado'])
  const [fila] = await dbs.a.$queryRaw`SELECT valor::text AS texto, jsonb_typeof(valor) AS tipo FROM compras_parametros WHERE clave = ${CLAVE}`
  assert.deepEqual({ texto: fila.texto, tipo: fila.tipo }, { texto: '"21"', tipo: 'string' })
  assert.deepEqual((await servicio(dbs.a).inicializar()).creados, [])
  assert.equal(CATALOGO_PARAMETROS.definiciones.length, 2)
})

pg('la verificación (sólo lectura) reconoce el parámetro real como consistente', async () => {
  const informe = await servicio(dbs.a).verificar()
  assert.equal(informe.consistente, true)
})

pg('listar, actualizar y valores vigentes sobre la base real, con el catálogo de IVA simulado', async () => {
  const svc = servicio(dbs.a, opciones(['0', '10.5', '21', '27']))
  const [parametro] = await svc.listar()
  assert.deepEqual(parametro.opciones, ['0', '10.5', '21', '27'])
  assert.equal(parametro.valor, '21')
  await assert.rejects(svc.actualizar(CLAVE, '5', parametro.version), (e) => e instanceof ParametrosError && e.code === C.VALOR_INVALIDO)
  await assert.rejects(servicio(dbs.a).actualizar(CLAVE, '10.5', parametro.version), (e) => e.code === C.OPCIONES_NO_DISPONIBLES)
  assert.deepEqual(await svc.valoresVigentes(), { [CLAVE]: '21', 'ocr.habilitado': true })
  const guardado = await svc.actualizar(CLAVE, '10.5', parametro.version)
  assert.equal(guardado.valor, '10.5')
  assert.deepEqual(await svc.valoresVigentes(), { [CLAVE]: '10.5', 'ocr.habilitado': true })
  await assert.rejects(svc.actualizar(CLAVE, '27', parametro.version), (e) => e.code === C.MODIFICADO, 'versión vieja: conflicto')
})

pg('un valor guardado que ya no está en el catálogo de IVA se informa y NO se reemplaza', async () => {
  const [antes] = await servicio(dbs.a, opciones(['0', '21'])).listar()
  assert.equal(antes.valor, '10.5')
  assert.equal(antes.fueraDeOpciones, true)
  assert.equal((await servicio(dbs.a).valoresVigentes())[CLAVE], '10.5')
})

pg('contexto de la empresa sobre la base real: con tabla entrega los valores; sin la migración no falla y marca los parámetros no disponibles', async () => {
  const empresa = { empresaId: 'e1', razonSocial: 'E', cuit: '30', windevApiUrl: 'http://e.test' }
  const responder = async (postgresDatabase) => {
    let cuerpo
    const manejador = crearObtenerContextoEmpresa({ obtenerPrisma: (nombre) => dbs[nombre === BASES.a ? 'a' : 'b'], registrar: () => {} })
    await manejador({ contextoEmpresa: { ...empresa, postgresDatabase } }, { json: (valor) => { cuerpo = valor } })
    return cuerpo
  }
  const conTabla = await responder(BASES.a)
  assert.deepEqual(conTabla.parametros, { [CLAVE]: '10.5', 'ocr.habilitado': true })
  const sinTabla = await responder(BASES.b)
  assert.equal(sinTabla.parametros, null)
  assert.equal(sinTabla.parametrosError, C.ALMACEN_NO_DISPONIBLE)
})

pg('un valor almacenado inválido (por ejemplo, número en lugar de texto canónico) no se entrega como vigente', async () => {
  await dbs.a.$executeRawUnsafe(`UPDATE compras_parametros SET valor = '21'::jsonb WHERE clave = '${CLAVE}'`)
  assert.deepEqual(await servicio(dbs.a).valoresVigentes(), { 'ocr.habilitado': true })
  const [parametro] = await servicio(dbs.a, opciones(['21'])).listar()
  assert.equal(parametro.estado, 'INVALIDO')
})
