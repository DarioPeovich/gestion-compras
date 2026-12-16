// SES Central con dos instancias comerciales (A y B) como procesos separados, sobre PostgreSQL real (documento 10, secciones 20.6 a 20.8).
// Se activa con SES_CENTRAL_PG_REAL=1 y requiere el frontend compilado (cd frontend && npm run build).
// Crea tres bases propias con nombre aleatorio y las elimina al terminar; WinDev es simulado. No usa ninguna base existente.
// Cada instancia corre desde una copia del backend con su propio VERSION.json y su propio frontend, como dos paquetes de versiones distintas.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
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
const VERSIONES = { A: 'version-a', B: 'version-b' }

describe('SES Central con instancias comerciales A y B', { skip: !ACTIVA }, () => {
  const marca = `ses_central_${randomBytes(5).toString('hex')}`
  const BASE_GLOBAL = `${marca}_glo`
  const BASES_EMPRESA = { A: `${marca}_ea`, B: `${marca}_eb` }
  const creadas = []
  const procesos = new Map()
  const carpetas = []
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
  const ejecutarPrisma = (esquema, variable, base) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, esquema)], { cwd: RAIZ, env: { ...process.env, [variable]: urlDe(base) }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
  }
  const puertoLibre = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)) }) })

  // Un «paquete» de la instancia: el backend, su VERSION.json y su frontend (marcado para distinguirlos).
  const prepararPaquete = (id) => {
    const carpeta = mkdtempSync(join(tmpdir(), `ses-instancia-${id}-`))
    carpetas.push(carpeta)
    cpSync(RAIZ, join(carpeta, 'backend'), { recursive: true, filter: (origen) => !/[\\/](node_modules|generated|tests|\.env)([\\/]|$)/.test(origen.slice(RAIZ.length)) })
    for (const enlace of ['node_modules', 'generated']) symlinkSync(join(RAIZ, enlace), join(carpeta, 'backend', enlace), 'junction')
    writeFileSync(join(carpeta, 'VERSION.json'), JSON.stringify({ version: VERSIONES[id] }))
    cpSync(join(RAIZ, '..', 'frontend', 'dist'), join(carpeta, 'frontend', 'dist'), { recursive: true })
    const indice = join(carpeta, 'frontend', 'dist', 'index.html')
    writeFileSync(indice, `${readFileSync(indice, 'utf8')}<!-- frontend de la instancia ${id} -->`)
    return join(carpeta, 'backend')
  }

  const arrancar = async (nombre) => {
    const comunes = { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), SES_FRONTEND_ORIGINS: ORIGEN, OPENAI_API_KEY: '', NODE_ENV: 'production', SES_AUTH_COOKIE_SECURE: 'false' }
    const esCentral = nombre === 'central'
    const [directorio, archivo, env] = esCentral
      ? [RAIZ, 'central.js', { ...comunes, DATABASE_URL: '', SES_CENTRAL_PORT: String(puertos.central), SES_CENTRAL_ORIGINS: ORIGEN, SES_INSTANCIA_A_URL: `http://127.0.0.1:${puertos.A}`, SES_INSTANCIA_B_URL: `http://127.0.0.1:${puertos.B}` }]
      : [join(carpetas.find((c) => c.includes(`-${nombre}-`)), 'backend'), 'index.js', { ...comunes, DATABASE_URL: urlDe(BASES_EMPRESA[nombre]), PORT: String(puertos[nombre]), SES_INSTANCIA_ID: nombre }]
    const proceso = spawn(process.execPath, [archivo], { cwd: directorio, env })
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
  const llamar = async (puerto, ruta, { quien, method = 'GET', body, headers = {} } = {}) => {
    const respuesta = await fetch(`http://127.0.0.1:${puerto}${ruta}`, {
      method,
      redirect: 'manual',
      headers: { origin: ORIGEN, ...(cookies[quien] ? { cookie: cookies[quien] } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
    const texto = await respuesta.text()
    let cuerpo = null
    try { cuerpo = JSON.parse(texto) } catch { /* una pantalla */ }
    return { status: respuesta.status, cuerpo, texto, cookie: respuesta.headers.get('set-cookie')?.split(';')[0] }
  }
  const central = (ruta, opciones) => llamar(puertos.central, `/api${ruta}`, opciones)
  // Como lo hace el frontend de cada versión: con la suya en la cabecera.
  const compras = (instancia, quien, ruta, version = VERSIONES[instancia]) => llamar(puertos.central, `/compras/api${ruta}`, { quien, headers: version ? { 'x-ses-version': version } : {} })
  const directo = (instancia, quien, ruta) => llamar(puertos[instancia], `/api${ruta}`, { quien, headers: { 'x-ses-version': VERSIONES[instancia] } })
  const pantalla = (quien, ruta) => llamar(puertos.central, ruta, { quien, headers: { accept: 'text/html' } })
  const ingresar = async (quien, login) => {
    const r = await central('/auth/login', { method: 'POST', body: { login, password: CLAVE } })
    if (r.cookie) cookies[quien] = r.cookie
    return r
  }

  before(async () => {
    assert.ok(existsSync(join(RAIZ, '..', 'frontend', 'dist', 'index.html')), 'Falta el frontend compilado: cd frontend && npm run build')
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    for (const base of [BASE_GLOBAL, ...Object.values(BASES_EMPRESA)]) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
      creadas.push(base)
    }
    ejecutarPrisma('prisma/global/schema.prisma', 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    for (const base of Object.values(BASES_EMPRESA)) {
      ejecutarPrisma('prisma/schema.prisma', 'DATABASE_URL', base)
      const empresa = new PrismaClient({ datasources: { db: { url: urlDe(base) } } })
      await crearServicioParametros({ db: empresa }).inicializar()
      await empresa.$disconnect()
    }
    db = new PrismaGlobalClient({ datasources: { db: { url: urlDe(BASE_GLOBAL) } } })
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
    puertos = { A: await puertoLibre(), B: await puertoLibre(), central: await puertoLibre() }
    prepararPaquete('A')
    prepararPaquete('B')
  })

  after(async () => {
    for (const nombre of [...procesos.keys()]) await detener(nombre)
    winDev?.close()
    await db?.$disconnect()
    for (const base of creadas) await admin.$executeRawUnsafe(`DROP DATABASE "${base}" WITH (FORCE)`)
    await admin?.$disconnect()
    for (const carpeta of carpetas) {
      for (const enlace of ['node_modules', 'generated']) { try { unlinkSync(join(carpeta, 'backend', enlace)) } catch { /* ya no está */ } }
      rmSync(carpeta, { recursive: true, force: true })
    }
  })

  test('dos versiones coexisten: cada empresa va a su instancia y una no afecta a la otra ni a Central', async () => {
    await arrancar('central')
    assert.equal((await ingresar('supervisor', 'Supervisor')).status, 200)
    const cuit = (inicio) => Array.from({ length: 10 }, (_, d) => `${inicio}${d}`).find(esCuitArgentinoValido)
    const alta = async (razonSocial, inicio, base) => {
      const r = await central('/admin/empresas', { quien: 'supervisor', method: 'POST', body: { razonSocial, cuit: cuit(inicio), postgresDatabase: base, windevApiUrl: urlWinDev } })
      assert.ok(r.status < 300, r.texto)
      return r.cuerpo.empresa.id
    }
    const empresaA = await alta('Alfa', '3071111111', BASES_EMPRESA.A)
    const empresaB = await alta('Beta', '3072222222', BASES_EMPRESA.B)
    assert.equal(await db.sesEmpresa.count({ where: { instanciaId: 'A' } }), 2, 'las empresas nuevas y las existentes quedan en A')

    // Asignación controlada: sólo inactiva y sólo con --execute.
    const asignar = (...extra) => spawnSync(process.execPath, ['scripts/asignarInstancia.mjs', '--empresa', empresaB, '--instancia', 'B', ...extra], { cwd: RAIZ, env: { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL) }, encoding: 'utf8' })
    assert.notEqual(asignar('--execute').status, 0, 'con la empresa activa no asigna')
    await db.sesEmpresa.update({ where: { id: empresaB }, data: { activa: false } })
    assert.equal(asignar().status, 0)
    assert.equal((await db.sesEmpresa.findUnique({ where: { id: empresaB } })).instanciaId, 'A', 'sin --execute no cambia')
    assert.equal(asignar('--execute').status, 0)
    await db.sesEmpresa.update({ where: { id: empresaB }, data: { activa: true } })
    assert.equal((await db.sesEmpresa.findUnique({ where: { id: empresaB } })).instanciaId, 'B')

    for (const [login, empresaId, windevUserId] of [['ana', empresaA, 1], ['beto', empresaB, 2]]) {
      const r = await central('/admin/usuarios', { quien: 'supervisor', method: 'POST', body: { login, password: CLAVE, empresaId, rol: 'ADMIN_EMPRESA', windevUserId } })
      assert.ok(r.status < 300 && r.cuerpo.usuario.activo, r.texto)
    }

    // Con las instancias detenidas Central administra e informa; las empresas de ninguna instancia se pueden operar.
    assert.equal((await central('/admin/mantenimiento', { quien: 'supervisor' })).cuerpo.code, 'COMPRAS_NO_DISPONIBLE')
    assert.equal((await ingresar('ana', 'ana')).status, 200)
    assert.equal((await ingresar('beto', 'beto')).status, 200)
    assert.equal((await pantalla('ana', '/compras/')).status, 503)

    await arrancar('A')
    await arrancar('B')

    // Frontend y backend de la misma versión: cada empresa recibe la pantalla de su instancia.
    assert.match((await pantalla('ana', '/compras/proveedores')).texto, /instancia A/)
    assert.match((await pantalla('beto', '/compras/proveedores')).texto, /instancia B/)
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 200)
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 200)
    assert.equal((await compras('A', 'ana', '/auth/contexto-empresa')).cuerpo.empresa.razonSocial, 'Alfa')
    assert.equal((await compras('B', 'beto', '/auth/contexto-empresa')).cuerpo.empresa.razonSocial, 'Beta')

    // Pestañas antiguas o de otra versión: rechazadas por el backend, también al llegar a una instancia que no les corresponde.
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos', VERSIONES.B)).cuerpo.code, 'FRONTEND_INCOMPATIBLE')
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos', VERSIONES.A)).status, 409)
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos', null)).status, 409)
    assert.equal((await directo('B', 'ana', '/comprobantes/tipos')).cuerpo.code, 'INSTANCIA_INCORRECTA')
    assert.equal((await directo('A', 'beto', '/comprobantes/tipos')).cuerpo.code, 'INSTANCIA_INCORRECTA')
    assert.equal((await directo('A', 'ana', '/comprobantes/tipos')).status, 200)

    // Una instancia ajena no opera sobre la empresa: ni parámetros ni mantenimiento (ni siquiera confirma que esté lista), aunque le lleguen directo.
    cookies.supervisorA = cookies.supervisor
    for (const [instancia, empresa] of [['A', empresaB], ['B', empresaA]]) {
      for (const [metodo, ruta] of [['GET', `/admin/empresas/${empresa}/parametros`], ['POST', `/admin/mantenimiento/${empresa}/confirmar`], ['POST', `/admin/mantenimiento/${empresa}`], ['DELETE', `/admin/mantenimiento/${empresa}`]]) {
        const r = await llamar(puertos[instancia], `/api${ruta}`, { quien: 'supervisor', method: metodo, body: metodo === 'POST' ? { avisoMinutos: 5 } : undefined, headers: { 'x-ses-version': VERSIONES[instancia] } })
        assert.deepEqual([r.status, r.cuerpo?.code], [403, 'INSTANCIA_INCORRECTA'], `${instancia} ${metodo} ${ruta}`)
      }
    }
    assert.equal((await db.sesEmpresa.findUnique({ where: { id: empresaB } })).mantenimientoBloqueoDesde, null, 'la instancia ajena no tocó la empresa')

    // Funciones del Supervisor: no para las empresas.
    assert.equal((await compras('B', 'beto', '/admin/empresas')).status, 403)
    assert.equal((await central('/admin/empresas', { quien: 'beto' })).status, 403)
    assert.equal((await pantalla('supervisor', '/compras/')).status, 302)

    // Parámetros y mantenimiento: en la instancia de cada empresa.
    assert.equal((await central(`/admin/empresas/${empresaB}/parametros`, { quien: 'supervisor' })).status, 200)
    const lista = (await central('/admin/mantenimiento', { quien: 'supervisor' })).cuerpo.empresas
    assert.deepEqual(lista.map((e) => [e.razonSocial, e.instanciaId, e.estado]), [['Alfa', 'A', 'NINGUNO'], ['Beta', 'B', 'NINGUNO']])
    assert.equal((await central(`/admin/mantenimiento/${empresaB}`, { quien: 'supervisor', method: 'POST', body: { avisoMinutos: 5 } })).status, 200)
    await db.sesEmpresa.update({ where: { id: empresaB }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000) } })
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 503, 'B bloquea a su empresa')
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 200, 'sin afectar a la de A')
    assert.equal((await central(`/admin/mantenimiento/${empresaB}/confirmar`, { quien: 'supervisor', method: 'POST', body: {} })).status, 200)
    assert.equal((await central(`/admin/mantenimiento/${empresaB}/habilitar`, { quien: 'supervisor', method: 'POST', body: {} })).status, 200)
    assert.equal((await compras('B', 'beto', '/auth/me')).status, 401, 'habilitar cierra las sesiones de la empresa')
    assert.equal((await ingresar('beto', 'beto')).status, 200)

    // Si A cae: B y Central siguen; las empresas de A figuran no disponibles.
    await detener('A')
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 200)
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 503)
    assert.equal((await central(`/admin/empresas/${empresaB}/parametros`, { quien: 'supervisor' })).status, 200)
    assert.equal((await central(`/admin/empresas/${empresaA}/parametros`, { quien: 'supervisor' })).status, 503)
    assert.deepEqual((await central('/admin/mantenimiento', { quien: 'supervisor' })).cuerpo.empresas.map((e) => [e.razonSocial, e.estado]), [['Alfa', 'NO_DISPONIBLE'], ['Beta', 'NINGUNO']])
    assert.equal((await central('/admin/empresas', { quien: 'supervisor' })).status, 200)

    // Y a la inversa, con A de vuelta y B detenida.
    await arrancar('A')
    await detener('B')
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 200, 'A vuelve sin reiniciar Central ni perder la sesión')
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 503)
  })
})
