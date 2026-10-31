import assert from 'node:assert/strict'
import { createHash, hash } from 'node:crypto'
import { mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  ESQUEMA_RESPUESTA_LABORATORIO_IA,
  ESQUEMA_RESPUESTA_LABORATORIO_IA_ANTERIOR,
  ESQUEMA_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO,
  NOMBRE_ESQUEMA_LABORATORIO_IA,
} from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { crearDocumentStorage, crearStorageKeyDocumento } from '../src/services/documentStorage.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import {
  INSTRUCCIONES_LABORATORIO_IA,
  VERSIONES_LABORATORIO_IA,
  crearLaboratorioIaInterpretacionService,
} from '../src/services/laboratorioIaInterpretacionService.js'
import { MAXIMO_BYTES_PDF_LABORATORIO, crearLaboratorioIaService } from '../src/services/laboratorioIaService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, matchingFactura, respuestaCorrecta } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio IA — consulta multimodal PDF_JSON: el PDF original (almacenamiento documental real en un
// directorio temporal) y el JSON OCR V2 + matching SES en UNA solicitud. Cliente de OpenAI simulado:
// ninguna llamada real.

const EMPRESA_A = '11111111-1111-4111-8111-111111111111'
const EMPRESA_B = '22222222-2222-4222-8222-222222222222'
const OTRO_DOCUMENTO = '6b0c1c64-2f43-4c5e-9a55-0d2f3c4b5a61'
const PDF_A = Buffer.from(`%PDF-1.7\n${'factura A '.repeat(300)}\n%%EOF\n`)
const PDF_B = Buffer.from(`%PDF-1.7\n${'factura B '.repeat(300)}\n%%EOF\n`)
const sha = (bytes) => hash('sha256', bytes)
const temporal = (prefijo) => mkdtempSync(join(tmpdir(), prefijo))
const archivosDe = (directorio) => readdirSync(directorio, { recursive: true }).map(String).filter((nombre) => statSync(join(directorio, nombre)).isFile())
const huella = (directorio) => archivosDe(directorio).sort().map((nombre) => [nombre, sha(readFileSync(join(directorio, nombre)))])

// Almacenamiento documental real por empresa y la fila de cada documento en la base de su empresa.
const almacenamiento = async (archivos) => {
  const root = temporal('lab-ia-pdf-storage-')
  const origen = temporal('lab-ia-pdf-origen-')
  const storage = crearDocumentStorage({ root })
  const filas = new Map()
  for (const { empresaId, documentoId, bytes, guardar = true, fila = {} } of archivos) {
    const storageKey = crearStorageKeyDocumento({ documentoId, fecha: new Date('2026-06-25T00:00:00Z') })
    if (guardar) {
      const sourcePath = join(origen, `${empresaId}-${documentoId}.pdf`)
      writeFileSync(sourcePath, bytes)
      await storage.put({ empresaId, storageKey, sourcePath })
    }
    filas.set(`${empresaId}/${documentoId}`, {
      id: documentoId, estado: 'PROCESADO', pdf_storage_key: storageKey, pdf_nombre_original: `factura-${documentoId.slice(0, 4)}.pdf`,
      pdf_page_count: 1, pdf_sha256: sha(bytes), ...fila,
    })
  }
  return { root, filas }
}

// Base de cada empresa: sólo lecturas (documentos y proveedor local).
const baseDe = (empresaId, filas) => ({
  compras_documentos: { findUnique: async ({ where: { id } }) => filas.get(`${empresaId}/${id}`) ?? null },
  compras_proveedores: { findUnique: async () => ({ hfsql_proveedores_id: 555 }) },
})

const clienteSimulado = (solicitudes) => () => ({
  responses: {
    create: async (solicitud) => {
      solicitudes.push(solicitud)
      return {
        status: 'completed', model: 'gpt-6-astra',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuestaCorrecta()) }] }],
        usage: { input_tokens: 5000, output_tokens: 9000, total_tokens: 14000, output_tokens_details: { reasoning_tokens: 7000 } },
      }
    },
  },
  cerrar: async () => {},
})

