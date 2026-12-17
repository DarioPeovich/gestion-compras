import assert from 'node:assert/strict'
import test from 'node:test'

import { crearObtenerContextoEmpresa } from '../src/controllers/auth.controller.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'

const EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const OTRA_EMPRESA_ID = '33333333-3333-4333-8333-333333333333'

const EMPRESA = {
  id: EMPRESA_ID,
  razonSocial: 'Empresa de prueba SA',
  cuit: '30712345678',
  postgresDatabase: 'BD_0001',
  windevApiUrl: 'http://empresa-prueba.local',
  activa: true,
}

const crearDb = ({ empresa = EMPRESA } = {}) => {
  const consultas = []
  return {
    consultas,
    sesEmpresa: {
      findUnique: async (argumentos) => {
        consultas.push(argumentos)
        return empresa
      },
    },
  }
}

const ejecutarResolver = async ({ req = {}, db = crearDb() } = {}) => {
  let error
  let continuado = false
  await crearResolverContextoEmpresa({ db })(req, {}, (resultado) => {
    error = resultado
    continuado = !resultado
  })
  return { req, db, error, continuado }
}

test('request sin req.auth devuelve 401', async () => {
  const resultado = await ejecutarResolver()
  assert.equal(resultado.error?.status, 401)
  assert.equal(resultado.error?.message, 'No autenticado')
  assert.equal(resultado.db.consultas.length, 0)
})

test('ADMIN_SES sin empresa devuelve 403', async () => {
  const resultado = await ejecutarResolver({
    req: { auth: { usuarioId: '1', login: 'Supervisor', rol: 'ADMIN_SES', empresaId: null } },
  })
  assert.equal(resultado.error?.status, 403)
  assert.equal(resultado.error?.message, 'Acceso denegado')
  assert.equal(resultado.db.consultas.length, 0)
})

test('usuario empresarial activo obtiene la estructura exacta de contextoEmpresa', async () => {
  const resultado = await ejecutarResolver({
    req: { auth: { usuarioId: '1', login: 'empresa', rol: 'USUARIO', empresaId: EMPRESA_ID } },
  })
  assert.equal(resultado.continuado, true)
  assert.deepEqual(resultado.req.contextoEmpresa, {
    empresaId: EMPRESA_ID,
    razonSocial: EMPRESA.razonSocial,
    cuit: EMPRESA.cuit,
    postgresDatabase: EMPRESA.postgresDatabase,
    windevApiUrl: EMPRESA.windevApiUrl,
  })
  assert.deepEqual(resultado.db.consultas[0], {
    where: { id: EMPRESA_ID },
    select: {
      id: true,
      razonSocial: true,
      cuit: true,
      postgresDatabase: true,
      windevApiUrl: true,
      activa: true,
      instanciaId: true,
      mantenimientoBloqueoDesde: true,
      mantenimientoListoEn: true,
    },
  })
})

test('empresa inexistente devuelve 403', async () => {
  const resultado = await ejecutarResolver({
    req: { auth: { empresaId: EMPRESA_ID } },
    db: crearDb({ empresa: null }),
  })
  assert.equal(resultado.error?.status, 403)
})

test('empresa inactiva devuelve 403', async () => {
  const resultado = await ejecutarResolver({
    req: { auth: { empresaId: EMPRESA_ID } },
    db: crearDb({ empresa: { ...EMPRESA, activa: false } }),
  })
  assert.equal(resultado.error?.status, 403)
})

test('ignora empresaId de query, body y params y usa exclusivamente req.auth', async () => {
  const req = {
    auth: { empresaId: EMPRESA_ID },
    query: { empresaId: OTRA_EMPRESA_ID },
    body: { empresaId: OTRA_EMPRESA_ID },
    params: { empresaId: OTRA_EMPRESA_ID },
  }
  const resultado = await ejecutarResolver({ req })
  assert.equal(resultado.continuado, true)
  assert.deepEqual(resultado.db.consultas[0].where, { id: EMPRESA_ID })
  assert.equal(resultado.req.contextoEmpresa.empresaId, EMPRESA_ID)
})

test('endpoint contexto-empresa devuelve sólo la proyección pública definida', async () => {
  const resultado = await ejecutarResolver({
    req: { auth: { empresaId: EMPRESA_ID } },
  })
  let body
  // La proyección pública de la empresa no cambia; se le agregan los valores vigentes de la parametrización (aquí, un servicio simulado).
  const obtenerContextoEmpresa = crearObtenerContextoEmpresa({ obtenerPrisma: () => ({}), crearServicio: () => ({ valoresVigentes: async () => ({ 'prueba.clave': '1' }) }) })
  await obtenerContextoEmpresa(resultado.req, { json: (valor) => { body = valor } })
  assert.deepEqual(body, {
    empresa: {
      id: EMPRESA_ID,
      razonSocial: EMPRESA.razonSocial,
      cuit: EMPRESA.cuit,
      postgresDatabase: EMPRESA.postgresDatabase,
      windevApiUrl: EMPRESA.windevApiUrl,
    },
    parametros: { 'prueba.clave': '1' },
  })
})
