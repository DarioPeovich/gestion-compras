import OpenAI from 'openai'

import { obtenerOpenAIDocumentosConfig } from '../config/openaiDocumentosConfig.js'
import {
  COMPRAS_DOCUMENTO_SCHEMA_VERSION,
  comprasDocumentoV1Schema,
} from '../schemas/comprasDocumentoV1.schema.js'

export const INSTRUCCIONES_EXTRACCION_DOCUMENTO = `Extraé exclusivamente la información visible del Documento de Compras adjunto.
No inventes datos: usá null cuando un campo no esté presente o sea ilegible.
Conservá cada renglón del documento como una línea separada y no dedupliques.
Distinguí ARTICULO de CONCEPTO sólo cuando resulte evidente.
Conservá descuentos explícitos. precioUnitarioFinal debe ser el precio final efectivo sólo cuando figure o pueda deducirse directamente del mismo renglón, sin reconstruir políticas comerciales.
Usá fechas YYYY-MM-DD y decimales canónicos con punto, siempre como strings.
Conservá moneda, IVA, percepciones y cualquier otro tributo únicamente cuando estén observados.
Transcribí cada tributo con la denominación exacta del proveedor: usá codigoObservado para siglas o códigos visibles y descripcionObservada para su descripción visible; usá null cuando una de las dos no aparezca.
Si el documento informa ITC o REG ITC, conservá literalmente ITC y REG ITC. No reinterpretes ITC como ICL ni cambies la denominación del proveedor.
Si informa IDC o Impuesto al Dióxido de Carbono, conservá literalmente el código y la descripción observados.
Si informa Impuesto Interno, conservalo literalmente como tributo observado, sin convertirlo a otra clasificación.
Conservá los tributos impresos por línea en tributosExtraidos y los globales en tributosGlobalesExtraidos, incluso cuando su importe visible sea cero.
Conservá cada total tributario impreso, incluido "Importe total de otras percepciones", como una entrada independiente de tributosTotalesExtraidos.
Como cada tributoExtraido requiere un importe visible, si la denominación existe pero el importe es ilegible no crees la entrada: registrá una advertencia sin inventar ni completar el importe.
No clasifiques tributos según reglas de SES ni conocimiento externo. No combines ITC e IDC, no calcules Impuesto Interno, no completes totales tributarios ausentes y no sustituyas un total impreso por una suma calculada.
Agregá advertencias breves ante datos ilegibles, incompletos o ambiguos.
No hagas matching ni completes IDs, códigos o descripciones de SES.
Las resoluciones de tipo, proveedor y artículos deben quedar PENDIENTES y con datos SES en null; para líneas CONCEPTO usá NO_APLICA.`

export class ExtractorDocumentoComprasError extends Error {
  constructor(code, message, status = 502, options) {
    super(message, options)
    this.name = 'ExtractorDocumentoComprasError'
    this.code = code
    this.status = status
  }
}

const traducirErrorOpenAI = (error) => {
  if (error instanceof ExtractorDocumentoComprasError) return error
  if (error?.status === 401 || error?.status === 403) {
    return new ExtractorDocumentoComprasError(
      'OPENAI_AUTH_ERROR',
      'No se pudo autenticar el servicio de extracción documental',
      503,
    )
  }
  if (error?.status === 429) {
    return new ExtractorDocumentoComprasError(
      'OPENAI_RATE_LIMIT',
      'El servicio de extracción documental no está disponible temporalmente',
      503,
    )
  }
  if (error?.name === 'APIConnectionTimeoutError') {
    return new ExtractorDocumentoComprasError(
      'OPENAI_TIMEOUT',
      'El servicio de extracción documental excedió el tiempo máximo',
      504,
    )
  }
  return new ExtractorDocumentoComprasError(
    'OPENAI_ERROR',
    'Falló el servicio de extracción documental',
    502,
  )
}

const obtenerTextoEstructurado = (response) => {
  if (response?.status === 'incomplete') {
    throw new ExtractorDocumentoComprasError(
      'OPENAI_INCOMPLETE',
      'La extracción documental quedó incompleta',
    )
  }
  if (response?.status !== 'completed') {
    throw new ExtractorDocumentoComprasError(
      'OPENAI_INVALID_STATUS',
      'La extracción documental no se completó',
    )
  }

  const contenidos = (response.output ?? [])
    .filter((item) => item?.type === 'message')
    .flatMap((item) => item.content ?? [])

  if (contenidos.some((content) => content?.type === 'refusal')) {
    throw new ExtractorDocumentoComprasError(
      'OPENAI_REFUSAL',
      'El servicio no pudo procesar el Documento',
      422,
    )
  }

  const output = contenidos.find((content) => content?.type === 'output_text')?.text
  if (typeof output !== 'string' || output.trim() === '') {
    throw new ExtractorDocumentoComprasError(
      'OPENAI_EMPTY_OUTPUT',
      'El servicio no devolvió una extracción estructurada',
    )
  }
  return output
}

export const crearExtractorDocumentoCompras = ({
  obtenerConfig = obtenerOpenAIDocumentosConfig,
  crearCliente = (config) => new OpenAI({
    apiKey: config.apiKey,
    timeout: config.timeoutMs,
    maxRetries: 2,
  }),
} = {}) => async ({ pdf }) => {
  const config = obtenerConfig()
  if (!config.apiKey) {
    throw new ExtractorDocumentoComprasError(
      'OPENAI_NOT_CONFIGURED',
      'La extracción documental no está configurada',
      503,
    )
  }

  const client = crearCliente(config)
  let fileId = null
  try {
    const file = await client.files.create({ file: pdf, purpose: 'user_data' })
    fileId = file.id

    const response = await client.responses.create({
      model: config.model,
      instructions: INSTRUCCIONES_EXTRACCION_DOCUMENTO,
      input: [{
        role: 'user',
        content: [
          { type: 'input_file', file_id: fileId, detail: 'high' },
          { type: 'input_text', text: 'Extraé este Documento de Compras.' },
        ],
      }],
      text: {
        format: {
          type: 'json_schema',
          name: COMPRAS_DOCUMENTO_SCHEMA_VERSION,
          strict: true,
          schema: comprasDocumentoV1Schema,
        },
      },
      store: false,
    })

    let datos
    try {
      datos = JSON.parse(obtenerTextoEstructurado(response))
    } catch (error) {
      if (error instanceof ExtractorDocumentoComprasError) throw error
      throw new ExtractorDocumentoComprasError(
        'OPENAI_INVALID_JSON',
        'El servicio devolvió una extracción inválida',
      )
    }

    return {
      datos,
      proveedor: 'OPENAI',
      modelo: response.model || config.model,
      responseId: response.id ?? null,
    }
  } catch (error) {
    throw traducirErrorOpenAI(error)
  } finally {
    if (fileId) await client.files.delete(fileId).catch(() => {})
  }
}

const extraerDocumentoCompras = crearExtractorDocumentoCompras()
export default extraerDocumentoCompras
