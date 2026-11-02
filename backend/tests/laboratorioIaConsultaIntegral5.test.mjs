import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { ESQUEMA_RESPUESTA_INTEGRAL_5, INSTRUCCIONES_INTEGRAL_5 } from '../scripts/experimentos/contratoIntegral5LaboratorioIa.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { crearLaboratorioIaEntradaIntegral5Service } from '../src/services/laboratorioIaEntradaIntegral5Service.js'
import { crearLaboratorioIaInterpretacionService } from '../src/services/laboratorioIaInterpretacionService.js'
import { crearLaboratorioIaPresentacionesService } from '../src/services/laboratorioIaPresentacionesService.js'
import { DOCUMENTO_ID, PDF_FACTURA_SHA256, contextoFactura, fichaWinDev, matchingFactura, pdfFactura } from './helpers/laboratorioIaFactura.mjs'
import { respuestaSintetica } from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — Etapa 2.4: «Nueva consulta IA» con INTEGRAL_5. Cliente de IA SIMULADO: ninguna llamada real a la API.

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const ARTICULOS = { 2: 7703, 3: 7705, 4: 7693, 5: 12629, 6: 7706 }
const dbSoloLectura = () => new Proxy({}, {
  get: (_, tabla) => {
    if (tabla !== 'compras_proveedores') throw new Error(`acceso no permitido: ${String(tabla)}`)
    return { findUnique: async () => ({ hfsql_proveedores_id: 555 }) }
  },
})
const parametros = (extra = {}) => ({ db: dbSoloLectura(), id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: 'usuario-1', windevApiUrl: 'http://windev.test', ...extra })
const CONFIG = { apiKey: 'sk-SECRETO-NO-PERSISTIR', model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000, transporteTimeoutMs: 2000 }

const montar = ({ respuesta = respuestaSintetica(), respuestaProveedor = null, texto = null, errorApi = null, contexto = contextoFactura, pdf = pdfFactura, config = CONFIG, guardaIA = crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 }), puerta = null, evaluarIntegral5 = undefined } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'lab-ia-consulta5-'))
  const solicitudes = []
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => dir })
  const contextoService = { obtenerContexto: async () => contexto(), leerPdfOriginal: async () => pdf() }
  const presentaciones = crearLaboratorioIaPresentacionesService({ contextoService, obtenerDirectorio: () => dir })
  let entradaIntegral5
  const interpretacion = crearLaboratorioIaInterpretacionService({
    contextoService,
    obtenerConfig: () => config,
    crearCliente: () => ({
      responses: {
        create: async (solicitud) => {
          solicitudes.push(solicitud)
          if (puerta) await puerta
          if (errorApi) throw errorApi
          if (respuestaProveedor) return respuestaProveedor
          return {
            status: 'completed', model: 'gpt-6-astra',
            output: [{ type: 'message', content: [{ type: 'output_text', text: texto ?? JSON.stringify(respuesta) }] }],
            usage: { input_tokens: 3000, output_tokens: 9000, total_tokens: 12000, output_tokens_details: { reasoning_tokens: 7000 } },
          }
        },
      },
      cerrar: async () => {},
    }),
    fetchImpl: async (url) => ({ ok: true, json: async () => [fichaWinDev(Number(String(url).split('/').pop()))] }),
    guardaIA,
    registrarIA: () => {},
    consultaHabilitada: () => true,
    precios: () => ({ entrada: 2, salida: 8 }),
    ejecuciones,
    ...(evaluarIntegral5 == null ? {} : { evaluarIntegral5 }),
    entradaIntegral5: { prepararConContexto: (p) => entradaIntegral5.prepararConContexto(p) },
  })
  entradaIntegral5 = crearLaboratorioIaEntradaIntegral5Service({ contextoService, presentacionesService: presentaciones, interpretacionService: interpretacion })
  const confirmar = async (lineas = Object.keys(ARTICULOS).map(Number)) => {
    for (const numeroLinea of lineas) {
      await presentaciones.guardar({
        ...parametros(), numeroLinea,
        cuerpo: { articuloSesId: ARTICULOS[numeroLinea], confirmado: true, matchingCorrecto: true, modoFacturacion: numeroLinea === 3 ? 'PACK' : 'UNIDAD', unidadesPorPack: numeroLinea === 3 ? 12 : null },
      })
    }
  }
  const archivos = () => { try { return readdirSync(join(dir, EMPRESA, DOCUMENTO_ID)).filter((nombre) => /^[0-9a-f-]{36}\.json$/.test(nombre)) } catch { return [] } }
  return { interpretacion, presentaciones, ejecuciones, solicitudes, confirmar, archivos, dir }
}

