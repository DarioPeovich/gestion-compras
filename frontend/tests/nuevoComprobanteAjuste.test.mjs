import assert from 'node:assert/strict'
import test from 'node:test'

import {
  actualizarCampoItem,
  ajustePrecisionNetoParaPayload,
  normalizarAjusteItem,
} from '../src/components/comprobantes/nuevoComprobanteAjuste.js'

const documental = { cantidad: 28727, precio_costo: 1283.095, ajuste_precision_neto: '-8.615000' }

test('preserva ajuste documental como string canónico en estado y payload', () => {
  const estado = normalizarAjusteItem(documental)
  assert.equal(estado.ajuste_precision_neto, '-8.615000')
  assert.equal(ajustePrecisionNetoParaPayload(estado), '-8.615000')
  assert.equal(typeof ajustePrecisionNetoParaPayload(estado), 'string')
})

test('línea normal inicializa ajuste en cero', () => {
  assert.equal(normalizarAjusteItem({ cantidad: 1 }).ajuste_precision_neto, '0.000000')
})

test('editar cantidad invalida el ajuste documental', () => {
  assert.equal(actualizarCampoItem(documental, 'cantidad', 2).ajuste_precision_neto, '0.000000')
})

test('editar precio invalida el ajuste documental', () => {
  assert.equal(actualizarCampoItem(documental, 'precio_costo', 10).ajuste_precision_neto, '0.000000')
})
