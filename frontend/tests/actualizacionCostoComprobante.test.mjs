import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  evaluarActualizacionCosto,
  inicializarActualizacionCosto,
} from '../src/utils/actualizacionCostoComprobante.js'

const item = (articuloId, precio, extra = {}) => ({
  hfsql_articulos_id: articuloId, precio_costo: precio, actualizar_costo: false, ...extra,
})
const marcas = (items) => items.map((x) => x.actualizar_costo)

test('la carga manual conserva las reglas de elegibilidad del selector', () => {
  assert.equal(evaluarActualizacionCosto([item(-99, 10)], 0).elegible, false)
  assert.equal(evaluarActualizacionCosto([item(1, 0)], 0).elegible, false)
  assert.equal(evaluarActualizacionCosto([item(1, 100)], 0).elegible, true)
  assert.equal(evaluarActualizacionCosto([item(1, 100), item(1, 100)], 1).elegible, true)
  assert.equal(evaluarActualizacionCosto([item(1, 1000), item(1, 50)], 1).elegible, false)
  assert.equal(evaluarActualizacionCosto([item(1, 1000), item(1, 150)], 1).elegible, true)
  assert.equal(evaluarActualizacionCosto([item(1, '12,5')], 0).elegible, true)
})

test('inicializa una sola línea por artículo y no toca precios ni otros campos', () => {
  const entrada = [item(1, 100, { cantidad: 3 }), item(1, 100, { cantidad: 2 }), item(2, 50)]
  const copia = structuredClone(entrada)
  const salida = inicializarActualizacionCosto(entrada)
  assert.deepEqual(marcas(salida), [true, false, true])
  assert.deepEqual(entrada, copia)
  assert.deepEqual(salida.map((x) => x.precio_costo), [100, 100, 50])
  assert.deepEqual(salida.map((x) => x.cantidad), [3, 2, undefined])
})

test('respeta una marca explícita existente y no agrega otra línea del mismo artículo', () => {
  const salida = inicializarActualizacionCosto([
    item(1, 100), item(1, 100, { actualizar_costo: true }),
  ])
  assert.deepEqual(marcas(salida), [false, true])
})

test('conserva sin marcar los casos ambiguos o desaconsejados', () => {
  assert.deepEqual(marcas(inicializarActualizacionCosto([item(1, 0)])), [false])
  assert.deepEqual(marcas(inicializarActualizacionCosto([item(1, 100), item(1, 80)])), [false, false])
  assert.deepEqual(marcas(inicializarActualizacionCosto([item(1, 5), item(1, 100)])), [false, true])
  assert.deepEqual(marcas(inicializarActualizacionCosto([item(-99, 100)])), [false])
})

test('el operador conserva el control y el payload enviado a Node usa el valor de la grilla', async () => {
  const [formulario, grilla] = await Promise.all([
    readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/comprobantes/SESItemsFactura.jsx', import.meta.url), 'utf8'),
  ])
  assert.match(formulario, /actualizar_costo: i\.actualizar_costo,/)
  assert.match(formulario, /import \{ evaluarActualizacionCosto \} from "\.\.\/\.\.\/utils\/actualizacionCostoComprobante\.js"/)
  assert.doesNotMatch(formulario, /const evaluarActualizacionCosto =/)
  assert.match(formulario, /if \(!checked\) \{[\s\S]*?actualizar_costo: false/)
  assert.match(grilla, /handleActualizarCosto\(idx, e\.target\.checked\)/)
  assert.doesNotMatch(grilla, /disabled=\{[^}]*actualizar_costo/)
})
