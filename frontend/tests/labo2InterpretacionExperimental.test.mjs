import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  FAMILIA_COMPACTA_2, FAMILIA_FISCAL_EXPERIMENTAL, FAMILIA_FISCAL_OBJETIVOS, FAMILIA_HABITUAL, OPCIONES_INTERPRETACION, esInterpretacionExperimental, etiquetaInterpretacionDePrompt, interpretacionElegida,
} from '../src/components/labo2/labo2Estado.js'
import { consultarLabo2, prepararLabo2 } from '../src/services/laboratorio2Service.js'

// Opción experimental «Fiscal completo» en la pantalla de Laboratorio 2. Sin red ni OpenAI. La verificación visual en la aplicación queda aparte.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('la habitual (PROMPT_8.8, Fiscal autónoma con costo de referencia SES) es la predeterminada; PROMPT_8.2 y los prompts anteriores siguen disponibles y la experimental se distingue', () => {
  assert.equal(FAMILIA_HABITUAL, 'FISCAL_AUTONOMA_1')
  assert.equal(interpretacionElegida(null), 'FISCAL_AUTONOMA_1')
  assert.equal(interpretacionElegida(undefined), 'FISCAL_AUTONOMA_1')
  assert.equal(interpretacionElegida('cualquier cosa'), 'FISCAL_AUTONOMA_1')
  assert.equal(interpretacionElegida('FISCAL_INCERTIDUMBRE_1'), 'FISCAL_INCERTIDUMBRE_1', 'PROMPT_8.2 se conserva como alternativa explícita')
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_OBJETIVOS), FAMILIA_FISCAL_OBJETIVOS, 'PROMPT_8 se conserva para comparación')
  assert.equal(interpretacionElegida(FAMILIA_COMPACTA_2), FAMILIA_COMPACTA_2, 'la alternativa anterior se conserva cuando se elige')
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_EXPERIMENTAL), FAMILIA_FISCAL_EXPERIMENTAL)
  assert.deepEqual(OPCIONES_INTERPRETACION.map((o) => o.valor), ['FISCAL_AUTONOMA_1', 'FISCAL_INCERTIDUMBRE_1', 'FISCAL_OBJETIVOS_1', 'COMPACTA_2', 'FISCAL_EXPERIMENTAL_1', 'FISCAL_CLASIFICADO_1', 'FISCAL_MODALIDAD_1', 'FISCAL_ORIENTATIVA_1', 'FISCAL_ORIENTATIVA_2', 'FISCAL_ORIENTATIVA_3'])
  assert.deepEqual(OPCIONES_INTERPRETACION.map((o) => o.etiqueta), ['Fiscal autónoma con costo de referencia SES (PROMPT_8.8, habitual)', 'Fiscal con incertidumbre de cantidad (PROMPT_8.2, anterior)', 'Fiscal completo por objetivos (PROMPT_8, anterior)', 'COMPACTA_2 (alternativa anterior)', 'Fiscal completo (experimental)', 'Fiscal clasificado (PROMPT_8.1)', 'Fiscal con modalidad documental (PROMPT_8.4, experimental)', 'Fiscal con modalidad orientativa (PROMPT_8.5, experimental)', 'Fiscal con modalidad orientativa y alternativas reformuladas (PROMPT_8.6, experimental)', 'Fiscal con modalidad orientativa y costo de referencia SES (PROMPT_8.7, experimental)'])
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1'), 'Fiscal autónoma con costo de referencia SES (PROMPT_8.8)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3'), 'Fiscal con modalidad orientativa y costo de referencia SES (PROMPT_8.7, experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2'), 'Fiscal con modalidad orientativa y alternativas reformuladas (PROMPT_8.6, experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1'), 'Fiscal con modalidad orientativa (PROMPT_8.5, experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1'), 'Fiscal con modalidad documental (PROMPT_8.4, experimental)')
  assert.equal(esInterpretacionExperimental(FAMILIA_HABITUAL), false)
  assert.equal(esInterpretacionExperimental(FAMILIA_FISCAL_OBJETIVOS), false)
  assert.equal(esInterpretacionExperimental(FAMILIA_COMPACTA_2), false)
  assert.equal(esInterpretacionExperimental(FAMILIA_FISCAL_EXPERIMENTAL), true)
})

test('las ejecuciones guardadas se rotulan por su prompt: sólo la experimental lleva la marca', () => {
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'), 'Fiscal completo (experimental)')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'), null, 'PROMPT_8 es el habitual: sin marca experimental')
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_7_VOCABULARIO'), null)
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_6'), null)
  assert.equal(etiquetaInterpretacionDePrompt(null), null)
})

