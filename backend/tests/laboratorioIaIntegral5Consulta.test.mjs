import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { sha256 } from '../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import { ejecutarConsultaControlada, verificarAutorizacionConsulta } from '../scripts/experimentos/consultaCondicionesDerivaciones.js'
import { verificarConsultaIntegral5 } from '../scripts/experimentos/consultaIntegral5.js'
import { verificarPreparacionIntegral5 } from '../scripts/experimentos/verificacionPreparacionIntegral5.js'
import { solicitudRevisableIntegral5 } from '../scripts/experimentos/contratoIntegral5LaboratorioIa.js'
import { entradaSintetica } from './helpers/laboratorioIaIntegral5Sintetica.mjs'

// Laboratorio IA — INTEGRAL_5: comprobaciones previas a la única consulta y ejecución controlada. Sin OpenAI, base de datos ni
// red: el PDF y el cliente son sintéticos. Una carpeta temporal (fuera del repositorio) hace de evidencia.

const PDF = Buffer.from('pdf sintético de prueba')
const PDF_SHA = sha256(PDF)
const CONFIG4 = { modelo: 'modelo-sintetico', razonamiento: 'xhigh', maxOutputTokens: 128000, timeoutMs: 2_700_000, transporteTimeoutMs: 2_760_000 }
const escribir = (ruta, contenido) => writeFile(ruta, typeof contenido === 'string' ? contenido : `${JSON.stringify(contenido, null, 2)}\n`)