test('con la entrada preparada: UNA solicitud con PROMPT_7, el esquema INTEGRAL_5, el PDF y store:false; la entrada enviada es la guardada', async () => {
  const m = montar()
  await m.confirmar()
  const resultado = await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  assert.equal(m.solicitudes.length, 1, 'una única llamada, sin reintentos')
  const [solicitud] = m.solicitudes
  assert.equal(solicitud.instructions, INSTRUCCIONES_INTEGRAL_5)
  assert.match(solicitud.instructions, /unidadesPorPackConfirmadas|presentación confirmada/i)
  assert.deepEqual(solicitud.text.format.schema, ESQUEMA_RESPUESTA_INTEGRAL_5)
  assert.equal(solicitud.text.format.strict, true)
  assert.equal(solicitud.store, false)
  assert.deepEqual([solicitud.model, solicitud.reasoning.effort, solicitud.max_output_tokens], ['gpt-6-astra', 'xhigh', 128000])
  const partes = solicitud.input[0].content
  const archivo = partes.find(({ type }) => type === 'input_file')
  assert.ok(archivo.file_data.startsWith('data:application/pdf;base64,'), 'el PDF viaja en la misma solicitud')
  const texto = partes.find(({ type }) => type === 'input_text').text
  const enviada = JSON.parse(texto.slice(texto.indexOf(':\n') + 2))
  const guardada = await m.ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: resultado.ejecucionId })
  assert.equal(guardada.configuracion.maxOutputTokens, 128000, 'la ejecución conserva el límite efectivo, no el compartido de 60 000')
  assert.deepEqual(enviada, guardada.entrada, 'la entrada enviada coincide exactamente con la guardada')
  assert.equal(enviada.version, 'LABORATORIO_IA_ENTRADA_2')
  assert.equal(JSON.stringify(m.solicitudes).includes('SECRETO'), false)
})

test('versiones y persistencia: ENTRADA_2, PROMPT_7, INTEGRAL_5; la respuesta original queda intacta y no se aplica la verificación de INTEGRAL_3', async () => {
  const respuesta = respuestaSintetica()
  const m = montar({ respuesta })
  await m.confirmar()
  const resultado = await m.interpretacion.interpretar({ ...parametros(), cuerpo: undefined })
  const guardada = await m.ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: resultado.ejecucionId })
  assert.equal(guardada.estado, 'COMPLETADA')
  assert.deepEqual(
    [guardada.versiones.entrada, guardada.versiones.instrucciones, guardada.versiones.respuesta],
    ['LABORATORIO_IA_ENTRADA_2', 'LABORATORIO_IA_PROMPT_7', 'LABORATORIO_IA_INTEGRAL_5'],
  )
  for (const campo of ['instruccionesSha256', 'esquemaSha256', 'entradaSha256', 'solicitudSha256']) assert.match(guardada.versiones[campo], /^[0-9a-f]{64}$/, campo)
  assert.deepEqual(guardada.respuestaOriginal.json, respuesta, 'la respuesta de la IA se conserva sin tocar')
  assert.equal(guardada.respuestaOriginal.texto, JSON.stringify(respuesta))
  assert.deepEqual(guardada.validacion, { valida: true, errores: [] })
  assert.equal(guardada.verificacion, null, 'no se ejecuta el verificador de INTEGRAL_3')
  assert.equal(guardada.entrada.version, 'LABORATORIO_IA_ENTRADA_2')
  assert.equal(guardada.pdfEnviado.sha256, PDF_FACTURA_SHA256)
  assert.deepEqual([guardada.metricas.modelo, guardada.metricas.tokens.total], ['gpt-6-astra', 12000])
  // El resultado público de la consulta no trae verificación ni derivaciones de INTEGRAL_3.
  assert.equal(resultado.verificacion, null)
  assert.equal(resultado.derivaciones, null)
  assert.deepEqual(resultado.contrato.nombre, 'INTEGRAL_5')
  assert.equal(resultado.guardada, true)
  assert.equal('evaluacionEconomica' in resultado, false, 'la evaluación se calcula al abrir el detalle')
  await assert.rejects(m.interpretacion.reverificarEjecucion({ ...parametros(), ejecucionId: resultado.ejecucionId }), (error) => error.status === 422)
})

