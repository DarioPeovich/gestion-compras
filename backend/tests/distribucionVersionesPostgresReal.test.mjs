// Ciclo de distribución de una versión (documento 10, sección 20.9, 4B): SES Central, dos instancias como procesos separados y el comando
// distribucionVersiones.mjs, sobre PostgreSQL real. Se activa con SES_CENTRAL_PG_REAL=1 y requiere el frontend compilado.
// Crea bases propias con nombre aleatorio y las elimina al terminar; WinDev no se usa. El traslado en sí se prueba en sesCentralPostgresReal.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { crearDistribuidor } from '../../despliegue/ejecutor/distribucion.mjs'
import { crearControl } from '../../despliegue/ejecutor/operaciones.mjs'
import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { crearServicioParametros } from '../src/services/parametrosEmpresaService.js'
import { esCuitArgentinoValido } from '../src/utils/cuitArgentino.js'
import { generarPasswordHash } from '../src/utils/password.js'

const ACTIVA = process.env.SES_CENTRAL_PG_REAL === '1'
const RAIZ = join(import.meta.dirname, '..')
const CLAVE = 'clave-sintetica'
const ORIGEN = 'http://localhost:4198'
const VERSIONES = { A: 'version-a', B: 'version-b' }
const EMPRESAS = ['Alfa', 'Beta', 'Gama', 'Zeta', 'Delta', 'Nueva']

