import assert from 'node:assert/strict'
import test from 'node:test'

import { crearControladoresUsuariosEmpresa } from '../src/controllers/usuariosEmpresa.controller.js'
import { requerirAdminEmpresa } from '../src/middleware/requerirAdminEmpresa.js'
import {
  actualizarUsuarioEmpresa,
  cambiarEstadoUsuarioEmpresa,
  crearUsuarioEmpresa,
  listarUsuariosEmpresa,
  obtenerUsuarioEmpresa,
} from '../src/services/adminService.js'

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const ADMIN_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ADMIN_A_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const USUARIO_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const USUARIO_B = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const USUARIOS_BASE = [
  { id: ADMIN_A, login: 'Admin A', empresaId: EMPRESA_A, rol: 'ADMIN_EMPRESA', activo: true },
  { id: ADMIN_A_2, login: 'Admin A2', empresaId: EMPRESA_A, rol: 'ADMIN_EMPRESA', activo: true },
  { id: USUARIO_A, login: 'Usuario A', empresaId: EMPRESA_A, rol: 'USUARIO', activo: true },
  { id: USUARIO_B, login: 'Usuario B', empresaId: EMPRESA_B, rol: 'USUARIO', activo: true },
]

const crearDb = ({ usuarios = USUARIOS_BASE } = {}) => {
  const registros = usuarios.map((usuario) => ({ ...usuario }))
  const updates = []
  const creates = []
  return {
    registros,
    updates,
    creates,
    sesEmpresa: {
      findUnique: async ({ where }) =>
        [EMPRESA_A, EMPRESA_B].includes(where.id)
          ? { id: where.id, activa: true }
          : null,
    },
    sesUsuario: {
      findMany: async ({ where, orderBy }) => {
        assert.deepEqual(orderBy, { login: 'asc' })
        return registros
          .filter((usuario) =>
            usuario.empresaId === where.empresaId && where.rol.in.includes(usuario.rol))
          .sort((a, b) => a.login.localeCompare(b.login))
          .map(({ id, login, rol, activo }) => ({ id, login, rol, activo }))
      },
      findFirst: async ({ where }) => {
        if (where.login) {
          return registros.find((usuario) =>
            usuario.id !== where.id?.not &&
            usuario.login.toLowerCase() === where.login.equals.toLowerCase()) ?? null
        }
        const usuario = registros.find((item) => item.id === where.id)
        if (!usuario) return null
        if (where.empresaId && usuario.empresaId !== where.empresaId) return null
        if (where.rol && !where.rol.in.includes(usuario.rol)) return null
        return { ...usuario }
      },
      count: async ({ where }) => registros.filter((usuario) =>
        usuario.empresaId === where.empresaId &&
        usuario.rol === where.rol &&
        usuario.activo === where.activo).length,
      create: async ({ data }) => {
        creates.push({ ...data })
        const usuario = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', ...data }
        registros.push(usuario)
        return { ...usuario }
      },
      update: async ({ where, data }) => {
        updates.push({ where, data })
        const usuario = registros.find((item) => item.id === where.id)
        Object.assign(usuario, data)
        return { ...usuario }
      },
    },
  }
}

const ejecutarMiddleware = (req) => new Promise((resolve) => {
  requerirAdminEmpresa(req, {}, (error) => resolve(error ?? null))
})

test('autorización empresarial permite sólo ADMIN_EMPRESA con contexto coherente', async () => {
  assert.equal((await ejecutarMiddleware({}))?.status, 401)
  for (const rol of ['USUARIO', 'ADMIN_SES']) {
    const error = await ejecutarMiddleware({
      auth: { rol, empresaId: rol === 'ADMIN_SES' ? null : EMPRESA_A },
      contextoEmpresa: { empresaId: EMPRESA_A },
    })
    assert.equal(error.status, 403)
  }
  assert.equal(await ejecutarMiddleware({
    auth: { rol: 'ADMIN_EMPRESA', empresaId: EMPRESA_A },
    contextoEmpresa: { empresaId: EMPRESA_A },
  }), null)
})

