import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'

import OpenAI from 'openai'

import { crearClienteOpenAIContextual } from '../src/services/clienteOpenAIContextual.js'
import { crearServicioInterpretacionEtapas } from '../src/services/interpretacionEtapasReviewService.js'
import { CODIGOS_ERROR_STREAM, crearPlazoTotal } from '../src/services/streamRespuestaOpenAI.js'

// IA por etapas transmitida (stream: true): el backend consume TODO el stream, reconstruye la
// respuesta final y la valida como antes; nada parcial se devuelve. Sin reintentos y con plazo
// total. Respuestas SIMULADAS: no hay ninguna llamada a OpenAI.

const RESPUESTA = { estado: 'RESUELTO', requiereOperador: false, columnas: [], ambiguedades: [] }
const finalCompleta = (texto = JSON.stringify(RESPUESTA)) => ({
  id: 'resp_1', status: 'completed', model: 'modelo-x',
  output: [{ type: 'message', content: [{ type: 'output_text', text: texto }] }],
  usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5, output_tokens_details: { reasoning_tokens: 1 } },
})
const CONFIG = { apiKey: 'sk-falsa', model: 'modelo-x', reasoningEffort: 'high', maxOutputTokens: 10, timeoutMs: 600_000, transporteTimeoutMs: 660_000 }

// Cliente simulado: `create` devuelve la promesa del SDK con `withResponse()`; el stream es un
// iterador asíncrono con `controller`, como el Stream del SDK.
const clienteSimulado = (eventos, { fallarEn = null, errorCabeceras = null } = {}) => {
  const registro = { llamadas: [], opciones: [], cerrado: 0, abortado: 0, leidos: 0 }
  const controller = { abort: () => { registro.abortado += 1 } }
  const iterador = async function* () {
    for (const [indice, evento] of eventos.entries()) {
      if (fallarEn === indice) {
        throw Object.assign(new TypeError('terminated'), {
          cause: Object.assign(new Error('other side closed'), { name: 'SocketError', code: 'UND_ERR_SOCKET' }),
        })
      }
      registro.leidos += 1
      yield evento
    }
  }
  return {
    registro,
    crearCliente: (config) => {
      registro.config = config
      return {
        responses: {
          create: (parametros, opciones) => {
            registro.llamadas.push(parametros)
            registro.opciones.push(opciones)
            return {
              withResponse: async () => {
                if (errorCabeceras) throw errorCabeceras
                return { request_id: 'req_abc', data: Object.assign(iterador(), { controller }) }
              },
            }
          },
        },
        cerrar: async () => { registro.cerrado += 1 },
      }
    },
  }
}

const consultar = (simulado, extra = {}) => crearServicioInterpretacionEtapas({
  obtenerConfig: () => CONFIG, crearCliente: simulado.crearCliente, ...extra,
}).consultarIA({ etapa: 'COLUMNAS', evidencia: { etapa: 'COLUMNAS' } })

const rechazo = async (promesa) => {
  try { await promesa } catch (error) { return error }
  assert.fail('se esperaba un error')
}

const INTERMEDIOS = [
  { type: 'response.created', response: { status: 'in_progress' } },
  { type: 'response.in_progress', response: { status: 'in_progress' } },
  { type: 'response.output_text.delta', delta: '{"estado":"RESU' },
]

test('stream exitoso: una sola llamada transmitida, store false, esquema estricto y respuesta final validada', async () => {
  const simulado = clienteSimulado([...INTERMEDIOS, { type: 'response.completed', response: finalCompleta() }])
  const resultado = await consultar(simulado)
  assert.deepEqual(resultado.respuesta, RESPUESTA)
  assert.equal(resultado.requestIdProveedor, 'req_abc', 'el request id sale de las cabeceras')
  assert.deepEqual(resultado.metadatos.usage, finalCompleta().usage)
  const { llamadas, opciones, registro } = { ...simulado.registro, registro: simulado.registro }
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].stream, true)
  assert.equal(llamadas[0].store, false)
  assert.equal(llamadas[0].text.format.strict, true)
  assert.ok(opciones[0].signal instanceof AbortSignal, 'el plazo total viaja como señal')
  assert.deepEqual([registro.config.timeoutMs, registro.config.transporteTimeoutMs], [600_000, 660_000])
  assert.equal(registro.cerrado, 1)
})

