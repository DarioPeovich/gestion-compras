import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import {
  crearExtractorDocumentoCompras,
  ExtractorDocumentoComprasError,
  INSTRUCCIONES_EXTRACCION_DOCUMENTO,
} from '../src/services/extractorDocumentoCompras.js'
import { comprasDocumentoV1Schema } from '../src/schemas/comprasDocumentoV1.schema.js'

const config = { apiKey: 'clave-de-prueba', model: 'modelo-documental-test', timeoutMs: 4321 }
const salida = { schemaVersion: 'compras_documento_v1' }

const crearClienteFake = (response, { createError, responseError } = {}) => {
  const llamadas = { uploads: [], responses: [], deletes: [] }
  return {
    llamadas,
    cliente: {
      files: {
        create: async (args) => {
          llamadas.uploads.push(args)
          if (createError) throw createError
          return { id: 'file-test' }
        },
        delete: async (id) => { llamadas.deletes.push(id) },
      },
      responses: {
        create: async (args) => {
          llamadas.responses.push(args)
          if (responseError) throw responseError
          return response
        },
      },
    },
  }
}

test('adapter OpenAI construye Files + Responses strict y limpia el archivo remoto', async () => {
  const fake = crearClienteFake({
    id: 'resp-test',
    status: 'completed',
    model: 'modelo-efectivo',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(salida) }] }],
  })
  let clientConfig
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: (value) => { clientConfig = value; return fake.cliente },
  })
  const pdf = Readable.from('%PDF-test')
  const result = await extractor({ pdf })

  assert.deepEqual(clientConfig, config)
  assert.deepEqual(fake.llamadas.uploads, [{ file: pdf, purpose: 'user_data' }])
  const request = fake.llamadas.responses[0]
  assert.equal(request.model, config.model)
  assert.equal(request.instructions, INSTRUCCIONES_EXTRACCION_DOCUMENTO)
  assert.equal(request.input[0].content[0].type, 'input_file')
  assert.equal(request.input[0].content[0].file_id, 'file-test')
  assert.equal(request.input[0].content[0].detail, 'high')
  assert.deepEqual(request.text.format, {
    type: 'json_schema',
    name: 'compras_documento_v1',
    strict: true,
    schema: comprasDocumentoV1Schema,
  })
  assert.equal(request.store, false)
  assert.deepEqual(fake.llamadas.deletes, ['file-test'])
  assert.deepEqual(result, {
    datos: salida,
    proveedor: 'OPENAI',
    modelo: 'modelo-efectivo',
    responseId: 'resp-test',
  })
})

test('adapter conserva tributos documentales sin traducirlos ni calcularlos', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /denominación exacta del proveedor/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /conservá literalmente ITC y REG ITC/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No reinterpretes ITC como ICL/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /IDC o Impuesto al Dióxido de Carbono/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Impuesto Interno.*literalmente/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /incluso cuando su importe visible sea cero/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Importe total de otras percepciones/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /importe es ilegible no crees la entrada/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No combines ITC e IDC/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no calcules Impuesto Interno/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no sustituyas un total impreso por una suma calculada/)
  assert.doesNotMatch(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /interpretá ITC como ICL/)
})

test('adapter detecta refusal, incomplete, salida vacía y JSON inválido', async (t) => {
  const casos = [
    ['OPENAI_REFUSAL', {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }],
    }],
    ['OPENAI_INCOMPLETE', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }],
    ['OPENAI_EMPTY_OUTPUT', { status: 'completed', output: [] }],
    ['OPENAI_INVALID_JSON', {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'no-json' }] }],
    }],
  ]

  for (const [code, response] of casos) {
    await t.test(code, async () => {
      const fake = crearClienteFake(response)
      const extractor = crearExtractorDocumentoCompras({
        obtenerConfig: () => config,
        crearCliente: () => fake.cliente,
      })
      await assert.rejects(
        extractor({ pdf: Readable.from('pdf') }),
        (error) => error instanceof ExtractorDocumentoComprasError && error.code === code,
      )
      assert.deepEqual(fake.llamadas.deletes, ['file-test'])
    })
  }
})

test('adapter rechaza configuración ausente sin crear cliente ni exponer secretos', async () => {
  let creoCliente = false
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => ({ ...config, apiKey: null }),
    crearCliente: () => { creoCliente = true },
  })
  await assert.rejects(
    extractor({ pdf: Readable.from('pdf') }),
    (error) => error.code === 'OPENAI_NOT_CONFIGURED'
      && error.status === 503
      && !error.message.includes('clave'),
  )
  assert.equal(creoCliente, false)
})

test('adapter traduce auth, rate limit, timeout y red a errores públicos seguros', async (t) => {
  const casos = [
    [{ status: 401 }, 'OPENAI_AUTH_ERROR', 503],
    [{ status: 429 }, 'OPENAI_RATE_LIMIT', 503],
    [{ name: 'APIConnectionTimeoutError' }, 'OPENAI_TIMEOUT', 504],
    [new Error('payload interno secreto'), 'OPENAI_ERROR', 502],
  ]
  for (const [sdkError, code, status] of casos) {
    await t.test(code, async () => {
      const fake = crearClienteFake(null, { responseError: sdkError })
      const extractor = crearExtractorDocumentoCompras({
        obtenerConfig: () => config,
        crearCliente: () => fake.cliente,
      })
      await assert.rejects(extractor({ pdf: Readable.from('pdf') }), (error) =>
        error.code === code
        && error.status === status
        && !error.message.includes('secreto'))
      assert.deepEqual(fake.llamadas.deletes, ['file-test'])
    })
  }
})
