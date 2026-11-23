import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { consultaLaboratorioIaHabilitada, directorioResultadosLaboratorioIa, preciosLaboratorio2 } from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIIntegralConfig } from '../config/openaiIntegralConfig.js'
import { VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, huellaEsquemaFiscalExperimental1, revisarEstructuraFiscalExperimental1 } from '../domain/laboratorioIa/contratoFiscalCompleto.js'
import {
  ESQUEMA_IMAGEN_DIRECTA, INSTRUCCIONES_IMAGEN_DIRECTA, NOMBRE_ESQUEMA_IMAGEN_DIRECTA, VERSION_INSTRUCCIONES_IMAGEN_DIRECTA, componerRespuestaFiscal,
  huellaEsquemaImagenDirecta, huellaInstruccionesImagenDirecta, validarRespuestaImagenDirecta,
} from '../domain/laboratorioIa/contratoImagenDirecta.js'
import { adaptarOcrLivianoADocumentoV2 } from '../domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { DocumentosComprasError, crearDocumentosComprasService, validarDocumentoId } from './documentosComprasService.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import { crearEjecucionesLaboratorioIaStore } from './laboratorioIaEjecucionesStore.js'
import { estimarCostoUsd } from './laboratorioIaInterpretacionService.js'
import laboratorio2Service from './laboratorio2Service.js'
import laboratorioIaService from './laboratorioIaService.js'

// Laboratorio 2 — recorrido EXPERIMENTAL «imagen directa» (separado del recorrido OCR actual, que no se toca).
//
//   1) interpretarImagen: Terra Low recibe el comprobante ORIGINAL (imagen o PDF), sin OCR previo, sin matching ni Pack Compra, y responde en UNA llamada
//      (sin reintentos) el bloque documental (contrato del OCR liviano) y la interpretación económica y fiscal (contrato fiscal vigente sin articuloSesId).
//      Se conserva el original y la respuesta íntegra. El documento se crea por el mecanismo normal de carga (que convierte la imagen a PDF) y su datos_json se
//      construye DIRECTAMENTE desde la lectura documental de Terra: no se ejecuta ningún OCR.
//   2) componer (después del matching y del Pack Compra, con las pantallas existentes): SES incorpora sólo sus datos internos (articuloSesId) y guarda la
//      ejecución Fiscal completo vigente. No reinterpreta, no recalcula ni corrige ningún valor de Terra (cantidad física incluida). No registra comprobantes.
const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const MODELO = 'gpt-6.1-terra'
const RAZONAMIENTO = 'low'
const MAX_OUTPUT_TOKENS = 32_000
const TIMEOUT_MS = 900_000
export const PROVEEDOR_IMAGEN_DIRECTA = 'OPENAI_TERRA_IMAGEN_DIRECTA'
export const MODALIDAD_ENTRADA_IMAGEN_DIRECTA = 'IMAGEN_DIRECTA'

const JPEG = (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
const PNG = (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
export const detectarComprobante = (bytes) => {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return { tipo: 'PDF', mime: 'application/pdf', extension: 'pdf' }
  if (JPEG(bytes)) return { tipo: 'IMAGEN', mime: 'image/jpeg', extension: 'jpg' }
  if (PNG(bytes)) return { tipo: 'IMAGEN', mime: 'image/png', extension: 'png' }
  return null
}

// Solicitud: sólo el comprobante y una frase fija. Sin OCR, sin artículos SES, sin Pack Compra, sin contexto del proveedor.
export const construirSolicitudImagenDirecta = ({ bytes, formato }) => {
  const dataUrl = `data:${formato.mime};base64,${bytes.toString('base64')}`
  const parte = formato.tipo === 'PDF'
    ? { type: 'input_file', filename: `${sha256(bytes)}.pdf`, file_data: dataUrl, detail: 'high' }
    : { type: 'input_image', image_url: dataUrl, detail: 'high' }
  return {
    model: MODELO,
    reasoning: { effort: RAZONAMIENTO },
    instructions: INSTRUCCIONES_IMAGEN_DIRECTA,
    input: [{ role: 'user', content: [parte, { type: 'input_text', text: 'Interpretá el comprobante adjunto según las instrucciones.' }] }],
    text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_IMAGEN_DIRECTA, strict: true, schema: ESQUEMA_IMAGEN_DIRECTA } },
    max_output_tokens: MAX_OUTPUT_TOKENS,
    store: false,
  }
}
const solicitudRevisable = (solicitud, { sha256: huella, tamanoBytes }) => {
  const copia = structuredClone(solicitud)
  for (const parte of copia.input[0].content) {
    if (parte.file_data != null) parte.file_data = `[PDF en base64: ${tamanoBytes} bytes, sha256 ${huella}]`
    if (parte.image_url != null) parte.image_url = `[imagen en base64: ${tamanoBytes} bytes, sha256 ${huella}]`
  }
  return copia
}