test('el detalle de la ejecución nueva trae la evaluación económica INTEGRAL_5 (Etapa 2.3) y no se persiste', async () => {
  const m = montar()
  await m.confirmar()
  const { ejecucionId } = await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  const antes = readFileSync(join(m.dir, EMPRESA, DOCUMENTO_ID, `${ejecucionId}.json`), 'utf8')
  const detalle = await m.interpretacion.obtenerEjecucion({ ...parametros(), ejecucionId })
  assert.equal(detalle.contrato.estado, 'ACTIVO')
  assert.equal(detalle.contrato.validacionEstructural.valida, true)
  assert.ok(detalle.evaluacionEconomica && typeof detalle.evaluacionEconomica.evaluada === 'boolean', 'hay evaluación (aunque la respuesta simulada no corresponda a esta factura)')
  assert.equal(readFileSync(join(m.dir, EMPRESA, DOCUMENTO_ID, `${ejecucionId}.json`), 'utf8'), antes)
  const lista = await m.interpretacion.listarEjecuciones({ ...parametros() })
  assert.equal('evaluacionEconomica' in lista[0], false)
})

test('entrada incompleta (renglones sin confirmar o confirmación invalidada): cero consultas y ninguna ejecución', async () => {
  const m = montar()
  await m.confirmar([2, 3, 4, 5])
  await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.status === 422 && error.code === 'ENTRADA_INTEGRAL_5_NO_PREPARADA' && /renglón 6: PRESENTACION_PENDIENTE/.test(error.message))
  assert.equal(m.solicitudes.length, 0)
  assert.deepEqual(m.archivos(), [])
  await m.confirmar([6])
  await m.presentaciones.registrarCambioArticulo({ ...parametros(), numeroLinea: 4, cuerpo: { articuloSesId: 9999 } })
  await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => /renglón 4: CONFIRMACION_INVALIDADA/.test(error.message))
  assert.equal(m.solicitudes.length, 0)
  assert.deepEqual(m.archivos(), [])
})

test('documento o PDF incompatible: cero consultas y ninguna ejecución', async () => {
  // El PDF almacenado no es el del documento con el que se armó la entrada.
  const otroPdf = () => ({ ...pdfFactura(), sha256: 'e'.repeat(64) })
  const a = montar({ pdf: otroPdf })
  await a.confirmar()
  await assert.rejects(a.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.status === 422 && error.code === 'PDF_NO_DISPONIBLE')
  assert.equal(a.solicitudes.length, 0)
  assert.deepEqual(a.archivos(), [])
  const otroDocumento = () => ({ ...pdfFactura(), documentoId: '33333333-3333-4333-8333-333333333333' })
  const b = montar({ pdf: otroDocumento })
  await b.confirmar()
  await assert.rejects(b.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.code === 'PDF_NO_DISPONIBLE')
  assert.equal(b.solicitudes.length, 0)
  // El PDF registrado del documento cambió después de confirmar: la identidad de las confirmaciones ya no corresponde.
  const cambio = { hecho: false }
  const c = montar({ contexto: () => { const x = contextoFactura(); if (cambio.hecho) x.documento.pdfSha256 = 'f'.repeat(64); return x } })
  await c.confirmar()
  cambio.hecho = true
  await assert.rejects(c.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.status === 422 && /documento: IDENTIDAD_DOCUMENTAL_INCOMPATIBLE/.test(error.message))
  assert.equal(c.solicitudes.length, 0)
  assert.deepEqual(c.archivos(), [])
})

