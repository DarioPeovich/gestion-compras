import assert from 'node:assert/strict'
import test from 'node:test'

import {
  OPENAI_DOCUMENT_MODEL_DEFAULT,
  OPENAI_DOCUMENT_TIMEOUT_MS_DEFAULT,
  obtenerOpenAIDocumentosConfig,
} from '../src/config/openaiDocumentosConfig.js'

const VARIABLES = ['OPENAI_API_KEY', 'OPENAI_DOCUMENT_MODEL', 'OPENAI_DOCUMENT_TIMEOUT_MS']

test('configuración OpenAI documental usa entorno y defaults seguros', () => {
  const anteriores = Object.fromEntries(VARIABLES.map((name) => [name, process.env[name]]))
  try {
    for (const name of VARIABLES) delete process.env[name]
    assert.deepEqual(obtenerOpenAIDocumentosConfig(), {
      apiKey: null,
      model: OPENAI_DOCUMENT_MODEL_DEFAULT,
      timeoutMs: OPENAI_DOCUMENT_TIMEOUT_MS_DEFAULT,
    })

    process.env.OPENAI_API_KEY = '  clave-test  '
    process.env.OPENAI_DOCUMENT_MODEL = '  modelo-test  '
    process.env.OPENAI_DOCUMENT_TIMEOUT_MS = '54321'
    assert.deepEqual(obtenerOpenAIDocumentosConfig(), {
      apiKey: 'clave-test',
      model: 'modelo-test',
      timeoutMs: 54321,
    })

    process.env.OPENAI_DOCUMENT_TIMEOUT_MS = 'inválido'
    assert.equal(obtenerOpenAIDocumentosConfig().timeoutMs, OPENAI_DOCUMENT_TIMEOUT_MS_DEFAULT)
  } finally {
    for (const name of VARIABLES) {
      if (anteriores[name] === undefined) delete process.env[name]
      else process.env[name] = anteriores[name]
    }
  }
})