test('controladores usan exclusivamente contextoEmpresa y usuario autenticado', async () => {
  const llamadas = []
  const controladores = crearControladoresUsuariosEmpresa({
    listarImpl: async (...args) => { llamadas.push(['listar', ...args]); return [] },
    obtenerImpl: async (...args) => { llamadas.push(['obtener', ...args]); return {} },
    crearImpl: async (...args) => { llamadas.push(['crear', ...args]); return {} },
    actualizarImpl: async (...args) => { llamadas.push(['actualizar', ...args]); return {} },
    cambiarEstadoImpl: async (...args) => { llamadas.push(['estado', ...args]); return {} },
  })
  const req = {
    auth: { usuarioId: ADMIN_A, empresaId: EMPRESA_A },
    contextoEmpresa: { empresaId: EMPRESA_A },
    params: { id: USUARIO_A },
    query: { empresaId: EMPRESA_B },
    body: { login: 'Nuevo', rol: 'USUARIO' },
  }
  const res = { status: () => res, json: () => res }
  const next = (error) => { if (error) throw error }
  await controladores.listar(req, res, next)
  await controladores.obtener(req, res, next)
  await controladores.crear(req, res, next)
  await controladores.actualizar(req, res, next)
  await controladores.cambiarEstado(req, res, next)

  assert.deepEqual(llamadas[0], ['listar', EMPRESA_A])
  assert.deepEqual(llamadas[1], ['obtener', USUARIO_A, EMPRESA_A])
  assert.deepEqual(llamadas[2], ['crear', req.body, EMPRESA_A])
  assert.deepEqual(llamadas[3][3], { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A })
  assert.deepEqual(llamadas[4][3], { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A })
})

test('listado y GET quedan aislados a la empresa actual sin exponer empresaId', async () => {
  const db = crearDb()
  const usuarios = await listarUsuariosEmpresa(EMPRESA_A, { db })
  assert.equal(usuarios.length, 3)
  assert.equal(usuarios.some((usuario) => usuario.id === USUARIO_B), false)
  assert.equal('empresaId' in usuarios[0], false)
  assert.equal((await obtenerUsuarioEmpresa(USUARIO_A, EMPRESA_A, { db })).id, USUARIO_A)
  await assert.rejects(
    obtenerUsuarioEmpresa(USUARIO_B, EMPRESA_A, { db }),
    (error) => error.status === 404,
  )
})

test('crea USUARIO y ADMIN_EMPRESA en la empresa de contexto con Argon2id', async () => {
  for (const rol of ['USUARIO', 'ADMIN_EMPRESA']) {
    const db = crearDb()
    const creado = await crearUsuarioEmpresa({
      login: `Nuevo ${rol}`,
      password: 'password-seguro',
      rol,
    }, EMPRESA_A, { db })
    assert.equal(creado.rol, rol)
    assert.equal('empresaId' in creado, false)
    assert.equal(db.creates[0].empresaId, EMPRESA_A)
    assert.match(db.creates[0].passwordHash, /^\$argon2id\$/)
  }
})