// Evidencia sintética completa: ejecución, INTEGRAL_4 (solicitud, respuesta y sumas), confirmaciones y preparación.
const armar = async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'integral5-consulta-'))
  const entradaOriginal = entradaSintetica()
  delete entradaOriginal.confirmadoPorOperador
  entradaOriginal.version = 'LABORATORIO_IA_ENTRADA_1'
  const registro = {
    ejecucionId: 'ejec-sintetica', empresaId: 'empresa-sintetica',
    documento: { id: 'doc-sintetico', pdf: { sha256: PDF_SHA }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 1, numero: 1 }, proveedorImpreso: { razonSocial: 'Proveedor' } },
    pdfEnviado: { sha256: PDF_SHA, tamanoBytes: PDF.length },
    entrada: entradaOriginal,
  }
  const rutas = {
    rutaEjecucion: path.join(base, 'ejecucion.json'),
    rutaMatching: path.join(base, 'matching.json'),
    rutaSolicitud4: path.join(base, 'integral4', 'solicitud-integral-4-1.json'),
    rutaRespuesta4: path.join(base, 'integral4', 'respuesta-integral-4-1.json'),
    rutaPreparacion: path.join(base, 'preparacion'),
  }
  await mkdir(path.dirname(rutas.rutaSolicitud4))
  await mkdir(rutas.rutaPreparacion)
  await escribir(rutas.rutaEjecucion, registro)
  const hashEjecucion = sha256(await readFile(rutas.rutaEjecucion))
  await escribir(rutas.rutaMatching, {
    version: 'matching_presentaciones_integral_5_v1',
    documento: { documentoId: 'doc-sintetico', pdfSha256: PDF_SHA, ejecucionSha256: hashEjecucion },
    renglones: [[1, 'PACK', 6], [2, 'PACK', 12], [3, 'UNIDAD', null]].map(([numeroLinea, modoFacturacion, unidadesPorPack]) => ({
      documentoId: 'doc-sintetico', numeroLinea, codigoImpreso: `A${numeroLinea}`, articuloSesId: 100 + numeroLinea, matchingCorrecto: true, modoFacturacion, unidadesPorPack, estado: 'CONFIRMADO', confirmadoEn: '2026-10-29T12:00:00.000Z',
    })),
  })
  await escribir(rutas.rutaSolicitud4, {
    ejecucionSha256: hashEjecucion,
    huellas: { pdfSha256: PDF_SHA, instrucciones: 'LABORATORIO_IA_PROMPT_6', esquema: 'LABORATORIO_IA_INTEGRAL_4' },
    configuracionEjecucion: CONFIG4,
    solicitud: { input: [{ content: [{ type: 'input_text', text: `JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n${JSON.stringify(entradaOriginal)}` }] }] },
  })
  await escribir(rutas.rutaRespuesta4, { json: { renglones: [], pie: { derivaciones: [] } } })
  const sumas4 = []
  for (const nombre of ['solicitud-integral-4-1.json', 'respuesta-integral-4-1.json']) sumas4.push(`${sha256(await readFile(path.join(base, 'integral4', nombre)))}  ${nombre}`)
  await escribir(path.join(base, 'integral4', 'SHA256SUMS'), `${sumas4.join('\n')}\n`)

  // Preparación: lo mismo que escribe prepararIntegral5LaboratorioIa.mjs, con las huellas de la verificación.
  const verificado = await verificarPreparacionIntegral5({ ...rutas })
  assert.deepEqual(verificado.problemas, [])
  await escribir(path.join(rutas.rutaPreparacion, 'entrada-integral-5.json'), verificado.entrada)
  await escribir(path.join(rutas.rutaPreparacion, 'solicitud-integral-5-1.json'), {
    ejecucionSha256: hashEjecucion, confirmacionesSha256: sha256(await readFile(rutas.rutaMatching)), configuracionEjecucion: CONFIG4,
    huellas: verificado.huellas, solicitud: solicitudRevisableIntegral5(verificado.solicitud, verificado.pdf),
  })
  await sellar(rutas.rutaPreparacion)
  return { base, rutas, huellas: verificado.huellas }
}
const sellar = async (carpeta) => {
  const lineas = []
  for (const nombre of ['entrada-integral-5.json', 'solicitud-integral-5-1.json']) lineas.push(`${sha256(await readFile(path.join(carpeta, nombre)))}  ${nombre}`)
  await escribir(path.join(carpeta, 'SHA256SUMS'), `${lineas.join('\n')}\n`)
}
const contador = (bytes = PDF) => { const llamadas = { n: 0 }; return { llamadas, leerPdf: async () => { llamadas.n += 1; return { bytes } } } }
const verificar = (rutas, leerPdf) => verificarConsultaIntegral5({ ...rutas, leerPdf })
const conEvidencia = async (prueba) => {
  const evidencia = await armar()
  try { await prueba(evidencia) } finally { await rm(evidencia.base, { recursive: true, force: true }) }
}

test('consulta: con la preparación intacta las huellas coinciden y se obtiene la solicitud real', () => conEvidencia(async ({ rutas, huellas }) => {
  const { llamadas, leerPdf } = contador()
  const r = await verificar(rutas, leerPdf)
  assert.deepEqual(r.errores, [])
  assert.deepEqual(r.huellas, huellas)
  assert.match(r.solicitud.input[0].content[0].file_data, /^data:application\/pdf;base64,/, 'la solicitud real lleva el PDF')
  assert.deepEqual([r.solicitud.store, r.solicitud.max_output_tokens, r.solicitud.model, r.config.timeoutMs], [false, 128000, 'modelo-sintetico', 2_700_000])
  assert.equal(llamadas.n, 1)
  assert.equal(r.resultados.length, 8, 'las ocho comprobaciones de la preparación se repiten')
}))

test('consulta: un PDF distinto al de la ejecución original detiene antes de llamar', () => conEvidencia(async ({ rutas }) => {
  const r = await verificar(rutas, contador(Buffer.from('otro pdf')).leerPdf)
  assert.ok(r.errores.some((error) => /PDF almacenado no es el que recibió/.test(error)), r.errores.join('|'))
}))

