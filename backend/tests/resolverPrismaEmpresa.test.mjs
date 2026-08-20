import assert from 'node:assert/strict'
import test from 'node:test'

import prisma from '../src/config/prisma.js'
import prismaGlobal from '../src/config/prismaGlobal.js'
import {
  desconectarPrismasEmpresa,
  obtenerPrismaEmpresa,
} from '../src/config/prismaEmpresaManager.js'
import { obtenerPrismaContextoEmpresa } from '../src/controllers/auth.controller.js'
import { crearResolverPrismaEmpresa } from '../src/middleware/resolverPrismaEmpresa.js'

const EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const BASE_DESCARTABLE = 'ses_compras_baseline_test'
const BASE_COMPRAS = 'compras_dev'

const CONTEXTO_BASE = {
  empresaId: EMPRESA_ID,
  razonSocial: 'Empresa de prueba SA',
  cuit: '30712345678',
  postgresDatabase: BASE_DESCARTABLE,
  windevApiUrl: 'http://empresa-prueba.local',
}

const ejecutarResolver = ({ req = {}, obtenerPrisma } = {}) => {
  let error
  let continuado = false
  crearResolverPrismaEmpresa({ obtenerPrisma })(req, {}, (resultado) => {
    error = resultado
    continuado = !resultado
  })
  return { req, error, continuado }
}

test('rechaza request sin req.auth con 401', () => {
  const resultado = ejecutarResolver()
  assert.equal(resultado.error?.status, 401)
  assert.equal(resultado.error?.message, 'No autenticado')
  assert.equal(resultado.req.prismaEmpresa, undefined)
})

test('rechaza request autenticada sin req.contextoEmpresa con 403', () => {
  const resultado = ejecutarResolver({ req: { auth: { empresaId: EMPRESA_ID } } })
  assert.equal(resultado.error?.status, 403)
  assert.equal(resultado.error?.message, 'Acceso denegado')
  assert.equal(resultado.req.prismaEmpresa, undefined)
})

test('rechaza postgresDatabase faltante o inválido sin fallback', () => {
  for (const postgresDatabase of [undefined, '', 'base/invalida', 'base?otra=1']) {
    const req = {
      auth: { empresaId: EMPRESA_ID },
      contextoEmpresa: { ...CONTEXTO_BASE, postgresDatabase },
    }
    const resultado = ejecutarResolver({ req })
    assert.ok(resultado.error instanceof TypeError)
    assert.equal(resultado.continuado, false)
    assert.equal(resultado.req.prismaEmpresa, undefined)
  }
})

test('usa exclusivamente contextoEmpresa.postgresDatabase y asigna el cliente', () => {
  const llamadas = []
  const cliente = { nombre: 'cliente-controlado' }
  const req = {
    auth: { empresaId: EMPRESA_ID },
    contextoEmpresa: CONTEXTO_BASE,
    body: { empresaId: 'otra', postgresDatabase: BASE_COMPRAS },
    query: { empresaId: 'otra', postgresDatabase: BASE_COMPRAS },
    params: { empresaId: 'otra', postgresDatabase: BASE_COMPRAS },
  }
  const resultado = ejecutarResolver({
    req,
    obtenerPrisma: (postgresDatabase) => {
      llamadas.push(postgresDatabase)
      return cliente
    },
  })

  assert.equal(resultado.continuado, true)
  assert.strictEqual(resultado.req.prismaEmpresa, cliente)
  assert.deepEqual(llamadas, [BASE_DESCARTABLE])
})

test('cadena controlada consulta la base empresarial y devuelve respuesta diagnóstica', async () => {
  const req = {
    auth: { empresaId: EMPRESA_ID },
    contextoEmpresa: CONTEXTO_BASE,
  }
  const resultado = ejecutarResolver({ req })
  assert.equal(resultado.continuado, true)

  let body
  let error
  await obtenerPrismaContextoEmpresa(req, { json: (valor) => { body = valor } }, (valor) => {
    error = valor
  })

  assert.equal(error, undefined)
  assert.deepEqual(body, {
    empresa: {
      id: EMPRESA_ID,
      razonSocial: CONTEXTO_BASE.razonSocial,
      postgresDatabase: BASE_DESCARTABLE,
    },
    database: {
      ok: true,
      tiposComprobante: 13,
    },
  })
  assert.equal(JSON.stringify(body).includes('windevApiUrl'), false)
})

test('reutiliza por base y separa clientes de bases diferentes', () => {
  const primeraRequest = ejecutarResolver({
    req: { auth: { empresaId: EMPRESA_ID }, contextoEmpresa: CONTEXTO_BASE },
  })
  const segundaRequest = ejecutarResolver({
    req: { auth: { empresaId: EMPRESA_ID }, contextoEmpresa: { ...CONTEXTO_BASE } },
  })
  const requestCompras = ejecutarResolver({
    req: {
      auth: { empresaId: EMPRESA_ID },
      contextoEmpresa: { ...CONTEXTO_BASE, postgresDatabase: BASE_COMPRAS },
    },
  })

  assert.strictEqual(primeraRequest.req.prismaEmpresa, segundaRequest.req.prismaEmpresa)
  assert.notStrictEqual(primeraRequest.req.prismaEmpresa, requestCompras.req.prismaEmpresa)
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

