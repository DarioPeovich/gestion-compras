import OpenAI from 'openai'

import { preciosLaboratorio2 } from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIDocumentosConfig, obtenerReintentosOcrLiviano } from '../config/openaiDocumentosConfig.js'
import { adaptarOcrLivianoADocumentoV2 } from '../domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import {
  HUELLA_ESQUEMA_OCR_LIVIANO, HUELLA_INSTRUCCIONES_OCR_LIVIANO, MODELO_OCR_LIVIANO, RAZONAMIENTO_OCR_LIVIANO, VERSION_OCR_LIVIANO,
  construirSolicitudOcrLiviano, estimarCostoUsd, extraerUso, validarEstructuraOcrLiviano,
} from '../domain/ocrLiviano/contratoOcrLiviano.js'
import { COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION } from '../schemas/comprasDocumentoV2.schema.js'
import { validarDocumentoComprasOcrInicial } from '../utils/documentoComprasValidator.js'
import { ExtractorDocumentoComprasError, obtenerTextoEstructurado, traducirErrorOpenAI } from './extractorDocumentoCompras.js'

// OCR operativo alternativo: OCR_LIVIANO_2 con gpt-6.1-terra (razonamiento low). UNA inferencia multimodal por documento, extracción
// puramente documental; la interpretación económica corresponde a Laboratorio 2. Mismo contrato de entrada y de salida que el
// extractor actual (`({ pdf }) → { datos, proveedor, modelo, responseId }`), de modo que el resto del circuito no cambia. Se
// selecciona con SES_OCR_MOTOR=LIVIANO_TERRA (ver extractorDocumentoComprasSegunMotor.js); GPT-5.6 Sol nunca se ejecuta como respaldo
// automático. Deja un registro estructurado con modelo, tokens, duración y costo estimado (no facturado).

export const PROVEEDOR_OCR_LIVIANO = 'OPENAI_TERRA_LIVIANO'
export const MAX_BYTES_PDF_OCR_LIVIANO = 30 * 1024 * 1024

const leerStream = async (stream) => {
  const partes = []
  let total = 0
  for await (const parte of stream) {
    const buffer = Buffer.isBuffer(parte) ? parte : Buffer.from(parte)
    total += buffer.length
    if (total > MAX_BYTES_PDF_OCR_LIVIANO) {
      throw new ExtractorDocumentoComprasError('OCR_DOCUMENTO_DEMASIADO_GRANDE', 'El documento excede el tamaño admitido para la extracción', 413)
    }
    partes.push(buffer)
  }
  return Buffer.concat(partes)
}

export const crearExtractorDocumentoComprasLiviano = ({
  obtenerConfig = obtenerOpenAIDocumentosConfig,
  crearCliente = (config) => new OpenAI({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: obtenerReintentosOcrLiviano() }),
  precios = preciosLaboratorio2,
  reloj = () => Date.now(),
  logger = console,
} = {}) => async ({ pdf }) => {
  const config = obtenerConfig()
  if (!config.apiKey) {
    throw new ExtractorDocumentoComprasError('OPENAI_NOT_CONFIGURED', 'La extracción documental no está configurada', 503)
  }

  const registrar = (evento) => {
    try { logger.info?.(JSON.stringify({ evento: 'ocr_documento', motor: 'LIVIANO_TERRA', ...evento })) } catch { /* el registro nunca altera el resultado */ }
  }
  const inicio = reloj()
  try {
    const bytes = await leerStream(pdf)
    if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new ExtractorDocumentoComprasError('OCR_DOCUMENTO_NO_PDF', 'El documento no es un PDF', 422)
    }
    const solicitud = construirSolicitudOcrLiviano({ bytes })
    const cliente = crearCliente(config)
    const response = await cliente.responses.create(solicitud) // única inferencia por documento
    const duracionMs = reloj() - inicio
    const tokens = extraerUso(response?.usage)
    const tarifa = precios(MODELO_OCR_LIVIANO)
    const metricas = {
      motor: 'LIVIANO_TERRA',
      contrato: VERSION_OCR_LIVIANO,
      modelo: response?.model ?? MODELO_OCR_LIVIANO,
      razonamiento: response?.reasoning?.effort ?? RAZONAMIENTO_OCR_LIVIANO,
      duracionMs,
      tokens,
      costoEstimadoUsd: estimarCostoUsd(tokens, tarifa),
      costoFacturadoUsd: null,
      requestId: typeof response?._request_id === 'string' ? response._request_id : null,
    }
    registrar({ resultado: 'respondida', ...metricas, huellaInstrucciones: HUELLA_INSTRUCCIONES_OCR_LIVIANO, huellaEsquema: HUELLA_ESQUEMA_OCR_LIVIANO })

    let json
    try {
      json = JSON.parse(obtenerTextoEstructurado(response))
    } catch (error) {
      if (error instanceof ExtractorDocumentoComprasError) throw error
      throw new ExtractorDocumentoComprasError('OPENAI_INVALID_JSON', 'El servicio devolvió una extracción inválida')
    }

    const estructura = validarEstructuraOcrLiviano(json)
    if (!estructura.ok) {
      registrar({ resultado: 'estructura_invalida', errores: estructura.errores.slice(0, 5) })
      throw new ExtractorDocumentoComprasError('OPENAI_INVALID_OUTPUT', 'El servicio devolvió una extracción que no cumple el contrato documental')
    }
    const datos = adaptarOcrLivianoADocumentoV2(json)
    try {
      validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION })
    } catch {
      throw new ExtractorDocumentoComprasError('OPENAI_INVALID_OUTPUT', 'El servicio devolvió una extracción que no cumple el contrato documental')
    }

    return {
      datos,
      proveedor: PROVEEDOR_OCR_LIVIANO,
      modelo: metricas.modelo,
      responseId: response?.id ?? null,
      metricas,
    }
  } catch (error) {
    if (!(error instanceof ExtractorDocumentoComprasError)) registrar({ resultado: 'error', duracionMs: reloj() - inicio })
    throw traducirErrorOpenAI(error)
  }
}