const servicioCon = ({ root, solicitudes = [], registros = [], crearStorage = () => crearDocumentStorage({ root }) }) => {
  const laboratorio = crearLaboratorioIaService({ crearStorage })
  const directorio = temporal('lab-ia-pdf-ejecuciones-')
  const servicio = crearLaboratorioIaInterpretacionService({
    contextoService: {
      // El contexto de la factura de prueba, con la identificación del PDF que figura en la base.
      obtenerContexto: async ({ db, id }) => {
        const fila = await db.compras_documentos.findUnique({ where: { id } })
        if (fila == null) throw Object.assign(new Error('Documento no encontrado'), { status: 404 })
        const contexto = contextoFactura()
        return { ...contexto, documento: { ...contexto.documento, id, pdfSha256: fila.pdf_sha256, pdfNombreOriginal: fila.pdf_nombre_original } }
      },
      leerPdfOriginal: laboratorio.leerPdfOriginal,
    },
    obtenerConfig: () => ({ apiKey: 'sk-test', model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000, transporteTimeoutMs: 2000 }),
    crearCliente: clienteSimulado(solicitudes),
    fetchImpl: async (url) => ({ ok: true, json: async () => [fichaWinDev(Number(String(url).split('/').pop()))] }),
    guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 }),
    registrarIA: (evento) => registros.push(evento),
    consultaHabilitada: () => true,
    precios: () => null,
    ejecuciones: crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio }),
  })
  return { servicio, directorio }
}
const parametros = ({ empresaId = EMPRESA_A, filas, id = DOCUMENTO_ID, matching = matchingFactura() }) => ({
  db: baseDe(empresaId, filas), id, cuerpo: { matching }, windevApiUrl: 'http://windev.test', empresaId, usuarioId: 'usuario-1',
})
const pdfEnviado = (solicitud) => {
  const [archivo] = solicitud.input[0].content
  return Buffer.from(archivo.file_data.replace(/^data:application\/pdf;base64,/, ''), 'base64')
}
const jsonEnviado = (solicitud) => {
  const { text } = solicitud.input[0].content[1]
  return JSON.parse(text.slice(text.indexOf('\n') + 1))
}

test('1. se envía exactamente el PDF original del documento seleccionado, sin modificarlo', async () => {
  const { root, filas } = await almacenamiento([
    { empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A },
    { empresaId: EMPRESA_A, documentoId: OTRO_DOCUMENTO, bytes: PDF_B },
  ])
  const antes = huella(root)
  const solicitudes = []
  const { servicio } = servicioCon({ root, solicitudes })
  await servicio.interpretarIntegral3(parametros({ filas }))
  await servicio.interpretarIntegral3(parametros({ filas, id: OTRO_DOCUMENTO }))
  assert.equal(solicitudes.length, 2)
  const [archivo] = solicitudes[0].input[0].content
  assert.deepEqual(Object.keys(archivo).sort(), ['detail', 'file_data', 'filename', 'type'])
  assert.deepEqual([archivo.type, archivo.detail, archivo.filename], ['input_file', 'high', `${sha(PDF_A)}.pdf`])
  assert.match(archivo.file_data, /^data:application\/pdf;base64,/)
  assert.ok(pdfEnviado(solicitudes[0]).equals(PDF_A), 'los bytes exactos del PDF del documento')
  assert.ok(pdfEnviado(solicitudes[1]).equals(PDF_B), 'otro documento, su propio PDF')
  assert.deepEqual(huella(root), antes, 'el PDF no se mueve, modifica ni borra')
})

