import assert from 'node:assert/strict'
import test from 'node:test'

import { crearControladoresAdmin } from '../src/controllers/admin.controller.js'

const ejecutar = async (controller, body) => {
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
  await controller({ body }, res, (resultado) => { error = resultado })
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
