import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { confirmarRevisionOperativa } from '../src/services/matchingOperativoService.js'

// La Review OPERATIVA confirma por la ruta del matching operativo (el origen operativo lo fija el backend); la Review experimental conserva la del Laboratorio 2.
const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('el servicio operativo confirma con PUT en /matching-operativo sobre la ejecución concreta, con la misma forma de cuerpo y de respuesta, sin indicadores de origen', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push({ url: String(url), metodo: opciones.method, cuerpo: JSON.parse(opciones.body) })
    return new Response(JSON.stringify({ ok: true, ejecucionId: 'e 2', confirmacionReview: { decisiones: {} } }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const resultado = await confirmarRevisionOperativa('doc-1', 'e 2', { decisiones: { tributos: {}, totalCalculadoConfirmado: false }, proveedorId: 7, correcciones: { 1: { cantidad: '2' } } })
    assert.deepEqual(resultado, { decisiones: {} })
  } finally {
    globalThis.fetch = anterior
  }
  assert.equal(llamadas.length, 1)
  assert.match(llamadas[0].url, /\/matching-operativo\/documentos\/doc-1\/ejecuciones\/e%202\/confirmacion-review$/)
  assert.equal(llamadas[0].metodo, 'PUT')
  assert.deepEqual(Object.keys(llamadas[0].cuerpo).sort(), ['correcciones', 'decisiones', 'proveedorId'])
})

test('Review operativa usa la ruta operativa y Review experimental conserva la del Laboratorio 2', async () => {
  const operativa = await leer('../src/components/facturasIa/useRevisionFactura.js')
  assert.match(operativa, /confirmarRevisionOperativa\(documentoId, ejecucionId/)
  assert.doesNotMatch(operativa, /confirmarInterpretacionLabo2/)
  const experimental = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  assert.match(experimental, /confirmarInterpretacionLabo2\(documentoId/)
  assert.doesNotMatch(experimental, /confirmarRevisionOperativa/)
})
