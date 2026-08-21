import assert from 'node:assert/strict'
import test from 'node:test'

import { crearControladoresAdmin } from '../src/controllers/admin.controller.js'

const ejecutar = async (controller, body = {}, params = {}) => {
  let status = 200
  let respuesta
  let error
  const res = {
    status: (valor) => {
      status = valor
      return res
    },
    json: (valor) => { respuesta = valor },
  }
  await controller({ body, params }, res, (resultado) => { error = resultado })
  return { status, respuesta, error }
}

test('controller de empresa devuelve contrato 201 exacto', async () => {
  const empresa = {
    id: 'empresa-1',
    razonSocial: 'Empresa SA',
    cuit: '20123456786',
    postgresDatabase: 'compras_empresa',
    windevApiUrl: 'https://windev.empresa.test',
    activa: true,
  }
  const { altaEmpresa } = crearControladoresAdmin({
    crearEmpresaImpl: async () => empresa,
  })
  assert.deepEqual(await ejecutar(altaEmpresa, {}), {
    status: 201,
    respuesta: { ok: true, empresa },
    error: undefined,
  })
})

test('controller de usuario devuelve contrato 201 sin password ni hash', async () => {
  const usuario = {
    id: 'usuario-1',
    login: 'Empresa',
    empresaId: 'empresa-1',
    rol: 'ADMIN_EMPRESA',
    activo: true,
  }
  const { altaUsuario } = crearControladoresAdmin({
    crearUsuarioImpl: async () => usuario,
  })
  const resultado = await ejecutar(altaUsuario, {})
  assert.equal(resultado.status, 201)
  assert.deepEqual(resultado.respuesta, { ok: true, usuario })
  assert.equal(JSON.stringify(resultado.respuesta).includes('password'), false)
})

test('controllers propagan errores mediante next', async () => {
  const esperado = new Error('falla controlada')
  const { altaEmpresa } = crearControladoresAdmin({
    crearEmpresaImpl: async () => { throw esperado },
  })
  const resultado = await ejecutar(altaEmpresa, {})
  assert.equal(resultado.error, esperado)
})

test('controllers de consulta devuelven listas y recursos con contrato público', async () => {
  const empresa = { id: 'empresa-1', razonSocial: 'Empresa SA', activa: true }
  const usuario = {
    id: 'usuario-1', login: 'Admin', empresaId: 'empresa-1', rol: 'ADMIN_EMPRESA', activo: true,
  }
  const controladores = crearControladoresAdmin({
    listarEmpresasImpl: async () => [empresa],
    obtenerEmpresaImpl: async (id) => ({ ...empresa, id }),
    listarUsuariosImpl: async () => [usuario],
    obtenerUsuarioImpl: async (id) => ({ ...usuario, id }),
  })
  assert.deepEqual((await ejecutar(controladores.listarEmpresas)).respuesta, {
    ok: true, empresas: [empresa],
  })
  assert.deepEqual((await ejecutar(controladores.obtenerEmpresa, {}, { id: 'empresa-2' })).respuesta, {
    ok: true, empresa: { ...empresa, id: 'empresa-2' },
  })
  assert.deepEqual((await ejecutar(controladores.listarUsuarios)).respuesta, {
    ok: true, usuarios: [usuario],
  })
  assert.deepEqual((await ejecutar(controladores.obtenerUsuario, {}, { id: 'usuario-2' })).respuesta, {
    ok: true, usuario: { ...usuario, id: 'usuario-2' },
  })
})

test('controllers de edición y estado delegan id y body sin alterar el contrato', async () => {
  const llamadas = []
  const crearImpl = (tipo) => async (id, body) => {
    llamadas.push({ tipo, id, body })
    return { id, ...body }
  }
  const controladores = crearControladoresAdmin({
    actualizarEmpresaImpl: crearImpl('empresa'),
    cambiarEstadoEmpresaImpl: crearImpl('estadoEmpresa'),
    actualizarUsuarioImpl: crearImpl('usuario'),
    cambiarEstadoUsuarioImpl: crearImpl('estadoUsuario'),
  })
  await ejecutar(controladores.editarEmpresa, { razonSocial: 'Editada' }, { id: 'e1' })
  await ejecutar(controladores.cambiarEstadoEmpresa, { activa: false }, { id: 'e1' })
  await ejecutar(controladores.editarUsuario, { login: 'Editado' }, { id: 'u1' })
  await ejecutar(controladores.cambiarEstadoUsuario, { activo: false }, { id: 'u1' })
  assert.deepEqual(llamadas, [
    { tipo: 'empresa', id: 'e1', body: { razonSocial: 'Editada' } },
    { tipo: 'estadoEmpresa', id: 'e1', body: { activa: false } },
    { tipo: 'usuario', id: 'u1', body: { login: 'Editado' } },
    { tipo: 'estadoUsuario', id: 'u1', body: { activo: false } },
  ])
})
