import assert from 'node:assert/strict'
import test from 'node:test'

import {
  etiquetaOrigen,
  formatearBytes,
  formatearFecha,
  nombreDocumento,
  comprobanteOcr,
  presentarDocumento,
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

// ───────── Identificación OCR en el listado ─────────
const identificacion = (extra = {}) => ({ categoria: 'FACTURA', letra: 'A', razonSocial: 'Proveedor de Prueba S.A.', puntoVenta: 6, numero: 2169, ...extra })

test('comprobanteOcr arma tipo, letra y número con punto de venta de 4 y número de 8 dígitos', () => {
  assert.equal(comprobanteOcr(identificacion()), 'Factura A 0006-00002169')
  assert.equal(comprobanteOcr(identificacion({ categoria: 'NOTA_CREDITO', letra: 'B' })), 'Nota de crédito B 0006-00002169')
  assert.equal(comprobanteOcr(identificacion({ categoria: 'NOTA_DEBITO', letra: 'C' })), 'Nota de débito C 0006-00002169')
  assert.equal(comprobanteOcr(identificacion({ categoria: 'REMITO', letra: 'A' })), 'Remito 0006-00002169', 'el remito no lleva letra')
  assert.equal(comprobanteOcr(identificacion({ letra: null })), 'Factura 0006-00002169')
  assert.equal(comprobanteOcr(identificacion({ puntoVenta: null })), 'Factura A 00002169')
})

test('identificación insuficiente: sin categoría reconocible o sin número no hay comprobante OCR', () => {
  for (const insuficiente of [null, undefined, {}, identificacion({ categoria: 'NO_IDENTIFICADO' }), identificacion({ categoria: 'OTRO' }), identificacion({ categoria: null }), identificacion({ numero: null })]) {
    assert.equal(comprobanteOcr(insuficiente), null)
  }
})

test('captura móvil con OCR: la identificación reemplaza a «Comprobante capturado» y se rotula como leída por OCR', () => {
  const presentacion = presentarDocumento({ origen: 'CAPTURA_MOVIL', pdfNombreOriginal: null, identificacionOcr: identificacion() })
  assert.deepEqual(presentacion, { titulo: 'Factura A 0006-00002169', ocr: 'Leído por OCR · Proveedor de Prueba S.A.' })
  assert.deepEqual(presentarDocumento({ pdfNombreOriginal: '  ', identificacionOcr: identificacion({ razonSocial: null }) }), { titulo: 'Factura A 0006-00002169', ocr: 'Leído por OCR' })
})

test('documento subido desde PC: el nombre original sigue siendo el título y la identificación OCR es información secundaria', () => {
  const presentacion = presentarDocumento({ origen: 'PDF_SUBIDO', pdfNombreOriginal: ' factura-julio.pdf ', identificacionOcr: identificacion() })
  assert.deepEqual(presentacion, { titulo: 'factura-julio.pdf', ocr: 'Leído por OCR: Factura A 0006-00002169 · Proveedor de Prueba S.A.' })
  assert.ok(!presentacion.ocr.includes('SES'), 'no se presenta como proveedor SES confirmado')
})

test('antes del OCR o con identificación insuficiente se mantiene el comportamiento actual', () => {
  assert.deepEqual(presentarDocumento({ pdfNombreOriginal: null, identificacionOcr: null }), { titulo: 'Comprobante capturado', ocr: null })
  assert.deepEqual(presentarDocumento({ pdfNombreOriginal: null }), { titulo: 'Comprobante capturado', ocr: null })
  assert.deepEqual(presentarDocumento({ pdfNombreOriginal: null, identificacionOcr: identificacion({ categoria: 'NO_IDENTIFICADO', numero: null }) }), { titulo: 'Comprobante capturado', ocr: null })
  assert.deepEqual(presentarDocumento({ pdfNombreOriginal: 'scan.pdf', identificacionOcr: identificacion({ numero: null }) }), { titulo: 'scan.pdf', ocr: null })
  assert.deepEqual(presentarDocumento(null), { titulo: 'Comprobante capturado', ocr: null })
})

test('al finalizar «Procesar» la fila se actualiza sin recargar: la respuesta de extracción trae identificacionOcr y la página la mezcla', async () => {
  const { readFile } = await import('node:fs/promises')
  const pagina = await readFile(new URL('../src/components/documentos/DocumentosComprasPage.jsx', import.meta.url), 'utf8')
  // La página mezcla resultado.documento (que incluye identificacionOcr) en la fila y la presenta con presentarDocumento.
  assert.match(pagina, /\{ \.\.\.documento, \.\.\.resultado\.documento, tieneJson: true \}/)
  assert.match(pagina, /const presentacion = presentarDocumento\(documento\)/)
  assert.match(pagina, /\{presentacion\.titulo\}/)
  assert.match(pagina, /presentacion\.ocr && /)
  // Simulación del estado: antes y después del merge.
  const antes = { id: 'a', origen: 'CAPTURA_MOVIL', pdfNombreOriginal: null, tieneJson: false, identificacionOcr: null }
  assert.equal(presentarDocumento(antes).titulo, 'Comprobante capturado')
  const respuesta = { documento: { id: 'a', estado: 'PENDIENTE', tieneJson: true, ocrProveedor: 'OPENAI_DOBLE_LECTURA', identificacionOcr: identificacion() } }
  const despues = { ...antes, ...respuesta.documento, tieneJson: true }
  assert.equal(presentarDocumento(despues).titulo, 'Factura A 0006-00002169')
  assert.equal(despues.pdfNombreOriginal, null, 'el nombre original no se toca')
})
