// Migración de ses_global a instancias A/B sobre una base descartable ya poblada (documento 10, sección 20.8). Opt-in: SES_CENTRAL_PG_REAL=1.
// Se crea una base con nombre aleatorio, se migra hasta la versión anterior, se la puebla y recién entonces se aplica la migración nueva.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { PrismaClient } from '@prisma/client'

const RAIZ = join(import.meta.dirname, '..')
const NUEVA = '20261216000000_instancias_comerciales'

test('la migración conserva empresas, usuarios y sesiones, y deja todo en A', { skip: process.env.SES_CENTRAL_PG_REAL !== '1' }, async () => {
  process.loadEnvFile(join(RAIZ, '.env'))
  const base = `ses_central_${randomBytes(5).toString('hex')}_mig`
  const urlDe = (nombre) => { const u = new URL(process.env.DATABASE_URL); u.pathname = `/${nombre}`; return u.toString() }
  const desplegar = (esquema) => {
    const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), 'migrate', 'deploy', '--schema', esquema], { cwd: RAIZ, env: { ...process.env, SES_GLOBAL_DATABASE_URL: urlDe(base) }, encoding: 'utf8' })
    assert.equal(r.status, 0, r.stdout + r.stderr)
  }
  const admin = new PrismaClient({ datasources: { db: { url: urlDe('postgres') } } })
  const global = new PrismaClient({ datasources: { db: { url: urlDe(base) } } })
  const carpeta = mkdtempSync(join(tmpdir(), 'ses-migracion-'))
  await admin.$executeRawUnsafe(`CREATE DATABASE "${base}"`)
  try {
    // Estado anterior: la misma carpeta de Prisma sin la migración nueva.
    cpSync(join(RAIZ, 'prisma', 'global'), join(carpeta, 'global'), { recursive: true, filter: (origen) => !origen.endsWith(NUEVA) && !origen.includes(`${NUEVA}`) })
    assert.ok(!readdirSync(join(carpeta, 'global', 'migrations')).includes(NUEVA))
    desplegar(join(carpeta, 'global', 'schema.prisma'))
    assert.equal((await global.$queryRawUnsafe(`SELECT to_regclass('public.ses_instancias')::text AS t`))[0].t, null, 'todavía no existe')

    const [{ id: empresa1 }] = await global.$queryRawUnsafe(`INSERT INTO ses_empresas (razon_social, cuit, postgres_database, windev_api_url) VALUES ('Uno', '30111111111', 'db_uno', 'http://x') RETURNING id::text`)
    const [{ id: empresa2 }] = await global.$queryRawUnsafe(`INSERT INTO ses_empresas (razon_social, cuit, postgres_database, windev_api_url, activa) VALUES ('Dos', '30222222222', 'db_dos', 'http://x', false) RETURNING id::text`)
    const [{ id: usuario }] = await global.$queryRawUnsafe(`INSERT INTO ses_usuarios (login, password_hash, empresa_id, rol, windev_user_id) VALUES ('ana', 'hash', '${empresa1}', 'ADMIN_EMPRESA', 7) RETURNING id::text`)
    await global.$executeRawUnsafe(`INSERT INTO ses_usuarios (login, password_hash, rol) VALUES ('sup', 'hash', 'ADMIN_SES')`)
    await global.$executeRawUnsafe(`INSERT INTO ses_sesiones (token_hash, usuario_id, empresa_id, expires_at) VALUES ('t1', '${usuario}', '${empresa1}', NOW() + INTERVAL '1 hour')`)
    const foto = async () => ({
      empresas: await global.$queryRawUnsafe(`SELECT id::text, razon_social, cuit, postgres_database, activa FROM ses_empresas ORDER BY razon_social`),
      usuarios: await global.$queryRawUnsafe(`SELECT id::text, login, empresa_id::text, rol, windev_user_id FROM ses_usuarios ORDER BY login`),
      sesiones: await global.$queryRawUnsafe(`SELECT token_hash, usuario_id::text, empresa_id::text, revoked_at FROM ses_sesiones`),
    })
    const antes = await foto()

    desplegar(join(RAIZ, 'prisma', 'global', 'schema.prisma'))

    assert.deepEqual(await foto(), antes, 'empresas, usuarios y sesiones intactos')
    const asignaciones = await global.$queryRawUnsafe(`SELECT id::text, instancia_id FROM ses_empresas ORDER BY razon_social`)
    assert.deepEqual(asignaciones, [{ id: empresa2, instancia_id: 'A' }, { id: empresa1, instancia_id: 'A' }], 'todas las existentes, también la inactiva, quedan en A')
    assert.deepEqual(await global.$queryRawUnsafe(`SELECT id, rol, version, version_aprobada FROM ses_instancias ORDER BY id`), [
      { id: 'A', rol: 'ESTABLE', version: null, version_aprobada: null },
      { id: 'B', rol: 'PILOTO', version: null, version_aprobada: null },
    ])
    // Código anterior: inserta sin conocer la columna y la sesión sigue siendo válida.
    const [{ instancia_id: porDefecto }] = await global.$queryRawUnsafe(`INSERT INTO ses_empresas (razon_social, cuit, postgres_database, windev_api_url) VALUES ('Tres', '30333333333', 'db_tres', 'http://x') RETURNING instancia_id`)
    assert.equal(porDefecto, 'A')
    // Integridad: sólo A o B.
    await assert.rejects(global.$executeRawUnsafe(`UPDATE ses_empresas SET instancia_id = 'C' WHERE id = '${empresa1}'`))
    await assert.rejects(global.$executeRawUnsafe(`INSERT INTO ses_instancias (id, rol) VALUES ('C', 'ESTABLE')`))
  } finally {
    await global.$disconnect()
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${base}" WITH (FORCE)`)
    await admin.$disconnect()
    rmSync(carpeta, { recursive: true, force: true })
  }
})
