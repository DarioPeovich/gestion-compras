import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ENV_EMPRESAS_HABILITADAS,
  ENV_MAX_SIMULTANEAS,
  empresaHabilitadaParaIAContextual,
  obtenerHabilitacionContextual,
  parsearEmpresasHabilitadas,
  parsearMaxSimultaneas,
} from '../src/config/openaiContextualConfig.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { InterpretacionContextualError } from '../src/services/errorInterpretacionContextual.js'
import {
  IAContextualPublicaError,
  IA_ERRORES_PUBLICOS,
  construirRegistroIA,
  consultarIAConGuarda,
  crearGuardaConcurrenciaIA,
  diagnosticoSeguroOpenAI,
  redactarCredenciales,
} from '../src/services/iaContextualOperacion.js'

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'

const ejecutarHandler = (error) => {
  let status
  let body
  const res = { status: (v) => { status = v; return res }, json: (v) => { body = v } }
  const anterior = console.error
  console.error = () => {}
  try { errorHandler(error, {}, res, () => {}) } finally { console.error = anterior }
  return { status, body }
}

// ── allowlist ──
test('allowlist: ausente, vacía o inválida deshabilita a todas las empresas', () => {
  for (const valor of [undefined, '', '   ', ',', 'no-es-uuid', `${EMPRESA_A},basura`, `${EMPRESA_A},,${EMPRESA_B}`, 'ACME SA', '20123456789']) {
    const env = valor === undefined ? {} : { [ENV_EMPRESAS_HABILITADAS]: valor }
    assert.equal(parsearEmpresasHabilitadas(env[ENV_EMPRESAS_HABILITADAS]).size, 0, String(valor))
    assert.equal(empresaHabilitadaParaIAContextual(EMPRESA_A, env), false, String(valor))
  }
})

test('allowlist: sólo habilita por UUID incluido (sin distinguir mayúsculas ni espacios)', () => {
  const env = { [ENV_EMPRESAS_HABILITADAS]: ` ${EMPRESA_A.toUpperCase()} , ${EMPRESA_B}` }
  assert.equal(empresaHabilitadaParaIAContextual(EMPRESA_A, env), true)
  assert.equal(empresaHabilitadaParaIAContextual(EMPRESA_B, env), true)
  assert.equal(empresaHabilitadaParaIAContextual('33333333-3333-4333-8333-333333333333', env), false)
  for (const invalido of [null, undefined, '', 7, 'razon social', {}]) {
    assert.equal(empresaHabilitadaParaIAContextual(invalido, env), false)
  }
})

test('máximo simultáneo: por defecto 1 y sólo enteros positivos válidos', () => {
  assert.equal(obtenerHabilitacionContextual({}).maxSimultaneas, 1)
  for (const v of ['', '0', '-1', '1.5', 'x', '1000']) assert.equal(parsearMaxSimultaneas(v), 1, v)
  assert.equal(parsearMaxSimultaneas('3'), 3)
  assert.equal(obtenerHabilitacionContextual({ [ENV_MAX_SIMULTANEAS]: '2' }).maxSimultaneas, 2)
})

// ── guarda de concurrencia (en memoria, por proceso) ──
const pendiente = () => {
  let resolver
  const promesa = new Promise((res) => { resolver = res })
  return { promesa, resolver }
}
const codigo = async (promesa) => promesa.then(() => null, (e) => e.code)

test('guarda: mismo empresa+documento en curso responde IA_ANALISIS_EN_CURSO', async () => {
  const guarda = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 5 })
  const p = pendiente()
  const primera = guarda.ejecutar({ empresaId: 'e', usuarioId: 'u1', documentoId: 'd' }, () => p.promesa)
  assert.equal(await codigo(guarda.ejecutar({ empresaId: 'e', usuarioId: 'u2', documentoId: 'd' }, async () => 1)), 'IA_ANALISIS_EN_CURSO')
  // Otra empresa con el mismo id de documento no colisiona.
  assert.equal(await codigo(guarda.ejecutar({ empresaId: 'e2', usuarioId: 'u3', documentoId: 'd' }, async () => 1)), null)
  p.resolver('ok')
  assert.equal(await primera, 'ok')
})