export const crearLaboratorio2ImagenDirectaService = ({
  crearDocumentos = ({ extractor }) => crearDocumentosComprasService({ extraerDocumentoCompras: extractor }),
  contextoService = laboratorioIaService,
  laboratorio2 = laboratorio2Service,
  crearCliente = crearClienteOpenAIContextual,
  obtenerConfig = obtenerOpenAIIntegralConfig,
  consultaHabilitada = consultaLaboratorioIaHabilitada,
  precios = preciosLaboratorio2,
  leerArchivo = readFile,
  directorio = () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2-imagen-directa'),
  ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  ahora = () => Date.now(),
} = {}) => {
  const carpeta = (empresaId, documentoId) => join(directorio(), empresaId, validarDocumentoId(documentoId))
  const archivoInterpretacion = (empresaId, documentoId) => join(carpeta(empresaId, documentoId), 'interpretacion.json')

  const cargarInterpretacion = async ({ empresaId, id }) => {
    try {
      return JSON.parse(await readFile(archivoInterpretacion(empresaId, id), 'utf8'))
    } catch {
      throw new DocumentosComprasError('El documento no tiene una interpretación de imagen directa guardada', 404, 'IMAGEN_DIRECTA_SIN_INTERPRETACION')
    }
  }

  // ── Intentos: la respuesta de Terra (ya paga) se guarda de forma durable EN CUANTO LLEGA, antes de crear el documento. Si el alta falla, el intento queda y se
  // puede continuar con `continuarIntento` SIN volver a llamar a OpenAI. Estados: RESPUESTA_RECIBIDA → DOCUMENTO_CREADO → COMPLETADO (o RESPUESTA_INVALIDA).
  const carpetaIntentos = (empresaId) => join(directorio(), 'intentos', empresaId)
  const carpetaIntento = (empresaId, intentoId) => {
    if (!/^[0-9TZ-]+-[0-9a-f]{8}$/.test(String(intentoId ?? ''))) throw new DocumentosComprasError('El identificador del intento no es válido', 400, 'IMAGEN_DIRECTA_INTENTO_INVALIDO')
    return join(carpetaIntentos(empresaId), intentoId)
  }
  const leerIntento = async ({ empresaId, intentoId }) => {
    try {
      return JSON.parse(await readFile(join(carpetaIntento(empresaId, intentoId), 'intento.json'), 'utf8'))
    } catch (error) {
      if (error instanceof DocumentosComprasError) throw error
      throw new DocumentosComprasError('No existe ese intento de imagen directa', 404, 'IMAGEN_DIRECTA_INTENTO_NO_ENCONTRADO')
    }
  }
  const escribirIntento = (empresaId, intento) => writeFile(join(carpetaIntento(empresaId, intento.intentoId), 'intento.json'), `${JSON.stringify(intento, null, 2)}\n`)

  const listarIntentos = async ({ empresaId }) => {
    let nombres = []
    try { nombres = await readdir(carpetaIntentos(empresaId)) } catch { return [] }
    const intentos = []
    for (const nombre of nombres.sort()) {
      try {
        const intento = await leerIntento({ empresaId, intentoId: nombre })
        intentos.push({ intentoId: intento.intentoId, estado: intento.estado, creadoEn: intento.creadoEn, documentoId: intento.documentoId ?? null, original: intento.original, errorAlta: intento.errorAlta ?? null })
      } catch { /* una carpeta ajena no es un intento */ }
    }
    return intentos
  }

  // Alta del documento por el mecanismo normal de carga (convierte la imagen a PDF) y datos_json desde la lectura documental de Terra: sin OCR. Idempotente:
  // si el documento ya se creó en un intento anterior, no se crea otro; si ya tiene datos_json, la extracción lo reconoce.
  const completarAlta = async ({ db, empresaId, usuarioId, intento, bytes }) => {
    const respuesta = intento.respuestaOriginal.json
    const datos = adaptarOcrLivianoADocumentoV2(respuesta.documento)
    const metricas = intento.metricas
    const servicio = crearDocumentos({
      extractor: async () => ({ datos, proveedor: PROVEEDOR_IMAGEN_DIRECTA, modelo: metricas.modeloUtilizado ?? MODELO, responseId: intento.respuestaId ?? null, metricas }),
    })
    try {
      if (intento.documentoId == null) {
        const extension = detectarComprobante(bytes)?.extension ?? 'bin'
        const temporal = join(await mkdtemp(join(tmpdir(), 'imagen-directa-')), `comprobante.${extension}`)
        await writeFile(temporal, bytes)
        try {
          const documento = await servicio.crearDocumento({ db, empresaId, usuarioId, file: { path: temporal, originalname: intento.original.nombre ?? `comprobante.${extension}`, mimetype: intento.original.mime } })
          intento.documentoId = documento.id
        } finally {
          await rm(dirname(temporal), { recursive: true, force: true }).catch(() => {})
        }
        intento.estado = 'DOCUMENTO_CREADO'
        await escribirIntento(empresaId, intento)
      }
      const extraccion = await servicio.extraerPendiente({ db, empresaId, usuarioId, id: intento.documentoId })
      const { documento: guardado } = await contextoService.obtenerContexto({ db, id: intento.documentoId })
      // Se conserva la interpretación junto al documento (el original ya está en el intento).
      const destino = carpeta(empresaId, intento.documentoId)
      await mkdir(destino, { recursive: true })
      const interpretacion = {
        version: 'LABORATORIO_2_IMAGEN_DIRECTA_1',
        creadaEn: intento.creadoEn,
        empresaId,
        intentoId: intento.intentoId,
        documentoId: intento.documentoId,
        documentoPdfSha256: guardado.pdfSha256 ?? null,
        original: intento.original,
        versiones: intento.versiones,
        solicitud: intento.solicitud,
        respuestaOriginal: intento.respuestaOriginal,
        respuestaId: intento.respuestaId ?? null,
        metricas,
      }
      await writeFile(archivoInterpretacion(empresaId, intento.documentoId), `${JSON.stringify(interpretacion, null, 2)}\n`)
      await writeFile(join(destino, `original.${detectarComprobante(bytes)?.extension ?? 'bin'}`), bytes)
      intento.estado = 'COMPLETADO'
      intento.errorAlta = null
      await escribirIntento(empresaId, intento)
      return { documentoId: intento.documentoId, intentoId: intento.intentoId, original: intento.original, metricas, renglones: respuesta.documento.renglones.length, extraccion: { reutilizado: extraccion.reutilizado, ocrProveedor: extraccion.documento?.ocrProveedor ?? null } }
    } catch (error) {
      intento.errorAlta = { mensaje: String(error?.message ?? error), codigo: error?.code ?? null, en: new Date(ahora()).toISOString() }
      await escribirIntento(empresaId, intento).catch(() => {})
      throw new DocumentosComprasError(
        `La respuesta de Terra quedó guardada (intento ${intento.intentoId}) pero el alta del documento falló: ${intento.errorAlta.mensaje}. Se puede continuar sin repetir la llamada a OpenAI.`,
        error?.status ?? 500,
        'IMAGEN_DIRECTA_ALTA_FALLIDA',
      )
    }
  }

  // Paso 1: una llamada a Terra con el original; la respuesta se guarda de inmediato; después el alta del documento.
  const interpretarImagen = async ({ db, empresaId, usuarioId, file }) => {
    if (consultaHabilitada() !== true) throw new DocumentosComprasError('La consulta a la IA del laboratorio no está habilitada en el servidor', 403)
    if (file?.path == null) throw new DocumentosComprasError('Debe adjuntar un único archivo en el campo archivo', 400)
    const bytes = await leerArchivo(file.path)
    const formato = detectarComprobante(bytes)
    if (formato == null) throw new DocumentosComprasError('El archivo no es un PDF, JPEG ni PNG', 400, 'IMAGEN_DIRECTA_FORMATO')
    const original = { sha256: sha256(bytes), tamanoBytes: bytes.length, mime: formato.mime, nombre: file.originalname ?? null }
    const solicitud = construirSolicitudImagenDirecta({ bytes, formato })
    const revisable = solicitudRevisable(solicitud, original)

    // UNA llamada, sin reintentos. Si la llamada falla no hay respuesta que conservar ni documento que crear.
    const config = obtenerConfig()
    if (!config.apiKey) throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La IA no está configurada', 503)
    const cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: TIMEOUT_MS, transporteTimeoutMs: TIMEOUT_MS + 60_000 })
    const inicio = ahora()
    let response
    try {
      response = await cliente.responses.create(solicitud)
    } catch (error) {
      throw traducirErrorOpenAI(error)
    } finally {
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
    const duracionMs = ahora() - inicio
    const texto = obtenerTextoEstructurado(response)
    let json = null
    try { json = JSON.parse(texto) } catch { json = null }
    const validacion = validarRespuestaImagenDirecta(json)
    const usage = response?.usage ?? null
    const tokens = {
      entrada: usage?.input_tokens ?? null, salida: usage?.output_tokens ?? null, razonamiento: usage?.output_tokens_details?.reasoning_tokens ?? null, total: usage?.total_tokens ?? null,
    }
    const tarifa = precios(MODELO)
    const estimadoUsd = estimarCostoUsd(tokens, tarifa)
    const metricas = {
      modeloSolicitado: MODELO,
      modeloUtilizado: response?.model ?? null,
      razonamientoSolicitado: RAZONAMIENTO,
      razonamientoUtilizado: response?.reasoning?.effort ?? null,
      duracionMs,
      tokens,
      costoEstimadoUsd: estimadoUsd,
      costo: { estimadoUsd, facturadoUsd: null, tarifaUsdPorMillon: tarifa, nota: 'Estimado con la tarifa configurada; no es el costo facturado.' },
    }

    // GUARDADO DURABLE inmediato: original, solicitud reproducible, respuesta íntegra (válida o no), métricas y huellas, ANTES de crear el documento.
    const creadoEn = new Date(ahora()).toISOString()
    const intento = {
      version: 'LABORATORIO_2_IMAGEN_DIRECTA_INTENTO_1',
      intentoId: `${creadoEn.replace(/[:.]/g, '-')}-${original.sha256.slice(0, 8)}`,
      creadoEn,
      empresaId,
      estado: validacion.valida ? 'RESPUESTA_RECIBIDA' : 'RESPUESTA_INVALIDA',
      errores: validacion.valida ? [] : validacion.errores,
      documentoId: null,
      original,
      versiones: {
        instrucciones: VERSION_INSTRUCCIONES_IMAGEN_DIRECTA, instruccionesSha256: huellaInstruccionesImagenDirecta(),
        esquema: NOMBRE_ESQUEMA_IMAGEN_DIRECTA, esquemaSha256: huellaEsquemaImagenDirecta(),
      },
      solicitud: revisable,
      respuestaOriginal: { texto, json },
      respuestaId: response?.id ?? null,
      metricas,
      errorAlta: null,
    }
    await mkdir(carpetaIntento(empresaId, intento.intentoId), { recursive: true })
    await writeFile(join(carpetaIntento(empresaId, intento.intentoId), `original.${formato.extension}`), bytes, { flag: 'wx' })
    await writeFile(join(carpetaIntento(empresaId, intento.intentoId), 'intento.json'), `${JSON.stringify(intento, null, 2)}\n`, { flag: 'wx' })
    if (!validacion.valida) {
      throw new DocumentosComprasError(`La respuesta de Terra no cumple el contrato de imagen directa (guardada en el intento ${intento.intentoId}): ${validacion.errores.slice(0, 3).join('; ')}`, 502, 'IMAGEN_DIRECTA_RESPUESTA_INVALIDA')
    }
    return completarAlta({ db, empresaId, usuarioId, intento, bytes })
  }

  // Recuperación: continúa un intento cuya alta falló, con la respuesta ya guardada y SIN llamar a OpenAI.
  const continuarIntento = async ({ db, empresaId, usuarioId, intentoId }) => {
    const intento = await leerIntento({ empresaId, intentoId })
    if (intento.estado === 'RESPUESTA_INVALIDA') throw new DocumentosComprasError('La respuesta guardada de ese intento no cumple el contrato: no se puede continuar', 409, 'IMAGEN_DIRECTA_INTENTO_INVALIDO')
    const nombres = await readdir(carpetaIntento(empresaId, intentoId))
    const archivoOriginal = nombres.find((nombre) => nombre.startsWith('original.'))
    if (archivoOriginal == null) throw new DocumentosComprasError('El intento no conserva el archivo original', 409, 'IMAGEN_DIRECTA_INTENTO_SIN_ORIGINAL')
    const bytes = await leerArchivo(join(carpetaIntento(empresaId, intentoId), archivoOriginal))
    if (sha256(bytes) !== intento.original.sha256) throw new DocumentosComprasError('El original guardado no coincide con la huella del intento', 409, 'IMAGEN_DIRECTA_INTENTO_ORIGINAL_ALTERADO')
    return completarAlta({ db, empresaId, usuarioId, intento, bytes })
  }

  const estado = async ({ empresaId, id }) => {
    try {
      const interpretacion = await cargarInterpretacion({ empresaId, id })
      return { disponible: true, creadaEn: interpretacion.creadaEn, original: interpretacion.original, versiones: interpretacion.versiones, metricas: interpretacion.metricas, renglones: interpretacion.respuestaOriginal.json.documento.renglones.length }
    } catch (error) {
      if (error?.code === 'IMAGEN_DIRECTA_SIN_INTERPRETACION') return { disponible: false }
      throw error
    }
  }

  // Paso 2: tras el matching y el Pack Compra confirmados, SES arma la entrada con su flujo habitual (a partir del documento construido desde Terra), incorpora
  // sólo el articuloSesId y guarda la ejecución Fiscal completo vigente.
  const componer = async ({ db, id, empresaId, usuarioId, windevApiUrl }) => {
    const interpretacion = await cargarInterpretacion({ empresaId, id })
    const preparacion = await laboratorio2.preparar({ db, id, empresaId, windevApiUrl })
    if (preparacion.preparada !== true) {
      const detalle = preparacion.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea == null ? 'documento' : `renglón ${numeroLinea}`}: ${codigo}`).join('; ')
      throw new DocumentosComprasError(`El matching o el Pack Compra no están confirmados (${detalle}); la interpretación no se compuso`, 422, 'LABO2_ENTRADA_NO_PREPARADA')
    }
    const { entrada } = preparacion
    const contexto = await contextoService.obtenerContexto({ db, id })
    const { documento } = contexto
    if (documento.pdfSha256?.toLowerCase() !== String(interpretacion.documentoPdfSha256 ?? '').toLowerCase()) {
      throw new DocumentosComprasError('El PDF del documento no corresponde a la interpretación de imagen directa guardada', 409, 'IMAGEN_DIRECTA_PDF_DISTINTO')
    }
    const respuesta = interpretacion.respuestaOriginal.json
    if (entrada.observadoEnDocumento?.renglones?.length !== respuesta.documento.renglones.length) {
      throw new DocumentosComprasError('El documento ya no coincide con la lectura documental de Terra', 409, 'IMAGEN_DIRECTA_DOCUMENTO_MODIFICADO')
    }
    const articulos = new Map(entrada.confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId]))
    const compuesta = componerRespuestaFiscal({ respuesta, articulosPorRenglon: articulos })
    const estructura = revisarEstructuraFiscalExperimental1({ json: compuesta, entrada })
    const huellaEsquemaFiscal = huellaEsquemaFiscalExperimental1()
    const iniciada = await ejecuciones.crear({
      empresaId,
      usuarioId,
      documento: {
        id: documento.id,
        estado: documento.estado,
        versionOcr: documento.versionOcr,
        comprobante: documento.comprobante,
        proveedorId: documento.proveedor.id,
        proveedorImpreso: { razonSocial: documento.proveedor.razonSocialImpresa, cuit: documento.proveedor.cuitImpreso },
        pdf: { nombre: documento.pdfNombreOriginal ?? null, sha256: documento.pdfSha256 ?? null, paginas: documento.pdfPaginas ?? null },
      },
      contenido: {
        tipo: 'LABORATORIO_2',
        configuracion: { model: MODELO, reasoningEffort: RAZONAMIENTO, maxOutputTokens: MAX_OUTPUT_TOKENS, store: false },
        versiones: {
          instrucciones: VERSION_INSTRUCCIONES_IMAGEN_DIRECTA,
          instruccionesSha256: interpretacion.versiones.instruccionesSha256,
          esquema: VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1,
          esquemaSha256: huellaEsquemaFiscal,
          esquemaTerra: interpretacion.versiones.esquema,
          esquemaTerraSha256: interpretacion.versiones.esquemaSha256,
          pdfSha256: documento.pdfSha256 ?? null,
          imagenOriginalSha256: interpretacion.original.sha256,
          origenEntrada: 'POSTERIOR_A_LA_INTERPRETACION',
        },
        solicitud: interpretacion.solicitud,
        modalidadEntrada: MODALIDAD_ENTRADA_IMAGEN_DIRECTA,
        pdfEnviado: { nombre: interpretacion.original.nombre, sha256: interpretacion.original.sha256, tamanoBytes: interpretacion.original.tamanoBytes, mecanismo: 'ORIGINAL_DIRECTO', detalle: interpretacion.original.mime },
        matching: entrada.confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId, packCompraConfirmadoRevision }) => ({ numeroLinea, articuloSesId, packCompraConfirmadoRevision })),
        contextoComercial: null,
        entrada,
        estructura: null,
        evaluacionOperador: null,
      },
    })
    const actualizada = await ejecuciones.actualizar({
      empresaId,
      documentoId: documento.id,
      ejecucionId: iniciada.ejecucionId,
      cambios: () => ({
        estado: 'COMPLETADA',
        respuestaOriginal: { texto: JSON.stringify(compuesta), json: compuesta },
        respuestaProveedor: { id: interpretacion.respuestaId ?? null, modelo: interpretacion.metricas.modeloUtilizado, razonamiento: interpretacion.metricas.razonamientoUtilizado },
        metricas: interpretacion.metricas,
        estructura,
      }),
    })
    return { ejecucionId: actualizada.ejecucionId, estado: actualizada.estado, estructura: { valida: estructura.valida, errores: estructura.errores }, metricas: interpretacion.metricas }
  }

  return { interpretarImagen, continuarIntento, listarIntentos, componer, estado }
}

const laboratorio2ImagenDirectaService = crearLaboratorio2ImagenDirectaService()
export default laboratorio2ImagenDirectaService
