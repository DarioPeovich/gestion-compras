import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ORIGEN_NUEVO_COMPROBANTE,
  vieneDeNuevoComprobante,
  volverANuevoComprobante,
} from '../src/components/documentos/documentosComprasNavegacion.js'

test('reconoce exclusivamente el origen nuevo-comprobante', () => {
  assert.equal(ORIGEN_NUEVO_COMPROBANTE, 'nuevo-comprobante')
  assert.equal(vieneDeNuevoComprobante({ origen: 'nuevo-comprobante' }), true)
  assert.equal(vieneDeNuevoComprobante({ origen: 'otro' }), false)
  assert.equal(vieneDeNuevoComprobante(undefined), false)
})

test('volver navega al alta manual estable y no usa el historial', () => {
  const navegaciones = []

  volverANuevoComprobante((...args) => navegaciones.push(args))

  assert.deepEqual(navegaciones, [['/comprobantes/nuevo']])
})

test('la bandeja muestra la acción sólo para el origen esperado', async () => {
  const source = await readFile(
    new URL('../src/components/documentos/DocumentosComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(source, /mostrarVolverANuevoComprobante && \([\s\S]*Volver a Nuevo comprobante/)
  assert.match(source, /volverANuevoComprobante\(navigate\)/)
})
