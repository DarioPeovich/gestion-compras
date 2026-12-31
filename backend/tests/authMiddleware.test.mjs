import assert from 'node:assert/strict'
import test from 'node:test'

import {
  me,
  opcionesEliminarCookieSesion,
} from '../src/controllers/auth.controller.js'
import { crearMiddlewareAutenticacion } from '../src/middleware/autenticarRequest.js'
import {
  autenticarTokenSesion,
  AuthError,
  hashTokenSesion,
} from '../src/services/authService.js'

const AHORA = new Date('2026-08-16T13:00:00.000Z')
const TOKEN = 'token-opaco-de-prueba'
const USUARIO_ID = '11111111-1111-4111-8111-111111111111'
const SESION_ID = '22222222-2222-4222-8222-222222222222'
const EMPRESA_ID = '22222222-2222-4222-8222-222222222222'
const EMPRESA_ANTERIOR_ID = '33333333-3333-4333-8333-333333333333'

const crearDb = ({
  haySesion = true,
  revokedAt = null,
  expiresAt = new Date('2026-08-16T20:00:00.000Z'),
  activo = true,
  rol = 'ADMIN_SES',
  empresaId = null,
  empresa = null,
  sesionEmpresaId = empresaId,
  vinculo = { windevUserId: null, apellido: null, nombre: null },
} = {}) => ({
  sesSesion: {
    findUnique: async ({ where }) => {
      if (!haySesion || where.tokenHash !== hashTokenSesion(TOKEN)) return null
      return {
        id: SESION_ID,
        tokenHash: where.tokenHash,
        usuarioId: USUARIO_ID,
        empresaId: sesionEmpresaId,
        revokedAt,
        expiresAt,
        usuario: {
          id: USUARIO_ID,
          login: 'Supervisor',
          rol,
          empresaId,
          activo,
          empresa,
          ...vinculo,
        },
      }
    },
  },
})

const ejecutarMiddleware = async ({ token, db }) => {
  const req = {
    headers: token === undefined
      ? {}
      : { cookie: `ses_session=${encodeURIComponent(token)}` },
  }
  const cookiesEliminadas = []
  const res = {
    clearCookie: (nombre, opciones) => cookiesEliminadas.push({ nombre, opciones }),
  }
  let error
  let continuado = false
  const middleware = crearMiddlewareAutenticacion({
    autenticar: (valor) => autenticarTokenSesion(valor, { db, ahora: AHORA }),
  })

  await middleware(req, res, (resultado) => {
    error = resultado
    continuado = !resultado
  })

  return { req, error, continuado, cookiesEliminadas }
}

test('GET /api/auth/me sin cookie devuelve 401', async () => {
  const resultado = await ejecutarMiddleware({ db: crearDb() })
  assert.equal(resultado.error?.status, 401)
  assert.equal(resultado.error?.message, 'No autenticado')
  assert.equal(resultado.cookiesEliminadas.length, 0)
})

test('GET /api/auth/me con token inexistente devuelve 401 y limpia la cookie', async () => {
  const resultado = await ejecutarMiddleware({ token: 'inexistente', db: crearDb() })
  assert.equal(resultado.error?.status, 401)
  assert.deepEqual(resultado.cookiesEliminadas, [{
    nombre: 'ses_session',
    opciones: opcionesEliminarCookieSesion(),
  }])
})

test('GET /api/auth/me con Supervisor válido devuelve identidad no sensible', async () => {
  const resultado = await ejecutarMiddleware({ token: TOKEN, db: crearDb() })
  assert.equal(resultado.continuado, true)
  assert.deepEqual(resultado.req.auth, {
    sesionId: SESION_ID,
    usuarioId: USUARIO_ID,
    login: 'Supervisor',
    rol: 'ADMIN_SES',
    empresaId: null,
    instanciaId: null,
    windevUserId: null,
    apellido: null,
    nombre: null,
  })

  let body
  me(resultado.req, { json: (valor) => { body = valor } })
  assert.deepEqual(body, {
    usuario: {
      id: USUARIO_ID,
      login: 'Supervisor',
      rol: 'ADMIN_SES',
      empresaId: null,
      sesionId: SESION_ID,
    },
  })
  assert.equal(JSON.stringify(body).includes(TOKEN), false)
  assert.equal(JSON.stringify(body).includes('token'), false)
  assert.equal(JSON.stringify(body).includes('password'), false)
})

test('sesión revocada devuelve 401', async () => {
  const resultado = await ejecutarMiddleware({
    token: TOKEN,
    db: crearDb({ revokedAt: new Date('2026-08-16T12:30:00.000Z') }),
  })
  assert.equal(resultado.error?.status, 401)
  assert.equal(resultado.cookiesEliminadas.length, 1)
})

test('sesión vencida devuelve 401', async () => {
  const resultado = await ejecutarMiddleware({
    token: TOKEN,
    db: crearDb({ expiresAt: new Date('2026-08-16T13:00:00.000Z') }),
  })
  assert.equal(resultado.error?.status, 401)
  assert.equal(resultado.cookiesEliminadas.length, 1)
})

test('usuario inactivo devuelve 403 usando sólo un mock', async () => {
  const resultado = await ejecutarMiddleware({
    token: TOKEN,
    db: crearDb({ activo: false }),
  })
  assert.equal(resultado.error?.status, 403)
})

test('usuario empresarial con empresa activa es permitido', async () => {
  const auth = await autenticarTokenSesion(TOKEN, {
    db: crearDb({
      rol: 'ADMIN_EMPRESA',
      empresaId: EMPRESA_ID,
      empresa: { id: EMPRESA_ID, activa: true },
      vinculo: { windevUserId: 7, apellido: 'Pérez', nombre: 'Ana' },
    }),
    ahora: AHORA,
  })
  assert.equal(auth.rol, 'ADMIN_EMPRESA')
  assert.equal(auth.empresaId, EMPRESA_ID)
  assert.deepEqual([auth.windevUserId, auth.apellido, auth.nombre], [7, 'Pérez', 'Ana'])
})

test('sesión de empresa anterior devuelve 403 y elimina la cookie', async () => {
  const resultado = await ejecutarMiddleware({
    token: TOKEN,
    db: crearDb({
      rol: 'USUARIO',
      empresaId: EMPRESA_ID,
      sesionEmpresaId: EMPRESA_ANTERIOR_ID,
      empresa: { id: EMPRESA_ID, activa: true },
    }),
  })

  assert.equal(resultado.error?.status, 403)
  assert.deepEqual(resultado.cookiesEliminadas, [{
    nombre: 'ses_session',
    opciones: opcionesEliminarCookieSesion(),
  }])
})

test('empresa inactiva e incoherencias de rol/empresa devuelven 403', async () => {
  const casos = [
    {
      rol: 'USUARIO',
      empresaId: EMPRESA_ID,
      empresa: { id: EMPRESA_ID, activa: false },
    },
    {
      rol: 'ADMIN_SES',
      empresaId: EMPRESA_ID,
      empresa: { id: EMPRESA_ID, activa: true },
    },
    { rol: 'USUARIO', empresaId: null },
  ]

  for (const caso of casos) {
    await assert.rejects(
      autenticarTokenSesion(TOKEN, { db: crearDb(caso), ahora: AHORA }),
      (error) => error instanceof AuthError && error.status === 403,
    )
  }
})