test('response.failed: error explícito con código del proveedor y sin reintento', async () => {
  const simulado = clienteSimulado([...INTERMEDIOS, { type: 'response.failed', response: { status: 'failed', error: { code: 'server_error', message: 'detalle sk-proj-ABCDEF1234567890' } } }])
  const error = await rechazo(consultar(simulado))
  assert.equal(error.code, CODIGOS_ERROR_STREAM.FALLIDA)
  assert.equal(error.diagnostico.openaiType, 'server_error')
  assert.equal(error.diagnostico.requestId, 'req_abc')
  assert.doesNotMatch(JSON.stringify(error.diagnostico), /detalle|sk-proj/)
  assert.equal(simulado.registro.llamadas.length, 1)
  assert.equal(simulado.registro.cerrado, 1)
})

test('response.incomplete: error explícito con el motivo, aunque haya texto parcial', async () => {
  const simulado = clienteSimulado([...INTERMEDIOS, {
    type: 'response.incomplete',
    response: { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [{ type: 'message', content: [{ type: 'output_text', text: '{"estado":' }] }] },
  }])
  const error = await rechazo(consultar(simulado))
  assert.equal(error.code, CODIGOS_ERROR_STREAM.INCOMPLETA)
  assert.equal(error.diagnostico.openaiType, 'max_output_tokens')
  assert.equal(simulado.registro.llamadas.length, 1)
})

test('evento error del stream: error explícito, sin mensaje del proveedor en el diagnóstico', async () => {
  const simulado = clienteSimulado([...INTERMEDIOS, { type: 'error', code: 'rate_limit_exceeded', message: 'secreto', param: null }])
  const error = await rechazo(consultar(simulado))
  assert.equal(error.code, CODIGOS_ERROR_STREAM.EVENTO_ERROR)
  assert.equal(error.diagnostico.openaiType, 'rate_limit_exceeded')
  assert.doesNotMatch(JSON.stringify(error.diagnostico), /secreto/)
})

test('corte de conexión durante el stream: OPENAI_ERROR con diagnóstico seguro, sin reintento y con cierre', async () => {
  const simulado = clienteSimulado([...INTERMEDIOS, { type: 'response.completed', response: finalCompleta() }], { fallarEn: 2 })
  const error = await rechazo(consultar(simulado))
  assert.equal(error.code, 'OPENAI_ERROR')
  assert.equal(error.diagnostico.errorName, 'TypeError')
  assert.equal(error.diagnostico.causaCode, 'UND_ERR_SOCKET')
  assert.doesNotMatch(JSON.stringify(error.diagnostico), /terminated|other side/)
  assert.equal(simulado.registro.llamadas.length, 1, 'una conexión perdida pudo haber consumido: no se reintenta')
  assert.equal(simulado.registro.cerrado, 1)
  assert.ok(simulado.registro.abortado >= 1, 'se libera la conexión')
})

test('stream que termina sin evento terminal: interrupción explícita', async () => {
  const simulado = clienteSimulado(INTERMEDIOS)
  const error = await rechazo(consultar(simulado))
  assert.equal(error.code, CODIGOS_ERROR_STREAM.INTERRUMPIDO)
  assert.equal(error.diagnostico.requestId, 'req_abc')
})

test('respuesta final completa pero no JSON: la misma validación de antes la rechaza', async () => {
  const simulado = clienteSimulado([{ type: 'response.completed', response: finalCompleta('no es json') }])
  assert.equal((await rechazo(consultar(simulado))).code, 'OPENAI_INVALID_JSON')
})

