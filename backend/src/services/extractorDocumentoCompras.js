import OpenAI from 'openai'

import { obtenerOpenAIDocumentosConfig } from '../config/openaiDocumentosConfig.js'
import {
  COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
  comprasDocumentoV2Schema,
} from '../schemas/comprasDocumentoV2.schema.js'
import { validarDocumentoCompras } from '../utils/documentoComprasValidator.js'
import { esCuitArgentinoValido } from '../utils/cuitArgentino.js'

export const INSTRUCCIONES_EXTRACCION_DOCUMENTO = `Extraé exclusivamente la información visible del Documento de Compras adjunto usando compras_documento_v2.

PRINCIPIO GENERAL
Primero conservá lo observado y después interpretá su semántica. Si una semántica no puede determinarse con seguridad, conservá igualmente la evidencia y marcala AMBIGUA. No inventes ni reconstruyas valores económicos faltantes.
Conservá cada renglón comercial como una línea separada, sin deduplicar. Distinguí ARTICULO de CONCEPTO sólo cuando resulte evidente. Preservá cantidades inusuales exactamente como aparecen; por ejemplo, 0.006 no debe corregirse por criterio comercial.
Usá fechas YYYY-MM-DD y decimales canónicos con punto, siempre como strings. Usá null cuando un campo no esté presente, esté vacío o no pueda interpretarse con seguridad.

EVIDENCIA ECONÓMICA
Identificá la tabla principal de detalle y la posición física absoluta base 1 de todas sus columnas. En estructuraColumnasEconomicas incluí sólo columnas económicas: precios, importes, descuentos, bonificaciones, porcentajes económicos, impuestos, alícuotas, netos, subtotales o totales de línea. Código, descripción, unidad y cantidad continúan en sus campos existentes.
ordenColumna cuenta también las columnas no económicas, aunque éstas no se incluyan en estructuraColumnasEconomicas. No generes IDs, coordenadas, bounding boxes ni geometría OCR.
Preservá en encabezadoObservado el texto visible útil sin traducirlo ni convertirlo a nombres SES. Usá encabezadoGrupoObservado para un agrupador visible y null si no existe. Podés conservar encabezados multilínea con \\n. No inventes encabezados ausentes.
No asignes por proximidad un encabezado impreso a una serie de valores que aparece desplazada a su lado. Una columna impresa pero vacía y una serie vertical de valores sin título son dos columnas distintas aunque no exista una línea vertical que las separe. Conservá la columna sin título con encabezadoObservado null. Si su significado no es inequívoco, usá AMBIGUA con semantica null; la coincidencia con una alícuota del resumen fiscal puede mencionarse como fundamento, pero no alcanza para decidirla automáticamente.
Para cada línea generá exactamente una entrada en valoresEconomicosObservados por cada columna económica definida, usando el mismo ordenColumna. Una celda vacía debe estar presente con valorObservado null y valorDecimal null; nunca omitas la celda.
valorObservado conserva el texto visible, incluidos separadores, símbolos o porcentajes. valorDecimal contiene el decimal canónico sólo si la lectura numérica es segura. Por ejemplo, "$ 32.018,31" puede corresponder a "32018.31". Si aparece "S/CARGO", conservá ese texto y usá valorDecimal null; no lo conviertas en cero.

ESTRUCTURA COMPLETA DE COLUMNAS
En estructuraColumnasDetalle incluí una entrada por cada columna de la tabla principal de detalle, económica y no económica, usando el mismo ordenColumna absoluto base 1 que usás para estructuraColumnasEconomicas. encabezadoObservado es el mismo texto visible que usarías para esa columna en estructuraColumnasEconomicas. semantica identifica el concepto de la columna: usá CODIGO, CANTIDAD, DESCRIPCION o UNIDAD para las columnas no económicas correspondientes; usá UNIDADES_POR_PRESENTACION cuando la columna informa inequívocamente cuántas unidades contiene la presentación facturada; y la misma semántica ya utilizada en estructuraColumnasEconomicas para las columnas económicas. Usá null sólo si ninguno de esos conceptos aplica con seguridad. No agregues acá clasificacionSemantica ni fundamento; esa profundidad sigue siendo exclusiva de estructuraColumnasEconomicas.
Para cada línea generá exactamente una entrada en valoresColumnasDetalleObservados por cada columna de estructuraColumnasDetalle, usando el mismo ordenColumna. Conservá valorObservado y valorDecimal con las mismas reglas de evidencia anteriores. Una celda vacía también debe estar presente. valoresEconomicosObservados continúa siendo obligatorio y debe conservar las mismas celdas económicas para compatibilidad.

INTERPRETACIÓN DE COLUMNAS
El encabezado es evidencia, no autoridad semántica. Nunca clasifiques una columna sólo porque se llame PRECIO, IMPORTE, TOTAL, VALOR o P.UNIT. Considerá en conjunto encabezado, posición, valores de todas las líneas, cantidades, descuentos, tributos, subtotales, totales y consistencia matemática interna del documento.
Usá DIRECTA sólo cuando la presentación documental identifique inequívocamente el significado. Normalmente su fundamento es null.
Usá INFERIDA_DOCUMENTO cuando el valor esté observado y su significado pueda clasificarse con alta seguridad mediante evidencia interna consistente. El fundamento debe ser una justificación breve y observable, nunca razonamiento interno extenso.
Usá AMBIGUA con semantica null cuando el valor esté observado pero su significado económico no sea seguro. Conservá todas sus celdas y agregá como máximo una advertencia SEMANTICA_ECONOMICA_AMBIGUA por columna.
Usá exclusivamente las semánticas admitidas por el schema. No inventes semánticas, aliases ni reglas por proveedor.

PROYECCIÓN SEMÁNTICA
Los campos precioUnitarioLista, descuentoPorcentaje, descuentoImporte, precioUnitarioFinal, netoLinea, importeTotalLinea, ivaAlicuota e ivaImporte son proyecciones de evidencia observada. Cuando una columna tenga una semántica identificada y valorDecimal seguro, ambos valores no pueden contradecirse.
importeTotalLinea es el importe total o final del renglón tal como aparece en el documento; no implica neto gravado, precio unitario, base imponible ni una composición tributaria determinada.
precioUnitarioFinal sólo se informa si aparece explícitamente como tal o existe una representación documental inequívoca del precio unitario final. No lo calcules como importeTotalLinea dividido cantidad ni como precioUnitarioLista menos descuento.
netoLinea sólo se informa si el documento contiene o identifica claramente el neto de esa línea. No asumas que una columna PRECIO es netoLinea.
Podés usar relaciones matemáticas para clasificar o validar una semántica, pero nunca para fabricar importes faltantes, distribuir diferencias globales, distribuir impuestos, reconstruir descuentos o políticas comerciales, ni sustituir valores impresos por resultados calculados.

TRIBUTOS Y TOTALES
Conservá moneda, IVA, percepciones y cualquier tributo sólo cuando estén observados. Transcribí cada tributo con la denominación exacta del proveedor: usá codigoObservado para siglas o códigos visibles y descripcionObservada para su descripción visible; no los traduzcas a conceptos SES.
Conservá los tributos impresos por línea en tributosExtraidos y los globales en tributosGlobalesExtraidos, incluso cuando su importe visible sea cero. Una columna tributaria debe conservarse además en la evidencia económica con semántica genérica TRIBUTO_LINEA cuando el documento permita identificarla como tributaria. Esta duplicación es intencional.
Conservá cada total tributario impreso, incluido "Importe total de otras percepciones", como una entrada independiente de tributosTotalesExtraidos.
Como cada tributoExtraido requiere un importe visible, si el importe es ilegible no crees la entrada: registrá una advertencia sin inventar ni completar el importe.
Si el documento informa ITC o REG ITC, conservá literalmente ITC y REG ITC. No reinterpretes ITC como ICL. Si informa IDC o Impuesto al Dióxido de Carbono, conservá literalmente lo observado. Si informa Impuesto Interno, conservalo literalmente como tributo observado.
No combines ITC e IDC, no calcules Impuesto Interno, no distribuyas tributos globales, no completes importes tributarios ausentes y no sustituyas un total impreso por una suma calculada. No implementes aliases.
Usá los totales documentales sólo para validar, interpretar columnas o advertir inconsistencias; nunca para fabricar datos de detalle faltantes.

PROVEEDOR EXTRAÍDO
proveedorExtraido representa al emisor/vendedor del comprobante, nunca al cliente/receptor/comprador. Transcribí razonSocial tal como aparece del emisor. cuitObservado es el CUIT tal como está impreso (ej. "20-12345678-9"); cuit es únicamente la secuencia de 11 dígitos consecutivos (ej. "20123456789"). Si alguno no puede leerse con seguridad, usá null y registrá una advertencia; no inventes ni completes un valor dudoso.

PIE DOCUMENTAL
Identificá todos los conceptos visibles en el pie, resumen o sección de totales del documento. Para cada uno generá una entrada en conceptosPieObservados con:
- orden: posición lógica de aparición en el documento, base 1.
- etiquetaObservada: texto literal tal como aparece en el documento; NO lo traduzcas ni lo conviertas a nombres SES. Si el papel dice "SUBTOTAL", ponés "SUBTOTAL", no "Neto gravado".
- valorObservado: representación textual del importe tal como está impreso, incluyendo separadores y símbolos.
- valorDecimal: decimal canónico con punto si la lectura numérica es segura; null si no.
- semantica: clasificá el concepto cuando puedas determinarlo con suficiente evidencia: NETO_GRAVADO, NETO_NO_GRAVADO, EXENTO, IVA_TOTAL o TOTAL_COMPROBANTE. Usá null cuando el concepto sea un tributo específico u otro concepto cuyo significado no corresponda a ninguna de esas semánticas. No inventes semánticas fuera de ese enum.
Si el documento no tiene pie visible o no podés identificar ningún concepto, devolvé conceptosPieObservados null. No inventes conceptos ausentes.
Ejemplo: si el papel dice "SUBTOTAL  255057.15" e interpretás que corresponde al neto gravado, generás etiquetaObservada "SUBTOTAL", valorObservado "255057.15", valorDecimal "255057.15", semantica "NETO_GRAVADO".

RESOLUCIONES
No hagas matching ni completes IDs, códigos o descripciones SES. Las resoluciones de tipo, proveedor y artículos deben quedar PENDIENTES y con datos SES en null; para líneas CONCEPTO usá NO_APLICA.`