test('guarda: un usuario con otra inferencia en curso recibe IA_CAPACIDAD_AGOTADA', async () => {
  const guarda = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 5 })
  const p = pendiente()
  const primera = guarda.ejecutar({ empresaId: 'e', usuarioId: 'u', documentoId: 'd1' }, () => p.promesa)
  assert.equal(await codigo(guarda.ejecutar({ empresaId: 'e', usuarioId: 'u', documentoId: 'd2' }, async () => 1)), 'IA_CAPACIDAD_AGOTADA')
  assert.equal(await codigo(guarda.ejecutar({ empresaId: 'e', usuarioId: 'otro', documentoId: 'd2' }, async () => 1)), null)
  p.resolver()
  await primera
})

test('guarda: respeta el máximo global y no encola', async () => {
  const guarda = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
  const p = pendiente()
  const primera = guarda.ejecutar({ empresaId: 'e', usuarioId: 'u1', documentoId: 'd1' }, () => p.promesa)
  let ejecutada = false
  const rechazada = await codigo(guarda.ejecutar(
    { empresaId: 'e', usuarioId: 'u2', documentoId: 'd2' },
    async () => { ejecutada = true },
  ))
  assert.equal(rechazada, 'IA_CAPACIDAD_AGOTADA')
  assert.equal(ejecutada, false)
  assert.equal(guarda.activas(), 1)
  p.resolver()
  await primera
  assert.equal(guarda.activas(), 0)

  const dos = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 })
  const a = pendiente()
  const b = pendiente()
  const ra = dos.ejecutar({ empresaId: 'e', usuarioId: 'u1', documentoId: 'd1' }, () => a.promesa)
  const rb = dos.ejecutar({ empresaId: 'e', usuarioId: 'u2', documentoId: 'd2' }, () => b.promesa)
  assert.equal(await codigo(dos.ejecutar({ empresaId: 'e', usuarioId: 'u3', documentoId: 'd3' }, async () => 1)), 'IA_CAPACIDAD_AGOTADA')
  a.resolver()
  b.resolver()
  await Promise.all([ra, rb])
})

test('guarda: libera el cupo ante éxito, error y timeout', async () => {
  const guarda = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 })
  const ctx = { empresaId: 'e', usuarioId: 'u', documentoId: 'd' }
  assert.equal(await guarda.ejecutar(ctx, async () => 'ok'), 'ok')
  assert.equal(guarda.activas(), 0)
  await assert.rejects(guarda.ejecutar(ctx, async () => { throw new Error('boom') }), /boom/)
  assert.equal(guarda.activas(), 0)
  const timeout = Object.assign(new Error('t'), { name: 'APIConnectionTimeoutError' })
  await assert.rejects(guarda.ejecutar(ctx, async () => { throw timeout }), /t/)
  assert.equal(guarda.activas(), 0)
  assert.equal(await guarda.ejecutar(ctx, async () => 'otra'), 'otra')
})

// ── contrato público y errorHandler ──
test('contrato público cerrado: códigos, estados y mensajes estables', () => {
  assert.deepEqual(Object.keys(IA_ERRORES_PUBLICOS).sort(), [
    'IA_ANALISIS_EN_CURSO', 'IA_CAPACIDAD_AGOTADA', 'IA_NO_DISPONIBLE', 'IA_NO_HABILITADA', 'IA_SALDO_AGOTADO', 'IA_TIEMPO_AGOTADO',
  ])
  for (const [code, { status, mensaje }] of Object.entries(IA_ERRORES_PUBLICOS)) {
    const resultado = ejecutarHandler(new IAContextualPublicaError(code))
    assert.deepEqual(resultado, { status, body: { ok: false, error: mensaje, code } })
    assert.doesNotMatch(mensaje, /openai|gpt|api key|sk-|prompt|token/i)
  }
})

