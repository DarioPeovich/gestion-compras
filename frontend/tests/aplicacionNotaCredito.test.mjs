import assert from 'node:assert/strict'
import test from 'node:test'

import {
  crearIdentidades, errorDeFecha, esNotaCredito, fechaMinima, maximoAplicable, mensajeDeRechazo, nuevaOperacionId, simularAplicacion,
} from '../src/components/comprobantes/aplicaciones/aplicacionNotaCredito.js'
import { aplicarNotaCredito } from '../src/services/aplicacionNotasCreditoService.js'

const nota = { disponible: '100.000000' }
const factura = { saldo: '60.005001' }

test('notas fiscales e internas; los demás comprobantes no', () => {
  assert.deepEqual(['NCCmp_A', 'NCInt_Cmp', 'FacCmp_A', 'NDInt_Cmp'].map(esNotaCredito), [true, true, false, false])
})

test('máximo exacto y saldos resultantes sin truncar a centavos', () => {
  assert.equal(maximoAplicable(nota, factura), '60.005001')
  assert.deepEqual(simularAplicacion(nota, factura, '60.005001'), { saldoNota: '39.994999', saldoFactura: '0' })
  assert.deepEqual(simularAplicacion({ disponible: '0.000004' }, factura, '0.000001'), { saldoNota: '0.000003', saldoFactura: '60.005' })
  for (const importe of ['', '0', '60.005002', '0.0000001']) assert.ok(simularAplicacion(nota, factura, importe).error, importe)
})

test('fecha: no anterior a ninguno de los documentos ni futura', () => {
  const minima = fechaMinima('2026-03-15', '2026-03-10')
  assert.equal(minima, '2026-03-15')
  assert.match(errorDeFecha('2026-03-14', minima, '2026-04-01'), /15\/03\/2026/)
  assert.match(errorDeFecha('2026-04-02', minima, '2026-04-01'), /futura/)
  assert.equal(errorDeFecha('2026-03-15', minima, '2026-04-01'), null)
})

test('identidad estable para el mismo pedido y UUID válido sin randomUUID', () => {
  const identidad = crearIdentidades()
  const uno = identidad({ importe: '1' })
  assert.equal(identidad({ importe: '1' }), uno)
  assert.notEqual(identidad({ importe: '2' }), uno)
  const sinContextoSeguro = { getRandomValues: (bytes) => bytes.fill(255) }
  assert.match(nuevaOperacionId(sinContextoSeguro), /^ffffffff-ffff-4fff-bfff-ffffffffffff$/)
})

test('el rechazo del servidor conserva el código y se informa en lenguaje de operador', async () => {
  const original = globalThis.fetch
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'x', code: 'SALDOS_CAMBIARON' }), { status: 409 })
  try {
    await assert.rejects(aplicarNotaCredito(1, {}), (e) => {
      assert.equal(e.code, 'SALDOS_CAMBIARON')
      assert.match(mensajeDeRechazo(e), /saldos cambiaron/)
      return true
    })
  } finally {
    globalThis.fetch = original
  }
  assert.match(mensajeDeRechazo(new TypeError('red')), /Vuelva a intentar/)
})
