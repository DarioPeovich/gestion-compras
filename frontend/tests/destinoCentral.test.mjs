// Destino tras el ingreso único (documento 10, sección 20.7): sólo pantallas propias de Compras.
import assert from 'node:assert/strict'
import test from 'node:test'

import { destinoCompras } from '../src/central/destino.js'

const origen = 'https://ses.example'
const destino = (valor) => destinoCompras(`?destino=${encodeURIComponent(valor)}`, origen)

test('conserva una pantalla de Compras y descarta cualquier otro destino', () => {
  assert.equal(destino('/compras/captura?a=1'), '/compras/captura?a=1')
  for (const ajeno of ['https://ajeno.example/compras/', '//ajeno.example/compras/', '/\\ajeno.example', '/compras/../api/admin', '/api/auth/logout', 'javascript:alert(1)']) {
    assert.equal(destino(ajeno), '/compras/', ajeno)
  }
  assert.equal(destinoCompras('', origen), '/compras/')
})
