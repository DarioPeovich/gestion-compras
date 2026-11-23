import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { huellaEsquemaImagenDirecta, huellaInstruccionesImagenDirecta } from '../src/domain/laboratorioIa/contratoImagenDirecta.js'
import { adaptarOcrLivianoADocumentoV2 } from '../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import { crearLaboratorio2ImagenDirectaService } from '../src/services/laboratorio2ImagenDirectaService.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import { EMPRESA, armar, opciones } from './helpers/imagenDirectaLincoln.mjs'

// Guardado durable de la respuesta de Terra y recuperación tras un fallo del alta del documento. Dobles: SIN OpenAI, SIN base y SIN escrituras fuera de un temporal.
const DOCUMENTO_ID = '7a1b2c3d-1111-4222-8333-444455556666'
const PDF_SHA = 'b'.repeat(64)
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('imagen-de-prueba')])

const respuestaTerra = (json) => ({
  id: 'resp_prueba', status: 'completed', model: 'gpt-6.1-terra', reasoning: { effort: 'low' }, output_text: JSON.stringify(json),
  usage: { input_tokens: 6000, output_tokens: 7000, output_tokens_details: { reasoning_tokens: 900 }, total_tokens: 13000 },
})
const armarServicio = ({ respuesta, dir, entrada = null }) => {
  const llamadas = []
  const extracciones = []
  const documentos = { creados: [], archivos: [] }
  const fallas = { crear: null, extraer: null }
  const ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(dir, 'laboratorio-2') })
  const crearDocumentos = ({ extractor }) => ({
    crearDocumento: async ({ file }) => {
      if (fallas.crear) throw fallas.crear
      documentos.creados.push(file.path)
      documentos.archivos.push({ mimetype: file.mimetype, originalname: file.originalname, bytes: readFileSync(file.path) })
      return { id: DOCUMENTO_ID, estado: 'PENDIENTE' }
    },
    extraerPendiente: async () => {
      if (fallas.extraer) throw fallas.extraer
      const r = await extractor()
      extracciones.push(r)
      return { reutilizado: false, documento: { ocrProveedor: r.proveedor } }
    },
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
    laboratorio2: { preparar: async () => ({ preparada: true, entrada, problemas: [] }) },
    crearCliente: () => ({ responses: { create: async (solicitud) => { llamadas.push(solicitud); return respuestaTerra(respuesta) } }, cerrar: async () => {} }),
    obtenerConfig: () => ({ apiKey: 'clave-de-prueba' }),
    consultaHabilitada: () => true,
    precios: () => ({ entrada: 1, salida: 5 }),
    directorio: () => join(dir, 'laboratorio-2-imagen-directa'),
    ejecuciones,
    ahora: (() => { let t = 1_000; return () => (t += 500) })(),
  })
  return { servicio, llamadas, extracciones, documentos, ejecuciones, fallas }
}
const archivoSubido = (dir) => { const ruta = join(dir, 'subida.tmp'); writeFileSync(ruta, JPEG); return { path: ruta, originalname: 'lincoln.jpeg', mimetype: 'image/jpeg' } }
const entradaDelDocumentoNuevo = (entrada) => ({ ...entrada, confirmadoPorOperador: { ...entrada.confirmadoPorOperador, documentoId: DOCUMENTO_ID } })
const falloDeAlta = () => Object.assign(new Error('El tipo MIME del documento no coincide con un formato admitido'), { status: 400 })
const carpetaIntentos = (dir) => join(dir, 'laboratorio-2-imagen-directa', 'intentos', EMPRESA)
const subir = (s, dir) => s.servicio.interpretarImagen({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', file: archivoSubido(dir) })
const continuar = (s, intentoId) => s.servicio.continuarIntento({ db: {}, empresaId: EMPRESA, usuarioId: 'u1', intentoId })

test('fallo del alta: la respuesta de Terra queda guardada de forma durable y no se crea documento ni se repite la llamada', opciones, async () => {
  const { respuesta } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const s = armarServicio({ respuesta, dir })
  s.fallas.crear = falloDeAlta()
  await assert.rejects(() => subir(s, dir), (e) => e.code === 'IMAGEN_DIRECTA_ALTA_FALLIDA' && /intento \S+/.test(e.message) && /sin repetir la llamada a OpenAI/.test(e.message))
  assert.equal(s.llamadas.length, 1)
  assert.equal(s.documentos.creados.length, 0)
  const [intentoId] = readdirSync(carpetaIntentos(dir))
  assert.deepEqual(readdirSync(join(carpetaIntentos(dir), intentoId)).sort(), ['intento.json', 'original.jpg'])
  const intento = JSON.parse(readFileSync(join(carpetaIntentos(dir), intentoId, 'intento.json'), 'utf8'))
  assert.equal(intento.estado, 'RESPUESTA_RECIBIDA')
  assert.equal(intento.documentoId, null)
  assert.deepEqual(intento.respuestaOriginal.json, respuesta)
  assert.equal(intento.respuestaOriginal.texto, JSON.stringify(respuesta))
  assert.equal(intento.metricas.tokens.total, 13000)
  assert.equal(intento.metricas.duracionMs, 500)
  assert.equal(intento.metricas.costoEstimadoUsd, 0.041)
  assert.equal(intento.versiones.instruccionesSha256, huellaInstruccionesImagenDirecta())
  assert.equal(intento.versiones.esquemaSha256, huellaEsquemaImagenDirecta())
  assert.equal(intento.original.sha256.length, 64)
  assert.match(intento.solicitud.input[0].content[0].image_url, /^\[imagen en base64: \d+ bytes, sha256 [0-9a-f]{64}\]$/)
  assert.match(intento.errorAlta.mensaje, /MIME/)
  assert.deepEqual(readFileSync(join(carpetaIntentos(dir), intentoId, 'original.jpg')), JPEG)
  assert.deepEqual((await s.servicio.listarIntentos({ empresaId: EMPRESA })).map((i) => [i.intentoId, i.estado, i.documentoId]), [[intentoId, 'RESPUESTA_RECIBIDA', null]])
  assert.deepEqual(await s.servicio.estado({ empresaId: EMPRESA, id: DOCUMENTO_ID }), { disponible: false })
})

test('recuperación: el intento se continúa SIN llamar de nuevo a OpenAI, crea el documento una sola vez con el MIME correcto y queda listo para componer', opciones, async () => {
  const { respuesta, entrada: entradaFixture } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const s = armarServicio({ respuesta, dir, entrada: entradaDelDocumentoNuevo(entradaFixture) })
  s.fallas.crear = falloDeAlta()
  await assert.rejects(() => subir(s, dir), (e) => e.code === 'IMAGEN_DIRECTA_ALTA_FALLIDA')
  const [{ intentoId }] = await s.servicio.listarIntentos({ empresaId: EMPRESA })
  s.fallas.crear = null
  const resultado = await continuar(s, intentoId)
  assert.equal(s.llamadas.length, 1, 'la recuperación no vuelve a llamar a OpenAI')
  assert.equal(s.documentos.creados.length, 1)
  assert.equal(s.documentos.archivos[0].mimetype, 'image/jpeg')
  assert.deepEqual(s.documentos.archivos[0].bytes, JPEG)
  assert.equal(resultado.documentoId, DOCUMENTO_ID)
  assert.equal(resultado.metricas.tokens.total, 13000, 'se conservan las métricas de la llamada original')
  assert.deepEqual(s.extracciones[0].datos, adaptarOcrLivianoADocumentoV2(respuesta.documento))
  const intento = JSON.parse(readFileSync(join(carpetaIntentos(dir), intentoId, 'intento.json'), 'utf8'))
  assert.deepEqual([intento.estado, intento.documentoId, intento.errorAlta], ['COMPLETADO', DOCUMENTO_ID, null])
  const estado = await s.servicio.estado({ empresaId: EMPRESA, id: DOCUMENTO_ID })
  assert.equal(estado.disponible, true)
  assert.equal(estado.metricas.costoEstimadoUsd, 0.041)
  // Continúa el proceso: se compone la ejecución con los valores de Terra intactos.
  const compuesta = await s.servicio.componer({ db: {}, id: DOCUMENTO_ID, empresaId: EMPRESA, usuarioId: 'u1' })
  assert.equal(compuesta.estructura.valida, true)
  const guardada = await s.ejecuciones.obtener({ empresaId: EMPRESA, documentoId: DOCUMENTO_ID, ejecucionId: compuesta.ejecucionId })
  assert.deepEqual(guardada.respuestaOriginal.json.resultadoFiscal, respuesta.interpretacion.resultadoFiscal)
  // Idempotente: continuar un intento ya completado no crea otro documento ni llama a OpenAI.
  await continuar(s, intentoId)
  assert.equal(s.documentos.creados.length, 1)
  assert.equal(s.llamadas.length, 1)
})

test('recuperación: si el documento se creó pero falló la lectura, continuar no crea un segundo documento', opciones, async () => {
  const { respuesta } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const s = armarServicio({ respuesta, dir })
  s.fallas.extraer = new Error('la base no respondió')
  await assert.rejects(() => subir(s, dir), (e) => e.code === 'IMAGEN_DIRECTA_ALTA_FALLIDA')
  const [{ intentoId, estado, documentoId }] = await s.servicio.listarIntentos({ empresaId: EMPRESA })
  assert.deepEqual([estado, documentoId], ['DOCUMENTO_CREADO', DOCUMENTO_ID])
  s.fallas.extraer = null
  const resultado = await continuar(s, intentoId)
  assert.equal(resultado.documentoId, DOCUMENTO_ID)
  assert.equal(s.documentos.creados.length, 1, 'un único documento')
  assert.equal(s.llamadas.length, 1)
})

test('recuperación: una respuesta inválida se guarda pero no se continúa; un original alterado o un identificador inválido se rechazan', opciones, async () => {
  const { respuesta } = armar()
  const dir = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const invalida = armarServicio({ respuesta: { ...respuesta, interpretacion: { ...respuesta.interpretacion, renglones: respuesta.interpretacion.renglones.slice(1) } }, dir })
  await assert.rejects(() => subir(invalida, dir), (e) => e.code === 'IMAGEN_DIRECTA_RESPUESTA_INVALIDA' && /intento \S+/.test(e.message))
  const [{ intentoId, estado }] = await invalida.servicio.listarIntentos({ empresaId: EMPRESA })
  assert.equal(estado, 'RESPUESTA_INVALIDA')
  assert.equal(invalida.documentos.creados.length, 0)
  await assert.rejects(() => continuar(invalida, intentoId), (e) => e.code === 'IMAGEN_DIRECTA_INTENTO_INVALIDO')
  // Original alterado.
  const dir2 = mkdtempSync(join(tmpdir(), 'labo2-imagen-'))
  const a = armarServicio({ respuesta, dir: dir2 })
  a.fallas.crear = falloDeAlta()
  await assert.rejects(() => subir(a, dir2))
  const [{ intentoId: id2 }] = await a.servicio.listarIntentos({ empresaId: EMPRESA })
  writeFileSync(join(carpetaIntentos(dir2), id2, 'original.jpg'), Buffer.from('otro contenido'))
  a.fallas.crear = null
  await assert.rejects(() => continuar(a, id2), (e) => e.code === 'IMAGEN_DIRECTA_INTENTO_ORIGINAL_ALTERADO')
  assert.equal(a.documentos.creados.length, 0)
  await assert.rejects(() => continuar(a, '../../x'), (e) => e.code === 'IMAGEN_DIRECTA_INTENTO_INVALIDO')
  await assert.rejects(() => continuar(a, '2026-11-20T00-00-00-000Z-deadbeef'), (e) => e.code === 'IMAGEN_DIRECTA_INTENTO_NO_ENCONTRADO')
})