test('servicio: sin familia no se envía nada (rige la habitual del servidor) y toda familia elegida, COMPACTA_2 incluida, se envía de forma explícita', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push([String(url), opciones.method ?? 'GET', opciones.body ?? null])
    const cuerpo = String(url).includes('/entrada') ? { ok: true, preparada: false, problemas: [] } : { ok: true, ejecucionId: 'e1', estado: 'COMPLETADA' }
    return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await prepararLabo2('doc-1')
    await prepararLabo2('doc-1', FAMILIA_COMPACTA_2)
    await prepararLabo2('doc-1', FAMILIA_FISCAL_EXPERIMENTAL)
    await prepararLabo2('doc-1', FAMILIA_FISCAL_OBJETIVOS)
    await consultarLabo2('doc-1')
    await consultarLabo2('doc-1', null, null, FAMILIA_COMPACTA_2)
    await consultarLabo2('doc-1', { modelo: 'gpt-6.1-terra', razonamiento: 'low' }, null, FAMILIA_FISCAL_EXPERIMENTAL)
    await consultarLabo2('doc-1', null, null, FAMILIA_FISCAL_OBJETIVOS)
  } finally {
    globalThis.fetch = anterior
  }
  const rutas = llamadas.map(([url, metodo]) => metodo + ' ' + url.replace(/^.*\/api/, ''))
  assert.deepEqual(rutas, [
    'GET /laboratorio-2/documentos/doc-1/entrada',
    'GET /laboratorio-2/documentos/doc-1/entrada?familia=COMPACTA_2',
    'GET /laboratorio-2/documentos/doc-1/entrada?familia=FISCAL_EXPERIMENTAL_1',
    'GET /laboratorio-2/documentos/doc-1/entrada?familia=FISCAL_OBJETIVOS_1',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
  ])
  assert.equal(llamadas[4][2], '{}', 'sin familia el servidor decide: no se envía nada')
  assert.deepEqual(JSON.parse(llamadas[5][2]), { familia: 'COMPACTA_2' }, 'elegir COMPACTA_2 llega al backend de forma explícita')
  assert.deepEqual(JSON.parse(llamadas[6][2]), { familia: 'FISCAL_EXPERIMENTAL_1', modelo: 'gpt-6.1-terra', razonamiento: 'low' })
  assert.deepEqual(JSON.parse(llamadas[7][2]), { familia: 'FISCAL_OBJETIVOS_1' })
})

test('pantalla: PROMPT_8.8 es la elección inicial y la familia elegida se envía siempre; sólo la experimental pide confirmación propia', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pantalla, /useState\(interpretacionElegida\(null\)\)/)
  assert.match(pantalla, /data-interpretacion>/)
  assert.match(pantalla, /OPCIONES_INTERPRETACION\.map/)
  assert.match(pantalla, /prepararLabo2\(documentoId, interpretacion\)/)
  assert.match(pantalla, /await consultarLabo2\(documentoId, seleccionActual, contextoParaConsulta, interpretacion\)\)/)
  assert.doesNotMatch(pantalla, /\? await consultarLabo2/, 'ya no hay una llamada distinta para la experimental')
  assert.match(pantalla, /const experimental = esInterpretacionExperimental\(interpretacion\)/)
  assert.match(pantalla, /Interpretación EXPERIMENTAL/)
  assert.match(pantalla, /Consultar IA \(Fiscal completo, experimental\)/)
  assert.match(pantalla, /Consultar IA \(COMPACTA_2\)/)
  assert.doesNotMatch(pantalla, /Fiscal completo por objetivos, experimental/)
  assert.match(pantalla, /etiquetaInterpretacionDePrompt\(fila\.prompt\)/)
  // PROMPT_8.8 ya no es una variante experimental: la pantalla no la presenta como tal ni la rotula en el botón.
  assert.doesNotMatch(pantalla, /data-interpretacion-autonoma/)
  assert.doesNotMatch(pantalla, /sin modalidad, experimental/)
  assert.doesNotMatch(pantalla, /Variante experimental \(PROMPT_8\.8\)/)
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

test('la variante por objetivos (PROMPT_8) se conserva para comparación: se rotula sin marca experimental y sigue siendo seleccionable', async () => {
  assert.equal(interpretacionElegida(FAMILIA_FISCAL_OBJETIVOS), FAMILIA_FISCAL_OBJETIVOS)
  assert.equal(esInterpretacionExperimental(FAMILIA_FISCAL_OBJETIVOS), false)
  assert.equal(etiquetaInterpretacionDePrompt('LABORATORIO_2_PROMPT_8_FISCAL_OBJETIVOS_1'), null)
  const servicio = await leer('../src/services/laboratorio2Service.js')
  assert.match(servicio, /FAMILIA_FISCAL_OBJETIVOS_LABO2 = 'FISCAL_OBJETIVOS_1'/)
  assert.match(servicio, /FAMILIA_HABITUAL_LABO2 = FAMILIA_FISCAL_AUTONOMA_LABO2/)
  assert.match(servicio, /FAMILIA_FISCAL_AUTONOMA_LABO2 = 'FISCAL_AUTONOMA_1'/)
})