test('alta rechaza empresaId, ADMIN_SES, password corta y login duplicado', async () => {
  await assert.rejects(
    crearUsuarioEmpresa({
      login: 'Nuevo', password: 'password-seguro', rol: 'USUARIO', empresaId: EMPRESA_B,
    }, EMPRESA_A, { db: crearDb() }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    crearUsuarioEmpresa({ login: 'Nuevo', password: 'password-seguro', rol: 'ADMIN_SES' },
      EMPRESA_A, { db: crearDb() }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    crearUsuarioEmpresa({ login: 'Nuevo', password: 'corta', rol: 'USUARIO' },
      EMPRESA_A, { db: crearDb() }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    crearUsuarioEmpresa({ login: 'Usuario B', password: 'password-seguro', rol: 'USUARIO' },
      EMPRESA_A, { db: crearDb() }),
    (error) => error.status === 409,
  )
})

test('edición permite login, roles y promoción sin cambiar empresa', async () => {
  const mismoLogin = await actualizarUsuarioEmpresa(USUARIO_A, {
    login: ' Usuario A ',
    rol: 'USUARIO',
  }, { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() })
  assert.equal(mismoLogin.login, 'Usuario A')

  const db = crearDb()
  const actualizado = await actualizarUsuarioEmpresa(USUARIO_A, {
    login: ' Usuario A renovado ',
    rol: 'ADMIN_EMPRESA',
  }, { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db })
  assert.equal(actualizado.login, 'Usuario A renovado')
  assert.equal(actualizado.rol, 'ADMIN_EMPRESA')
  assert.deepEqual(db.updates[0].data, { login: 'Usuario A renovado', rol: 'ADMIN_EMPRESA' })
})

test('edición rechaza campos, rol o login inválidos y recursos cross-tenant', async () => {
  for (const datos of [
    { login: 'Usuario A', rol: 'USUARIO', empresaId: EMPRESA_B },
    { login: 'Usuario A', rol: 'USUARIO', password: 'password-seguro' },
    { login: 'Usuario A', rol: 'ADMIN_SES' },
  ]) {
    await assert.rejects(
      actualizarUsuarioEmpresa(USUARIO_A, datos,
        { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() }),
      (error) => error.status === 400,
    )
  }
  await assert.rejects(
    actualizarUsuarioEmpresa(USUARIO_A, { login: 'Usuario B', rol: 'USUARIO' },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() }),
    (error) => error.status === 409,
  )
  await assert.rejects(
    actualizarUsuarioEmpresa(USUARIO_B, { login: 'Usuario B', rol: 'USUARIO' },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() }),
    (error) => error.status === 404,
  )
})

test('estado activa y desactiva USUARIO pero oculta objetivos cross-tenant', async () => {
  const db = crearDb()
  assert.equal((await cambiarEstadoUsuarioEmpresa(USUARIO_A, { activo: false },
    { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db })).activo, false)
  assert.equal((await cambiarEstadoUsuarioEmpresa(USUARIO_A, { activo: true },
    { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db })).activo, true)
  await assert.rejects(
    cambiarEstadoUsuarioEmpresa(USUARIO_B, { activo: false },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db }),
    (error) => error.status === 404,
  )
})

test('ADMIN_EMPRESA no puede autodesactivarse ni autodegradarse', async () => {
  await assert.rejects(
    cambiarEstadoUsuarioEmpresa(ADMIN_A, { activo: false },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() }),
    (error) => error.status === 409,
  )
  await assert.rejects(
    actualizarUsuarioEmpresa(ADMIN_A, { login: 'Admin A', rol: 'USUARIO' },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() }),
    (error) => error.status === 409,
  )
  assert.equal((await actualizarUsuarioEmpresa(ADMIN_A, {
    login: 'Admin Principal', rol: 'ADMIN_EMPRESA',
  }, { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() })).login,
  'Admin Principal')
})

test('último administrador activo no puede desactivarse ni degradarse', async () => {
  const soloUnAdmin = USUARIOS_BASE.filter((usuario) => usuario.id !== ADMIN_A_2)
  await assert.rejects(
    cambiarEstadoUsuarioEmpresa(ADMIN_A, { activo: false },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A_2 },
      { db: crearDb({ usuarios: soloUnAdmin }) }),
    (error) => error.status === 409 && /al menos un administrador/.test(error.message),
  )
  await assert.rejects(
    actualizarUsuarioEmpresa(ADMIN_A, { login: 'Admin A', rol: 'USUARIO' },
      { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A_2 },
      { db: crearDb({ usuarios: soloUnAdmin }) }),
    (error) => error.status === 409 && /al menos un administrador/.test(error.message),
  )
})

test('otro administrador activo permite desactivar o degradar al objetivo', async () => {
  assert.equal((await cambiarEstadoUsuarioEmpresa(ADMIN_A_2, { activo: false },
    { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() })).activo, false)
  assert.equal((await actualizarUsuarioEmpresa(ADMIN_A_2, { login: 'Admin A2', rol: 'USUARIO' },
    { empresaId: EMPRESA_A, usuarioAutenticadoId: ADMIN_A }, { db: crearDb() })).rol, 'USUARIO')
})