test('saldo agotado: traduce el diagnóstico seguro a un código público específico', async () => {
  const interno = new InterpretacionContextualError('OPENAI_ERROR', 'detalle interno que no debe salir')
  interno.diagnostico = {
    openaiStatus: null,
    openaiType: 'insufficient_quota',
    requestId: 'req_saldo_1',
    errorName: 'APIError',
    errorCode: 'credit_balance_exhausted',
  }
  const registros = []
  await assert.rejects(
    consultarIAConGuarda({
      interpretacionContextual: { consultarIA: async () => { throw interno } },
      guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 1 }),
      registrarIA: (registro) => registros.push(registro),
      datos: {},
      empresaId: EMPRESA_A,
      usuarioId: 'u-1',
      documentoId: 'doc-1',
    }),
    (error) => error instanceof IAContextualPublicaError
      && error.code === 'IA_SALDO_AGOTADO'
      && error.status === 503
      && !error.message.includes('detalle interno'),
  )
  assert.equal(registros.length, 1)
  assert.deepEqual(
    { codigoPublico: registros[0].codigoPublico, openaiType: registros[0].openaiType, errorCode: registros[0].errorCode },
    { codigoPublico: 'IA_SALDO_AGOTADO', openaiType: 'insufficient_quota', errorCode: 'credit_balance_exhausted' },
  )
  assert.doesNotMatch(JSON.stringify(registros), /detalle interno/)
})

test('errorHandler: los 5xx ajenos al contrato siguen enmascarados y sin code', () => {
  const interno = Object.assign(new Error('OpenAI sk-secreto401 falló'), { status: 502, code: 'OPENAI_ERROR' })
  assert.deepEqual(ejecutarHandler(interno), {
    status: 502, body: { ok: false, error: 'Error interno del servidor' },
  })
  const falso = Object.assign(new Error('detalle interno'), { status: 503, code: 'IA_NO_DISPONIBLE' })
  assert.deepEqual(ejecutarHandler(falso), {
    status: 503, body: { ok: false, error: 'Error interno del servidor' },
  })
  assert.deepEqual(ejecutarHandler(new Error('x')).body, { ok: false, error: 'Error interno del servidor' })
})

// ── logging seguro ──
test('redacta patrones de API key', () => {
  const texto = 'fallo sk-proj-ABCDEF1234567890 y Bearer abcdef123456 api_key=zzzzzz123456'
  const salida = redactarCredenciales(texto)
  assert.doesNotMatch(salida, /sk-proj|abcdef123456|zzzzzz123456/)
})

test('el registro conserva sólo campos permitidos y descarta mensaje, cuerpo, prompt y respuesta', () => {
  const registro = construirRegistroIA({
    resultado: 'error',
    codigoInterno: 'OPENAI_ERROR',
    codigoPublico: 'IA_NO_DISPONIBLE',
    openaiStatus: 500,
    openaiType: 'server_error',
    requestId: 'req_abc123',
    duracionMs: 1234,
    modelo: 'gpt-6-astra',
    usage: {
      input_tokens: 10, output_tokens: 5, total_tokens: 15,
      output_tokens_details: { reasoning_tokens: 2 }, secreto: 'sk-xxxxxxxxxxxx',
    },
    empresaId: EMPRESA_A,
    usuarioId: 'u-1',
    documentoId: 'doc-1',
    message: 'sk-proj-ABCDEF1234567890',
    stack: 'Error: at ...',
    cause: new Error('c'),
    body: { prompt: 'evidencia' },
    prompt: 'texto del prompt',
    evidencia: { renglones: [] },
    respuesta: { lineasEconomicas: [] },
    apiKey: 'sk-proj-ABCDEF1234567890',
  })
  assert.deepEqual(Object.keys(registro).sort(), [
    'causaCode', 'causaRaizCode', 'codigoInterno', 'codigoPublico', 'documentoId', 'duracionMs', 'empresaId', 'errorCode',
    'errorName', 'evento', 'modelo', 'openaiStatus', 'openaiType', 'requestId', 'resultado', 'usage', 'usuarioId',
  ])
  assert.deepEqual(registro.usage, { input_tokens: 10, output_tokens: 5, total_tokens: 15, reasoning_tokens: 2 })
  assert.doesNotMatch(JSON.stringify(registro), /sk-|prompt|evidencia|stack|apiKey|renglones/)
})

