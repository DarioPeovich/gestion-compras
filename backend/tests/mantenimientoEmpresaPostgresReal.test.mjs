// Concurrencia del mantenimiento por empresa sobre PostgreSQL real (documento 10, sección 19). Se activa con SES_MANTENIMIENTO_PG_REAL=1.
// Crea dos bases propias con nombre aleatorio y las elimina al terminar; no usa ninguna base existente.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { iniciarSesion } from '../src/services/authService.js'
import { crearServicioMantenimiento } from '../src/services/mantenimientoEmpresaService.js'
import { generarPasswordHash } from '../src/utils/password.js'

const ACTIVA = process.env.SES_MANTENIMIENTO_PG_REAL === '1'
const RAIZ = join(import.meta.dirname, '..')
const CLAVE = 'clave-sintetica'
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const puerta = () => { let abrir; const cerrada = new Promise((resolve) => { abrir = resolve }); return { cerrada, abrir } }

describe('mantenimiento por empresa: concurrencia en PostgreSQL real', { skip: !ACTIVA }, () => {
  const marca = `ses_mant_${randomBytes(5).toString('hex')}`
  const BASE_GLOBAL = `${marca}_glo`
  const BASE_EMP = `${marca}_emp`
  const creadas = []
  let admin
  let db
  let empresa
  let empresaId
  let usuarioId

  const urlDe = (base) => {
    process.loadEnvFile(join(RAIZ, '.env'))
    const url = new URL(process.env.DATABASE_URL)
    url.pathname = `/${base}`
    return url.toString()
  }
  const migrar = (esquema, variable, base) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, esquema)], { cwd: RAIZ, env: { ...process.env, [variable]: urlDe(base) }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
  }

  before(async () => {
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    for (const base of [BASE_GLOBAL, BASE_EMP]) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`) // si ya existiera falla: nunca se pisa ni se registra para borrar
      creadas.push(base)
    }
    migrar('prisma/global/schema.prisma', 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    migrar('prisma/schema.prisma', 'DATABASE_URL', BASE_EMP)
    db = new PrismaGlobalClient({ datasources: { db: { url: urlDe(BASE_GLOBAL) } } })
    empresa = new PrismaClient({ datasources: { db: { url: urlDe(BASE_EMP) } } })
    empresaId = (await db.sesEmpresa.create({ data: { razonSocial: 'Simulada', cuit: '30000000001', postgresDatabase: BASE_EMP, windevApiUrl: 'http://windev.test' } })).id
    usuarioId = (await db.sesUsuario.create({ data: { login: 'ana', rol: 'USUARIO', empresaId, windevUserId: 1, passwordHash: await generarPasswordHash(CLAVE) } })).id
  })

  after(async () => {
    await db?.$disconnect()
    await empresa?.$disconnect()
    for (const base of creadas) await admin.$executeRawUnsafe(`DROP DATABASE "${base}" WITH (FORCE)`)
    await admin?.$disconnect()
  })

  const limpiar = async () => {
    await db.sesSesion.deleteMany({})
    await db.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: null, mantenimientoListoEn: null } })
    await empresa.compras_reservas_documento.deleteMany({})
  }
  const winDev = (durante = async () => {}) => async () => {
    await durante()
    return { ok: true, status: 200, json: async () => ({ ok: true, usuarios: [{ userID: 1, login: 'ana', idExternal: usuarioId }] }), text: async () => JSON.stringify({ ok: true, usuarios: [{ userID: 1, login: 'ana', idExternal: usuarioId }] }) }
  }
  const ingresar = (fetchImpl) => iniciarSesion({ login: 'ana', password: CLAVE }, { db, fetchImpl })
  // El aviso queda vencido de inmediato para poder confirmar sin esperar.
  const servicio = ({ base = db, obtenerPrisma = () => empresa } = {}) => crearServicioMantenimiento({ db: base, obtenerPrisma, desconectar: async () => {}, registro: { contar: () => 0, listar: () => [] } })
  const cicloListo = async () => {
    await db.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000), mantenimientoListoEn: null } })
    await servicio().confirmar(empresaId)
  }
  const reservar = (documentoId) => empresa.$executeRawUnsafe(
    `INSERT INTO compras_reservas_documento (documento_id, token, instancia_id, usuario_id, login, adquirida_en, renovada_en, vence_en, version)
     VALUES ($1::uuid, 't', 'i', $2::uuid, 'ana', clock_timestamp(), clock_timestamp(), clock_timestamp() + interval '30 minutes', 1)`,
    documentoId, usuarioId,
  )

  test('ingreso normal: crea la sesión', async () => {
    await limpiar()
    assert.ok((await ingresar(winDev())).token)
    assert.equal(await db.sesSesion.count(), 1)
  })

  test('anuncio mientras el ingreso espera a WinDev: no se crea la sesión', async () => {
    await limpiar()
    const anunciar = () => servicio().anunciar(empresaId, { avisoMinutos: 5 })
    await assert.rejects(ingresar(winDev(anunciar)), (e) => e.code === 'EMPRESA_EN_MANTENIMIENTO' && e.status === 409)
    assert.equal(await db.sesSesion.count(), 0)
  })

  test('anuncio todavía sin confirmar en la base al crear la sesión: el ingreso espera y lo respeta', async () => {
    await limpiar()
    const anuncio = puerta()
    const tomada = puerta()
    const escribiendo = db.$transaction(async (tx) => {
      await tx.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: new Date(Date.now() + 300_000) } })
      tomada.abrir()
      await anuncio.cerrada
    }, { timeout: 20_000 })
    await tomada.cerrada
    let terminado = false
    const ingreso = ingresar(winDev()).then(() => 'sesión creada', (e) => e.code).finally(() => { terminado = true })
    await esperar(700)
    assert.equal(terminado, false, 'el ingreso espera a que el anuncio se confirme')
    anuncio.abrir()
    await escribiendo
    assert.equal(await ingreso, 'EMPRESA_EN_MANTENIMIENTO')
    assert.equal(await db.sesSesion.count(), 0)
  })

  test('dos habilitaciones simultáneas: una sola actúa; la otra no toca nada', async () => {
    await limpiar()
    await reservar('33333333-3333-4333-8333-333333333333')
    await ingresar(winDev())
    await cicloListo()
    const borrado = puerta()
    const enBorrado = puerta()
    // La primera habilitación se detiene justo antes de borrar las reservas, con la fila de la empresa tomada.
    const lenta = () => ({
      $queryRaw: (...x) => empresa.$queryRaw(...x),
      compras_reservas_documento: { deleteMany: async (x) => { enBorrado.abrir(); await borrado.cerrada; return empresa.compras_reservas_documento.deleteMany(x) } },
    })
    const primera = servicio({ obtenerPrisma: lenta }).habilitar(empresaId)
    await enBorrado.cerrada
    const segunda = servicio().habilitar(empresaId).then(() => 'habilitó', (e) => e.message)
    await esperar(700)
    await assert.rejects(servicio().anunciar(empresaId, { avisoMinutos: 5 }), /ya tiene un mantenimiento/)
    borrado.abrir()
    const resultado = await primera
    assert.deepEqual([resultado.estado, resultado.reservasLiberadas, resultado.sesionesRevocadas], ['NINGUNO', 1, 1])
    assert.match(await segunda, /ya fue habilitada/)
  })

  for (const confirmado of [false, true]) {
    test(`habilitación atrasada frente a un ciclo posterior ${confirmado ? 'ya confirmado' : 'recién anunciado'}: no afecta reservas, sesiones ni estado`, async () => {
      await limpiar()
      await cicloListo()
      const leido = puerta()
      const seguir = puerta()
      // Lee el ciclo anterior y queda detenida antes de actuar.
      const atrasada = servicio({ base: {
        $transaction: (...x) => db.$transaction(...x),
        sesEmpresa: { findUnique: async (x) => { const fila = await db.sesEmpresa.findUnique(x); leido.abrir(); await seguir.cerrada; return fila } },
      } }).habilitar(empresaId).then(() => 'habilitó', (e) => e.message)
      await leido.cerrada
      await servicio().habilitar(empresaId)
      await reservar('44444444-4444-4444-8444-444444444444')
      await ingresar(winDev())
      await (confirmado ? cicloListo() : servicio().anunciar(empresaId, { avisoMinutos: 5 }))
      const antes = await db.sesEmpresa.findUnique({ where: { id: empresaId } })
      seguir.abrir()
      assert.match(await atrasada, /ya fue habilitada|cambió/)
      assert.equal(await empresa.compras_reservas_documento.count(), 1)
      assert.equal(await db.sesSesion.count({ where: { revokedAt: null } }), 1)
      assert.deepEqual(await db.sesEmpresa.findUnique({ where: { id: empresaId } }), antes)
    })
  }

  test('si el borrado de reservas falla, la empresa sigue lista y las sesiones vigentes', async () => {
    await limpiar()
    await ingresar(winDev())
    await cicloListo()
    const rota = () => ({ $queryRaw: (...x) => empresa.$queryRaw(...x), compras_reservas_documento: { deleteMany: async () => { throw new Error('base no disponible') } } })
    await assert.rejects(servicio({ obtenerPrisma: rota }).habilitar(empresaId), /base no disponible/)
    assert.equal((await servicio().consultar(empresaId)).estado, 'LISTO')
    assert.equal(await db.sesSesion.count({ where: { revokedAt: null } }), 1)
  })
})
