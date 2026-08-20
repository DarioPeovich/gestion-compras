import assert from 'node:assert/strict'
import test from 'node:test'

import argon2 from 'argon2'

import { opcionesCookieSesion } from '../src/controllers/auth.controller.js'
import {
  activarSupervisor,
  AuthError,
  DURACION_SESION_MS,
  hashTokenSesion,
  identificarInicioAcceso,
  iniciarSesion,
  revocarSesion,
} from '../src/services/authService.js'

const PASSWORD_PRUEBA = 'clave-segura-de-prueba'

const crearDb = () => {
  const usuario = {
    id: '11111111-1111-4111-8111-111111111111',
    login: 'Supervisor',
    passwordHash: null,
    empresaId: null,
    rol: 'ADMIN_SES',
    activo: true,
    empresa: null,
  }
  const sesiones = []

  return {
    usuario,
    sesiones,
    sesUsuario: {
      findFirst: async () => usuario,
      updateMany: async ({ where, data }) => {
        if (where.passwordHash !== null || usuario.passwordHash !== null) return { count: 0 }
        usuario.passwordHash = data.passwordHash
        return { count: 1 }
      },
    },
    sesSesion: {
      create: async ({ data }) => {
        sesiones.push({ ...data })
        return data
      },
      updateMany: async ({ where, data }) => {
        const sesion = sesiones.find(
          (item) => item.tokenHash === where.tokenHash && item.revokedAt === null,
        )
        if (!sesion) return { count: 0 }
        sesion.revokedAt = data.revokedAt
        return { count: 1 }
      },
    },
  }
}

test('identifica Supervisor pendiente sin devolver datos sensibles', async () => {
  const db = crearDb()
  assert.deepEqual(await identificarInicioAcceso({ login: 'Supervisor' }, { db }), {
    requiereActivacion: true,
  })
})

test('valida longitud y confirmación antes de activar', async () => {
  const db = crearDb()
  await assert.rejects(
    activarSupervisor(
      { login: 'Supervisor', password: 'corta', passwordConfirmacion: 'corta' },
      { db },
    ),
    (error) => error instanceof AuthError && error.status === 400,
  )
  await assert.rejects(
    activarSupervisor(
      {
        login: 'Supervisor',
        password: PASSWORD_PRUEBA,
        passwordConfirmacion: `${PASSWORD_PRUEBA}-distinta`,
      },
      { db },
    ),
    (error) => error instanceof AuthError && error.status === 400,
  )
})

test('activa una sola vez con Argon2id y no conserva texto plano', async () => {
  const db = crearDb()
  assert.deepEqual(
    await activarSupervisor(
      {
        login: 'Supervisor',
        password: PASSWORD_PRUEBA,
        passwordConfirmacion: PASSWORD_PRUEBA,
      },
      { db },
    ),
    { activado: true },
  )
  assert.notEqual(db.usuario.passwordHash, PASSWORD_PRUEBA)
  assert.equal(await argon2.verify(db.usuario.passwordHash, PASSWORD_PRUEBA), true)
  assert.match(db.usuario.passwordHash, /^\$argon2id\$/)

  await assert.rejects(
    activarSupervisor(
      {
        login: 'Supervisor',
        password: PASSWORD_PRUEBA,
        passwordConfirmacion: PASSWORD_PRUEBA,
      },
      { db },
    ),
    (error) => error instanceof AuthError && error.status === 409,
  )
})

test('login genérico, sesión de 8 horas y logout idempotente', async () => {
  const db = crearDb()
  db.usuario.passwordHash = await argon2.hash(PASSWORD_PRUEBA, { type: argon2.argon2id })

  await assert.rejects(
    iniciarSesion({ login: 'Supervisor', password: 'incorrecta' }, { db }),
    (error) => error instanceof AuthError && error.status === 401 && error.message === 'Credenciales inválidas',
  )

  const ahora = new Date('2026-08-16T12:00:00.000Z')
  const resultado = await iniciarSesion(
    { login: 'Supervisor', password: PASSWORD_PRUEBA },
    { db, ahora },
  )
  assert.equal(resultado.expiresAt.getTime() - ahora.getTime(), DURACION_SESION_MS)
  assert.equal(db.sesiones.length, 1)
  assert.notEqual(db.sesiones[0].tokenHash, resultado.token)
  assert.equal(db.sesiones[0].tokenHash, hashTokenSesion(resultado.token))
  assert.equal(db.sesiones[0].tokenHash.length, 64)

  assert.deepEqual(await revocarSesion(resultado.token, { db, ahora }), { revocada: true })
  assert.ok(db.sesiones[0].revokedAt)
  assert.deepEqual(await revocarSesion(resultado.token, { db, ahora }), { revocada: false })
  assert.deepEqual(await revocarSesion(null, { db, ahora }), { revocada: false })
})

test('cookie de sesión tiene configuración segura y duración coherente', () => {
  const anterior = process.env.SES_AUTH_COOKIE_SECURE
  process.env.SES_AUTH_COOKIE_SECURE = 'false'
  try {
    assert.deepEqual(opcionesCookieSesion(), {
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: DURACION_SESION_MS,
    })
  } finally {
    if (anterior === undefined) delete process.env.SES_AUTH_COOKIE_SECURE
    else process.env.SES_AUTH_COOKIE_SECURE = anterior
  }
})
