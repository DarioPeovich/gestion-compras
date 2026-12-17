// SES Central con dos instancias comerciales (A y B) como procesos separados, sobre PostgreSQL real (documento 10, secciones 20.6 a 20.9).
// Se activa con SES_CENTRAL_PG_REAL=1 y requiere el frontend compilado (cd frontend && npm run build).
// Crea tres bases propias con nombre aleatorio y las elimina al terminar; WinDev es simulado. No usa ninguna base existente.
// Cada instancia corre desde una copia del backend con su propio VERSION.json y su propio frontend, como dos paquetes de versiones distintas.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync, readdirSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { CLAVE_IVA_ALICUOTA_PREDETERMINADA, CLAVE_OCR_HABILITADO } from '../src/domain/parametros/catalogoParametros.js'
import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { crearServicioMantenimiento, estadoMantenimiento } from '../src/services/mantenimientoEmpresaService.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'
import { trasladarEmpresa, verificarBaseActualizada } from '../src/services/trasladoEmpresaService.js'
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
  let empresaA
  let empresaB
  let almacen
  let respaldos
  const BIN_WINDOWS = 'C:\\Program Files\\PostgreSQL\\17\\bin'
  const paquete = (id) => join(carpetas.find((c) => c.includes(`-${id}-`)), 'backend')
  const entornoMantenimiento = () => ({
    ...process.env,
    ...(process.env.SES_PG_BIN_DIR || !existsSync(BIN_WINDOWS) ? {} : { SES_PG_BIN_DIR: BIN_WINDOWS }),
    SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlDe(BASES_EMPRESA.A), SES_PG_ADMIN_URL: urlDe('postgres'),
    SES_BACKUP_DIR: respaldos, SES_DOCUMENT_STORAGE_ROOT: almacen,
    SES_INSTANCIA_A_URL: `http://127.0.0.1:${puertos.A}`, SES_INSTANCIA_B_URL: `http://127.0.0.1:${puertos.B}`,
  })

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
    const comunes = { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), SES_FRONTEND_ORIGINS: ORIGEN, OPENAI_API_KEY: '', NODE_ENV: 'production', SES_AUTH_COOKIE_SECURE: 'false', SES_DOCUMENT_STORAGE_ROOT: almacen }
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
    almacen = mkdtempSync(join(tmpdir(), 'ses-almacen-'))
    respaldos = mkdtempSync(join(tmpdir(), 'ses-respaldos-'))
    carpetas.push(almacen, respaldos)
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
    empresaA = await alta('Alfa', '3071111111', BASES_EMPRESA.A)
    empresaB = await alta('Beta', '3072222222', BASES_EMPRESA.B)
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

  test('actualización individual: Alfa pasa a B con su base actualizada y en mantenimiento; Beta no se ve afectada', async (t) => {
    const backendA = paquete('A')
    const backendB = paquete('B')
    const base = BASES_EMPRESA.A
    // La versión B trae una migración nueva; y una segunda que falla, para probar el procedimiento ante una actualización incompleta.
    const migracion = (nombre, sql) => {
      const carpeta = join(backendB, 'prisma', 'migrations', nombre)
      mkdirSync(carpeta)
      writeFileSync(join(carpeta, 'migration.sql'), sql)
      return carpeta
    }
    migracion('29990101000000_prueba_traslado', 'CREATE TABLE prueba_traslado (id INTEGER);')
    const rota = migracion('29990101000001_prueba_falla', 'SELECT 1/0;')
    await arrancar('B')
    // Desde 4B sólo entran a PILOTO la empresa piloto o las de una versión aprobada (el ciclo se prueba en distribucionVersionesPostgresReal).
    await db.sesInstancia.update({ where: { id: 'B' }, data: { version: VERSIONES.B, empresaPilotoId: empresaA } })

    const sqlA = async (consulta, ...valores) => {
      const c = new PrismaClient({ datasources: { db: { url: urlDe(base) } } })
      try { return await c.$queryRawUnsafe(consulta, ...valores) } finally { await c.$disconnect() }
    }
    // Datos que deben conservarse (un parámetro modificado y un documento con su PDF) y un parámetro faltante que la actualización repone.
    await sqlA(`UPDATE compras_parametros SET valor = '"10.5"' WHERE clave = $1 RETURNING clave`, CLAVE_IVA_ALICUOTA_PREDETERMINADA)
    await sqlA('DELETE FROM compras_parametros WHERE clave = $1 RETURNING clave', CLAVE_OCR_HABILITADO)
    const documentoId = randomUUID()
    const storageKey = `documentos/2026/12/${documentoId}.pdf`
    const pdf = Buffer.from('%PDF documento de Alfa')
    const rutaPdf = join(almacen, empresaA, ...storageKey.split('/'))
    mkdirSync(join(rutaPdf, '..'), { recursive: true })
    writeFileSync(rutaPdf, pdf)
    await sqlA(`INSERT INTO compras_documentos (id, clase, origen, pdf_nombre_original, pdf_storage_key, pdf_size_bytes, pdf_sha256, pdf_page_count, creado_por_usuario_id)
      VALUES ($1::uuid, 'COMPROBANTE_COMPRAS', 'PDF_SUBIDO', 'prueba.pdf', $2, $3, $4, 1, $5::uuid) RETURNING id::text`, documentoId, storageKey, pdf.length, createHash('sha256').update(pdf).digest('hex'), randomUUID())

    const fila = () => db.sesEmpresa.findUnique({ where: { id: empresaA } })
    const scriptCon = (entorno, carpeta, nombre, ...argumentos) => new Promise((resolve) => {
      const proceso = spawn(process.execPath, [`scripts/${nombre}`, ...argumentos], { cwd: carpeta, env: { ...entornoMantenimiento(), ...entorno } })
      let stdout = ''
      let stderr = ''
      proceso.stdout.on('data', (d) => { stdout += d })
      proceso.stderr.on('data', (d) => { stderr += d })
      proceso.on('close', (status) => resolve({ status, stdout, stderr }))
    })
    const script = (...argumentos) => scriptCon({}, ...argumentos)
    const trasladar = (carpeta, ...extra) => script(carpeta, 'trasladarEmpresa.mjs', '--database', base, '--instancia', 'B', ...extra)
    const EJECUTAR = ['--execute', '--confirm-database', base]
    const mantenimiento = (accion, empresa, body = {}) => central(`/admin/mantenimiento/${empresa}${accion}`, { quien: 'supervisor', method: 'POST', body })
    const bloquear = async (empresa) => {
      assert.equal((await mantenimiento('', empresa, { avisoMinutos: 5 })).status, 200)
      await db.sesEmpresa.update({ where: { id: empresa }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000) } })
    }

    // Sin mantenimiento confirmado no hay actualización ni traslado.
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 200)
    assert.match((await trasladar(backendB, ...EJECUTAR)).stderr, /no está confirmada para mantenimiento \(estado NINGUNO\)/)
    await bloquear(empresaA)
    assert.match((await trasladar(backendB, ...EJECUTAR)).stderr, /estado BLOQUEADO/)
    assert.equal((await mantenimiento('/confirmar', empresaA)).status, 200)
    assert.match((await trasladar(backendA)).stderr, /tiene registrada «version-b» y este comando es de «version-a»/, 'sólo con la versión destino')
    const plan = await trasladar(backendB)
    assert.equal(plan.status, 0, plan.stderr)
    assert.equal(JSON.parse(plan.stdout).migracionesPendientes.length, 2)

    // Auditoría, escenario 3: origen y destino tienen que informar las protecciones de traslado; la versión comercial puede diferir (A y B).
    const sinProtecciones = async (estado) => {
      const servidor = createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(estado)) })
      await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
      t.after(() => servidor.close())
      return `http://127.0.0.1:${servidor.address().port}`
    }
    const respaldosPrevios = readdirSync(respaldos).length
    for (const [variable, id, estado, extra] of [
      ['SES_INSTANCIA_A_URL', 'A', { ok: true }, []], // imagen anterior a 4A: no informa instancia
      ['SES_INSTANCIA_A_URL', 'A', { ok: true, instancia: 'A', version: 'version-a' }, EJECUTAR], // 4A sin estas correcciones
      ['SES_INSTANCIA_B_URL', 'B', { ok: true, instancia: 'B', version: 'version-b' }, EJECUTAR], // destino, con la versión esperada
      ['SES_INSTANCIA_A_URL', 'A', { ok: true, instancia: 'A', version: 'version-a', proteccionesTraslado: 1 }, EJECUTAR], // permite cancelar tras un traslado
    ]) {
      const salida = await scriptCon({ [variable]: await sinProtecciones(estado) }, backendB, 'trasladarEmpresa.mjs', '--database', base, '--instancia', 'B', ...extra)
      assert.equal(salida.status, 1)
      assert.match(salida.stderr, new RegExp(`La instancia ${id} no tiene las protecciones de traslado`))
      assert.equal(readdirSync(respaldos).length, respaldosPrevios, 'ni respaldo ni migración')
      assert.equal((await fila()).instanciaId, 'A')
      assert.equal((await fila()).mantenimientoListoEn === null, extra.length > 0, 'sin --execute no cambia nada; al ejecutar retira la confirmación')
      if (extra.length > 0) assert.equal((await mantenimiento('/confirmar', empresaA)).status, 200)
    }

    // Actualización que falla a mitad: la empresa sigue en A y bloqueada, no se puede habilitar; Beta trabaja.
    const fallida = await trasladar(backendB, ...EJECUTAR)
    assert.equal(fallida.status, 1)
    assert.match(fallida.stderr, /La migración falló/)
    const respaldoPrevio = /Respaldo: (.+\.dump)/.exec(fallida.stderr)?.[1]
    assert.ok(respaldoPrevio && existsSync(respaldoPrevio), fallida.stderr)
    assert.equal((await fila()).instanciaId, 'A')
    assert.equal((await fila()).mantenimientoListoEn, null, 'sin confirmación tras el fallo')
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 503)
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 200)
    const cancelacion = (empresa) => central(`/admin/mantenimiento/${empresa}`, { quien: 'supervisor', method: 'DELETE' })
    assert.equal((await mantenimiento('/habilitar', empresaA)).status, 409, 'sin nueva confirmación no se habilita')
    const sinCancelar = await cancelacion(empresaA)
    assert.deepEqual([sinCancelar.status, sinCancelar.cuerpo.code], [409, 'TRASLADO_INICIADO'], 'iniciado el traslado ya no se cancela')
    assert.equal((await mantenimiento('/confirmar', empresaA)).status, 200)
    const rechazada = await mantenimiento('/habilitar', empresaA)
    assert.deepEqual([rechazada.status, rechazada.cuerpo.code], [409, 'BASE_NO_ACTUALIZADA'])
    assert.match((await trasladar(backendB, ...EJECUTAR)).stderr, /migraciones fallidas/)
    assert.equal((await mantenimiento('/confirmar', empresaA)).status, 200)

    // Recuperación manual con los comandos existentes: restaurar el respaldo previo y corregir la versión destino.
    const restauracion = await script(backendB, 'restaurarBase.mjs', '--database', base, '--respaldo', respaldoPrevio, '--execute', '--confirm-database', base, '--confirm-respaldo', basename(respaldoPrevio))
    assert.equal(restauracion.status, 0, restauracion.stderr)
    creadas.push(JSON.parse(restauracion.stdout).basePrevia)
    rmSync(rota, { recursive: true })

    // Traslado correcto. Beta sigue operando mientras se ejecuta.
    let terminado = false
    const enCurso = trasladar(backendB, ...EJECUTAR).finally(() => { terminado = true })
    let atendidas = 0
    while (!terminado) {
      assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 200)
      atendidas += 1
    }
    assert.ok(atendidas > 0)
    const traslado = await enCurso
    assert.equal(traslado.status, 0, traslado.stderr)
    const informe = JSON.parse(traslado.stdout)
    assert.deepEqual([informe.estado, informe.instanciaOrigen, informe.instanciaDestino, informe.migracionesAplicadas, informe.parametrosCreados],
      ['TRASLADADA', 'A', 'B', ['29990101000000_prueba_traslado'], [CLAVE_OCR_HABILITADO]])
    assert.ok(existsSync(join(`${informe.respaldo}.documentos`, empresaA, ...storageKey.split('/'))), 'el respaldo incluye el PDF')
    assert.equal((await fila()).instanciaId, 'B')
    assert.ok((await fila()).mantenimientoListoEn, 'trasladada y todavía bloqueada')
    const parametros = Object.fromEntries((await sqlA('SELECT clave, valor FROM compras_parametros')).map((p) => [p.clave, p.valor]))
    assert.equal(parametros[CLAVE_IVA_ALICUOTA_PREDETERMINADA], '10.5')
    assert.equal((await sqlA('SELECT count(*)::int AS n FROM compras_documentos'))[0].n, 1)
    assert.deepEqual(readFileSync(rutaPdf), pdf)

    // Antes de habilitar: la anterior ya no la atiende; la destino la tiene bloqueada.
    assert.equal((await directo('A', 'ana', '/comprobantes/tipos')).cuerpo.code, 'INSTANCIA_INCORRECTA')
    assert.equal((await compras('B', 'ana', '/comprobantes/tipos')).status, 503)
    assert.equal((await compras('A', 'ana', '/comprobantes/tipos')).status, 409, 'pestaña de la versión anterior')

    // Habilitar desde Central lo resuelve la instancia destino: revoca las sesiones y la empresa opera sólo en B.
    assert.equal((await mantenimiento('/habilitar', empresaA)).status, 200)
    assert.equal((await compras('B', 'ana', '/auth/me')).status, 401)
    assert.equal((await ingresar('ana', 'ana')).status, 200)
    assert.equal((await compras('B', 'ana', '/comprobantes/tipos')).status, 200)
    assert.equal((await compras('B', 'ana', '/auth/contexto-empresa')).cuerpo.empresa.razonSocial, 'Alfa')
    assert.match((await pantalla('ana', '/compras/proveedores')).texto, /instancia B/)
    assert.equal((await directo('A', 'ana', '/comprobantes/tipos')).status, 403)
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 200)

    // Sin traslado iniciado, Cancelar funciona como siempre: durante el aviso y con la empresa bloqueada, siempre que su base sea atendible.
    // La marca del traslado de Alfa terminó al habilitarla: su mantenimiento siguiente se puede cancelar.
    assert.equal((await mantenimiento('', empresaA, { avisoMinutos: 5 })).status, 200)
    assert.equal((await cancelacion(empresaA)).status, 200)
    await bloquear(empresaA)
    const baseNoAtendible = crearServicioMantenimiento({ db, env: { SES_INSTANCIA_ID: 'B' }, obtenerPrisma: () => null, desconectar: async () => {}, verificarEsquema: async () => { throw new Error('esquema de prueba') } })
    await assert.rejects(baseNoAtendible.cancelar(empresaA), (e) => e.code === 'BASE_NO_ACTUALIZADA')
    assert.equal((await cancelacion(empresaA)).status, 200)
    assert.equal((await compras('B', 'ana', '/comprobantes/tipos')).status, 200)

    // Beta, de B a A: la base no cambia, así que sólo el estado y la instancia impiden habilitarla indebidamente.
    await bloquear(empresaB)
    assert.equal((await mantenimiento('/confirmar', empresaB)).status, 200)
    const prismaBeta = new PrismaClient({ datasources: { db: { url: urlDe(BASES_EMPRESA.B) } } })
    t.after(() => prismaBeta.$disconnect())
    const servicio = (instancia, cliente = db) => crearServicioMantenimiento({ db: cliente, env: { SES_INSTANCIA_ID: instancia }, obtenerPrisma: () => prismaBeta, desconectar: async () => {}, registro: { contar: () => 0, listar: () => [] } })
    // Una habilitación que ya leyó la empresa confirmada y queda demorada hasta que se la suelta.
    const habilitacionDemorada = async (instancia) => {
      let leida
      let soltar
      const lectura = new Promise((resolve) => { leida = resolve })
      const compuerta = new Promise((resolve) => { soltar = resolve })
      const lento = {
        sesEmpresa: { findUnique: async (consulta) => { const empresa = await db.sesEmpresa.findUnique(consulta); leida(); await compuerta; return empresa } },
        $transaction: (...argumentos) => db.$transaction(...argumentos),
      }
      const resultado = servicio(instancia, lento).habilitar(empresaB).then(() => 'habilitó', (e) => e.message)
      await lectura
      return () => { soltar(); return resultado }
    }
    const beta = () => db.sesEmpresa.findUnique({ where: { id: empresaB } })
    const trasladarBeta = (verificar) => trasladarEmpresa({ database: BASES_EMPRESA.B, instanciaId: 'A', ejecutar: true, confirmaBase: BASES_EMPRESA.B }, {
      rutaBackend: backendA, env: entornoMantenimiento(), db, version: VERSIONES.A, verificar,
    })

    // Auditoría, escenario 1: habilitaciones pedidas antes y durante un traslado que falla. La empresa queda bloqueada.
    const anterior = await habilitacionDemorada('B')
    await assert.rejects(trasladarBeta(async () => {
      assert.equal((await beta()).mantenimientoListoEn, null, 'confirmación ya retirada en ses_global: subsiste aunque este proceso muera')
      const durante = await mantenimiento('/habilitar', empresaB)
      assert.equal(durante.status, 409)
      assert.match(durante.cuerpo.error, /Sólo se habilita una empresa confirmada/)
      for (const respuesta of [await mantenimiento('/confirmar', empresaB), await central(`/admin/mantenimiento/${empresaB}`, { quien: 'supervisor', method: 'DELETE' })]) {
        assert.deepEqual([respuesta.status, respuesta.cuerpo.code], [409, 'TRASLADO_EN_CURSO'])
      }
      await assert.rejects(trasladarBeta(verificarBaseActualizada), /en curso/)
      throw new Error('falla provocada')
    }), (e) => /falla provocada/.test(e.message) && e.confirmacionRetirada === true && existsSync(e.respaldo))
    assert.match(await anterior(), /volvé a consultar/)
    assert.deepEqual([(await beta()).instanciaId, (await beta()).mantenimientoListoEn], ['B', null])
    assert.ok((await beta()).mantenimientoBloqueoDesde)
    assert.equal((await compras('B', 'beto', '/comprobantes/tipos')).status, 503)
    assert.equal((await mantenimiento('/habilitar', empresaB)).status, 409)

    // Nueva decisión del Supervisor y traslado correcto, sin cambios que aplicar: igual se respalda.
    assert.equal((await mantenimiento('/confirmar', empresaB)).status, 200)
    // El nombre del respaldo lleva la hora al segundo: que no coincida con el del intento fallido.
    await new Promise((resolve) => setTimeout(resolve, 1100))
    const demorada = await habilitacionDemorada('B')
    const vuelta = await trasladarBeta(verificarBaseActualizada)
    assert.deepEqual([vuelta.estado, vuelta.actualizacion, existsSync(vuelta.respaldo)], ['TRASLADADA', 'SIN_CAMBIOS', true])
    assert.match(await demorada(), /volvé a consultar/)

    // Auditoría, escenario 2: peticiones tardías resueltas por la instancia anterior, con el mismo esquema.
    for (const metodo of ['habilitar', 'confirmar', 'cancelar']) {
      await assert.rejects(servicio('B')[metodo](empresaB), (e) => e.status === 403 && e.code === 'INSTANCIA_INCORRECTA', metodo)
    }
    assert.equal((await beta()).instanciaId, 'A')
    assert.ok((await beta()).mantenimientoListoEn, 'sigue confirmada y bloqueada, a la espera de la instancia destino')
    assert.equal((await mantenimiento('/habilitar', empresaB)).status, 200)
    assert.equal((await ingresar('beto', 'beto')).status, 200)
    assert.equal((await compras('A', 'beto', '/comprobantes/tipos')).status, 200)

    // Auditoría, cancelación tardía: enviada a Central durante el traslado y recibida por el backend después de que falla el respaldo. La base de
    // Beta sigue siendo atendible por su instancia (A): sólo el traslado iniciado impide que la cancelación la desbloquee.
    await bloquear(empresaB)
    assert.equal((await mantenimiento('/confirmar', empresaB)).status, 200)
    const sinRespaldo = join(respaldos, 'no-es-una-carpeta')
    writeFileSync(sinRespaldo, '')
    let recibir
    let respondida = false
    const enviarCancelacion = () => {
      const pedido = request(`http://127.0.0.1:${puertos.central}/api/admin/mantenimiento/${empresaB}`, {
        method: 'DELETE', headers: { origin: ORIGEN, cookie: cookies.supervisor, 'content-type': 'application/json', 'content-length': '2' },
      })
      const respuesta = new Promise((resolve, reject) => {
        pedido.on('error', reject)
        pedido.on('response', (res) => {
          respondida = true
          let texto = ''
          res.on('data', (parte) => { texto += parte })
          res.on('end', () => resolve({ status: res.statusCode, cuerpo: JSON.parse(texto) }))
        })
      })
      // El pedido queda a medio enviar: el backend no lo procesa hasta que llega el resto.
      pedido.write('{')
      return () => { pedido.end('}'); return respuesta }
    }
    await db.sesInstancia.update({ where: { id: 'B' }, data: { versionAprobada: VERSIONES.B } })
    await assert.rejects(trasladarEmpresa({ database: BASES_EMPRESA.B, instanciaId: 'B', ejecutar: true, confirmaBase: BASES_EMPRESA.B }, {
      rutaBackend: backendB, env: { ...entornoMantenimiento(), SES_BACKUP_DIR: sinRespaldo }, db, version: VERSIONES.B,
      cli: (...argumentos) => { recibir ??= enviarCancelacion(); return ejecutarCLI(...argumentos) },
    }), (e) => /El respaldo falló/.test(e.message) && e.confirmacionRetirada === true)
    assert.equal(respondida, false, 'la cancelación todavía no se procesó')
    const tardia = await recibir()
    assert.deepEqual([tardia.status, tardia.cuerpo.code], [409, 'TRASLADO_INICIADO'])
    assert.deepEqual([(await beta()).instanciaId, estadoMantenimiento(await beta()).estado], ['A', 'BLOQUEADO'])
    assert.equal((await compras('A', 'beto', '/comprobantes/tipos')).status, 503)
    const enPantalla = (await central('/admin/mantenimiento', { quien: 'supervisor' })).cuerpo.empresas.find((e) => e.empresaId === empresaB)
    assert.deepEqual([enPantalla.estado, enPantalla.trasladoIniciado], ['BLOQUEADO', true], 'la pantalla no ofrece Cancelar')
    assert.equal((await mantenimiento('/habilitar', empresaB)).status, 409, 'sin nueva confirmación no se habilita')

    // Nueva confirmación: tampoco se cancela, y habilitar (con la base verificada) es la forma de volver a operar.
    assert.equal((await mantenimiento('/confirmar', empresaB)).status, 200)
    assert.equal((await cancelacion(empresaB)).cuerpo.code, 'TRASLADO_INICIADO')
    assert.equal((await mantenimiento('/habilitar', empresaB)).status, 200)
    // La marca no alcanza al mantenimiento siguiente.
    assert.equal((await mantenimiento('', empresaB, { avisoMinutos: 5 })).status, 200)
    assert.equal((await cancelacion(empresaB)).status, 200)
  })
})
