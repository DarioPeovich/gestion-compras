import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { INSTRUCCIONES_IMAGEN_DIRECTA, huellaEsquemaImagenDirecta, huellaInstruccionesImagenDirecta } from '../src/domain/laboratorioIa/contratoImagenDirecta.js'
import { adaptarOcrLivianoADocumentoV2 } from '../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import { crearLaboratorio2ImagenDirectaService } from '../src/services/laboratorio2ImagenDirectaService.js'
import { cargarFuenteDesdeEjecucionesGuardadas } from '../src/services/laboratorio2HidratacionService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { DocumentosComprasError } from '../src/services/documentosComprasService.js'
import { EMPRESA, armar, opciones } from './helpers/imagenDirectaLincoln.mjs'

// Servicio «imagen directa» con dobles: SIN OpenAI, SIN base de datos y SIN escrituras fuera de un directorio temporal.
const DOCUMENTO_ID = '7a1b2c3d-1111-4222-8333-444455556666'
const PDF_SHA = 'b'.repeat(64)
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('imagen-de-prueba')])

const armarServicio = ({ respuesta, dir, preparada = true, entrada = null, errorTerra = null }) => {
  const llamadas = []
  const extracciones = []
  const documentos = { creados: [] }
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const crearDocumentos = ({ extractor }) => ({
    crearDocumento: async ({ file }) => { documentos.creados.push(file.path); return { id: DOCUMENTO_ID, estado: 'PENDIENTE' } },
    extraerPendiente: async () => { const r = await extractor(); extracciones.push(r); return { reutilizado: false, documento: { ocrProveedor: r.proveedor } } },
  })
  const contexto = {
    documento: {
      id: DOCUMENTO_ID, estado: 'PENDIENTE', versionOcr: 'V2', comprobante: { categoria: 'FACTURA' }, pdfSha256: PDF_SHA, pdfNombreOriginal: 'lincoln.jpeg', pdfPaginas: 1,
      proveedor: { id: 1, razonSocialImpresa: 'Lincoln Refrescos', cuitImpreso: '30-53837538-8' },
    },
  }
  const servicio = crearLaboratorio2ImagenDirectaService({
    crearDocumentos,
    contextoService: { obtenerContexto: async () => contexto },
    laboratorio2: { preparar: async () => (preparada ? { preparada: true, entrada, problemas: [] } : { preparada: false, entrada: null, problemas: [{ numeroLinea: 1, codigo: 'MATCHING_PENDIENTE' }] }) },
    crearCliente: () => ({
      responses: { create: async (solicitud) => { llamadas.push(solicitud); if (errorTerra) throw errorTerra; return respuestaTerra(respuesta) } },
      cerrar: async () => {},
    }),
    obtenerConfig: () => ({ apiKey: 'clave-de-prueba' }),
    consultaHabilitada: () => true,
    precios: () => ({ entrada: 1, salida: 5 }),
    directorio: () => join(dir, 'laboratorio-2-imagen-directa'),
    ejecuciones,
    ahora: (() => { let t = 1_000; return () => (t += 500) })(),
  })
  return { servicio, llamadas, extracciones, documentos, ejecuciones }
}
const respuestaTerra = (json) => ({
  id: 'resp_prueba', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, output_text: JSON.stringify(json),
  usage: { input_tokens: 6000, output_tokens: 7000, output_tokens_details: { reasoning_tokens: 900 }, total_tokens: 13000 },
})
// La entrada de la fixture es la del documento Lincoln original: se la reasigna al documento nuevo, como lo hace el flujo real.
const entradaDelDocumentoNuevo = (entrada) => ({ ...entrada, confirmadoPorOperador: { ...entrada.confirmadoPorOperador, documentoId: DOCUMENTO_ID } })
const archivoSubido = (dir) => { const ruta = join(dir, 'subida.tmp'); writeFileSync(ruta, JPEG); return { path: ruta, originalname: 'lincoln.jpeg' } }

