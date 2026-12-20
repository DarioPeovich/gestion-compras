// Restauración de una empresa desde SES Central (documento 10, sección 21.8, 6D.2) sobre PostgreSQL real y bases DESCARTABLES: una base global y una de empresa
// con nombre aleatorio (prefijo ses_rest_), creadas y eliminadas por la prueba, sólo en un PostgreSQL local. No toca ninguna base existente.
// Requiere DATABASE_URL local y las herramientas de PostgreSQL (pg_dump, pg_restore, psql); ejecutar con `node --env-file=.env --test`.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

import { PrismaClient as PrismaGlobalClient } from '../generated/prisma-global/index.js'
import { ejecutarCLI, ejecutarProceso } from '../src/services/actualizacionBasesService.js'
import { crearServicioMantenimiento, ESTADOS_MANTENIMIENTO, estadoMantenimiento, trasladoIniciado } from '../src/services/mantenimientoEmpresaService.js'
import { restaurarDesdeCentral } from '../src/services/restauracionCentralService.js'

const RAIZ = join(import.meta.dirname, '..')
const BIN_WINDOWS = 'C:\\Program Files\\PostgreSQL\\17\\bin'
const ENV_PG = { ...process.env, ...(process.env.SES_PG_BIN_DIR || !existsSync(BIN_WINDOWS) ? {} : { SES_PG_BIN_DIR: BIN_WINDOWS }) }
const urlBase = process.env.DATABASE_URL
const local = urlBase && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(urlBase).hostname)
const hayPg = local && (existsSync(join(ENV_PG.SES_PG_BIN_DIR ?? '', 'pg_dump.exe')) || spawnSync('pg_dump', ['--version']).status === 0)
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

