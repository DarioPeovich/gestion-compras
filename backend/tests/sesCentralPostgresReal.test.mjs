// SES Central y SES Compras como procesos separados sobre PostgreSQL real (documento 10, sección 20.6). Se activa con SES_CENTRAL_PG_REAL=1.
// Crea dos bases propias con nombre aleatorio y las elimina al terminar; WinDev es simulado. No usa ninguna base existente.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'
import { esCuitArgentinoValido } from '../src/utils/cuitArgentino.js'
import { generarPasswordHash } from '../src/utils/password.js'

const ACTIVA = process.env.SES_CENTRAL_PG_REAL === '1'
const RAIZ = join(import.meta.dirname, '..')
const CLAVE = 'clave-sintetica'
const ORIGEN = 'http://localhost:4199'

describe('SES Central independiente de SES Compras', { skip: !ACTIVA }, () => {
  const marca = `ses_central_${randomBytes(5).toString('hex')}`
  const BASE_GLOBAL = `${marca}_glo`
  const BASE_EMP = `${marca}_emp`
  const creadas = []
  const procesos = new Map()
  const usuariosWinDev = [1, 2].map((userID) => ({ userID, login: `w${userID}`, nombre: 'N', apellido: 'A', grupo: '', idExternal: '' }))
  let admin
  let db
  let winDev
  let urlWinDev
  let puertos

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
  const puertoLibre = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)) }) })

  const arrancar = async (nombre) => {
    const comunes = { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), SES_FRONTEND_ORIGINS: ORIGEN, OPENAI_API_KEY: '' }
    const [archivo, env] = nombre === 'compras'
      // NODE_ENV=production sirve el frontend compilado; la cookie sin Secure porque la prueba es por HTTP.
      ? ['index.js', { ...comunes, NODE_ENV: 'production', SES_AUTH_COOKIE_SECURE: 'false', DATABASE_URL: urlDe(BASE_EMP), PORT: String(puertos.compras) }]
      // DATABASE_URL vacía: SES Central no la necesita.
      : ['central.js', { ...comunes, NODE_ENV: 'production', SES_AUTH_COOKIE_SECURE: 'false', DATABASE_URL: '', SES_CENTRAL_PORT: String(puertos.central), SES_CENTRAL_ORIGINS: ORIGEN, SES_COMPRAS_URL: `http://127.0.0.1:${puertos.compras}` }]
    const proceso = spawn(process.execPath, [archivo], { cwd: RAIZ, env })
    let salida = ''
    await new Promise((resolve, reject) => {
      const leer = (dato) => { salida += dato; if (/corriendo en/.test(salida)) resolve() }
      proceso.stdout.on('data', leer)
      proceso.stderr.on('data', leer)
      proceso.once('exit', () => reject(new Error(salida)))
    })
    procesos.set(nombre, proceso)
  }
  const detener = async (nombre) => {
    const proceso = procesos.get(nombre)
    if (!proceso) return
    procesos.delete(nombre)
    await new Promise((resolve) => { proceso.removeAllListeners('exit'); proceso.once('exit', resolve); proceso.kill() })
  }

  const cookies = {}
  const pedir = async (servicio, ruta, { quien, method = 'GET', body } = {}) => {
    const respuesta = await fetch(`http://127.0.0.1:${puertos[servicio]}/api${ruta}`, {
      method,
      headers: { origin: ORIGEN, ...(cookies[quien] ? { cookie: cookies[quien] } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: respuesta.status, cuerpo: await respuesta.json(), cookie: respuesta.headers.get('set-cookie')?.split(';')[0] }
  }
  const ingresar = async (servicio, quien, login) => {
    const r = await pedir(servicio, '/auth/login', { method: 'POST', body: { login, password: CLAVE } })
    if (r.cookie) cookies[quien] = r.cookie
    return r
  }

  before(async () => {
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    for (const base of [BASE_GLOBAL, BASE_EMP]) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
      creadas.push(base)
    }
    migrar('prisma/global/schema.prisma', 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    migrar('prisma/schema.prisma', 'DATABASE_URL', BASE_EMP)
    const empresa = new PrismaClient({ datasources: { db: { url: urlDe(BASE_EMP) } } })
    await crearServicioParametros({ db: empresa }).inicializar()
    await empresa.$disconnect()
    db = new PrismaGlobalClient({ datasources: { db: { url: urlDe(BASE_GLOBAL) } } })
    await db.sesUsuario.upsert({ where: { login: 'Supervisor' }, update: {}, create: { login: 'Supervisor', rol: 'ADMIN_SES' } }).catch(() => {})
    await db.sesUsuario.updateMany({ where: { login: 'Supervisor' }, data: { passwordHash: await generarPasswordHash(CLAVE), activo: true } })
    winDev = createServer((req, res) => {
      let cuerpo = ''
      req.on('data', (parte) => { cuerpo += parte })
      req.on('end', () => {
        const escritura = /^\/apicompras\/usuarios\/(\d+)\/(vincular|desvincular)$/.exec(req.url)
        res.writeHead(200, { 'content-type': 'application/json' })
        if (req.url === '/apicompras/usuarios') return res.end(JSON.stringify({ ok: true, usuarios: usuariosWinDev }))
        if (escritura) {
          const usuario = usuariosWinDev.find((u) => u.userID === Number(escritura[1]))
          usuario.idExternal = escritura[2] === 'vincular' ? JSON.parse(cuerpo).idExternal : ''
          return res.end(JSON.stringify({ ok: true, estado: escritura[2] === 'vincular' ? 'VINCULADO' : 'DESVINCULADO' }))
        }
        res.end(JSON.stringify({ ok: true, ivaTipos: [], tipos: [] }))
      })
    })
    await new Promise((resolve) => winDev.listen(0, resolve))
    urlWinDev = `http://127.0.0.1:${winDev.address().port}`
    puertos = { compras: await puertoLibre(), central: await puertoLibre() }
  })

  after(async () => {
    for (const nombre of [...procesos.keys()]) await detener(nombre)
    winDev?.close()
    await db?.$disconnect()
    for (const base of creadas) await admin.$executeRawUnsafe(`DROP DATABASE "${base}" WITH (FORCE)`)
    await admin?.$disconnect()
  })

  test('ciclo completo: administrar sin Compras, delegar con Compras y seguir operando sin Central', async () => {
    await arrancar('central')
    assert.equal((await ingresar('central', 'supervisor', 'Supervisor')).status, 200)

    const cuit = Array.from({ length: 10 }, (_, d) => `3071111111${d}`).find(esCuitArgentinoValido)
    const alta = await pedir('central', '/admin/empresas', { quien: 'supervisor', method: 'POST', body: { razonSocial: 'Simulada', cuit, postgresDatabase: BASE_EMP, windevApiUrl: urlWinDev } })
    assert.ok(alta.status < 300, JSON.stringify(alta.cuerpo))
    const empresaId = alta.cuerpo.empresa.id
    const usuario = await pedir('central', '/admin/usuarios', { quien: 'supervisor', method: 'POST', body: { login: 'ana', password: CLAVE, empresaId, rol: 'ADMIN_EMPRESA', windevUserId: 1 } })
    assert.ok(usuario.status < 300 && usuario.cuerpo.usuario.activo, JSON.stringify(usuario.cuerpo))
    assert.equal((await pedir('central', '/admin/usuarios', { quien: 'supervisor' })).cuerpo.usuarios.filter((u) => u.login === 'ana').length, 1)
    for (const ruta of ['/admin/mantenimiento', `/admin/empresas/${empresaId}/parametros`]) {
      const r = await pedir('central', ruta, { quien: 'supervisor' })
      assert.equal(r.status, 503, ruta)
      assert.equal(r.cuerpo.code, 'COMPRAS_NO_DISPONIBLE')
    }
    assert.equal((await ingresar('central', 'ana', 'ana')).status, 200, 'el operador ingresa por Central aun sin Compras')
    assert.equal((await pedir('central', '/admin/empresas', { quien: 'ana' })).status, 403)
    assert.equal((await fetch(`http://127.0.0.1:${puertos.central}/compras/`, { headers: { accept: 'text/html', cookie: cookies.ana } })).status, 503)

    await arrancar('compras')
    assert.equal((await pedir('compras', '/auth/me', { quien: 'supervisor' })).status, 200, 'la sesión es la misma en ambos')
    // La misma sesión, sin segundo ingreso, directo y por el acceso único.
    assert.equal((await pedir('compras', '/comprobantes/tipos', { quien: 'ana' })).status, 200)
    const unico = (ruta, opciones = {}) => fetch(`http://127.0.0.1:${puertos.central}${ruta}`, { redirect: 'manual', ...opciones, headers: { cookie: cookies.ana, origin: ORIGEN, ...opciones.headers } })
    assert.equal((await unico('/compras/api/comprobantes/tipos')).status, 200)
    assert.equal((await (await unico('/compras/api/auth/contexto-empresa')).json()).empresa.razonSocial, 'Simulada')
    assert.equal((await unico('/compras/api/admin/empresas')).status, 403)
    const paginaCompras = await (await unico('/compras/proveedores', { headers: { accept: 'text/html' } })).text()
    const recurso = /src="(\/compras\/assets\/[^"]+\.js)"/.exec(paginaCompras)?.[1]
    assert.ok(recurso, paginaCompras)
    assert.match((await unico(recurso)).headers.get('content-type'), /javascript/)
    assert.match(await (await unico('/', { headers: { accept: 'text/html' } })).text(), /SES Central/)
    const directo = await fetch(`http://127.0.0.1:${puertos.compras}/captura`, { redirect: 'manual', headers: { accept: 'text/html' } })
    assert.equal(directo.headers.get('location'), '/compras/captura')
    assert.equal((await pedir('central', '/admin/empresas', { quien: 'ana' })).status, 403)
    const parametros = await pedir('central', `/admin/empresas/${empresaId}/parametros`, { quien: 'supervisor' })
    assert.equal(parametros.status, 200, JSON.stringify(parametros.cuerpo))
    assert.ok(parametros.cuerpo.parametros.length >= 2)

    assert.equal((await pedir('central', `/admin/mantenimiento/${empresaId}`, { quien: 'supervisor', method: 'POST', body: { avisoMinutos: 5 } })).status, 200)
    await db.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000) } })
    assert.equal((await pedir('compras', '/comprobantes/tipos', { quien: 'ana' })).status, 503)
    assert.equal((await pedir('central', `/admin/mantenimiento/${empresaId}/confirmar`, { quien: 'supervisor', method: 'POST', body: {} })).status, 200)
    assert.equal((await pedir('central', `/admin/mantenimiento/${empresaId}/habilitar`, { quien: 'supervisor', method: 'POST', body: {} })).status, 200)
    assert.equal((await pedir('compras', '/auth/me', { quien: 'ana' })).status, 401, 'habilitar cierra las sesiones de la empresa')
    assert.equal((await ingresar('central', 'ana', 'ana')).status, 200)
    assert.equal((await pedir('compras', '/comprobantes/tipos', { quien: 'ana' })).status, 200)

    await detener('central')
    assert.equal((await pedir('compras', '/comprobantes/tipos', { quien: 'ana' })).status, 200, 'Compras sigue operando sin Central')
  })
})