test('interpretarImagen: una única llamada con el original y sin OCR, matching ni Pack Compra; el documento se crea por la carga normal y datos_json sale de Terra', opciones, async () => {
  const { respuesta } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const { servicio, llamadas, extracciones, documentos } = armarServicio({ respuesta, dir })
  const resultado = await servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) })
  assert.equal(llamadas.length, 1)
  const [solicitud] = llamadas
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  assert.equal(solicitud.reasoning.effort, 'low')
  assert.equal(solicitud.instructions, INSTRUCCIONES_IMAGEN_DIRECTA)
  assert.equal(solicitud.text.format.strict, true)
  const partes = solicitud.input[0].content
  assert.deepEqual(partes.map((p) => p.type), ['input_image', 'input_text'])
  assert.match(partes[0].image_url, /^data:image\/jpeg;base64,/)
  assert.doesNotMatch(partes[1].text, /conocidoPorSes|observadoEnDocumento|confirmadoPorOperador|packCompra/)
  assert.equal(documentos.creados.length, 1)
  // datos_json = la lectura documental de Terra adaptada; ningún OCR se ejecutó.
  assert.equal(extracciones.length, 1)
  assert.equal(extracciones[0].proveedor, 'OPENAI_TERRA_IMAGEN_DIRECTA')
  assert.deepEqual(extracciones[0].datos, adaptarOcrLivianoADocumentoV2(respuesta.documento))
  assert.equal(resultado.renglones, 11)
  assert.equal(resultado.metricas.tokens.total, 13000)
  assert.equal(resultado.metricas.duracionMs, 500)
  assert.equal(resultado.metricas.costoEstimadoUsd, 0.041)
  assert.equal(resultado.metricas.costo.facturadoUsd, null)
  // Se conservan el original y la respuesta íntegra.
  const carpeta = join(dir, 'laboratorio-2-imagen-directa', EMPRESA, DOCUMENTO_ID)
  assert.deepEqual(readdirSync(carpeta).sort(), ['interpretacion.json', 'original.jpg'])
  assert.deepEqual(readFileSync(join(carpeta, 'original.jpg')), JPEG)
  const guardada = JSON.parse(readFileSync(join(carpeta, 'interpretacion.json'), 'utf8'))
  assert.deepEqual(guardada.respuestaOriginal.json, respuesta)
  assert.equal(guardada.original.sha256.length, 64)
  assert.equal(guardada.documentoPdfSha256, PDF_SHA)
  assert.equal(guardada.versiones.instruccionesSha256, huellaInstruccionesImagenDirecta())
  assert.equal(guardada.versiones.esquemaSha256, huellaEsquemaImagenDirecta())
  assert.deepEqual(await servicio.estado({ empresaId: EMPRESA, id: DOCUMENTO_ID }).then((e) => [e.disponible, e.renglones]), [true, 11])
})

test('interpretarImagen: un archivo que no es imagen ni PDF, una respuesta inválida o un error de Terra no crean ningún documento', opciones, async () => {
  const { respuesta } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const raro = join(dir, 'raro.txt'); writeFileSync(raro, 'texto')
  const a = armarServicio({ respuesta, dir })
  await assert.rejects(() => a.servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: { path: raro, originalname: 'raro.txt' } }), (e) => e.code === 'IMAGEN_DIRECTA_FORMATO')
  assert.equal(a.llamadas.length, 0)
  const invalida = armarServicio({ respuesta: { ...respuesta, interpretacion: { ...respuesta.interpretacion, renglones: respuesta.interpretacion.renglones.slice(1) } }, dir })
  await assert.rejects(() => invalida.servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) }), (e) => e.code === 'IMAGEN_DIRECTA_RESPUESTA_INVALIDA')
  assert.equal(invalida.documentos.creados.length, 0)
  const falla = armarServicio({ respuesta, dir, errorTerra: Object.assign(new Error('boom'), { status: 500 }) })
  await assert.rejects(() => falla.servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) }))
  assert.equal(falla.llamadas.length, 1, 'sin reintentos')
  assert.equal(falla.documentos.creados.length, 0)
})