test('el navegador no es autoridad: cualquier campo en el POST se rechaza antes de preparar o consultar', async () => {
  const m = montar()
  await m.confirmar()
  for (const cuerpo of [{ matching: matchingFactura() }, { presentaciones: [] }, { x: 1 }, [], 'texto']) {
    await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo }), (error) => error.status === 400 && error.code === 'CAMPOS_NO_ADMITIDOS', JSON.stringify(cuerpo))
  }
  assert.equal(m.solicitudes.length, 0)
  assert.deepEqual(m.archivos(), [])
  await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  assert.equal(m.solicitudes.length, 1)
})

test('respuesta estructuralmente inválida: ejecución COMPLETADA con validación inválida, original conservado y sin evaluar fórmulas', async () => {
  const invalida = respuestaSintetica((r) => { delete r.renglones })
  const m = montar({ respuesta: invalida })
  await m.confirmar()
  const resultado = await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  assert.equal(resultado.estadoEjecucion, 'COMPLETADA')
  assert.equal(resultado.validacion.valida, false)
  assert.ok(resultado.validacion.errores.length > 0)
  assert.equal(resultado.verificacion, null)
  const guardada = await m.ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: resultado.ejecucionId })
  assert.deepEqual(guardada.respuestaOriginal.json, invalida)
  const detalle = await m.interpretacion.obtenerEjecucion({ ...parametros(), ejecucionId: resultado.ejecucionId })
  assert.deepEqual([detalle.evaluacionEconomica.evaluada, detalle.evaluacionEconomica.motivo], [false, 'RESPUESTA_INVALIDA'])
  assert.equal('casos' in detalle.evaluacionEconomica, false)
  // Texto que no es JSON: se conserva y se informa.
  const texto = montar({ texto: 'esto no es JSON' })
  await texto.confirmar()
  const sinJson = await texto.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  assert.deepEqual([sinJson.estadoEjecucion, sinJson.validacion.valida], ['COMPLETADA', false])
  assert.match(sinJson.respuestaTexto, /esto no es JSON/)
})

test('error de la API: ejecución FALLIDA, una sola llamada, sin reintento', async () => {
  const error = Object.assign(new Error('boom'), { status: 500, code: 'upstream_error' })
  const m = montar({ errorApi: error })
  await m.confirmar()
  await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo: {} }))
  assert.equal(m.solicitudes.length, 1, 'no se reintenta')
  const [archivo] = m.archivos()
  const guardada = JSON.parse(readFileSync(join(m.dir, EMPRESA, DOCUMENTO_ID, archivo), 'utf8'))
  assert.equal(guardada.estado, 'FALLIDA')
  assert.ok(guardada.error.codigo)
  assert.equal(guardada.respuestaOriginal, null)
  assert.equal(guardada.versiones.respuesta, 'LABORATORIO_IA_INTEGRAL_5')
  assert.equal(JSON.stringify(guardada).includes('SECRETO'), false)
})