test('un valor con forma de credencial o texto libre no entra al registro', () => {
  const registro = construirRegistroIA({
    resultado: 'error', requestId: 'sk-proj-ABCDEF1234567890', openaiType: 'texto libre con espacios', documentoId: 'x y',
  })
  assert.equal(registro.openaiType, null)
  assert.equal(registro.documentoId, null)
  assert.doesNotMatch(JSON.stringify(registro), /sk-proj-ABCDEF1234567890/)
})

test('el diagnóstico del error del SDK ignora message, body y cause', () => {
  const error = Object.assign(new Error('detalle sk-proj-ABCDEF1234567890'), {
    status: 429, type: 'rate_limit', requestID: 'req_1', error: { message: 'secreto', type: 'rate_limit' }, cause: new Error('c'),
  })
  assert.deepEqual(diagnosticoSeguroOpenAI(error), {
    openaiStatus: 429, openaiType: 'rate_limit', requestId: 'req_1', errorName: 'Error', errorCode: null, causaCode: null, causaRaizCode: null,
  })
  assert.deepEqual(diagnosticoSeguroOpenAI(null), {
    openaiStatus: null, openaiType: null, requestId: null, errorName: null, errorCode: null, causaCode: null, causaRaizCode: null,
  })
})

test('diagnóstico temporal de transporte: clase y códigos de la cadena, nunca mensajes', () => {
  // Cadena real de un corte en el SDK: APIConnectionError (name 'Error') → TypeError('fetch failed')
  // de undici → SocketError (UND_ERR_SOCKET) si el remoto cerró, o Error (ECONNRESET) si reseteó.
  class APIConnectionError extends Error {}
  const socket = Object.assign(new Error('other side closed sk-proj-ABCDEF1234567890'), { name: 'SocketError', code: 'UND_ERR_SOCKET' })
  const fetchFallido = Object.assign(new TypeError('fetch failed'), { cause: socket })
  const error = Object.assign(new APIConnectionError('Connection error.'), { cause: fetchFallido })
  assert.deepEqual(diagnosticoSeguroOpenAI(error), {
    openaiStatus: null, openaiType: null, requestId: null,
    errorName: 'APIConnectionError', errorCode: null, causaCode: null, causaRaizCode: 'UND_ERR_SOCKET',
  })
  const registro = construirRegistroIA({ resultado: 'error', ...diagnosticoSeguroOpenAI(error), causaMensaje: socket.message })
  assert.equal(registro.causaRaizCode, 'UND_ERR_SOCKET')
  assert.doesNotMatch(JSON.stringify(registro), /other side|sk-proj|fetch failed|Connection error/)
  assert.equal(construirRegistroIA({ errorName: 'texto con espacios' }).errorName, null)
})

test('máximo simultáneo: sólo enteros entre 1 y 10; fuera de rango vuelve al default 1', () => {
  assert.equal(parsearMaxSimultaneas('1'), 1)
  assert.equal(parsearMaxSimultaneas('10'), 10)
  for (const v of ['11', '99', '999', '0', '-3', '010', '', undefined, null, '5.0']) {
    assert.equal(parsearMaxSimultaneas(v), 1, String(v))
  }
  assert.equal(obtenerHabilitacionContextual({ [ENV_MAX_SIMULTANEAS]: '10' }).maxSimultaneas, 10)
  assert.equal(obtenerHabilitacionContextual({ [ENV_MAX_SIMULTANEAS]: '11' }).maxSimultaneas, 1)
})

test('errorHandler: un error público no genera log con stack; los demás conservan el log', () => {
  const lineas = []
  const anterior = console.error
  console.error = (...args) => lineas.push(args)
  let res
  try {
    res = { status: () => res, json: () => {} }
    errorHandler(new IAContextualPublicaError('IA_NO_DISPONIBLE'), {}, res, () => {})
    assert.equal(lineas.length, 0)
    errorHandler(new Error('otro'), {}, res, () => {})
    assert.equal(lineas.length, 1)
  } finally {
    console.error = anterior
  }
})
