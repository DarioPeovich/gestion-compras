import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const schemaUrl = new URL('../prisma/schema.prisma', import.meta.url)
const migrationUrl = new URL(
  '../prisma/migrations/20260905000000_semantica_cantidad_default_proveedores/migration.sql',
  import.meta.url,
)

test('Prisma incorpora el default nullable de semántica de cantidad del proveedor', async () => {
  const schema = await readFile(schemaUrl, 'utf8')
  assert.match(
    schema,
    /semantica_cantidad_default\s+String\?\s+@db\.VarChar\(10\)/,
  )
})

test('migración empresarial admite NULL, UNIDADES y PACK mediante CHECK', async () => {
  const sql = await readFile(migrationUrl, 'utf8')
  assert.match(sql, /ADD COLUMN "semantica_cantidad_default" VARCHAR\(10\)/)
  assert.match(sql, /"semantica_cantidad_default" IS NULL/)
  assert.match(sql, /"semantica_cantidad_default" IN \('UNIDADES', 'PACK'\)/)
  assert.doesNotMatch(sql, /empresa_id/i)
})