test('respuesta incomplete: conserva diagnóstico, identificadores, texto parcial y métricas sin evaluar economía', async () => {
  let evaluaciones = 0
  const parcial = '{"version":"LABORATORIO_IA_INTEGRAL_5","renglones":['
  const respuestaProveedor = {
    id: 'resp_incomplete_1',
    _request_id: 'req_incomplete_1',
    status: 'incomplete',
    incomplete_details: { reason: 'max_output_tokens' },
    model: 'gpt-6-astra',
    output: [{ type: 'message', content: [{ type: 'output_text', text: parcial }] }],
    usage: { input_tokens: 14995, output_tokens: 60000, total_tokens: 74995, output_tokens_details: { reasoning_tokens: 7578 } },
  }
  const m = montar({ respuestaProveedor, evaluarIntegral5: () => { evaluaciones += 1; throw new Error('no debe evaluarse') } })
  await m.confirmar()
  await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), { code: 'IA_NO_DISPONIBLE' })
  assert.equal(m.solicitudes.length, 1, 'no se reintenta una respuesta incompleta')
  const [archivo] = m.archivos()
  const guardada = JSON.parse(readFileSync(join(m.dir, EMPRESA, DOCUMENTO_ID, archivo), 'utf8'))
  assert.deepEqual([guardada.estado, guardada.error.codigo, guardada.error.estadoProveedor], ['FALLIDA', 'IA_NO_DISPONIBLE', 'incomplete'])
  assert.equal(guardada.respuestaOriginal, null, 'la evidencia parcial no se presenta como respuesta válida')
  assert.deepEqual(guardada.respuestaIncompleta, {
    proveedor: {
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      id: 'resp_incomplete_1',
      _request_id: 'req_incomplete_1',
    },
    textoParcial: parcial,
    codigoInterno: 'OPENAI_INCOMPLETE',
  })
  assert.deepEqual(guardada.metricas.tokens, { entrada: 14995, salida: 60000, razonamiento: 7578, total: 74995 })
  assert.equal(Number.isFinite(guardada.metricas.duracionMs), true)
  assert.equal(guardada.validacion, null)
  assert.equal(guardada.verificacion, null)
  const detalle = await m.interpretacion.obtenerEjecucion({ ...parametros(), ejecucionId: guardada.ejecucionId })
  assert.equal('evaluacionEconomica' in detalle, false)
  assert.equal(evaluaciones, 0)
  assert.equal(JSON.stringify(guardada).includes('SECRETO'), false)
})

test('respuesta incomplete sin texto: conserva el diagnóstico con evidencia parcial nula', async () => {
  const m = montar({
    respuestaProveedor: {
      id: 'resp_incomplete_2', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, model: 'gpt-6-astra', output: [],
      usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30, output_tokens_details: { reasoning_tokens: 5 } },
    },
  })
  await m.confirmar()
  await assert.rejects(m.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), { code: 'IA_NO_DISPONIBLE' })
  const [archivo] = m.archivos()
  const guardada = JSON.parse(readFileSync(join(m.dir, EMPRESA, DOCUMENTO_ID, archivo), 'utf8'))
  assert.equal(guardada.estado, 'FALLIDA')
  assert.deepEqual(guardada.respuestaIncompleta, {
    proveedor: {
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      id: 'resp_incomplete_2',
      _request_id: null,
    },
    textoParcial: null,
    codigoInterno: 'OPENAI_INCOMPLETE',
  })
  assert.deepEqual(guardada.metricas.tokens, { entrada: 10, salida: 20, razonamiento: 5, total: 30 })
})

test('la consulta sigue sujeta a la bandera del servidor y a la guarda de concurrencia por documento (una llamada por confirmación)', async () => {
  const m = montar()
  await m.confirmar()
  const deshabilitada = crearLaboratorioIaInterpretacionService({
    contextoService: { obtenerContexto: async () => contextoFactura() }, consultaHabilitada: () => false, crearCliente: () => { throw new Error('no debe consultarse') }, ejecuciones: m.ejecuciones,
  })
  await assert.rejects(deshabilitada.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.status === 403)

  // Mientras una consulta del documento está en curso, otra se rechaza sin llegar a la API.
  let liberar
  const puerta = new Promise((resolve) => { liberar = resolve })
  const enCurso = montar({ puerta })
  await enCurso.confirmar()
  const primera = enCurso.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(enCurso.solicitudes.length, 1)
  await assert.rejects(enCurso.interpretacion.interpretar({ ...parametros(), cuerpo: {} }), (error) => error.code === 'IA_ANALISIS_EN_CURSO')
  assert.equal(enCurso.solicitudes.length, 1, 'la segunda no llegó a la API')
  liberar()
  const resultado = await primera
  assert.equal(resultado.estadoEjecucion, 'COMPLETADA')
  assert.equal(enCurso.solicitudes.length, 1)
})