describe('restauración desde SES Central sobre bases descartables', { skip: !hayPg && 'requiere DATABASE_URL local y pg_dump/pg_restore' }, () => {
  const marca = `ses_rest_${randomBytes(5).toString('hex')}`
  const BASE_GLOBAL = `${marca}_glo`
  const BASE_EMP = `${marca}_emp`
  const TEMP = mkdtempSync(join(tmpdir(), 'ses-rest-'))
  const respaldos = join(TEMP, 'respaldos')
  const raizDocs = join(TEMP, 'almacen')
  const creadas = []
  const urlDe = (nombre) => { const u = new URL(urlBase); u.pathname = `/${nombre}`; return u.toString() }
  const env = {
    ...ENV_PG, SES_GLOBAL_DATABASE_URL: urlDe(BASE_GLOBAL), DATABASE_URL: urlBase, SES_BACKUP_DIR: respaldos, SES_DOCUMENT_STORAGE_ROOT: raizDocs, SES_PG_ADMIN_URL: urlBase,
  }
  let admin
  let global
  let empresa
  let empresaId
  const documentos = []

  // El catálogo que informaría la instancia asignada: las migraciones reales del paquete, con el checksum que guarda Prisma.
  const migraciones = join(RAIZ, 'prisma', 'migrations')
  const catalogo = readdirSync(migraciones, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(migraciones, e.name, 'migration.sql')))
    .map((e) => ({ nombre: e.name, checksum: createHash('sha256').update(readFileSync(join(migraciones, e.name, 'migration.sql'))).digest('hex') }))
    .sort((a, b) => (a.nombre < b.nombre ? -1 : 1))

  const migrar = (esquema, variable, base) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, esquema)], {
      cwd: RAIZ, env: { ...process.env, [variable]: urlDe(base) }, encoding: 'utf8',
    })
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.slice(-600))
  }
  // Un cliente por consulta y se cierra: la base de la empresa no puede tener conexiones abiertas al restaurar.
  const sql = async (consulta, ...valores) => {
    const c = new PrismaClient({ datasources: { db: { url: urlDe(BASE_EMP) } } })
    try { return await c.$queryRawUnsafe(consulta, ...valores) } finally { await c.$disconnect(); await esperar(300) }
  }
  const nuevoDoc = (texto) => {
    const id = randomUUID()
    const contenido = Buffer.from(`%PDF ${texto}`)
    return { id, storageKey: `documentos/2026/12/${id}.pdf`, contenido, sha256: createHash('sha256').update(contenido).digest('hex') }
  }
  const rutaDoc = (d) => join(raizDocs, empresaId, ...d.storageKey.split('/'))
  const crearDoc = async (texto) => {
    const d = nuevoDoc(texto)
    mkdirSync(join(raizDocs, empresaId, 'documentos', '2026', '12'), { recursive: true })
    writeFileSync(rutaDoc(d), d.contenido)
    await sql(`INSERT INTO compras_documentos (id, clase, origen, pdf_nombre_original, pdf_storage_key, pdf_size_bytes, pdf_sha256, pdf_page_count, creado_por_usuario_id)
      VALUES ($1::uuid, 'COMPROBANTE_COMPRAS', 'PDF_SUBIDO', 'prueba.pdf', $2, $3, $4, 1, $5::uuid) RETURNING 1 AS ok`, d.id, d.storageKey, d.contenido.length, d.sha256, randomUUID())
    return d
  }
  const claves = async () => (await sql('SELECT pdf_storage_key FROM compras_documentos ORDER BY 1')).map((f) => f.pdf_storage_key)
  const derivadas = async (tipo) => (await admin.$queryRawUnsafe('SELECT datname FROM pg_database WHERE datname LIKE $1 ORDER BY 1', `${BASE_EMP}\\_${tipo}\\_%`)).map((f) => f.datname)

  const filaEmpresa = () => global.sesEmpresa.findUnique({ where: { id: empresaId } })
  const estado = async () => estadoMantenimiento(await filaEmpresa()).estado
  // La empresa confirmada para mantenimiento (aviso vencido y confirmación hecha).
  const ponerListo = () => global.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: new Date(Date.now() - 5000), mantenimientoListoEn: new Date() } })
  const servicio = (extra = {}) => crearServicioMantenimiento({
    db: global, obtenerPrisma: () => null, desconectar: async () => {}, registro: { contar: () => 0, listar: () => [] }, env: { SES_INSTANCIA_ID: 'A' }, verificarEsquema: async () => {}, ...extra,
  })

  const respaldarBase = async (base = BASE_EMP) => {
    await esperar(1100) // el nombre del respaldo lleva los segundos
    const r = await ejecutarCLI('respaldar', ['--database', base], {
      env, rutaBackend: RAIZ, enCaliente: true, buscarEmpresa: async () => ({ id: empresaId, razonSocial: 'Empresa de restauración', cuit: '20111111112' }),
    })
    assert.equal(r.codigoSalida, 0, r.error)
    return basename(r.informe.respaldo)
  }
  const editarManifiesto = (archivo, cambiar) => {
    const ruta = join(respaldos, `${archivo}.json`)
    const manifiesto = JSON.parse(readFileSync(ruta, 'utf8'))
    cambiar(manifiesto)
    writeFileSync(ruta, JSON.stringify(manifiesto, null, 2))
  }
  // El nombre de la base conservada lleva los segundos: dos restauraciones no pueden caer en el mismo.
  const restaurar = async (archivo, extra = {}) => {
    await esperar(1100)
    return restaurarDesdeCentral({ empresaId, archivo, catalogo, env, rutaBackend: RAIZ, db: global, ...extra })
  }
  const rechazada = async (archivo, patron, extra = {}) => {
    let fallo
    await assert.rejects(restaurar(archivo, extra), (error) => { fallo = error; return patron.test(error.message) })
    return fallo
  }

  let R1

  before(async () => {
    mkdirSync(respaldos, { recursive: true })
    mkdirSync(raizDocs, { recursive: true })
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    for (const base of [BASE_GLOBAL, BASE_EMP]) {
      assert.match(base, /^ses_rest_[0-9a-f]{10}_(glo|emp)$/)
      await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`) // si ya existiera falla: nunca se pisa ni se registra para borrar
      creadas.push(base)
    }
    migrar('prisma/global/schema.prisma', 'SES_GLOBAL_DATABASE_URL', BASE_GLOBAL)
    migrar('prisma/schema.prisma', 'DATABASE_URL', BASE_EMP)
    global = new PrismaGlobalClient({ datasources: { db: { url: urlDe(BASE_GLOBAL) } } })
    empresa = await global.sesEmpresa.create({ data: { razonSocial: 'Empresa de restauración', cuit: '20111111112', postgresDatabase: BASE_EMP, windevApiUrl: 'http://windev.test' } })
    empresaId = empresa.id
    documentos.push(await crearDoc('primer documento'), await crearDoc('segundo documento'))
    R1 = await respaldarBase()
    // La versión del paquete que generó el respaldo no es criterio de compatibilidad: se la cambia a propósito.
    editarManifiesto(R1, (m) => { m.versionPaquete = 'v0.0.1-otra-version' })
  })

  after(async () => {
    await global?.$disconnect()
    for (const base of (await admin.$queryRawUnsafe('SELECT datname FROM pg_database WHERE datname LIKE $1', `${marca}\\_%`)).map((f) => f.datname)) {
      assert.ok(base.startsWith(marca))
      await admin.$executeRawUnsafe(`DROP DATABASE "${base}" WITH (FORCE)`)
    }
    await admin?.$disconnect()
    rmSync(TEMP, { recursive: true, force: true })
  })

  test('rechaza una empresa que no está confirmada para mantenimiento, sin tocar nada', async () => {
    const antes = await claves()
    for (const [bloqueo, listo] of [[null, null], [new Date(Date.now() + 600_000), null], [new Date(Date.now() - 5000), null]]) {
      await global.sesEmpresa.update({ where: { id: empresaId }, data: { mantenimientoBloqueoDesde: bloqueo, mantenimientoListoEn: listo } })
      const error = await rechazada(R1, /no está confirmada para mantenimiento/)
      assert.equal(error.confirmacionRetirada, false)
    }
    assert.deepEqual(await claves(), antes)
    assert.deepEqual(await derivadas('nueva'), [])
    assert.deepEqual(await derivadas('previa'), [])
  })

  test('rechaza restaurar ses_global aunque una empresa estuviera configurada con ese nombre de base, sin tocar nada', async () => {
    const antes = await claves()
    await ponerListo()
    const confirmada = await filaEmpresa()
    try {
      // «ses_global» literal, en otra grafía y el nombre de la base global configurada en este entorno.
      for (const nombre of ['ses_global', ' SES_Global ', BASE_GLOBAL]) {
        await global.sesEmpresa.update({ where: { id: empresaId }, data: { postgresDatabase: nombre } })
        const error = await rechazada(R1, /ses_global no se restaura desde SES Central/)
        assert.equal(error.confirmacionRetirada, false, 'no se retiró la confirmación')
        assert.equal(error.intercambiada, false)
        const fila = await filaEmpresa()
        assert.equal(fila.mantenimientoListoEn?.getTime(), confirmada.mantenimientoListoEn.getTime(), 'la confirmación sigue intacta')
        assert.equal(fila.mantenimientoBloqueoDesde?.getTime(), confirmada.mantenimientoBloqueoDesde.getTime())
      }
    } finally {
      await global.sesEmpresa.update({ where: { id: empresaId }, data: { postgresDatabase: BASE_EMP } })
    }
    assert.deepEqual(await claves(), antes)
    assert.deepEqual(await derivadas('nueva'), [])
    assert.deepEqual(await derivadas('previa'), [])
  })

  test('un rechazo de la autenticación administrativa de PostgreSQL se informa con un mensaje propio, sin la credencial, y la base queda intacta', async () => {
    const antes = await claves()
    await ponerListo()
    // El rechazo llega al intentar usar la credencial administrativa (después del plan): el procedimiento real, con su falla simulada en ese punto.
    const rechazo = async (modo, argumentos, opciones) => {
      if (argumentos.includes('--execute')) {
        throw Object.assign(new Error('Authentication failed against database server at `postgres`, the provided database credentials for `ses_admin` are not valid.'), { code: 'P1000' })
      }
      return ejecutarCLI(modo, argumentos, opciones)
    }
    const error = await rechazada(R1, /rechazó la credencial administrativa del ejecutor/, { env: { ...env, SES_PG_ADMIN_URL: urlBase.replace(/\/\/[^@]*@/, '//ses_admin:Clave-Que-No-Debe-Verse@') }, ejecutar: rechazo })
    assert.equal(error.message.includes('Clave-Que-No-Debe-Verse'), false)
    assert.equal(error.message.includes('ses_admin'), false)
    // Se había retirado la confirmación (la empresa queda bloqueada y reconfirmable); no se tocó ninguna base ni documento.
    assert.equal([error.confirmacionRetirada, error.intercambiada].join(), 'true,false')
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.BLOQUEADO)
    assert.deepEqual(await claves(), antes)
    assert.deepEqual(await derivadas('nueva'), [])
    assert.deepEqual(await derivadas('previa'), [])
    // Otro error de la herramienta no se disfraza de problema de autenticación.
    const otro = async (modo, argumentos, opciones) => { if (argumentos.includes('--execute')) throw new Error('connection reset'); return ejecutarCLI(modo, argumentos, opciones) }
    await ponerListo()
    const distinto = await rechazada(R1, /connection reset/, { ejecutar: otro })
    assert.equal(distinto.message.includes('credencial administrativa'), false)
  })

  test('restaura la base y los PDF, conserva la anterior como _previa_ y devuelve una nueva confirmación', async () => {
    const [d1, d2] = documentos
    const d3 = await crearDoc('documento posterior al respaldo')
    await sql('DELETE FROM compras_documentos WHERE id = $1::uuid RETURNING 1 AS ok', d1.id)
    rmSync(rutaDoc(d1))
    await ponerListo()

    const r = await restaurar(R1)
    creadas.push(r.basePrevia)
    assert.deepEqual([r.estado, r.base, r.instancia, r.archivo], ['RESTAURADA', BASE_EMP, 'A', R1])
    assert.match(r.basePrevia, new RegExp(`^${BASE_EMP}_previa_\\d{14}$`))
    // La base volvió al respaldo: el documento posterior ya no figura, el eliminado volvió, y el PDF faltante se repuso.
    assert.deepEqual(await claves(), [d1, d2].map((d) => d.storageKey).sort())
    assert.deepEqual(readFileSync(rutaDoc(d1)), d1.contenido)
    assert.ok(existsSync(rutaDoc(d3)), 'no se elimina ningún archivo documental')
    // La anterior quedó conservada, con lo que tenía.
    assert.deepEqual(await derivadas('previa'), [r.basePrevia])
    const previa = new PrismaClient({ datasources: { db: { url: urlDe(r.basePrevia) } } })
    try {
      assert.deepEqual((await previa.$queryRawUnsafe('SELECT pdf_storage_key FROM compras_documentos ORDER BY 1')).map((f) => f.pdf_storage_key), [d2, d3].map((d) => d.storageKey).sort())
    } finally { await previa.$disconnect() }
    assert.deepEqual(await derivadas('nueva'), [])
    // Mantenimiento: sigue bloqueada, con una confirmación nueva y sin posibilidad de cancelar.
    const fila = await filaEmpresa()
    assert.equal(trasladoIniciado(fila), true)
    assert.ok(fila.mantenimientoListoEn)
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.LISTO)
    // El respaldo no se modifica ni se borra.
    assert.ok(existsSync(join(respaldos, R1)) && existsSync(join(respaldos, `${R1}.json`)) && existsSync(join(respaldos, `${R1}.documentos`)))
  })

  test('durante la restauración no se puede habilitar, confirmar ni cancelar; al terminar se habilita con la confirmación nueva', async () => {
    await ponerListo()
    const intentos = []
    const ejecutarComando = async (binario, argumentos, opciones) => {
      if (String(binario).includes('pg_restore') && argumentos.includes('--single-transaction')) {
        const s = servicio()
        intentos.push(await Promise.allSettled([s.habilitar(empresaId), s.cancelar(empresaId), s.confirmar(empresaId)]))
        assert.equal(await estado(), ESTADOS_MANTENIMIENTO.BLOQUEADO, 'sin confirmación durante la intervención')
      }
      return ejecutarProceso(binario, argumentos, opciones)
    }
    const r = await restaurar(R1, { dependencias: { ejecutarComando } })
    creadas.push(r.basePrevia)
    assert.equal(r.estado, 'RESTAURADA')
    assert.equal(intentos.length, 1)
    assert.deepEqual(intentos[0].map((i) => i.status), ['rejected', 'rejected', 'rejected'])
    assert.match(intentos[0][0].reason.message, /Sólo se habilita una empresa confirmada/)
    assert.match(intentos[0][1].reason.message, /traslado u otra operación en curso/)
    assert.match(intentos[0][2].reason.message, /traslado u otra operación en curso/)
    // Terminada, sí: la confirmación nueva permite la habilitación expresa del Supervisor.
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.LISTO)
    const base = new PrismaClient({ datasources: { db: { url: urlDe(BASE_EMP) } } })
    try {
      const habilitada = await servicio({ obtenerPrisma: () => base }).habilitar(empresaId)
      assert.equal(habilitada.estado, ESTADOS_MANTENIMIENTO.NINGUNO)
    } finally { await base.$disconnect(); await esperar(300) }
  })

  test('migraciones incompatibles se rechazan antes de sustituir, aun con la misma cantidad; la empresa queda bloqueada hasta confirmarla', async () => {
    const casos = [
      ['mismos nombres en cantidad, otros nombres', catalogo.map((m, i) => (i === 0 ? { ...m, nombre: `${m.nombre}_x` } : m)), /tiene migraciones que la instancia no incluye.*le faltan migraciones que la instancia exige/s],
      ['la instancia exige una migración más', [...catalogo, { nombre: '29990101000000_futura', checksum: 'a'.repeat(64) }], /le faltan migraciones que la instancia exige \(29990101000000_futura\)/],
      ['la base tiene una migración que la instancia no incluye', catalogo.slice(1), /tiene migraciones que la instancia no incluye/],
      ['mismo nombre, contenido distinto', catalogo.map((m, i) => (i === 0 ? { ...m, checksum: 'b'.repeat(64) } : m)), /difieren en contenido/],
      ['sin catálogo', [], /no se obtuvo un catálogo de migraciones válido/],
    ]
    const antes = await claves()
    const previas = await derivadas('previa')
    for (const [descripcion, malo, patron] of casos) {
      await ponerListo()
      const error = await rechazada(R1, patron, { catalogo: malo })
      assert.equal(error.confirmacionRetirada, true, descripcion)
      assert.equal(error.intercambiada, false, descripcion)
      assert.match(error.message, /No se sustituyó la base/, descripcion)
      assert.deepEqual(await claves(), antes, descripcion)
      assert.deepEqual(await derivadas('nueva'), [], descripcion)
      assert.deepEqual(await derivadas('previa'), previas, descripcion)
      assert.equal(await estado(), ESTADOS_MANTENIMIENTO.BLOQUEADO, descripcion)
    }
    // La empresa no se habilita sola: el Supervisor la confirma de nuevo.
    assert.equal((await servicio().confirmar(empresaId)).estado, ESTADOS_MANTENIMIENTO.LISTO)
  })

  test('un fallo antes del intercambio conserva la base original y bloquea la empresa', async () => {
    await ponerListo()
    const antes = await claves()
    const ejecutarComando = async (binario, argumentos, opciones) => (String(binario).includes('pg_restore') && argumentos.includes('--single-transaction')
      ? { codigo: 1, salida: 'fallo simulado' }
      : ejecutarProceso(binario, argumentos, opciones))
    const error = await rechazada(R1, /La restauración falló; la base original no se modificó.*fallo simulado/s, { dependencias: { ejecutarComando } })
    assert.deepEqual([error.confirmacionRetirada, error.intercambiada], [true, false])
    assert.deepEqual(await claves(), antes)
    assert.deepEqual(await derivadas('nueva'), [], 'la base temporal se elimina')
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.BLOQUEADO)
  })

  test('manifiesto, respaldo o documentos inválidos se rechazan; los que se detectan antes de empezar no retiran la confirmación', async () => {
    const antes = await claves()
    const previas = await derivadas('previa')
    const sinCambios = async (error, retirada) => {
      assert.equal(error.confirmacionRetirada, retirada)
      assert.deepEqual(await claves(), antes)
      assert.deepEqual(await derivadas('nueva'), [])
      assert.deepEqual(await derivadas('previa'), previas)
    }

    // Nombres que no son un archivo de la carpeta de respaldos.
    for (const malo of ['../x.dump', 'a/b.dump', 'a\\b.dump', 'x.sql', '']) {
      await assert.rejects(restaurarDesdeCentral({ empresaId, archivo: malo, catalogo, env, rutaBackend: RAIZ, db: global }), /Nombre de respaldo no válido/)
    }
    await assert.rejects(restaurarDesdeCentral({ empresaId, archivo: 'no_existe.dump', catalogo, env, rutaBackend: RAIZ, db: global }), /no existe/)

    // Dump alterado: su SHA-256 no coincide con el manifiesto.
    const alterado = await respaldarBase()
    appendFileSync(join(respaldos, alterado), 'basura')
    await ponerListo()
    await sinCambios(await rechazada(alterado, /alterado o incompleto/), false)
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.LISTO, 'la confirmación sigue intacta')

    // Copia de documentos del respaldo alterada.
    const pdfAlterado = await respaldarBase()
    const [uno] = documentos
    writeFileSync(join(`${join(respaldos, pdfAlterado)}.documentos`, empresaId, ...uno.storageKey.split('/')), 'alterado')
    await sinCambios(await rechazada(pdfAlterado, /copia de documentos del respaldo está incompleta o alterada/), false)
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.LISTO)

    // Respaldo de otra empresa (CUIT distinto) y respaldo de ses_global.
    const ajeno = await respaldarBase()
    editarManifiesto(ajeno, (m) => { m.empresa.cuit = '30999999999' })
    await sinCambios(await rechazada(ajeno, /pertenece a otra empresa/), false)
    const global1 = await respaldarBase(BASE_GLOBAL)
    await sinCambios(await rechazada(global1, /es de global/), false)
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.LISTO)

    // Manifiesto cuyas referencias documentales no coinciden con las de la base restaurada: se detecta sobre la base temporal, antes del intercambio.
    const incompleto = await respaldarBase()
    editarManifiesto(incompleto, (m) => { m.documentos.archivos.pop() })
    const error = await rechazada(incompleto, /referencias documentales de la base restaurada no coinciden con el manifiesto/)
    await sinCambios(error, true)
    assert.equal(error.intercambiada, false)
    assert.equal(await estado(), ESTADOS_MANTENIMIENTO.BLOQUEADO)

    // Respaldo sin la lista de documentos de una base que los tiene: falta información documental, no se sustituye.
    await ponerListo()
    const sinLista = await respaldarBase()
    editarManifiesto(sinLista, (m) => { delete m.documentos })
    await sinCambios(await rechazada(sinLista, /referencias documentales de la base restaurada no coinciden con el manifiesto/), true)
  })
})
