// Prevalidación de SES Central (documento 10, sección 21.9, 6D.3) contra PostgreSQL real y una base global DESCARTABLE: nombre aleatorio (prefijo ses_ac_), creada y
// eliminada por la prueba, sólo en un PostgreSQL local. Corre el script fijo verificarCentral.mjs como lo haría la imagen candidata. No toca ninguna base existente.
// Requiere DATABASE_URL local; ejecutar con `node --env-file=.env --test`.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import test, { after, before, describe } from 'node:test'

import { PrismaClient } from '@prisma/client'

const RAIZ = join(import.meta.dirname, '..')
const urlBase = process.env.DATABASE_URL
const local = urlBase && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(urlBase).hostname)

describe('verificarCentral sobre una base global descartable', { skip: !local && 'requiere DATABASE_URL local' }, () => {
  const BASE = `ses_ac_${randomBytes(5).toString('hex')}`
  const urlDe = (nombre) => { const u = new URL(urlBase); u.pathname = `/${nombre}`; return u.toString() }
  let admin
  let global

  const correr = () => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'verificarCentral.mjs')], {
      cwd: RAIZ, env: { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE), VERSION_BACKEND: 'v-prueba' }, encoding: 'utf8',
    })
    return { status: r.status, informe: JSON.parse(r.stdout) }
  }

  before(async () => {
    assert.match(BASE, /^ses_ac_[0-9a-f]{10}$/)
    admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
    await admin.$executeRawUnsafe(`CREATE DATABASE "${BASE}"`) // si ya existiera falla: nunca se pisa
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', join(RAIZ, 'prisma', 'global', 'schema.prisma')], {
      cwd: RAIZ, env: { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(BASE) }, encoding: 'utf8',
    })
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`.slice(-600))
    global = new PrismaClient({ datasources: { db: { url: urlDe(BASE) } } })
  })

  after(async () => {
    await global?.$disconnect()
    if (admin) {
      for (const { datname } of await admin.$queryRawUnsafe('SELECT datname FROM pg_database WHERE datname LIKE $1', `${BASE}%`)) {
        assert.ok(datname.startsWith('ses_ac_'))
        await admin.$executeRawUnsafe(`DROP DATABASE "${datname}" WITH (FORCE)`)
      }
      await admin.$disconnect()
    }
  })

  const historial = () => global.$queryRawUnsafe('SELECT migration_name, checksum FROM _prisma_migrations ORDER BY migration_name')

  test('con el historial exacto es compatible y declara el contrato', () => {
    const { status, informe } = correr()
    assert.equal(status, 0)
    assert.deepEqual([informe.ok, informe.contrato, informe.consultaOperacion], [true, 1, true])
    assert.ok(typeof informe.version === 'string' && informe.version.length > 0, 'informa la versión que ejecuta (VERSION.json de la imagen)')
    assert.equal(informe.migraciones.compatible, true, JSON.stringify(informe.migraciones))
    assert.ok(informe.migraciones.aplicadas > 0 && informe.migraciones.aplicadas === informe.migraciones.catalogo)
  })

  test('detecta una migración pendiente, una desconocida, una modificada y una fallida, y no escribe nada', async () => {
    const antes = await historial()
    const [primera, ...resto] = antes

    // Pendiente: falta una del catálogo.
    await global.$executeRawUnsafe('DELETE FROM _prisma_migrations WHERE migration_name = $1', primera.migration_name)
    let r = correr().informe.migraciones
    assert.deepEqual([r.compatible, r.pendientes], [false, [primera.migration_name]])
    await global.$executeRawUnsafe('INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES (gen_random_uuid(), $1, $2, now(), now(), 1)', primera.checksum, primera.migration_name)

    // Desconocida: la base tiene una que esta versión no incluye. Igual cantidad que el catálogo si se saca otra: no se confía en el recuento.
    await global.$executeRawUnsafe('INSERT INTO _prisma_migrations (id, checksum, migration_name, started_at, finished_at, applied_steps_count) VALUES (gen_random_uuid(), $1, $2, now(), now(), 1)', 'f'.repeat(64), '29990101000000_futura')
    r = correr().informe.migraciones
    assert.deepEqual([r.compatible, r.desconocidas], [false, ['29990101000000_futura']])
    await global.$executeRawUnsafe('DELETE FROM _prisma_migrations WHERE migration_name = $1', '29990101000000_futura')

    // Mismo nombre, otro contenido.
    await global.$executeRawUnsafe('UPDATE _prisma_migrations SET checksum = $1 WHERE migration_name = $2', 'e'.repeat(64), resto[0].migration_name)
    r = correr().informe.migraciones
    assert.deepEqual([r.compatible, r.distintas], [false, [resto[0].migration_name]])
    await global.$executeRawUnsafe('UPDATE _prisma_migrations SET checksum = $1 WHERE migration_name = $2', resto[0].checksum, resto[0].migration_name)

    // Fallida (sin terminar y sin revertir).
    await global.$executeRawUnsafe('UPDATE _prisma_migrations SET finished_at = NULL WHERE migration_name = $1', resto[1].migration_name)
    r = correr().informe.migraciones
    assert.equal(r.compatible, false)
    assert.deepEqual(r.fallidas, [resto[1].migration_name])
    await global.$executeRawUnsafe('UPDATE _prisma_migrations SET finished_at = now() WHERE migration_name = $1', resto[1].migration_name)

    // Restablecido, todo vuelve a ser compatible y el contenido no cambió.
    assert.equal(correr().informe.migraciones.compatible, true)
    assert.deepEqual((await historial()).map((f) => [f.migration_name, f.checksum]).sort(), antes.map((f) => [f.migration_name, f.checksum]).sort())
  })

  test('sin historial de Prisma informa el error y falla, sin crear nada', async () => {
    const vacia = `${BASE}_vacia`
    await admin.$executeRawUnsafe(`CREATE DATABASE "${vacia}"`)
    const r = spawnSync(process.execPath, [join(RAIZ, 'scripts', 'verificarCentral.mjs')], { cwd: RAIZ, env: { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(vacia) }, encoding: 'utf8' })
    assert.equal(r.status, 1)
    const informe = JSON.parse(r.stdout)
    assert.equal(informe.ok, false)
    assert.match(informe.error, /historial de migraciones/)
    const c = new PrismaClient({ datasources: { db: { url: urlDe(vacia) } } })
    try {
      assert.deepEqual(await c.$queryRawUnsafe("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'"), [])
    } finally { await c.$disconnect() }
  })
})
