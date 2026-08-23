import assert from 'node:assert/strict'
import test from 'node:test'

import {
  etiquetaOrigen,
  formatearBytes,
  formatearFecha,
  nombreDocumento,
} from '../src/components/documentos/documentosPresentacion.js'

test('presenta los orígenes conocidos y oculta códigos desconocidos', () => {
  assert.equal(etiquetaOrigen('PDF_SUBIDO'), 'PDF subido')
  assert.equal(etiquetaOrigen('CAPTURA_MOVIL'), 'Captura móvil')
  assert.equal(etiquetaOrigen('ORIGEN_FUTURO'), 'Otro origen')
})

test('usa nombre original o un fallback funcional sin exponer el UUID', () => {
  assert.equal(nombreDocumento({ pdfNombreOriginal: ' factura.pdf ' }), 'factura.pdf')
  assert.equal(nombreDocumento({ id: 'uuid-interno', pdfNombreOriginal: null }), 'Comprobante capturado')
})

test('formatea tamaños y resiste valores inválidos', () => {
  assert.equal(formatearBytes('0'), '0 B')
  assert.equal(formatearBytes('2048'), '2.0 KB')
  assert.equal(formatearBytes('10485760'), '10 MB')
  assert.equal(formatearBytes('inválido'), '—')
})

test('formatea fechas válidas y evita mostrar fechas inválidas', () => {
  assert.notEqual(formatearFecha('2026-08-23T12:00:00.000Z'), '—')
  assert.equal(formatearFecha('sin-fecha'), '—')
})
