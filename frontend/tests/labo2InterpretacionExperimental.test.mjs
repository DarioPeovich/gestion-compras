import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  FAMILIA_FISCAL_EXPERIMENTAL, FAMILIA_HABITUAL, OPCIONES_INTERPRETACION, esInterpretacionExperimental, etiquetaInterpretacionDePrompt, interpretacionElegida,
} from '../src/components/labo2/labo2Estado.js'
import { consultarLabo2, prepararLabo2 } from '../src/services/laboratorio2Service.js'

// Opción experimental «Fiscal completo» en la pantalla de Laboratorio 2. Sin red ni OpenAI. La verificación visual en la aplicación queda aparte.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('la habitual (COMPACTA_2) es la predeterminada y las dos opciones se distinguen inequívocamente', () => {
  assert.equal(interpretacionElegida(null), FAMILIA_HABITUAL)
  assert.equal(interpretacionElegida(undefined), FAMILIA_HABITUAL)
  assert.equal(interpretacionElegida('cualquier cosa'), FAMILIA_HABITUAL)
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_EXPERIMENTAL), FAMILIA_FISCAL_EXPERIMENTAL)
  assert.deepEqual(OPCIONES_INTERPRETACION.map((o) => o.valor), ['COMPACTA_2', 'FISCAL_EXPERIMENTAL_1'])
  assert.deepEqual(OPCIONES_INTERPRETACION.map((o) => o.etiqueta), ['Habitual (COMPACTA_2)', 'Fiscal completo (experimental)'])
  assert.equal(esInterpretacionExperimental(FAMILIA_HABITUAL), false)
  assert.equal(esInterpretacionExperimental(FAMILIA_FISCAL_EXPERIMENTAL), true)
})

test('las ejecuciones guardadas se rotulan por su prompt: sólo la experimental lleva la marca', () => {
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'), 'Fiscal completo (experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_7_VOCABULARIO'), null)
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_6'), null)
  assert.equal(etiquetaInterpretacionDePrompt(null), null)
})

test('servicio: la consulta y la preparación habituales no cambian y la experimental sólo agrega la familia', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push([String(url), opciones.method ?? 'GET', opciones.body ?? null])
    const cuerpo = String(url).includes('/entrada') ? { ok: true, preparada: false, problemas: [] } : { ok: true, ejecucionId: 'e1', estado: 'COMPLETADA' }
    return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await prepararLabo2('doc-1')
    await prepararLabo2('doc-1', FAMILIA_HABITUAL)
    await prepararLabo2('doc-1', FAMILIA_FISCAL_EXPERIMENTAL)
    await consultarLabo2('doc-1')
    await consultarLabo2('doc-1', null, null, FAMILIA_HABITUAL)
    await consultarLabo2('doc-1', { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, null, FAMILIA_FISCAL_EXPERIMENTAL)
  } finally {
    globalThis.fetch = anterior
  }
  const rutas = llamadas.map(([url, metodo]) => `${metodo} ${url.replace(/^.*\/api/, '')}`)
  assert.deepEqual(rutas, [
    'GET /laboratorio-2/documentos/doc-1/entrada',
    'GET /laboratorio-2/documentos/doc-1/entrada',
    'GET /laboratorio-2/documentos/doc-1/entrada?familia=FISCAL_EXPERIMENTAL_1',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
  ])
  assert.equal(llamadas[3][2], '{}', 'la consulta habitual sigue sin enviar nada')
  assert.equal(llamadas[4][2], '{}', 'elegir la habitual explícitamente tampoco envía nada')
  assert.deepEqual(JSON.parse(llamadas[5][2]), { familia: 'FISCAL_EXPERIMENTAL_1', modelo: 'gpt-6.1-terra', razonamiento: 'low' })
})

test('pantalla: la habitual es la elección inicial, la experimental se elige a propósito y la consulta habitual conserva su llamada', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pantalla, /useState\(interpretacionElegida\(null\)\)/)
  assert.match(pantalla, /data-interpretacion>/)
  assert.match(pantalla, /OPCIONES_INTERPRETACION\.map/)
  assert.match(pantalla, /prepararLabo2\(documentoId, interpretacion\)/)
  // La consulta habitual es la de siempre; la experimental pasa por una llamada distinta y con confirmación propia.
  assert.match(pantalla, /: await consultarLabo2\(documentoId, seleccionActual, contextoParaConsulta\)\)/)
  assert.match(pantalla, /\? await consultarLabo2\(documentoId, seleccionActual, contextoParaConsulta, interpretacion\)/)
  assert.match(pantalla, /Interpretación EXPERIMENTAL/)
  assert.match(pantalla, /Consultar IA \(Fiscal completo, experimental\)/)
  assert.match(pantalla, /etiquetaInterpretacionDePrompt\(fila\.prompt\)/)
})

test('Review: muestra el resultado fiscal, el fiscalLinea de cada renglón y la procedencia, sin recalcular', async () => {
  const review = await leer('../src/components/labo2/Labo2ReviewPage.jsx')
  for (const marca of ['data-resultado-fiscal-ia', 'data-iva-por-alicuota', 'data-impuestos-internos-ia', 'data-percepciones-ia', 'data-representaciones-repetidas', 'data-conciliacion-ia', 'data-diferencias-documentales', 'data-incertidumbres-resultado-fiscal', 'data-fiscal-linea']) {
    assert.ok(review.includes(marca), marca)
  }
  assert.match(review, /vista\.resultadoFiscalIa != null && <ResultadoFiscalIa/)
  assert.match(review, /no informado/)
  assert.match(review, /no se suman/)
})
