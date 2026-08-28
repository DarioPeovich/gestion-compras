import assert from 'node:assert/strict'
import test from 'node:test'

import { calcularAjustePrecisionNeto } from '../src/utils/decimalDocumentos.js'

test('deriva exactamente el ajuste negativo Trafigura', () => {
  assert.equal(calcularAjustePrecisionNeto({
    cantidad: '28727', precioCosto: '1283.095', netoLinea: '36859461.45',
  }), '-8.615000')
})

test('deriva exactamente un ajuste positivo', () => {
  assert.equal(calcularAjustePrecisionNeto({
    cantidad: '2', precioCosto: '10', netoLinea: '20.125',
  }), '0.125000')
})

test('distingue neto explícito cero', () => {
  assert.equal(calcularAjustePrecisionNeto({
    cantidad: '1', precioCosto: '10', netoLinea: '0',
  }), '-10.000000')
})
