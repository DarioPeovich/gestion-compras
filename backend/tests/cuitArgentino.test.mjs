import assert from 'node:assert/strict'
import test from 'node:test'

import { esCuitArgentinoValido } from '../src/utils/cuitArgentino.js'

test('valida CUIT argentino mediante dígito verificador', () => {
  assert.equal(esCuitArgentinoValido('30715770810'), true)
  assert.equal(esCuitArgentinoValido('30591717850'), false)
  assert.equal(esCuitArgentinoValido('30-71577081-0'), true)
  assert.equal(esCuitArgentinoValido('30 71577081 0'), true)
  assert.equal(esCuitArgentinoValido('3071577081'), false)
  assert.equal(esCuitArgentinoValido('307157708100'), false)
  assert.equal(esCuitArgentinoValido('30A715770810'), false)
  assert.equal(esCuitArgentinoValido(null), false)
  assert.equal(esCuitArgentinoValido(undefined), false)
})
