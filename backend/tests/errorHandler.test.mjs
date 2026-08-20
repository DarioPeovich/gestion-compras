import assert from 'node:assert/strict'
import test from 'node:test'

import { errorHandler } from '../src/middleware/errorHandler.js'
import { AuthError } from '../src/services/authService.js'

const ejecutar = (error) => {
  let status
  let body
  const res = {
    status: (valor) => {
      status = valor
      return res
    },
    json: (valor) => { body = valor },
  }
  const consoleErrorAnterior = console.error
  console.error = () => {}
  try {
    errorHandler(error, {}, res, () => {})
  } finally {
    console.error = consoleErrorAnterior
  }
  return { status, body }
}

test('errorHandler conserva mensaje funcional 400', () => {
  assert.deepEqual(ejecutar(new AuthError('Payload inválido', 400)), {
    status: 400,
    body: { ok: false, error: 'Payload inválido' },
  })
})

test('errorHandler conserva mensaje funcional 401', () => {
  assert.deepEqual(ejecutar(new AuthError('No autenticado', 401)), {
    status: 401,
    body: { ok: false, error: 'No autenticado' },
  })
})

test('errorHandler conserva mensaje funcional 409', () => {
  assert.deepEqual(ejecutar(new AuthError('El recurso ya existe', 409)), {
    status: 409,
    body: { ok: false, error: 'El recurso ya existe' },
  })
})

test('errorHandler oculta mensaje de error inesperado sin status', () => {
  const mensajeInterno = 'Detalle interno Prisma no publicable'
  const resultado = ejecutar(new Error(mensajeInterno))
  assert.deepEqual(resultado, {
    status: 500,
    body: { ok: false, error: 'Error interno del servidor' },
  })
  assert.equal(JSON.stringify(resultado.body).includes(mensajeInterno), false)
})

test('errorHandler oculta mensaje de error con status 500 explícito', () => {
  const error = new Error('Detalle interno explícito')
  error.status = 500
  assert.deepEqual(ejecutar(error), {
    status: 500,
    body: { ok: false, error: 'Error interno del servidor' },
  })
})
