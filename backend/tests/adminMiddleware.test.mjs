import assert from 'node:assert/strict'
import test from 'node:test'

import requerirAdminSes from '../src/middleware/requerirAdminSes.js'

const ejecutar = (req) => {
  let error
  let continuado = false
  requerirAdminSes(req, {}, (resultado) => {
    error = resultado
    continuado = !resultado
  })
  return { error, continuado }
}

test('administración sin req.auth devuelve 401', () => {
  assert.equal(ejecutar({}).error?.status, 401)
})

test('ADMIN_EMPRESA y USUARIO reciben 403', () => {
  for (const rol of ['ADMIN_EMPRESA', 'USUARIO']) {
    assert.equal(ejecutar({ auth: { rol, empresaId: 'empresa' } }).error?.status, 403)
  }
})

test('ADMIN_SES sin empresa continúa', () => {
  assert.equal(ejecutar({ auth: { rol: 'ADMIN_SES', empresaId: null } }).continuado, true)
})

test('autorización ignora rol y empresa enviados fuera de req.auth', () => {
  const resultado = ejecutar({
    auth: { rol: 'USUARIO', empresaId: 'empresa' },
    body: { rol: 'ADMIN_SES' },
    query: { rol: 'ADMIN_SES' },
    params: { rol: 'ADMIN_SES' },
  })
  assert.equal(resultado.error?.status, 403)
})
