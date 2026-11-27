import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from '../src/domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPack.js'
import {
  BLOQUE_INFERENCIA_PACK, ESQUEMA_RESPUESTA_INFERENCIA_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA, derivarEsquemaInferencia, derivarInstruccionesInferencia, separarPropuestas,
} from '../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPackInferencia.js'
import { construirSolicitudInferencia } from '../scripts/experimentos/laboratorio2SinPackInferenciaGiuseppe.mjs'

// Segundo experimento (PackCompra inferido por Terra). Sin OpenAI ni red.
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

test('la variante de inferencia es SIN_PACK intacto más un único bloque final; SIN_PACK no cambia', () => {
  assert.equal(HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, 'c80065f0c1317371ffbfb976b8044641394f8078d4c9b35435ed034a63324546')
  assert.equal(sha256(INSTRUCCIONES_PROMPT_8_8_SIN_PACK), HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
  assert.equal(INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA, `${INSTRUCCIONES_PROMPT_8_8_SIN_PACK}${BLOQUE_INFERENCIA_PACK}`)
  assert.ok(INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA.startsWith(INSTRUCCIONES_PROMPT_8_8_SIN_PACK))
  assert.throws(() => derivarInstruccionesInferencia(`${INSTRUCCIONES_PROMPT_8_8_SIN_PACK} `), /cambió/)
})

test('el bloque pide propuestas informativas, múltiples y opcionales y distingue cantidad facturada, contenido y presentación', () => {
  for (const clave of ['propuestasPackCompra', 'más de una presentación', 'lista vacía', 'no inventes', 'No es la cantidad facturada', 'contenido del producto', 'unidades de stock SES', 'sólo informativas', 'no modifican ninguno de los resultados económicos']) {
    assert.ok(BLOQUE_INFERENCIA_PACK.includes(clave), clave)
  }
  assert.equal(/\d{2,}/.test(BLOQUE_INFERENCIA_PACK), false, 'sin ejemplos numéricos que anticipen una respuesta')
})

test('el esquema es el vigente más una propiedad informativa y no muta el original', () => {
  const original = structuredClone(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  const derivado = derivarEsquemaInferencia(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  assert.deepEqual(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, original)
  assert.deepEqual(derivado.required, [...original.required, 'propuestasPackCompra'])
  const { propuestasPackCompra, ...resto } = derivado.properties
  assert.deepEqual(resto, original.properties, 'las demás propiedades (el contrato económico) quedan idénticas')
  assert.equal(propuestasPackCompra.items.properties.propuestas.items.properties.unidadesPorPack.pattern, '^[1-9][0-9]*$')
  assert.equal(derivado.additionalProperties, false)
  assert.deepEqual(ESQUEMA_RESPUESTA_INFERENCIA_PACK, derivado)
})

test('la solicitud sólo cambia instrucciones y esquema; separarPropuestas deja la parte económica con el contrato vigente', () => {
  const base = { model: 'm', reasoning: { effort: 'low' }, instructions: 'x', input: [{ role: 'user', content: [] }], text: { format: { type: 'json_schema', name: 'n', strict: true, schema: { a: 1 } } }, max_output_tokens: 10, store: false }
  const solicitud = construirSolicitudInferencia(base)
  assert.deepEqual({ ...solicitud, instructions: base.instructions, text: base.text }, base)
  assert.equal(solicitud.text.format.name, 'n')
  assert.deepEqual(separarPropuestas({ version: 'v', renglones: [], propuestasPackCompra: [{ numeroLinea: 1 }] }), { economica: { version: 'v', renglones: [] }, propuestas: [{ numeroLinea: 1 }] })
  assert.deepEqual(separarPropuestas(null), { economica: null, propuestas: null })
})