test('2. el JSON conserva toda la evidencia documental OCR V2 y el matching efectivo del operador', async () => {
  const { root, filas } = await almacenamiento([{ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A }])
  const solicitudes = []
  const { servicio, directorio } = servicioCon({ root, solicitudes })
  const matching = matchingFactura().map((item) => ({ 2: { numeroLinea: 2, articuloId: 9999 }, 3: { numeroLinea: 3, articuloId: null } })[item.numeroLinea] ?? item)
  const resultado = await servicio.interpretarIntegral3(parametros({ filas, matching }))
  const enviado = jsonEnviado(solicitudes[0])
  const { entrada: prevista } = await servicio.prepararEntrada(parametros({ filas, matching }))
  assert.deepEqual(enviado, prevista, 'la misma entrada que muestra «Ver JSON para la IA»')
  assert.deepEqual(enviado.observadoEnDocumento, construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching, fichas: new Map() }).observadoEnDocumento,
    'la evidencia documental completa, sin cambios')
  assert.equal(enviado.observadoEnDocumento.renglones.length, 6)
  assert.equal(enviado.observadoEnDocumento.pie.apariciones.length, 6)
  assert.deepEqual(enviado.conocidoPorSes.articulosPorRenglon.map(({ articuloSesId, origenAsociacion }) => [articuloSesId, origenAsociacion]), [
    [null, null], [9999, 'CORRECCION_OPERADOR'], [null, null], [7693, 'DOCUMENTO'], [12629, 'DOCUMENTO'], [7706, 'DOCUMENTO'],
  ])
  const [archivo] = archivosDe(directorio)
  assert.deepEqual(JSON.parse(readFileSync(join(directorio, archivo), 'utf8')).entrada, enviado, 'se guarda el JSON exacto enviado')
  assert.deepEqual(resultado.entrada, enviado)
})