test('plazo total: vencido durante el stream o antes de las cabeceras es tiempo agotado', async () => {
  // Durante el stream: el SDK termina el iterador en silencio al abortarse la señal.
  const plazoCorto = () => crearPlazoTotal(30)
  let senal = null
  const silencioso = {
    crearCliente: () => ({
      responses: {
        create: (_parametros, opciones) => {
          senal = opciones.signal
          return {
            withResponse: async () => ({
              request_id: 'req_t',
              data: Object.assign((async function* () {
                yield INTERMEDIOS[0]
                await new Promise((resolve) => senal.addEventListener('abort', resolve, { once: true }))
              })(), { controller: { abort() {} } }),
            }),
          }
        },
      },
      cerrar: async () => {},
    }),
  }
  const durante = await rechazo(consultar(silencioso, { crearPlazo: plazoCorto }))
  assert.equal(durante.code, 'OPENAI_TIMEOUT')
  assert.equal(durante.diagnostico.requestId, 'req_t')
  // Antes de las cabeceras: el SDK rechaza con un abort del usuario.
  const antes = clienteSimulado([], { errorCabeceras: Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' }) })
  const vencido = { signal: new AbortController().signal, vencido: () => true, cancelar: () => {} }
  assert.equal((await rechazo(consultar(antes, { crearPlazo: () => vencido }))).code, 'OPENAI_TIMEOUT')
  assert.equal(antes.registro.cerrado, 1)
})

test('el plazo total se cancela al terminar (no queda un temporizador vivo)', async () => {
  const eventos = []
  const crearPlazo = (ms) => crearPlazoTotal(ms, {
    programar: (fn, plazo) => { eventos.push(['programado', plazo]); return 7 },
    cancelarProgramado: (id) => eventos.push(['cancelado', id]),
  })
  await consultar(clienteSimulado([{ type: 'response.completed', response: finalCompleta() }]), { crearPlazo })
  assert.deepEqual(eventos, [['programado', 600_000], ['cancelado', 7]])
})

// ── Integración con el SDK real y un servidor SSE LOCAL (nada sale a OpenAI) ──

const sse = (evento) => `event: ${evento.type}\ndata: ${JSON.stringify(evento)}\n\n`
const servidorSSE = async (manejar) => {
  const estado = { solicitudes: 0, cuerpos: [], conexionesAbiertas: 0 }
  const servidor = http.createServer((req, res) => {
    estado.solicitudes += 1
    let cuerpo = ''
    req.on('data', (d) => { cuerpo += d })
    req.on('end', () => {
      estado.cuerpos.push(JSON.parse(cuerpo))
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-request-id': 'req_local' })
      manejar(res, req)
    })
  })
  servidor.on('connection', (socket) => {
    estado.conexionesAbiertas += 1
    socket.on('close', () => { estado.conexionesAbiertas -= 1 })
  })
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  const { port } = servidor.address()
  class OpenAILocal extends OpenAI { constructor(opciones) { super({ ...opciones, baseURL: `http://127.0.0.1:${port}/v1` }) } }
  const crearCliente = (config) => crearClienteOpenAIContextual({ ...config, OpenAIClass: OpenAILocal })
  return { estado, crearCliente, cerrar: () => new Promise((resolve) => servidor.close(resolve)) }
}

test('SDK real: stream SSE completo reconstruye la respuesta y cierra la conexión del cliente', async () => {
  const local = await servidorSSE((res) => {
    for (const evento of INTERMEDIOS) res.write(sse(evento))
    setTimeout(() => res.end(sse({ type: 'response.completed', response: finalCompleta() })), 20)
  })
  try {
    const resultado = await consultar({ crearCliente: local.crearCliente })
    assert.deepEqual(resultado.respuesta, RESPUESTA)
    assert.equal(resultado.requestIdProveedor, 'req_local')
    assert.equal(local.estado.solicitudes, 1)
    assert.equal(local.estado.cuerpos[0].stream, true)
    assert.equal(local.estado.cuerpos[0].store, false)
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(local.estado.conexionesAbiertas, 0, 'el cliente cerró su conexión al terminar')
  } finally {
    await local.cerrar()
  }
})

test('SDK real: el remoto corta a mitad del stream → error seguro, una sola solicitud, conexión liberada', async () => {
  const local = await servidorSSE((res, req) => {
    for (const evento of INTERMEDIOS) res.write(sse(evento))
    setTimeout(() => req.socket.destroy(), 20)
  })
  try {
    const error = await rechazo(consultar({ crearCliente: local.crearCliente }))
    assert.equal(error.code, 'OPENAI_ERROR')
    assert.ok(['UND_ERR_SOCKET', 'ECONNRESET'].includes(error.diagnostico.causaCode ?? error.diagnostico.causaRaizCode), JSON.stringify(error.diagnostico))
    assert.equal(local.estado.solicitudes, 1, 'sin reintentos')
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(local.estado.conexionesAbiertas, 0, 'conexión liberada')
  } finally {
    await local.cerrar()
  }
})

test('SDK real: stream que termina sin evento terminal → interrupción explícita', async () => {
  const local = await servidorSSE((res) => {
    for (const evento of INTERMEDIOS) res.write(sse(evento))
    setTimeout(() => res.end(), 20)
  })
  try {
    assert.equal((await rechazo(consultar({ crearCliente: local.crearCliente }))).code, CODIGOS_ERROR_STREAM.INTERRUMPIDO)
    assert.equal(local.estado.solicitudes, 1)
  } finally {
    await local.cerrar()
  }
})

test('SDK real: el plazo total corta un stream que no termina y libera la conexión', async () => {
  const local = await servidorSSE((res) => { res.write(sse(INTERMEDIOS[0])) })
  try {
    const inicio = Date.now()
    const error = await rechazo(consultar({ crearCliente: local.crearCliente }, { crearPlazo: () => crearPlazoTotal(150) }))
    assert.equal(error.code, 'OPENAI_TIMEOUT')
    assert.ok(Date.now() - inicio < 5_000)
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(local.estado.solicitudes, 1, 'sin reintentos')
    assert.equal(local.estado.conexionesAbiertas, 0, 'no queda ninguna conexión abierta')
  } finally {
    await local.cerrar()
  }
})
