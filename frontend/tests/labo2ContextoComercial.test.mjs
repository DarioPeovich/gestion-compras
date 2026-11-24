import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CONTEXTO_COMERCIAL_VACIO, MAX_OBSERVACION_CONTEXTO, MODALIDADES_HABITUALES, contextoComercialParaConsulta, contextoVigenteDelDocumento, etiquetaContextoComercial,
} from '../src/components/labo2/contextoComercialLabo2.js'
import { consultarLabo2 } from '../src/services/laboratorio2Service.js'

// Laboratorio 2 — contexto comercial habitual del proveedor (Entrega 1). Sin red ni OpenAI.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('las modalidades distinguen unidades físicas de presentaciones comerciales y coinciden con las del servidor', () => {
  assert.deepEqual(MODALIDADES_HABITUALES.map(({ valor }) => valor), ['UNIDADES_FISICAS', 'PRESENTACIONES'])
  assert.deepEqual(MODALIDADES_HABITUALES.map(({ etiqueta }) => etiqueta), ['Unidades físicas', 'Presentaciones comerciales'])
})

test('contexto para la consulta: sin modalidad no se envía nada; con modalidad, valor y observación recortada', () => {
  assert.equal(contextoComercialParaConsulta(CONTEXTO_COMERCIAL_VACIO), null)
  assert.equal(contextoComercialParaConsulta(null), null)
  assert.equal(contextoComercialParaConsulta({ modalidadHabitual: 'OTRA', observacion: 'x' }), null, 'un valor ajeno al catálogo no se envía')
  assert.deepEqual(contextoComercialParaConsulta({ modalidadHabitual: 'UNIDADES_FISICAS', observacion: '   ' }), { modalidadHabitual: 'UNIDADES_FISICAS' })
  assert.deepEqual(contextoComercialParaConsulta({ modalidadHabitual: 'PRESENTACIONES', observacion: '  por bulto ' }), { modalidadHabitual: 'PRESENTACIONES', observacion: 'por bulto' })
  assert.equal(contextoComercialParaConsulta({ modalidadHabitual: 'PRESENTACIONES', observacion: 'x'.repeat(900) }).observacion.length, MAX_OBSERVACION_CONTEXTO)
  assert.equal(etiquetaContextoComercial(null), 'sin informar')
  assert.equal(etiquetaContextoComercial({ modalidadHabitual: 'UNIDADES_FISICAS' }), 'unidades físicas')
})

test('aislamiento: lo informado para un documento no se ve en otro', () => {
  const informado = { documentoId: 'doc-1', modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'nota' }
  assert.deepEqual(contextoVigenteDelDocumento(informado, 'doc-1'), { modalidadHabitual: 'UNIDADES_FISICAS', observacion: 'nota' })
  assert.deepEqual(contextoVigenteDelDocumento(informado, 'doc-2'), CONTEXTO_COMERCIAL_VACIO)
  assert.deepEqual(contextoVigenteDelDocumento(undefined, 'doc-1'), CONTEXTO_COMERCIAL_VACIO)
})

test('servicio: el contexto viaja sólo en la consulta que lo informa; sin contexto el cuerpo no cambia', async () => {
  const cuerpos = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (_url, opciones = {}) => {
    cuerpos.push(opciones.body ?? null)
    return new Response(JSON.stringify({ ok: true, ejecucionId: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const seleccion = { modelo: 'gpt-6.1-terra', razonamiento: 'low' }
  try {
    await consultarLabo2('doc-1')
    await consultarLabo2('doc-1', seleccion)
    await consultarLabo2('doc-1', seleccion, { modalidadHabitual: 'UNIDADES_FISICAS', procedencia: 'inventada', matching: [] })
    await consultarLabo2('doc-1', seleccion, { modalidadHabitual: 'PRESENTACIONES', observacion: 'por bulto' })
    await consultarLabo2('doc-1', seleccion)
  } finally {
    globalThis.fetch = anterior
  }
  assert.deepEqual(cuerpos.map((cuerpo) => JSON.parse(cuerpo)), [
    {},
    { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
    { modelo: 'gpt-6.1-terra', razonamiento: 'low', contextoComercial: { modalidadHabitual: 'UNIDADES_FISICAS' } },
    { modelo: 'gpt-6.1-terra', razonamiento: 'low', contextoComercial: { modalidadHabitual: 'PRESENTACIONES', observacion: 'por bulto' } },
    { modelo: 'gpt-6.1-terra', razonamiento: 'low' },
  ])
})

test('pantalla: el contexto se informa en la sección de consulta, es opcional, por documento y no se persiste en el navegador', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pantalla, /data-contexto-comercial/)
  assert.match(pantalla, /contextoVigenteDelDocumento\(contextoInformado, documentoId\)/)
  assert.match(pantalla, /contextoComercialParaConsulta\(contextoComercial\)/)
  assert.match(pantalla, /No lo sé \/ no informar/)
  assert.match(pantalla, /no confirma la modalidad de esta factura/)
  assert.doesNotMatch(pantalla, /localStorage|sessionStorage/)
  const modulo = await leer('../src/components/labo2/contextoComercialLabo2.js')
  assert.doesNotMatch(modulo, /localStorage|sessionStorage|fetch\(/)
})

test('con PROMPT_8.8 (habitual) y con PROMPT_8.2 la pantalla no pide el contexto comercial ni lo envía; los prompts anteriores lo conservan para comparación', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pantalla, /const usaContextoComercial = interpretacion !== FAMILIA_FISCAL_INCERTIDUMBRE/)
  assert.match(pantalla, /\{usaContextoComercial && \(\s*<fieldset[^>]*data-contexto-comercial>/)
  assert.match(pantalla, /const contextoParaConsulta = usaContextoComercial \? contextoComercialParaConsulta\(contextoComercial\) : null/)
  assert.match(pantalla, /usaContextoComercial \? `Modalidad habitual del proveedor informada/)
})
