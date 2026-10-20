import assert from 'node:assert/strict'
import test from 'node:test'

import {
  backendRuntime,
  calcularHuellaCodigoBackend,
  informacionRuntimePublica,
} from '../src/config/backendRuntime.js'

test('identifica de forma estable el código y el workspace del backend local', () => {
  assert.match(backendRuntime.codigo, /^[a-f0-9]{16}$/)
  assert.equal(backendRuntime.codigo, calcularHuellaCodigoBackend())
  assert.match(backendRuntime.workspace, /^[a-f0-9]{16}$/)
  assert.ok(Number.isInteger(backendRuntime.pid) && backendRuntime.pid > 0)
  assert.ok(Number.isInteger(backendRuntime.puerto) && backendRuntime.puerto > 0)
  assert.ok(Number.isFinite(Date.parse(backendRuntime.iniciadoEn)))
})

test('publica la identidad de ejecución fuera de producción', () => {
  const nodeEnvAnterior = process.env.NODE_ENV
  process.env.NODE_ENV = 'development'
  try {
    assert.equal(informacionRuntimePublica(), backendRuntime)
  } finally {
    if (nodeEnvAnterior == null) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnvAnterior
  }
})

test('no expone la identidad de ejecución en producción', () => {
  const nodeEnvAnterior = process.env.NODE_ENV
  process.env.NODE_ENV = 'production'
  try {
    assert.equal(informacionRuntimePublica(), null)
  } finally {
    if (nodeEnvAnterior == null) delete process.env.NODE_ENV
    else process.env.NODE_ENV = nodeEnvAnterior
  }
})
