// Concurrencia del mantenimiento por empresa sobre PostgreSQL real (documento 10, sección 19). Se activa con SES_MANTENIMIENTO_PG_REAL=1.
// Crea dos bases propias con nombre aleatorio y las elimina al terminar; no usa ninguna base existente.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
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

  // Backend real como en producción: DATABASE_URL apunta a una empresa y el control de estado se consulta periódicamente (HEALTHCHECK y frontend).
  test('/api/status no toma conexiones de empresa: confirmada, sigue sin conexiones y el respaldo mantiene su control', async (t) => {
    await limpiar()
    await empresa.$disconnect()
    const conexiones = async () => (await admin.$queryRawUnsafe('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1', BASE_EMP))[0].n
    const tokens = {}
    for (const [quien, usuario] of [['supervisor', await db.sesUsuario.findFirst({ where: { rol: 'ADMIN_SES' } })], ['ana', await db.sesUsuario.findUnique({ where: { id: usuarioId } })]]) {
      tokens[quien] = randomBytes(16).toString('hex')
      await db.sesSesion.create({ data: { tokenHash: createHash('sha256').update(tokens[quien]).digest('hex'), usuarioId: usuario.id, empresaId: usuario.empresaId, expiresAt: new Date(Date.now() + 3_600_000) } })
    }

    const puerto = await new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)) }) })
    const servidor = spawn(process.execPath, ['index.js'], { cwd: RAIZ, env: { ...process.env, DATABASE_URL: urlDe(BASE_EMP), SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), PORT: String(puerto), OPENAI_API_KEY: '' } })
    let salida = ''
    t.after(() => servidor.kill())
    await new Promise((resolve, reject) => {
      const leer = (dato) => { salida += dato; if (salida.includes('Servidor corriendo')) resolve() }
      servidor.stdout.on('data', leer)
      servidor.stderr.on('data', leer)
      servidor.once('exit', () => reject(new Error(salida)))
    })
    const url = `http://127.0.0.1:${puerto}/api`
    const pedir = (ruta, quien, opciones = {}) => fetch(url + ruta, { ...opciones, headers: quien ? { cookie: `ses_session=${tokens[quien]}`, 'content-type': 'application/json' } : {} })
    const estado = async () => {
      const respuesta = await pedir('/status')
      const cuerpo = await respuesta.json()
      assert.equal(respuesta.status, 200)
      assert.deepEqual({ ...cuerpo, runtime: undefined }, { ok: true, servicio: 'SES Compras API', estado: 'ACTIVO', database: { estado: 'ACTIVA' }, runtime: undefined })
    }

    for (let i = 0; i < 3; i += 1) await estado()
    assert.equal(await conexiones(), 0, 'el control de estado no conecta con la empresa')

    assert.equal((await pedir('/comprobantes/tipos', 'ana')).status, 200)
    assert.ok(await conexiones() > 0, 'la operación de la empresa sí abre su conexión')
    assert.equal((await pedir(`/admin/mantenimiento/${empresaId}`, 'supervisor', { method: 'POST', body: JSON.stringify({ avisoMinutos: 5 }) })).status, 200)
    await db.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000) } })
    assert.equal((await pedir(`/admin/mantenimiento/${empresaId}/confirmar`, 'supervisor', { method: 'POST' })).status, 200)
    for (let i = 0; i < 3; i += 1) await estado()
    await esperar(500)
    assert.equal(await conexiones(), 0, 'confirmada y consultado el estado: sin conexiones')

    // El control de los scripts sigue vigente: con una conexión ajena rechazan; sin ninguna, respaldan.
    const carpeta = mkdtempSync(join(tmpdir(), 'ses-mant-status-'))
    t.after(() => rmSync(carpeta, { recursive: true, force: true }))
    const BIN_WINDOWS = 'C:/Program Files/PostgreSQL/17/bin'
    const env = {
      ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlDe(BASE_EMP), SES_BACKUP_DIR: carpeta, SES_DOCUMENT_STORAGE_ROOT: carpeta,
      ...(process.env.SES_PG_BIN_DIR || !existsSync(BIN_WINDOWS) ? {} : { SES_PG_BIN_DIR: BIN_WINDOWS }),
    }
    const respaldar = () => ejecutarCLI('respaldar', ['--database', BASE_EMP], { env, rutaBackend: RAIZ, buscarEmpresa: async () => ({ id: empresaId, razonSocial: 'Simulada', cuit: '30000000001' }) })
    await empresa.$queryRaw`SELECT 1`
    const rechazado = await respaldar()
    assert.equal(rechazado.codigoSalida, 1)
    assert.match(rechazado.error, /conexión\(es\) activa/)
    await empresa.$disconnect()
    await esperar(500)
    const respaldado = await respaldar()
    assert.equal(respaldado.codigoSalida, 0, respaldado.error)
  })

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
