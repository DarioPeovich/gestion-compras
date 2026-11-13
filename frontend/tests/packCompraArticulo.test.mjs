import assert from 'node:assert/strict'
import test from 'node:test'

import {
  debeActualizarPackCompra,
  editarPackCompraItem,
  elegirModoPackCompraItem,
  estadoInicialPackCompra,
  modoPackCompra,
  packCompraMaestroDeFicha,
  packCompraPrecargado,
  packCompraValido,
} from '../src/services/packCompraArticulo.js'

// Aplica los mismos manejadores que usa NuevoComprobante sobre un ítem recién vinculado.
const vincular = (ficha) => ({ hfsql_articulos_id: 500, ...estadoInicialPackCompra(ficha) })

test('ingreso manual sin relación: queda pendiente (no 1) hasta que el operador elige', () => {
  for (const ficha of [{ relacion_existe: false, pack_compra: null }, { pack_compra: 0 }, {}, { relacion_existe: true, pack_compra: '' }]) {
    const item = vincular(ficha)
    assert.equal(item.packCompra, null)
    assert.equal(item.packCompraModo, null)
    assert.equal(item.actualizarPackCompra, false)
  }
})

test('ingreso manual: UNIDADES establece 1; PACK exige la cantidad y 0 nunca es válido', () => {
  const item = vincular({ relacion_existe: false })
  const unidades = { ...item, ...elegirModoPackCompraItem(item, 'UNIDADES') }
  assert.equal(unidades.packCompra, 1)
  assert.equal(unidades.packCompraModo, 'UNIDADES')
  assert.equal(unidades.actualizarPackCompra, true)

  const pack = { ...item, ...elegirModoPackCompraItem(item, 'PACK') }
  assert.equal(pack.packCompraModo, 'PACK')
  assert.equal(pack.packCompra, null, 'PACK sin cantidad sigue pendiente')
  assert.equal(pack.actualizarPackCompra, false)

  assert.equal(editarPackCompraItem(pack, 0).packCompra, null)
  assert.equal(editarPackCompraItem(pack, 0).actualizarPackCompra, false)
  const pack6 = { ...pack, ...editarPackCompraItem(pack, 6) }
  assert.equal(pack6.packCompra, 6)
  assert.equal(pack6.actualizarPackCompra, true)

  // Pasar de PACK 6 a UNIDADES y volver a PACK no arrastra el 1 como cantidad del pack.
  const vuelta = { ...unidades, ...elegirModoPackCompraItem(unidades, 'PACK') }
  assert.equal(vuelta.packCompra, null)
})

test('ingreso manual con relación válida: recupera, conserva y sólo escribe una corrección', () => {
  const item = vincular({ relacion_existe: true, pack_compra: '6' })
  assert.equal(item.packCompra, 6)
  assert.equal(item.packCompraModo, 'PACK')
  assert.equal(item.packCompraMaestro, 6)
  assert.equal(item.actualizarPackCompra, false)
  const corregido = { ...item, ...editarPackCompraItem(item, 12) }
  assert.equal(corregido.actualizarPackCompra, true)
  assert.equal({ ...corregido, ...editarPackCompraItem(corregido, 6) }.actualizarPackCompra, false)
  const aUnidades = { ...item, ...elegirModoPackCompraItem(item, 'UNIDADES') }
  assert.equal(aUnidades.packCompra, 1)
  assert.equal(aUnidades.actualizarPackCompra, true)
  assert.equal(modoPackCompra(1), 'UNIDADES')
  assert.equal(modoPackCompra(0), null)
})

test('la escritura se deriva del valor confirmado y del maestro, nunca de un flag', () => {
  assert.equal(debeActualizarPackCompra({ packCompra: 6, packCompraMaestro: 6 }), false)
  assert.equal(debeActualizarPackCompra({ packCompra: 12, packCompraMaestro: 6 }), true)
  assert.equal(debeActualizarPackCompra({ packCompra: 6, packCompraMaestro: null }), true)
  for (const invalido of ['', 0, -1, 'abc', null, undefined, Number.NaN]) {
    assert.equal(debeActualizarPackCompra({ packCompra: invalido, packCompraMaestro: null }), false)
  }
  assert.equal(packCompraValido('6,5'), 6.5)
  assert.equal(packCompraMaestroDeFicha({ relacion_existe: false, pack_compra: 12 }), null)
})

test('precarga: la decisión confirmada manda sobre el maestro; sin decisión sólo se recupera el maestro', () => {
  const ficha = { relacion_existe: true, pack_compra: 6 }
  const confirmada = packCompraPrecargado({ usarPackCompra: true, packCompra: '12.000000', actualizarPackCompra: false }, ficha)
  assert.equal(confirmada.packCompra, 12)
  assert.equal(confirmada.actualizarPackCompra, true)
  const sinDecision = packCompraPrecargado({ actualizarCodigoProveedor: true }, ficha)
  assert.equal(sinDecision.packCompra, 6)
  assert.equal(sinDecision.actualizarPackCompra, false)
  const inferencia = packCompraPrecargado(undefined, { relacion_existe: false, pack_compra: null })
  assert.equal(inferencia.packCompra, null)
  assert.equal(inferencia.actualizarPackCompra, false)
})