test('el camino histórico de INTEGRAL_3 sigue disponible para sus pruebas y no afecta la consulta vigente', async () => {
  const m = montar()
  assert.equal(typeof m.interpretacion.interpretarIntegral3, 'function')
  assert.equal(typeof m.interpretacion.interpretar, 'function')
  assert.notEqual(m.interpretacion.interpretar, m.interpretacion.interpretarIntegral3)
})

test('el límite de 128 000 sale sólo de las consultas INTEGRAL_5 del laboratorio: la configuración compartida no cambia', async () => {
  const { OPENAI_INTEGRAL_MAX_OUTPUT_TOKENS, obtenerOpenAIIntegralConfig } = await import('../src/config/openaiIntegralConfig.js')
  assert.equal(OPENAI_INTEGRAL_MAX_OUTPUT_TOKENS, 60000, 'Review y los demás circuitos conservan su límite')
  assert.equal(obtenerOpenAIIntegralConfig({ OPENAI_API_KEY: 'x' }).maxOutputTokens, 60000)
  const m = montar()
  await m.confirmar()
  await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  assert.equal(m.solicitudes[0].max_output_tokens, 128000, 'valor efectivo enviado a responses.create')
  // El resto de la solicitud no cambia con el límite: mismo modelo, razonamiento y almacenamiento.
  assert.deepEqual([m.solicitudes[0].model, m.solicitudes[0].reasoning, m.solicitudes[0].store], ['gpt-6-astra', { effort: 'xhigh' }, false])
  assert.equal(CONFIG.maxOutputTokens, 60000, 'la configuración de entrada no se muta')
})

test('una respuesta completada no agrega el diagnóstico de incompletas y los históricos (también fallidos) se leen sin cambios', async () => {
  const m = montar()
  await m.confirmar()
  const completada = await m.interpretacion.interpretar({ ...parametros(), cuerpo: {} })
  const rutaCompletada = join(m.dir, EMPRESA, DOCUMENTO_ID, `${completada.ejecucionId}.json`)
  assert.equal('respuestaIncompleta' in JSON.parse(readFileSync(rutaCompletada, 'utf8')), false)

  // Una ejecución fallida anterior a este cambio (sin diagnóstico de incompleta) se abre igual y su archivo no se toca.
  const historica = await m.ejecuciones.crear({ empresaId: EMPRESA, usuarioId: 'u', documento: { id: DOCUMENTO_ID }, contenido: { configuracion: { maxOutputTokens: 60000 }, versiones: { respuesta: 'LABORATORIO_IA_INTEGRAL_5' }, entrada: { version: 'LABORATORIO_IA_ENTRADA_2' } } })
  await m.ejecuciones.actualizar({
    empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: historica.ejecucionId,
    cambios: () => ({ estado: 'FALLIDA', error: { codigo: 'IA_NO_DISPONIBLE', mensaje: 'La consulta no se completó', estadoProveedor: 'incomplete' }, respuestaOriginal: null, metricas: null }),
  })
  const rutaHistorica = join(m.dir, EMPRESA, DOCUMENTO_ID, `${historica.ejecucionId}.json`)
  const antes = readFileSync(rutaHistorica, 'utf8')
  const detalle = await m.interpretacion.obtenerEjecucion({ ...parametros(), ejecucionId: historica.ejecucionId })
  assert.deepEqual([detalle.estadoEjecucion, detalle.error.codigo, detalle.error.estadoProveedor], ['FALLIDA', 'IA_NO_DISPONIBLE', 'incomplete'])
  assert.equal('evaluacionEconomica' in detalle, false)
  assert.equal(readFileSync(rutaHistorica, 'utf8'), antes)
  const lista = await m.interpretacion.listarEjecuciones({ ...parametros() })
  assert.equal(lista.length, 2)
  assert.equal(readFileSync(rutaHistorica, 'utf8'), antes)
})
