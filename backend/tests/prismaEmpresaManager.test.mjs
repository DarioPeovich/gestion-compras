import assert from 'node:assert/strict'
import test from 'node:test'
import prisma from '../src/config/prisma.js'
import prismaGlobal from '../src/config/prismaGlobal.js'
import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'

const BASE_DESCARTABLE = 'ses_compras_baseline_test'
const BASE_COMPRAS = 'compras_dev'

test('valida defensivamente postgresDatabase', () => {
  for (const nombreInvalido of [
    '',
    'base/invalida',
    'base?parametro=otro',
    'base#fragmento',
    'postgresql://host/base',
    'base con espacios',
  ]) {
    assert.throws(() => obtenerPrismaEmpresa(nombreInvalido), TypeError)
  }

  for (const nombreValido of [BASE_COMPRAS, BASE_DESCARTABLE, 'BD_0001']) {
    assert.doesNotThrow(() => obtenerPrismaEmpresa(nombreValido))
  }
})

test('solicitudes simultáneas reutilizan la instancia de una misma base', async () => {
  const clientes = await Promise.all(
    Array.from({ length: 10 }, async () => obtenerPrismaEmpresa(BASE_DESCARTABLE)),
  )

  for (const cliente of clientes) assert.strictEqual(cliente, clientes[0])
})

test('reutiliza clientes por base y mantiene separadas las bases empresariales', async () => {
  const prismaDescartable = obtenerPrismaEmpresa(BASE_DESCARTABLE)
  const mismaInstancia = obtenerPrismaEmpresa(BASE_DESCARTABLE)
  const prismaCompras = obtenerPrismaEmpresa(BASE_COMPRAS)

  assert.strictEqual(mismaInstancia, prismaDescartable)
  assert.notStrictEqual(prismaCompras, prismaDescartable)
  assert.equal(await prismaDescartable.compras_comprobantes_tipo.count(), 13)
  assert.equal(await prismaCompras.compras_comprobantes_tipo.count(), 13)
})

test('desconecta y vacía la caché empresarial', async () => {
  const instanciaAnterior = obtenerPrismaEmpresa(BASE_DESCARTABLE)
  await desconectarPrismasEmpresa()
  const instanciaNueva = obtenerPrismaEmpresa(BASE_DESCARTABLE)

  assert.notStrictEqual(instanciaNueva, instanciaAnterior)
  assert.equal(await instanciaNueva.compras_comprobantes_tipo.count(), 13)
})

test('Prisma Global y Prisma monobase continúan operativos', async () => {
  assert.equal(await prismaGlobal.sesEmpresa.count() >= 0, true)
  assert.equal(await prisma.compras_comprobantes_tipo.count(), 13)
})

test.after(async () => {
  await desconectarPrismasEmpresa()
  await prismaGlobal.$disconnect()
  await prisma.$disconnect()
})
