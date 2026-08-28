import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  agregarDocumentoAlPayload,
  completarRegistroExitoso,
  esConflictoCierreDocumento,
} from '../src/components/comprobantes/nuevoComprobanteDocumento.js'

test('el alta manual no agrega documento_id', () => {
  const payload = { proveedor_id: 10 }
  assert.strictEqual(agregarDocumentoAlPayload(payload, null), payload)
  assert.deepEqual(agregarDocumentoAlPayload(payload, '  '), payload)
})

test('el flujo documental agrega únicamente su documento_id', () => {
  const payload = agregarDocumentoAlPayload(
    { proveedor_id: 10 },
    ' 11111111-1111-4111-8111-111111111111 ',
  )
  assert.deepEqual(payload, {
    proveedor_id: 10,
    documento_id: '11111111-1111-4111-8111-111111111111',
  })
})

test('sólo un 409 del flujo documental exige abandonar el formulario', () => {
  const documentoId = '11111111-1111-4111-8111-111111111111'
  assert.equal(
    esConflictoCierreDocumento(409, 'DOCUMENTO_CIERRE_CONFLICTO', documentoId),
    true,
  )
  assert.equal(esConflictoCierreDocumento(409, undefined, documentoId), false)
  assert.equal(
    esConflictoCierreDocumento(400, 'DOCUMENTO_CIERRE_CONFLICTO', documentoId),
    false,
  )
  assert.equal(esConflictoCierreDocumento(409, 'DOCUMENTO_CIERRE_CONFLICTO', null), false)
})

test('un 409 fiscal con documentoId no se clasifica como cierre documental', () => {
  assert.equal(
    esConflictoCierreDocumento(409, undefined, '11111111-1111-4111-8111-111111111111'),
    false,
  )
})

for (const status of [201, 202]) {
  test(`registro documental HTTP ${status} usa onRegistrado sin cancelar`, () => {
    const llamadas = []
    const resultado = { status, registrado: true }
    completarRegistroExitoso({
      resultado,
      onRegistrado: (data) => llamadas.push(['registrado', data]),
      onCancelar: () => llamadas.push(['cancelado']),
    })
    assert.deepEqual(llamadas, [['registrado', resultado]])
  })
}

test('sin onRegistrado conserva la salida legacy por onCancelar', () => {
  const llamadas = []
  completarRegistroExitoso({
    resultado: { status: 201 },
    onCancelar: () => llamadas.push('cancelado'),
  })
  assert.deepEqual(llamadas, ['cancelado'])
})

test('cancelar el formulario sigue usando onCancelar sin involucrar onRegistrado', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /<SESFooterActions\s+[\s\S]*?onCancelar=\{onCancelar\}/)
  assert.doesNotMatch(source, /<SESFooterActions\s+[\s\S]*?onRegistrado=/)
})

test('IngresoDocumentoComprasPage separa cancelación y registro exitoso', async () => {
  const source = await readFile(
    new URL('../src/components/documentos/IngresoDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /<NuevoComprobante[\s\S]*documentoId=\{idValido\}/)
  assert.match(source, /onCancelar=\{\(\) => navigate\(rutaRevision\)\}/)
  assert.match(source, /onRegistrado=\{\(\) => navigate\('\/documentos-compras'\)\}/)
})

test('NuevoComprobante conserva 201/202 como éxito y sale ante 409 documental', async () => {
  const source = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  assert.match(source, /agregarDocumentoAlPayload\(body, documentoId\)/)
  assert.match(source, /if \(!res\.ok \|\| !data\.ok\)/)
  assert.match(source, /esConflictoCierreDocumento\(res\.status, data\.codigo, documentoId\).*onCancelar\(\)/)
  assert.match(source, /showToast\([\s\S]*completarRegistroExitoso\(\{ resultado: data, onRegistrado, onCancelar \}\)/)
  assert.doesNotMatch(source, /if \(esOCR\)/)
})