describe('Distribución de versiones entre las instancias A y B', { skip: !ACTIVA }, () => {
  const marca = `ses_dist_${randomBytes(5).toString('hex')}`
  const BASE_GLOBAL = `${marca}_glo`
  const bases = Object.fromEntries(EMPRESAS.map((nombre) => [nombre, `${marca}_${nombre.toLowerCase()}`]))
  const ids = {}
  const creadas = []
  const procesos = new Map()
  const carpetas = []
  const paquetes = {}
  let admin
  let db
  let puertos
  let almacen
  let respaldos
  let cookie
  const BIN_WINDOWS = 'C:\\Program Files\\PostgreSQL\\17\\bin'

  const urlDe = (base) => {
    process.loadEnvFile(join(RAIZ, '.env'))
    const url = new URL(process.env.DATABASE_URL)
    url.pathname = `/${base}`
    return url.toString()
  }
  const direcciones = () => ({ SES_INSTANCIA_A_URL: `http://127.0.0.1:${puertos.A}`, SES_INSTANCIA_B_URL: `http://127.0.0.1:${puertos.B}` })
  const prisma = (esquema, variable, base) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, esquema)], { cwd: RAIZ, env: { ...process.env, [variable]: urlDe(base) }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
  }
  const sql = async (base, consulta) => {
    const cliente = new PrismaClient({ datasources: { db: { url: urlDe(base) } } })
    try { return await cliente.$executeRawUnsafe(consulta) } finally { await cliente.$disconnect() }
  }
  const crearBase = async (base) => {
    await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
    creadas.push(base)
  }
  const puertoLibre = () => new Promise((resolve) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)) }) })

  const prepararPaquete = (id) => {
    const carpeta = mkdtempSync(join(tmpdir(), `ses-dist-${id}-`))
    carpetas.push(carpeta)
    cpSync(RAIZ, join(carpeta, 'backend'), { recursive: true, filter: (origen) => !/[\\/](node_modules|generated|tests|\.env)([\\/]|$)/.test(origen.slice(RAIZ.length)) })
    for (const enlace of ['node_modules', 'generated']) symlinkSync(join(RAIZ, enlace), join(carpeta, 'backend', enlace), 'junction')
    writeFileSync(join(carpeta, 'VERSION.json'), JSON.stringify({ version: VERSIONES[id] }))
    cpSync(join(RAIZ, '..', 'frontend', 'dist'), join(carpeta, 'frontend', 'dist'), { recursive: true })
    paquetes[id] = join(carpeta, 'backend')
  }

  const arrancar = async (nombre) => {
    const comunes = { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), SES_FRONTEND_ORIGINS: ORIGEN, OPENAI_API_KEY: '', NODE_ENV: 'production', SES_AUTH_COOKIE_SECURE: 'false', SES_DOCUMENT_STORAGE_ROOT: almacen }
    const [directorio, archivo, env] = nombre === 'central'
      ? [RAIZ, 'central.js', { ...comunes, DATABASE_URL: '', SES_CENTRAL_PORT: String(puertos.central), SES_CENTRAL_ORIGINS: ORIGEN, ...direcciones() }]
      : [paquetes[nombre], 'index.js', { ...comunes, DATABASE_URL: urlDe(bases.Alfa), PORT: String(puertos[nombre]), SES_INSTANCIA_ID: nombre }]
    const proceso = spawn(process.execPath, [archivo], { cwd: directorio, env })
    let salida = ''
    await new Promise((resolve, reject) => {
      const leer = (dato) => { salida += dato; if (/corriendo en/.test(salida)) resolve() }
      proceso.stdout.on('data', leer)
      proceso.stderr.on('data', leer)
      proceso.once('exit', () => reject(new Error(salida)))
    })
    proceso.removeAllListeners('exit')
    procesos.set(nombre, proceso)
  }

  const central = async (ruta, { method = 'GET', body } = {}) => {
    const respuesta = await fetch(`http://127.0.0.1:${puertos.central}/api${ruta}`, {
      method,
      headers: { origin: ORIGEN, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    const texto = await respuesta.text()
    return { status: respuesta.status, texto, cuerpo: texto.startsWith('{') ? JSON.parse(texto) : null, cookie: respuesta.headers.get('set-cookie')?.split(';')[0] }
  }

  // Los comandos, como en producción: con la imagen (acá, la copia) de la versión indicada.
  const script = (version, nombre, ...argumentos) => new Promise((resolve) => {
    const env = {
      ...process.env,
      ...(process.env.SES_PG_BIN_DIR || !existsSync(BIN_WINDOWS) ? {} : { SES_PG_BIN_DIR: BIN_WINDOWS }),
      SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlDe(bases.Alfa), SES_BACKUP_DIR: respaldos, SES_DOCUMENT_STORAGE_ROOT: almacen, ...direcciones(),
    }
    const proceso = spawn(process.execPath, [`scripts/${nombre}`, ...argumentos], { cwd: paquetes[version], env })
    let stdout = ''
    let stderr = ''
    proceso.stdout.on('data', (d) => { stdout += d })
    proceso.stderr.on('data', (d) => { stderr += d })
    proceso.on('close', (status) => resolve({ status, stdout, stderr, informe: stdout.startsWith('{') ? JSON.parse(stdout) : null }))
  })
  const distribucion = (...argumentos) => script('B', 'distribucionVersiones.mjs', ...argumentos)
  const bien = (resultado) => { assert.equal(resultado.status, 0, resultado.stderr + resultado.stdout); return resultado.informe }
  const rechazado = (resultado, motivo) => { assert.equal(resultado.status, 1, resultado.stdout); assert.match(resultado.stderr, motivo) }
  const trasladar = (nombre, instancia) => script(instancia === 'B' ? 'B' : 'A', 'trasladarEmpresa.mjs', '--database', bases[nombre], '--instancia', instancia, '--execute', '--confirm-database', bases[nombre])

  // El circuito de SES Central (21.5): el ejecutor, con Compose sustituido por el script real de la copia que corresponde a la imagen pedida.
  const porEjecutor = async (pedido) => {
    const directorioEstado = mkdtempSync(join(tmpdir(), 'ses-ejecutor-'))
    carpetas.push(directorioEstado)
    const archivoEnv = join(directorioEstado, '.env')
    writeFileSync(archivoEnv, 'SES_CENTRAL_VERSION=B\nSES_A_VERSION=A\nSES_B_VERSION=B\n')
    const control = crearControl({ directorioEstado, registrar: () => {} })
    const cli = async (argumentos, variables) => {
      const resultado = await script(variables.SES_A_VERSION, 'distribucionVersiones.mjs', ...argumentos.slice(argumentos.indexOf('scripts/distribucionVersiones.mjs') + 1))
      if (resultado.status !== 0) throw Object.assign(new Error(resultado.stderr), { salida: resultado.stdout, errores: resultado.stderr })
      return resultado.stdout
    }
    crearDistribuidor({ control, cli, archivoEnv }).iniciar(pedido)
    await control.terminada
    return control.consultar()
  }

  const mantenimiento = async (nombre, accion) => {
    const r = await central(`/admin/mantenimiento/${ids[nombre]}${accion}`, { method: 'POST', body: accion === '' ? { avisoMinutos: 5 } : {} })
    assert.equal(r.status, 200, r.texto)
  }
  const confirmar = async (nombre) => {
    const fila = await db.sesEmpresa.findUnique({ where: { id: ids[nombre] } })
    if (fila.mantenimientoBloqueoDesde == null) {
      await mantenimiento(nombre, '')
      await db.sesEmpresa.update({ where: { id: ids[nombre] }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 1000) } })
    }
    await mantenimiento(nombre, '/confirmar')
  }
  const habilitar = (...nombres) => Promise.all(nombres.map((nombre) => mantenimiento(nombre, '/habilitar')))
  const estadoDe = async (nombre) => db.sesEmpresa.findUnique({ where: { id: ids[nombre] } })
  const instancia = (id) => db.sesInstancia.findUnique({ where: { id } })
  const alta = async (nombre, indice) => {
    const cuit = Array.from({ length: 10 }, (_, d) => `307${String(indice).repeat(7)}${d}`).find(esCuitArgentinoValido)
    const r = await central('/admin/empresas', { method: 'POST', body: { razonSocial: nombre, cuit, postgresDatabase: bases[nombre], windevApiUrl: 'http://127.0.0.1:9' } })
    assert.ok(r.status < 300, r.texto)
    ids[nombre] = r.cuerpo.empresa.id
  }
  const activar = (nombre, activa) => central(`/admin/empresas/${ids[nombre]}/estado`, { method: 'PATCH', body: { activa } })

  before(async () => {
    assert.ok(existsSync(join(RAIZ, '..', 'frontend', 'dist', 'index.html')), 'Falta el frontend compilado: cd frontend && npm run build')
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    await crearBase(BASE_GLOBAL)
    prisma('prisma/global/schema.prisma', 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    // Todas las empresas parten de la versión A.
    for (const base of Object.values(bases)) {
      await crearBase(base)
      prisma('prisma/schema.prisma', 'DATABASE_URL', base)
      const cliente = new PrismaClient({ datasources: { db: { url: urlDe(base) } } })
      await crearServicioParametros({ db: cliente }).inicializar()
      await cliente.$disconnect()
    }
    db = new PrismaGlobalClient({ datasources: { db: { url: urlDe(BASE_GLOBAL) } } })
    await db.sesUsuario.updateMany({ where: { login: 'Supervisor' }, data: { passwordHash: await generarPasswordHash(CLAVE), activo: true } })
    almacen = mkdtempSync(join(tmpdir(), 'ses-almacen-'))
    respaldos = mkdtempSync(join(tmpdir(), 'ses-respaldos-'))
    carpetas.push(almacen, respaldos)
    puertos = { A: await puertoLibre(), B: await puertoLibre(), central: await puertoLibre() }
    prepararPaquete('A')
    prepararPaquete('B')
    // La versión B trae una migración nueva.
    const migracion = join(paquetes.B, 'prisma', 'migrations', '29990101000000_prueba_distribucion')
    mkdirSync(migracion)
    writeFileSync(join(migracion, 'migration.sql'), 'CREATE TABLE prueba_distribucion (id INTEGER);')
    for (const nombre of ['central', 'A', 'B']) await arrancar(nombre)
    cookie = (await central('/auth/login', { method: 'POST', body: { login: 'Supervisor', password: CLAVE } })).cookie
  })

  after(async () => {
    for (const proceso of procesos.values()) await new Promise((resolve) => { proceso.once('exit', resolve); proceso.kill() })
    await db?.$disconnect()
    for (const base of creadas) await admin.$executeRawUnsafe(`DROP DATABASE "${base}" WITH (FORCE)`)
    await admin?.$disconnect()
    for (const carpeta of carpetas) {
      for (const enlace of ['node_modules', 'generated']) { try { unlinkSync(join(carpeta, 'backend', enlace)) } catch { /* ya no está */ } }
      rmSync(carpeta, { recursive: true, force: true })
    }
  })

  test('piloto, aprobación, distribución, suspensión, promoción, alta y reactivación', async () => {
    for (const [indice, nombre] of ['Alfa', 'Beta', 'Gama', 'Zeta', 'Delta'].entries()) await alta(nombre, indice + 1)
    assert.equal((await activar('Delta', false)).status, 200)

    // 1. Versiones ejecutadas y empresa piloto.
    assert.equal(bien(await distribucion('registrar')).modo, 'PLAN')
    assert.equal((await instancia('B')).version, null, 'sin --execute no registra')
    bien(await distribucion('registrar', '--execute'))
    assert.deepEqual([(await instancia('A')).version, (await instancia('B')).version], ['version-a', 'version-b'])
    await confirmar('Alfa')
    rechazado(await trasladar('Alfa', 'B'), /Todavía no hay empresa piloto/)
    bien(await distribucion('piloto', '--empresa', ids.Alfa, '--execute'))

    // 2. Actualización de la piloto; desde que empieza no se sustituye.
    assert.equal(bien(await distribucion('distribuir', '--empresa', ids.Alfa, '--execute')).estado, 'COMPLETA')
    rechazado(await distribucion('piloto', '--empresa', ids.Beta, '--execute'), /no se puede sustituir/)
    rechazado(await distribucion('aprobar', '--version', 'version-b', '--execute'), /actualizada en PILOTO, activa y habilitada/)
    await habilitar('Alfa')

    // 3. Sin aprobación no entra otra empresa, ni por la distribución ni por el traslado individual; y no se toca su mantenimiento.
    await confirmar('Beta')
    rechazado(await distribucion('distribuir', '--empresa', ids.Beta, '--execute'), /no está aprobada/)
    rechazado(await trasladar('Beta', 'B'), /no está aprobada/)
    assert.ok((await estadoDe('Beta')).mantenimientoListoEn)

    // 4. Aprobación de la versión exacta; una versión corregida la pierde.
    rechazado(await distribucion('aprobar', '--version', 'version-x', '--execute'), /versión exacta registrada/)
    bien(await distribucion('aprobar', '--version', 'version-b', '--execute'))
    await db.sesInstancia.update({ where: { id: 'B' }, data: { version: 'version-b-anterior', versionAprobada: 'version-b-anterior' } })
    assert.equal(bien(await distribucion('registrar', '--instancia', 'B', '--execute')).instancias[0].aprobacionRetirada, true)
    assert.equal((await instancia('B')).versionAprobada, null)
    bien(await distribucion('aprobar', '--version', 'version-b', '--execute'))

    // 5. Distribución total con un fallo en la segunda: se interrumpe, se suspende y lo ya actualizado queda.
    await sql(bases.Gama, 'CREATE TABLE prueba_distribucion (id INTEGER)')
    const sinConfirmar = await porEjecutor({ accion: 'distribuir', todas: true })
    assert.equal(sinConfirmar.estado, 'FALLIDA', sinConfirmar.mensaje)
    assert.match(sinConfirmar.mensaje, /No se actualizó ninguna empresa[\s\S]*Gama: no está confirmada[\s\S]*Zeta/)
    await confirmar('Gama')
    await confirmar('Zeta')
    const interrumpida = await porEjecutor({ accion: 'distribuir', todas: true })
    assert.equal(interrumpida.estado, 'REQUIERE_INTERVENCION', interrumpida.mensaje)
    const informe = interrumpida.informe
    assert.deepEqual([informe.estado, informe.trasladadas.map((t) => t.empresa), informe.fallida.empresa, informe.pendientes, informe.distribucionSuspendida],
      ['INTERRUMPIDA', ['Beta'], 'Gama', ['Zeta'], true])
    assert.ok(existsSync(informe.fallida.respaldo))
    assert.deepEqual([(await estadoDe('Beta')).instanciaId, (await estadoDe('Gama')).instanciaId, (await estadoDe('Zeta')).instanciaId], ['B', 'A', 'A'])
    assert.equal((await instancia('B')).versionAprobada, null)
    rechazado(await distribucion('distribuir', '--empresa', ids.Zeta, '--execute'), /no está aprobada/)
    rechazado(await distribucion('promover', '--execute'), /no está aprobada/)

    // Corrección de la base que falló, nueva aprobación y nueva confirmación: la distribución se completa.
    await sql(bases.Gama, 'DROP TABLE prueba_distribucion')
    await sql(bases.Gama, `DELETE FROM _prisma_migrations WHERE migration_name = '29990101000000_prueba_distribucion'`)
    assert.equal((await porEjecutor({ accion: 'aprobar', version: 'version-b' })).estado, 'COMPLETADA')
    await confirmar('Gama')
    const completa = await porEjecutor({ accion: 'distribuir', todas: true })
    assert.deepEqual([completa.estado, completa.informe.estado], ['COMPLETADA', 'COMPLETA'], completa.mensaje)

    // 6. Promoción: sólo con todas las activas habilitadas.
    await habilitar('Beta', 'Gama')
    rechazado(await distribucion('promover', '--execute'), /Zeta: sigue en mantenimiento/)
    await habilitar('Zeta')
    assert.equal(bien(await distribucion('promover')).modo, 'PLAN')
    assert.equal((await instancia('B')).rol, 'PILOTO', 'sin --execute no promueve')
    const promocion = (await porEjecutor({ accion: 'promover' })).informe
    assert.deepEqual([promocion.estable, promocion.piloto, promocion.empresasActivasVerificadas], ['B', 'A', 4])
    const [a, b] = [await instancia('A'), await instancia('B')]
    assert.deepEqual([a.rol, a.empresaPilotoId, a.versionAprobada, b.rol, b.empresaPilotoId, b.versionAprobada, b.version], ['PILOTO', null, null, 'ESTABLE', null, null, 'version-b'])

    // 7a. Las empresas nuevas entran a la ESTABLE vigente.
    await alta('Nueva', 6)
    assert.equal((await estadoDe('Nueva')).instanciaId, 'B')

    // 7b. La inactiva quedó en la versión anterior: se reactiva sólo después de actualizarla hacia ESTABLE, sin mantenimiento.
    const enAnterior = await activar('Delta', true)
    assert.deepEqual([enAnterior.status, /hacia la instancia ESTABLE/.test(enAnterior.cuerpo.error)], [409, true], enAnterior.texto)
    assert.equal((await estadoDe('Delta')).activa, false)
    assert.equal(bien(await trasladar('Delta', 'B')).siguientePaso, 'Reactivar la empresa desde SES Central.')
    assert.equal((await activar('Delta', true)).status, 200)
    assert.deepEqual([(await estadoDe('Delta')).activa, (await estadoDe('Delta')).instanciaId], [true, 'B'])

    // 7c. Ya en ESTABLE pero con la base sin actualizar: también se rechaza hasta actualizarla.
    assert.equal((await activar('Nueva', false)).status, 200)
    const desactualizada = await activar('Nueva', true)
    assert.deepEqual([desactualizada.status, /migraciones pendientes/.test(desactualizada.cuerpo.error)], [409, true], desactualizada.texto)
    bien(await trasladar('Nueva', 'B'))
    assert.equal((await activar('Nueva', true)).status, 200)
  })
})