test('consulta: si cambió la preparación, la ejecución o las confirmaciones, no se llega ni a leer el PDF', () => conEvidencia(async ({ rutas }) => {
  const { llamadas, leerPdf } = contador()
  // Confirmaciones modificadas después de preparar.
  const matching = JSON.parse(await readFile(rutas.rutaMatching, 'utf8'))
  matching.renglones[0].unidadesPorPack = 7
  await escribir(rutas.rutaMatching, matching)
  const r1 = await verificar(rutas, leerPdf)
  assert.ok(r1.errores.some((error) => /confirmaciones del operador cambiaron/.test(error)))
  // Archivo de la preparación alterado.
  const entrada = JSON.parse(await readFile(path.join(rutas.rutaPreparacion, 'entrada-integral-5.json'), 'utf8'))
  entrada.confirmadoPorOperador.renglones[0].unidadesPorPackConfirmadas = 99
  await escribir(path.join(rutas.rutaPreparacion, 'entrada-integral-5.json'), entrada)
  const r2 = await verificar(rutas, leerPdf)
  assert.ok(r2.errores.some((error) => /no coincide con su suma de control/.test(error)))
  // Ejecución original modificada.
  const registro = JSON.parse(await readFile(rutas.rutaEjecucion, 'utf8'))
  registro.documento.id = 'otro'
  await escribir(rutas.rutaEjecucion, registro)
  assert.ok((await verificar(rutas, leerPdf)).errores.some((error) => /ejecución original cambió/.test(error)))
  assert.equal(llamadas.n, 0, 'con las fuentes alteradas no se lee el PDF')
}))

test('consulta: la evidencia de INTEGRAL_4 alterada o una salida suya en la solicitud detienen la consulta', () => conEvidencia(async ({ rutas }) => {
  const { leerPdf } = contador()
  const respuesta4 = JSON.parse(await readFile(rutas.rutaRespuesta4, 'utf8'))
  respuesta4.json.renglones = [{ numeroLinea: 1, derivaciones: [] }]
  await escribir(rutas.rutaRespuesta4, respuesta4)
  assert.ok((await verificar(rutas, leerPdf)).errores.some((error) => /INTEGRAL_4 coincide con sus sumas/.test(error)))
}))

test('consulta: una huella de la preparación que no es la de la solicitud actual se detecta aunque las sumas estén selladas', () => conEvidencia(async ({ rutas }) => {
  const ruta = path.join(rutas.rutaPreparacion, 'solicitud-integral-5-1.json')
  const preparada = JSON.parse(await readFile(ruta, 'utf8'))
  preparada.huellas.solicitud = 'f'.repeat(64)
  await escribir(ruta, preparada)
  await sellar(rutas.rutaPreparacion)
  const r = await verificar(rutas, contador().leerPdf)
  assert.ok(r.errores.some((error) => /huella solicitud actual/.test(error)), r.errores.join('|'))
}))

test('autorización: sólo se ejecuta con la huella exacta de la solicitud revisada', () => conEvidencia(async ({ huellas }) => {
  assert.equal(verificarAutorizacionConsulta({ ejecutar: false, confirmacion: null, huellaSolicitud: huellas.solicitud }).ejecutar, false)
  assert.match(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: null, huellaSolicitud: huellas.solicitud }).error, /exige --confirmar-solicitud/)
  assert.match(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: 'f'.repeat(64), huellaSolicitud: huellas.solicitud }).error, /no es la de la solicitud actual/)
  assert.deepEqual(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: huellas.solicitud, huellaSolicitud: huellas.solicitud }), { ejecutar: true, error: null })
}))