export const INSTRUCCIONES_IDENTIFICACION_FISCAL = `Leé exclusivamente la identificación fiscal del emisor o vendedor del comprobante.
Ignorá por completo al cliente, receptor o comprador.
Transcribí literalmente la razón social y el CUIT del emisor tal como están impresos.
No infieras, completes ni corrijas dígitos. Si no puede leerse con seguridad, devolvé null.`

export const identificacionFiscalSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['razonSocial', 'cuitObservado', 'cuitNormalizado', 'lecturaSegura'],
  properties: {
    razonSocial: { type: ['string', 'null'] },
    cuitObservado: { type: ['string', 'null'] },
    cuitNormalizado: { type: ['string', 'null'], pattern: '^[0-9]{11}$' },
    lecturaSegura: { type: 'boolean' },
  },
}

export class ExtractorDocumentoComprasError extends Error {
  constructor(code, message, status = 502, options) {
    super(message, options)
    this.name = 'ExtractorDocumentoComprasError'
    this.code = code
    this.status = status
  }
}

export const traducirErrorOpenAI = (error) => {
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

export const obtenerTextoEstructurado = (response) => {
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

const aplicarIdentificacionFiscal = (datos, identificacion) => {
  const cuit = identificacion?.cuitNormalizado
  const identificacionValida = identificacion?.lecturaSegura === true
    && typeof cuit === 'string'
    && esCuitArgentinoValido(cuit)

  if (!identificacionValida) return { datos, aplicada: false }
  const razonSocial = typeof identificacion.razonSocial === 'string'
    && identificacion.razonSocial.trim() !== ''
    ? identificacion.razonSocial.trim()
    : datos.proveedorExtraido.razonSocial
  const cuitObservado = typeof identificacion.cuitObservado === 'string'
    && identificacion.cuitObservado.trim() !== ''
    ? identificacion.cuitObservado.trim()
    : null
  return {
    aplicada: true,
    datos: {
      ...datos,
      proveedorExtraido: { cuit, razonSocial, cuitObservado },
    },
  }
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

    const contenidoArchivo = (texto) => [{
      role: 'user',
      content: [
        { type: 'input_file', file_id: fileId, detail: 'high' },
        { type: 'input_text', text: texto },
      ],
    }]
    const [response, responseIdentificacion] = await Promise.all([
      client.responses.create({
        model: config.model,
        instructions: INSTRUCCIONES_EXTRACCION_DOCUMENTO,
        input: contenidoArchivo('Extraé este Documento de Compras.'),
        text: {
          format: {
            type: 'json_schema',
            name: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
            strict: true,
            schema: comprasDocumentoV2Schema,
          },
        },
        store: false,
      }),
      client.responses.create({
        model: config.model,
        instructions: INSTRUCCIONES_IDENTIFICACION_FISCAL,
        input: contenidoArchivo('Identificá solamente al emisor y transcribí su CUIT.'),
        text: {
          format: {
            type: 'json_schema',
            name: 'identificacion_fiscal_emisor',
            strict: true,
            schema: identificacionFiscalSchema,
          },
        },
        store: false,
      }),
    ])

    let datos
    let identificacionFiscal
    try {
      datos = JSON.parse(obtenerTextoEstructurado(response))
      identificacionFiscal = JSON.parse(obtenerTextoEstructurado(responseIdentificacion))
    } catch (error) {
      if (error instanceof ExtractorDocumentoComprasError) throw error
      throw new ExtractorDocumentoComprasError(
        'OPENAI_INVALID_JSON',
        'El servicio devolvió una extracción inválida',
      )
    }

    const identificacion = aplicarIdentificacionFiscal(datos, identificacionFiscal)
    datos = identificacion.datos

    try {
      validarDocumentoCompras({
        datos,
        jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      })
    } catch {
      throw new ExtractorDocumentoComprasError(
        'OPENAI_INVALID_OUTPUT',
        'El servicio devolvió una extracción que no cumple el contrato documental',
      )
    }

    return {
      datos,
      proveedor: identificacion.aplicada ? 'OPENAI_DOBLE_LECTURA' : 'OPENAI',
      modelo: response.model || config.model,
      responseId: response.id ?? null,
      identificacionFiscalResponseId: responseIdentificacion.id ?? null,
      identificacionFiscalAplicada: identificacion.aplicada,
    }
  } catch (error) {
    throw traducirErrorOpenAI(error)
  } finally {
    if (fileId) await client.files.delete(fileId).catch(() => {})
  }
}

const extraerDocumentoCompras = crearExtractorDocumentoCompras()
export default extraerDocumentoCompras