test('componer: tras el matching y el Pack Compra guarda la ejecución Fiscal completo vigente con los valores de Terra intactos', opciones, async () => {
  const { respuesta, entrada: entradaFixture } = armar()
  const entrada = entradaDelDocumentoNuevo(entradaFixture)
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const { servicio, ejecuciones } = armarServicio({ respuesta, dir, entrada })
  await servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) })
  const compuesta = await servicio.componer({ db: {}, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: 'u1', windevApiUrl: null })
  assert.equal(compuesta.estado, 'COMPLETADA')
  assert.equal(compuesta.estructura.valida, true, compuesta.estructura.errores.join('; '))
  const guardada = await ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: compuesta.ejecucionId })
  assert.equal(guardada.versiones.instrucciones, 'LABORATORIO_2_PROMPT_IMAGEN_DIRECTA_2')
  assert.equal(guardada.versiones.esquema, 'LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1')
  assert.equal(guardada.versiones.origenEntrada, 'POSTERIOR_A_LA_INTERPRETACION')
  assert.equal(guardada.modalidadEntrada, 'IMAGEN_DIRECTA')
  assert.equal(guardada.metricas.modeloUtilizado, 'gpt-6.1-terra')
  assert.equal(guardada.metricas.razonamientoUtilizado, 'low')
  const json = guardada.respuestaOriginal.json
  // Sólo se agregó el articuloSesId; todo lo demás (cantidad física incluida) es exactamente lo que entregó Terra.
  json.renglones.forEach((renglon, i) => {
    const { articuloSesId, ...resto } = renglon
    assert.ok(Number.isInteger(articuloSesId))
    assert.deepEqual(resto, respuesta.interpretacion.renglones[i])
  })
  assert.deepEqual(json.resultadoFiscal, respuesta.interpretacion.resultadoFiscal)
  assert.deepEqual(json.pieFiscal, respuesta.interpretacion.pieFiscal)
  // El circuito vigente la toma como la interpretación Fiscal completo, con su verificador propio.
  const fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId: EMPRESA, documentoId: DOCUMENTO_ID, pdfSha256: PDF_SHA })
  assert.equal(fuente.ejecucionId, compuesta.ejecucionId)
  assert.equal(fuente.contrato.familia, 'FISCAL_EXPERIMENTAL_1')
  assert.equal(fuente.contrato.prompt, 'LABORATORIO_2_PROMPT_IMAGEN_DIRECTA_2')
  assert.equal(fuente.verificacionSes.pieFiscal, undefined)
  assert.deepEqual(fuente.verificacionSes.fiscalCompleto.hallazgos, [])
  assert.equal(fuente.respuesta.resultadoFiscal.total.importe, '175568.63')
})

test('componer: sin matching o Pack Compra confirmados, sin interpretación guardada o con otro PDF no compone nada', opciones, async () => {
  const { respuesta, entrada: entradaFixture } = armar()
  const entrada = entradaDelDocumentoNuevo(entradaFixture)
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const pendiente = armarServicio({ respuesta, dir, preparada: false })
  await pendiente.servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) })
  await assert.rejects(() => pendiente.servicio.componer({ db: {}, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: 'u1' }), (e) => e.code === 'LABO2_ENTRADA_NO_PREPARADA')
  assert.equal((await pendiente.ejecuciones.listar({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID })).length, 0)
  const vacio = armarServicio({ respuesta, dir: mkdtempSync(join(tmpdir(), 'labo2-imagen-')), entrada })
  await assert.rejects(() => vacio.servicio.componer({ db: {}, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: 'u1' }), (e) => e instanceof DocumentosComprasError && e.code === 'IMAGEN_DIRECTA_SIN_INTERPRETACION')
  assert.deepEqual(await vacio.servicio.estado({ empresaId: EMPRESA, id: DOCUMENTO_ID }), { disponible: false })
})