test('ejecución controlada: una sola llamada, respuesta íntegra con su consumo y evaluable después sin repetir', () => conEvidencia(async ({ base, rutas, huellas }) => {
  const salidaSolicitud = path.join(rutas.rutaPreparacion, 'solicitud-integral-5-1.json')
  const salidaRespuesta = path.join(base, 'respuesta-integral-5-1.json')
  let llamadas = 0
  const respuesta = { id: 'resp_sintetica', status: 'completed', model: 'modelo-sintetico', usage: { input_tokens: 10, output_tokens: 20, output_tokens_details: { reasoning_tokens: 5 } }, output_text: '{"version":"x"}' }
  const cliente = { responses: { create: async () => { llamadas += 1; return respuesta } } }
  const origenes = [rutas.rutaEjecucion, rutas.rutaSolicitud4, rutas.rutaRespuesta4, rutas.rutaMatching]
  const repositorio = path.resolve(import.meta.dirname, '../..')
  const resultado = await ejecutarConsultaControlada({
    cliente, solicitud: { model: 'm' }, huellas, salidaSolicitud, salidaRespuesta, origenes, repositorio, config: { model: 'modelo-sintetico', reasoningEffort: 'xhigh' }, obtenerTexto: (r) => r.output_text,
  })
  assert.deepEqual([llamadas, resultado.respuestaId], [1, 'resp_sintetica'])
  const guardada = JSON.parse(await readFile(salidaRespuesta, 'utf8'))
  assert.deepEqual([guardada.respuestaId, guardada.usage.output_tokens_details.reasoning_tokens, guardada.texto, guardada.json, guardada.huellas.solicitud], ['resp_sintetica', 5, '{"version":"x"}', { version: 'x' }, huellas.solicitud])
  // Con la respuesta ya escrita no se puede volver a llamar: la ruta existe.
  await assert.rejects(ejecutarConsultaControlada({ cliente, solicitud: { model: 'm' }, huellas, salidaSolicitud, salidaRespuesta, origenes, repositorio, config: {}, obtenerTexto: () => '' }), /ya existe/)
  assert.equal(llamadas, 1)
}))

test('ejecución controlada: ante un error técnico la llamada no se repite y el error queda registrado', () => conEvidencia(async ({ base, rutas, huellas }) => {
  const salidaSolicitud = path.join(rutas.rutaPreparacion, 'solicitud-integral-5-1.json')
  const salidaRespuesta = path.join(base, 'respuesta-con-error.json')
  let llamadas = 0
  const cliente = { responses: { create: async () => { llamadas += 1; throw Object.assign(new Error('timeout sintético'), { status: 504, code: 'ETIMEDOUT' }) } } }
  await assert.rejects(ejecutarConsultaControlada({
    cliente, solicitud: { model: 'm' }, huellas, salidaSolicitud, salidaRespuesta, origenes: [rutas.rutaEjecucion], repositorio: path.resolve(import.meta.dirname, '../..'), config: {}, obtenerTexto: () => '',
  }), /timeout sintético/)
  assert.equal(llamadas, 1)
  const guardada = JSON.parse(await readFile(salidaRespuesta, 'utf8'))
  assert.deepEqual([guardada.error.estadoHttp, guardada.error.codigo, guardada.huellas.solicitud], [504, 'ETIMEDOUT', huellas.solicitud])
}))

test('el cliente del experimento no reintenta y el script sólo llama a través de la ejecución controlada', async () => {
  const cliente = await readFile(path.resolve(import.meta.dirname, '../src/services/clienteOpenAIContextual.js'), 'utf8')
  assert.match(cliente, /maxRetries: 0/)
  const script = await readFile(path.resolve(import.meta.dirname, '../scripts/experimentos/consultarIntegral5LaboratorioIa.mjs'), 'utf8')
  assert.equal((script.match(/responses\.create/g) ?? []).length, 0, 'el script no llama directamente a la API')
  assert.equal((script.match(/ejecutarConsultaControlada\(/g) ?? []).length, 1)
  assert.ok(/if \(autorizacion\.ejecutar\)/.test(script) && /--confirmar-solicitud/.test(script))
  assert.ok(!/while \(|setTimeout|retry|reintent/i.test(script.replace(/\/\/.*$/gm, '').replace(/`[^`]*`/g, '')), 'sin esperas ni reintentos que puedan repetir la llamada')
})
