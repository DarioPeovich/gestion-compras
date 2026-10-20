import assert from 'node:assert/strict'
import test from 'node:test'

import {
  actualizarUsuario,
  cambiarEstadoUsuario,
  crearUsuario,
  listarUsuarios,
  obtenerUsuario,
  UsuariosEmpresaServiceError,
} from '../src/services/usuariosEmpresaService.js'

const USUARIO = {
  id: 'usuario-1',
  login: 'Usuario Empresa',
  rol: 'USUARIO',
  activo: true,
}
const ALTA = { login: USUARIO.login, password: 'password-seguro', rol: USUARIO.rol }
const EDICION = { login: USUARIO.login, rol: 'ADMIN_EMPRESA' }

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try {
    await prueba()
  } finally {
    globalThis.fetch = anterior
  }
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

test('lista usuarios mediante apiClient autenticado', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/usuarios')
    assert.equal(options.credentials, 'include')
    return json({ ok: true, usuarios: [USUARIO] })
  }, async () => assert.deepEqual(await listarUsuarios(), [USUARIO]))
})

test('obtiene usuario por id', async () => {
  await conFetch(async (url) => {
    assert.equal(url, 'http://localhost:3001/api/usuarios/usuario-1')
    return json({ ok: true, usuario: USUARIO })
  }, async () => assert.deepEqual(await obtenerUsuario('usuario-1'), USUARIO))
})

test('POST no envía empresaId y conserva password', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/usuarios')
    assert.equal(options.method, 'POST')
    const body = JSON.parse(options.body)
    assert.deepEqual(body, ALTA)
    assert.equal('empresaId' in body, false)
    return json({ ok: true, usuario: USUARIO }, 201)
  }, async () => assert.deepEqual(await crearUsuario(ALTA), USUARIO))
})

test('PUT no envía empresaId, password ni activo', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/usuarios/usuario-1')
    assert.equal(options.method, 'PUT')
    const body = JSON.parse(options.body)
    assert.deepEqual(body, EDICION)
    for (const campo of ['empresaId', 'password', 'activo']) assert.equal(campo in body, false)
    return json({ ok: true, usuario: { ...USUARIO, rol: 'ADMIN_EMPRESA' } })
  }, async () => assert.equal((await actualizarUsuario('usuario-1', EDICION)).rol, 'ADMIN_EMPRESA'))
})

test('PATCH envía exclusivamente activo', async () => {
  await conFetch(async (url, options) => {
    assert.equal(url, 'http://localhost:3001/api/usuarios/usuario-1/estado')
    assert.equal(options.method, 'PATCH')
    assert.deepEqual(JSON.parse(options.body), { activo: false })
    return json({ ok: true, usuario: { ...USUARIO, activo: false } })
  }, async () => assert.equal((await cambiarEstadoUsuario('usuario-1', false)).activo, false))
})

test('error HTTP conserva status y mensaje funcional', async () => {
  await conFetch(
    async () => json({ ok: false, error: 'La empresa debe conservar al menos un administrador activo' }, 409),
    async () => assert.rejects(
      cambiarEstadoUsuario('usuario-1', false),
      (error) => error instanceof UsuariosEmpresaServiceError
        && error.status === 409
        && /al menos un administrador/.test(error.message),
    ),
  )
})