test('3. el PDF y el JSON forman parte de una sola solicitud', async () => {
  const { root, filas } = await almacenamiento([{ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A }])
  const solicitudes = []
  await servicioCon({ root, solicitudes }).servicio.interpretarIntegral3(parametros({ filas }))
  assert.equal(solicitudes.length, 1, 'una única llamada, sin OCR previo ni subida a la Files API')
  const [solicitud] = solicitudes
  assert.equal(solicitud.input.length, 1)
  assert.equal(solicitud.input[0].role, 'user')
  assert.deepEqual(solicitud.input[0].content.map(({ type }) => type), ['input_file', 'input_text'])
  assert.match(solicitud.input[0].content[1].text, /^JSON de la factura del PDF adjunto \(OCR V2\) y contexto SES:\n\{/)
  assert.equal(solicitud.store, false)
  assert.equal(solicitud.instructions, INSTRUCCIONES_LABORATORIO_IA)
  for (const regla of ['PDF original', 'analizalo completo', 'ningún valor normalizado se da por correcto', 'Contrastá con el PDF',
    'cantidades, precios, descuentos, impuestos y totales', 'matching confirmado', 'contexto operacional', 'Si el PDF y el OCR difieren',
    'aprendizajes económicos']) {
    assert.ok(INSTRUCCIONES_LABORATORIO_IA.includes(regla), regla)
  }
  assert.equal(VERSIONES_LABORATORIO_IA.instrucciones, 'LABORATORIO_IA_PROMPT_5')
})

test('4. un PDF faltante o inválido bloquea la consulta: ni llamada a la IA ni ejecución guardada', async () => {
  const casos = [
    ['archivo inexistente', { bytes: PDF_A, guardar: false }, undefined, /no existe en el almacenamiento/],
    ['no es un PDF', { bytes: Buffer.from('hola, no soy un PDF') }, undefined, /no es un PDF/],
    ['hash distinto del registrado', { bytes: PDF_A, fila: { pdf_sha256: sha(PDF_B) } }, undefined, /no coincide con el hash/],
    ['sin hash registrado', { bytes: PDF_A, fila: { pdf_sha256: null } }, undefined, /no tiene registrado el hash/],
    ['almacenamiento no configurado', { bytes: PDF_A }, () => crearDocumentStorage({ root: '' }), /no se pudo leer/],
    ['supera 50 MB', { bytes: PDF_A }, () => ({ openReadStream: async () => (async function* () { yield Buffer.alloc(MAXIMO_BYTES_PDF_LABORATORIO + 1) })() }), /supera los 50 MB/],
  ]
  for (const [caso, archivo, crearStorage, mensaje] of casos) {
    const { root, filas } = await almacenamiento([{ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, ...archivo }])
    const solicitudes = []
    const { servicio, directorio } = servicioCon({ root, solicitudes, ...(crearStorage ? { crearStorage } : {}) })
    await assert.rejects(servicio.interpretarIntegral3(parametros({ filas })), (error) => {
      assert.equal(error.status, 422, caso)
      assert.equal(error.code, 'PDF_NO_DISPONIBLE', caso)
      assert.match(error.message, /El PDF original del documento no está disponible; la consulta PDF \+ JSON no se ejecutó/, caso)
      assert.match(error.message, mensaje, caso)
      return true
    })
    assert.equal(solicitudes.length, 0, `${caso}: no se consulta sólo con el JSON`)
    assert.deepEqual(archivosDe(directorio), [], `${caso}: ninguna ejecución`)
  }
})

test('5. aislamiento multiempresa: el PDF se lee sólo del almacenamiento de la empresa autenticada', async () => {
  // Mismo documento y misma clave en las dos bases; el PDF sólo existe en el almacenamiento de A.
  const { root, filas } = await almacenamiento([
    { empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A },
    { empresaId: EMPRESA_B, documentoId: DOCUMENTO_ID, bytes: PDF_A, guardar: false },
  ])
  assert.ok(archivosDe(root).every((nombre) => nombre.startsWith(EMPRESA_A)), 'cada empresa en su propio directorio')
  const solicitudes = []
  const { servicio } = servicioCon({ root, solicitudes })
  await assert.rejects(servicio.interpretarIntegral3(parametros({ filas, empresaId: EMPRESA_B })), { status: 422, code: 'PDF_NO_DISPONIBLE' })
  assert.equal(solicitudes.length, 0, 'B nunca recibe el PDF de A')

  // Cada empresa con su propio PDF para el mismo documento: cada consulta lleva el suyo.
  const propios = await almacenamiento([
    { empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A },
    { empresaId: EMPRESA_B, documentoId: DOCUMENTO_ID, bytes: PDF_B },
  ])
  const otras = []
  const conPropios = servicioCon({ root: propios.root, solicitudes: otras }).servicio
  await conPropios.interpretarIntegral3(parametros({ filas: propios.filas, empresaId: EMPRESA_B }))
  assert.ok(pdfEnviado(otras[0]).equals(PDF_B))
  assert.deepEqual(await conPropios.listarEjecuciones({ db: baseDe(EMPRESA_A, propios.filas), id: DOCUMENTO_ID, empresaId: EMPRESA_A }), [],
    'las ejecuciones de B no se ven desde A')

  // Un documento que no existe en la base de la empresa no se lee.
  await assert.rejects(conPropios.interpretarIntegral3(parametros({ filas: propios.filas, empresaId: EMPRESA_A, id: OTRO_DOCUMENTO })), { status: 404 })
  assert.equal(otras.length, 1)
})

test('6. la persistencia registra la modalidad PDF_JSON y el hash del PDF, sin copiar el PDF', async () => {
  const { root, filas } = await almacenamiento([{ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A }])
  const registros = []
  const { servicio, directorio } = servicioCon({ root, registros })
  const resultado = await servicio.interpretarIntegral3(parametros({ filas }))
  const [archivo] = archivosDe(directorio)
  const texto = readFileSync(join(directorio, archivo), 'utf8')
  const registro = JSON.parse(texto)
  const esperado = {
    nombre: `factura-${DOCUMENTO_ID.slice(0, 4)}.pdf`, sha256: sha(PDF_A), paginas: 1, tamanoBytes: PDF_A.length, mecanismo: 'INPUT_FILE_BASE64', detalle: 'high',
  }
  assert.equal(registro.modalidadEntrada, 'PDF_JSON')
  assert.deepEqual(registro.pdfEnviado, esperado)
  assert.equal(registro.documento.pdf.sha256, sha(PDF_A))
  assert.deepEqual([registro.configuracion.modelo, registro.metricas.modelo, registro.metricas.tokens.entrada], ['gpt-6-astra', 'gpt-6-astra', 5000])
  assert.ok(registro.respuestaOriginal.texto.length > 0 && registro.verificacion != null)
  for (const fuente of [texto, JSON.stringify(registros)]) {
    assert.equal(fuente.includes(PDF_A.toString('base64').slice(0, 200)), false, 'el PDF no se copia al archivo ni a los logs')
    assert.equal(fuente.includes('factura A factura A'), false)
  }
  assert.deepEqual([resultado.modalidadEntrada, resultado.pdfEnviado], ['PDF_JSON', esperado])
  const db = baseDe(EMPRESA_A, filas)
  const [resumen] = await servicio.listarEjecuciones({ db, id: DOCUMENTO_ID, empresaId: EMPRESA_A })
  assert.equal(resumen.modalidadEntrada, 'PDF_JSON')
  const recuperada = await servicio.obtenerEjecucion({ db, id: DOCUMENTO_ID, empresaId: EMPRESA_A, ejecucionId: resultado.ejecucionId })
  assert.deepEqual([recuperada.modalidadEntrada, recuperada.pdfEnviado], ['PDF_JSON', esperado])
})

test('7. el contrato económico y el verificador no cambian', async () => {
  const { root, filas } = await almacenamiento([{ empresaId: EMPRESA_A, documentoId: DOCUMENTO_ID, bytes: PDF_A }])
  const solicitudes = []
  const resultado = await servicioCon({ root, solicitudes }).servicio.interpretarIntegral3(parametros({ filas }))
  assert.deepEqual(solicitudes[0].text, {
    format: { type: 'json_schema', name: NOMBRE_ESQUEMA_LABORATORIO_IA, strict: true, schema: ESQUEMA_RESPUESTA_LABORATORIO_IA },
  })
  assert.deepEqual([VERSIONES_LABORATORIO_IA.entrada, VERSIONES_LABORATORIO_IA.respuesta, VERSIONES_LABORATORIO_IA.esquema],
    ['LABORATORIO_IA_ENTRADA_1', 'LABORATORIO_IA_INTEGRAL_3', 'laboratorio_ia_interpretacion_integral'])
  // Hash del esquema vigente (INTEGRAL_3: INTEGRAL_2 más derivaciones) y de los anteriores (INTEGRAL_2 e
  // INTEGRAL_1), que se conservan idénticos a los que usaron las ejecuciones históricas.
  assert.equal(VERSIONES_LABORATORIO_IA.esquemaSha256, 'eb2819cb3617c286ff44e85fb963bba2dd8ab722272faa0cc82417fa98cbdfc6')
  assert.equal(createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO)).digest('hex'),
    'ea8e9849076228899363087f52a568292b5ede4b972c9983eb8218d829ff7440')
  assert.equal(createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_LABORATORIO_IA_ANTERIOR)).digest('hex'),
    '8570380f5a7bc368dbf0a47f191939faae1694aabf815ccafd036188b9ede939')
  assert.doesNotMatch(JSON.stringify(ESQUEMA_RESPUESTA_LABORATORIO_IA), /pdf/i)
  // La verificación SES es la misma función, sobre la misma entrada JSON y sin ver el PDF.
  assert.deepEqual(resultado.verificacion, verificarInterpretacionLaboratorioIa({ entrada: resultado.entrada, respuesta: respuestaCorrecta() }))
  assert.equal(resultado.verificacion.estado, 'SIN_DISCREPANCIAS')
  assert.equal(resultado.derivaciones, null, 'una respuesta sin derivaciones no tiene análisis')
})
