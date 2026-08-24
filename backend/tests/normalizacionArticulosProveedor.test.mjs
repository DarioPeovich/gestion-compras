import assert from 'node:assert/strict'
import test from 'node:test'

import {
  normalizarCodigoProveedor,
  normalizarDescripcionProveedor,
} from '../src/utils/normalizacionArticulosProveedor.js'
import {
  normalizarCodigoProveedor as normalizarCodigoReexportado,
  normalizarDescripcionProveedor as normalizarDescripcionReexportada,
} from '../src/services/resolucionDocumentoComprasService.js'

test('normalización compartida conserva exactamente el contrato determinístico', () => {
  const casos = [
    ['  Café   molido  ', 'CAFE MOLIDO'],
    ['áéíóú ü ñ', 'AEIOU U N'],
    ['  ab  12-á ', 'AB 12-A'],
    ['A-12 / B.3', 'A-12 / B.3'],
    [null, ''],
  ]

  for (const [entrada, esperado] of casos) {
    assert.equal(normalizarDescripcionProveedor(entrada), esperado)
    assert.equal(normalizarCodigoProveedor(entrada), esperado)
    assert.equal(normalizarDescripcionReexportada(entrada), esperado)
    assert.equal(normalizarCodigoReexportado(entrada), esperado)
  }
})
