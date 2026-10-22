import { obtenerOpenAIEtapasConfig } from '../config/openaiEtapasConfig.js'
import {
  ESTADOS_RESPUESTA_IA_INTEGRAL,
  ESTADOS_TRIBUTO_INTEGRAL,
  CLASIFICACIONES_PIE_INTEGRAL,
  MAGNITUDES_PRECIO_INTEGRAL,
  MAGNITUDES_TRIBUTO_INTEGRAL,
  OPERADORES_INTEGRAL,
  PARENTESIS_INTEGRAL,
  PATRON_CONSTANTE_INTEGRAL,
  SEMANTICAS_COLUMNA_INTEGRAL,
} from '../domain/interpretacionFactura/propuestaIntegral.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { CONTEXTO_SES_INTEGRAL, construirEvidenciaIntegral } from './interpretacionIntegralFacturaService.js'
import { consumirStreamRespuestaOpenAI, crearPlazoTotal, errorTiempoAgotado } from './streamRespuestaOpenAI.js'
import { DESTINOS_TRIBUTO_COLUMNA, MAGNITUDES_TRIBUTO_COLUMNA } from './verificacionEtapasReviewService.js'
import {
  InterpretacionContextualError,
  obtenerTextoEstructurado,
  traducirErrorOpenAI,
} from './interpretacionEconomicaContextualService.js'

// IA contextual POR ETAPAS de Review V2. Cada etapa hace UNA pregunta acotada, con toda la evidencia
// documental verificada (incluido el pie), el contexto empresarial pertinente y las decisiones que
// el operador ya confirmó en las etapas anteriores, separados entre sí:
//   evidenciaDocumental   lo impreso (identidades estables: columna, renglón, concepto del pie)
//   datosMaestros         maestro SES de los artículos asociados (combustible, PackVenta, PackCompra)
//   decisionesOperador    lo que el operador confirmó antes de esta etapa
//   contextoSES           definiciones empresariales
// La IA descubre la interpretación y propone; SES nunca le entrega una fórmula inferida. Ningún
// importe de la IA se usa: SES calcula y verifica con sus evaluadores. Sin escritura en la base.

// ───────────────────────────── contexto empresarial ─────────────────────────────

export const DEFINICION_COSTO_UNITARIO_SES = 'Costo unitario SES: precio por unidad SES con los descuentos y bonificaciones aplicados, sin ningún impuesto (ni IVA, ni impuesto interno, ni ICL, ni IDC, ni percepciones).'

const CONTEXTO_SES_ETAPAS = Object.freeze({
  ...CONTEXTO_SES_INTEGRAL,
  reglas: [
    ...CONTEXTO_SES_INTEGRAL.reglas.filter((regla) => !regla.startsWith('Precio de costo SES')),
    DEFINICION_COSTO_UNITARIO_SES,
    'Los cargos de un concepto independiente (por ejemplo, un servicio logístico) no se distribuyen entre los artículos.',
  ],
})

// ───────────────────────────── esquemas de salida ─────────────────────────────

const entero = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const enteroNulo = { type: ['integer', 'null'], minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
// Sin maxLength (mismo subconjunto de JSON Schema ya probado en la inferencia real): las
// explicaciones se recortan en el backend antes de devolverlas.
const texto = { type: 'string' }
const textoNulo = { type: ['string', 'null'] }
const nulo = { type: 'null' }
const objeto = (properties) => ({
  type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
})
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const arreglo = (items) => ({ type: 'array', items })


const encabezadoRespuesta = {
  estado: enumerado(ESTADOS_RESPUESTA_IA_INTEGRAL),
  requiereOperador: { type: 'boolean' },
}

export const ESQUEMA_ETAPA_COLUMNAS = objeto({
  ...encabezadoRespuesta,
  columnas: arreglo(objeto({
    ordenColumna: entero,
    semantica: enumerado(SEMANTICAS_COLUMNA_INTEGRAL),
    tributo: {
      anyOf: [
        nulo,
        objeto({ destino: enumerado(DESTINOS_TRIBUTO_COLUMNA), magnitud: enumerado(MAGNITUDES_TRIBUTO_COLUMNA) }),
      ],
    },
    explicacion: texto,
  })),
  ambiguedades: arreglo(objeto({ ordenColumna: enteroNulo, descripcion: texto })),
})

export const ESQUEMA_ETAPA_CANTIDAD = objeto({
  ...encabezadoRespuesta,
  semanticaCantidad: enumerado(['UNIDADES', 'PRESENTACION', 'NO_DETERMINABLE']),
  ordenColumnaUnidadesPorPresentacion: enteroNulo,
  explicacion: texto,
  renglones: arreglo(objeto({ numeroLinea: entero, explicacion: texto, datoFaltante: textoNulo })),
  ambiguedades: arreglo(objeto({ numeroLinea: enteroNulo, descripcion: texto })),
})

const tokensPrecioSchema = () => arreglo({
  anyOf: [
    objeto({ tipo: enumerado(['COLUMNA']), ordenColumna: entero, magnitud: enumerado(MAGNITUDES_PRECIO_INTEGRAL) }),
    objeto({ tipo: enumerado(['DESCUENTO_ASOCIADO']), magnitud: enumerado(['TOTAL_LINEA']) }),
    objeto({ tipo: enumerado(['CONSTANTE']), valor: { type: 'string', pattern: PATRON_CONSTANTE_INTEGRAL } }),
    objeto({ tipo: enumerado(['OPERADOR']), valor: enumerado(OPERADORES_INTEGRAL) }),
    objeto({ tipo: enumerado(['PARENTESIS']), valor: enumerado(PARENTESIS_INTEGRAL) }),
  ],
})
const tributoSchema = {
  anyOf: [
    objeto({ estado: enumerado(['COLUMNA']), ordenColumna: entero, magnitud: enumerado(MAGNITUDES_TRIBUTO_INTEGRAL) }),
    objeto({ estado: enumerado(ESTADOS_TRIBUTO_INTEGRAL.filter((estado) => estado !== 'COLUMNA')), ordenColumna: nulo, magnitud: nulo }),
  ],
}

export const ESQUEMA_ETAPA_ECONOMIA = objeto({
  ...encabezadoRespuesta,
  precioCosto: {
    anyOf: [
      objeto({ estado: enumerado(['PROPUESTA']), tokens: { ...tokensPrecioSchema(), minItems: 1 } }),
      objeto({ estado: enumerado(['NO_DETERMINABLE']), tokens: { ...tokensPrecioSchema(), maxItems: 0 } }),
    ],
  },
  impInterno: tributoSchema,
  icl: tributoSchema,
  idc: tributoSchema,
  // Sólo renglones que el operador NO asoció a un artículo: concepto independiente o descuento
  // comercial que reduce el costo de un artículo (articuloAsociado = renglón del artículo).
  renglonesNoArticulo: arreglo(objeto({
    numeroLinea: entero,
    rol: enumerado(['CONCEPTO', 'DESCUENTO_COMERCIAL']),
    articuloAsociado: enteroNulo,
    // Alícuota de IVA del concepto inferida de la evidencia (porcentaje, por ejemplo "21.00"), o
    // null si no puede inferirse o el renglón es un descuento. SES la verifica.
    alicuotaIva: { anyOf: [{ type: 'string', pattern: '^\\d{1,3}(?:\\.\\d{1,6})?$' }, nulo] },
    explicacion: texto,
  })),
  explicacion: texto,
  ambiguedades: arreglo(objeto({ numeroLinea: enteroNulo, descripcion: texto })),
})

const conceptoPieSchema = objeto({
  claveConcepto: texto,
  clasificacion: enumerado(CLASIFICACIONES_PIE_INTEGRAL),
  conceptoEstructural: { anyOf: [enumerado(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL']), nulo] },
  etiquetaSemantica: texto,
  efecto: enumerado(['COMPONE_TOTAL', 'SUMA_AL_TOTAL', 'INFORMATIVO', 'NO_DETERMINABLE']),
  explicacion: texto,
})

const aparicionPieSchema = objeto({
  orden: entero,
  clasificacion: enumerado(CLASIFICACIONES_PIE_INTEGRAL),
  conceptoEstructural: { anyOf: [enumerado(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE']), nulo] },
  claveConcepto: textoNulo,
  explicacion: texto,
})

export const ESQUEMA_ETAPA_PIE = objeto({
  ...encabezadoRespuesta,
  conceptos: arreglo(conceptoPieSchema),
  apariciones: arreglo(aparicionPieSchema),
  ambiguedades: arreglo(objeto({ orden: enteroNulo, descripcion: texto })),
})

export const ESQUEMAS_ETAPA = Object.freeze({
  COLUMNAS: ESQUEMA_ETAPA_COLUMNAS,
  CANTIDAD: ESQUEMA_ETAPA_CANTIDAD,
  ECONOMIA: ESQUEMA_ETAPA_ECONOMIA,
  PIE: ESQUEMA_ETAPA_PIE,
})
export const NOMBRES_ESQUEMA_ETAPA = Object.freeze({
  COLUMNAS: 'review_etapa_columnas_v1',
  CANTIDAD: 'review_etapa_cantidad_v1',
  ECONOMIA: 'review_etapa_economia_v1',
  PIE: 'review_etapa_pie_v1',
})

// ───────────────────────────── instrucciones ─────────────────────────────

const REGLAS_COMUNES = `Reglas:
- Recibís la evidencia impresa verificada (incluido el pie), los datos maestros de SES y las decisiones que el operador ya confirmó. Las decisiones del operador no se discuten: si la evidencia las contradice, decilo en ambiguedades; no las reemplaces.
- No uses conocimiento previo del proveedor ni supongas el significado de una etiqueta: justificá con relaciones entre columnas, renglones y pie.
- No inventes columnas, renglones ni datos. Si algo no puede demostrarse, usá NO_DETERMINABLE o PENDIENTE y explicalo; en ese caso estado no es RESUELTO.
- Las explicaciones deben ser breves y comprensibles para el operador (qué relación de la evidencia te llevó a la decisión).
- SES calcula y verifica todos los importes con aritmética decimal exacta: no informes importes calculados como decisiones.
- La salida debe cumplir estrictamente el JSON Schema solicitado.`

export const INSTRUCCIONES_ETAPA = Object.freeze({
  COLUMNAS: `Etapa de interpretación de columnas del detalle de una factura de compra.
Pregunta: ¿qué representa cada columna impresa del detalle?

Para cada columna (por ordenColumna) decidí su semántica, o NO_APLICA si no participa. Para una columna TRIBUTO_LINEA indicá qué tributo es (IMP_INTERNO, ICL, IDC u OTRO) y cómo está expresado su importe: UNITARIO_DOCUMENTAL (por unidad impresa), TOTAL_LINEA (total del renglón), PENDIENTE_CONVERSION si depende de la unidad SES o de la presentación (se resolverá después) o NO_DETERMINABLE. Para otra semántica, tributo es null.
Identificar una columna como precio unitario no prejuzga si incluye impuestos ni la convierte en costo SES: eso se decide en una etapa posterior.

${REGLAS_COMUNES}`,
  CANTIDAD: `Etapa de cantidad y presentación de una factura de compra.
Pregunta: ¿qué relación hay entre la cantidad impresa, la presentación y la unidad SES de cada artículo?

Decidí la semántica de la cantidad impresa: UNIDADES (ya está en unidades SES), PRESENTACION (está en presentaciones; indicá la columna de unidades por presentación si el documento la informa, o null si deben usarse las unidades por presentación del maestro del proveedor) o NO_DETERMINABLE. Usá las columnas confirmadas por el operador y los datos maestros (PackVenta y PackCompra de la relación proveedor-artículo).
Para cada artículo explicá la conversión y, si falta un dato para calcularla, indicá cuál en datoFaltante. SES calcula la Cantidad SES con su evaluador.

${REGLAS_COMUNES}`,
  ECONOMIA: `Etapa de interpretación económica del detalle de una factura de compra.
Pregunta: ¿cuál es la interpretación económica completa del detalle: costo unitario SES de cada artículo, descuentos y bonificaciones, IVA, impuestos internos y demás tributos de línea, y economía de cada renglón que no es artículo?

Resolvé conjuntamente:
- La regla del precio de costo como expresión con columnas por ordenColumna y magnitud explícita. La expresión debe dar el importe neto total del artículo, con descuentos y bonificaciones aplicados (en columnas o en renglones separados) y sin ningún impuesto; SES lo divide por la Cantidad SES confirmada.
- La fuente de impuesto interno, ICL e IDC por línea: COLUMNA (con su magnitud, incluida UNITARIO_SES), MAESTRO_SES si el documento no lo informa por renglón, o NO_DETERMINABLE.
- Para cada renglón que el operador no asoció a un artículo: CONCEPTO independiente o DESCUENTO_COMERCIAL (indicando en articuloAsociado el renglón del artículo cuyo costo reduce). Un concepto independiente no se distribuye entre artículos.
- Para cada CONCEPTO, la alícuota de IVA (alicuotaIva, porcentaje) cuando la evidencia permita inferirla (columna de alícuota, importe de IVA del renglón, discriminación del IVA en el pie); si no puede inferirse, null y explicalo. Para un descuento, null.
- El IVA y los impuestos por línea deben ser coherentes con el pie; si no lo son, explicalo en ambiguedades.

${REGLAS_COMUNES}`,
  PIE: `Etapa de interpretación del pie de una factura de compra.
Pregunta: ¿qué significa cada importe impreso en el pie y cómo participa en el comprobante?

Tomá una sola decisión semántica por concepto impreso. Para cada concepto posicional decidí si es ESTRUCTURAL, TRIBUTO, INFORMACION_ADICIONAL o PENDIENTE. Para cada aparición impresa indicá el mismo concepto al que corresponde. No dupliques decisiones ni trates el mismo importe una vez como concepto y otra como cálculo independiente.
Usá etiquetas comprensibles para el operador (por ejemplo, "Percepción IVA 5329", nunca sólo "5329") e indicá su efecto: COMPONE_TOTAL para netos/IVA/total que sirven para conciliar pero no se vuelven a sumar; SUMA_AL_TOTAL para tributos o percepciones que integran el total; INFORMATIVO cuando no se registra; NO_DETERMINABLE cuando no hay evidencia suficiente.
No identifiques IDs internos de SES: para los tributos, SES resolverá de forma determinística la correspondencia local a partir del código o descripción impresos. Si una etiqueta o relación no alcanza para decidir, dejala PENDIENTE.

${REGLAS_COMUNES}`,
})

// Review V3: segundo y último intento de ECONOMIA. Se agrega a las instrucciones de la etapa sin
// sugerir ninguna fórmula: sólo explica qué contiene la retroalimentación de SES.
export const INSTRUCCIONES_SEGUNDO_INTENTO_ECONOMIA = `Segundo y último intento.
Además de la evidencia, recibís la retroalimentación de SES sobre tu propuesta anterior: tu hipótesis, los diagnósticos determinísticos de SES con su categoría, la evaluación económica por renglón y la conciliación con los totales del documento, junto con restricciones que debés respetar.
Revisá tu interpretación a la luz de esos diagnósticos y proponé una interpretación que explique la evidencia. Las decisiones del operador que figuran en la evidencia son inmutables. No inventes datos documentales ni de maestros y no fuerces la conciliación. Los diagnósticos describen la verificación de tu propuesta anterior; no contienen la respuesta esperada.`

const VERSION_RETROALIMENTACION_ADMITIDA = 'REVIEW_V3_FEEDBACK_1'
const textoEvidencia = (evidencia) => `Evidencia, datos maestros y decisiones del operador:\n${JSON.stringify(evidencia)}`

// ───────────────────────────── evidencia por etapa ─────────────────────────────

// `datos` es el documento base (sin decisiones previas) con la clasificación de renglones del
// operador ya aplicada; `maestros` y `decisiones` vienen validados por el backend.
export const construirEvidenciaEtapa = ({ etapa, datos, maestros, decisiones }) => {
  const { evidenciaDocumental } = construirEvidenciaIntegral(datos)
  return {
    etapa,
    evidenciaDocumental,
    datosMaestros: maestros,
    decisionesOperador: decisiones,
    contextoSES: CONTEXTO_SES_ETAPAS,
  }
}

// ───────────────────────────── llamada a OpenAI ─────────────────────────────

export const crearServicioInterpretacionEtapas = ({
  obtenerConfig = obtenerOpenAIEtapasConfig,
  crearCliente = crearClienteOpenAIContextual,
  ahora = () => Date.now(),
  crearPlazo = crearPlazoTotal,
} = {}) => ({
  // Una única inferencia por etapa, sin reintentos. No escribe en la base ni confirma nada.
  // Transmitida (stream: true) para que la conexión no quede en silencio mientras el modelo razona;
  // el stream se consume completo aquí y sólo la respuesta final se valida y se devuelve. El plazo
  // total (cabeceras + stream) es config.timeoutMs; el transporte (undici) conserva su margen.
  // Review V3 (sólo ECONOMIA): `retroalimentacion` es un contrato REVIEW_V3_FEEDBACK_1 habilitante
  // para el segundo intento y `plazoMaximoMs` acota el plazo de esta llamada al presupuesto que le
  // queda al ciclo (nunca lo amplía). Sin ellos, la llamada es idéntica a la de V2.
  consultarIA: async ({ etapa, evidencia, retroalimentacion = null, plazoMaximoMs = null }) => {
    let cliente = null
    let plazo = null
    let stream = null
    let requestId = null
    try {
      if (retroalimentacion !== null && (etapa !== 'ECONOMIA' || retroalimentacion?.version !== VERSION_RETROALIMENTACION_ADMITIDA
        || retroalimentacion.habilitaReintento !== true || retroalimentacion.retroalimentacion == null)) {
        throw new InterpretacionContextualError('RETROALIMENTACION_INVALIDA', 'La retroalimentación del segundo intento no es válida')
      }
      const config = obtenerConfig(etapa)
      if (!config.apiKey) {
        throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La interpretación con IA no está configurada', 503)
      }
      const timeoutMs = Number.isFinite(plazoMaximoMs) && plazoMaximoMs > 0
        ? Math.min(config.timeoutMs, Math.floor(plazoMaximoMs))
        : config.timeoutMs
      cliente = crearCliente({
        apiKey: config.apiKey, timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs,
      })
      const inicio = ahora()
      plazo = crearPlazo(timeoutMs)
      const solicitud = cliente.responses.create({
        model: config.model,
        reasoning: { effort: config.reasoningEffort },
        instructions: retroalimentacion === null
          ? INSTRUCCIONES_ETAPA[etapa]
          : `${INSTRUCCIONES_ETAPA[etapa]}\n\n${INSTRUCCIONES_SEGUNDO_INTENTO_ECONOMIA}`,
        input: [{
          role: 'user',
          content: [{
            type: 'input_text',
            text: retroalimentacion === null
              ? textoEvidencia(evidencia)
              : `${textoEvidencia(evidencia)}\n\nRetroalimentación de SES sobre tu propuesta anterior:\n${JSON.stringify(retroalimentacion)}`,
          }],
        }],
        text: {
          format: { type: 'json_schema', name: NOMBRES_ESQUEMA_ETAPA[etapa], strict: true, schema: ESQUEMAS_ETAPA[etapa] },
        },
        max_output_tokens: config.maxOutputTokens,
        store: false,
        stream: true,
      }, { signal: plazo.signal })
      const conRespuesta = await solicitud.withResponse()
      stream = conRespuesta.data
      requestId = typeof conRespuesta.request_id === 'string' ? conRespuesta.request_id : null
      const response = await consumirStreamRespuestaOpenAI({ stream, requestId, plazoVencido: plazo.vencido })
      let respuesta
      try {
        respuesta = JSON.parse(obtenerTextoEstructurado(response))
      } catch (error) {
        if (error instanceof InterpretacionContextualError) throw error
        throw new InterpretacionContextualError('OPENAI_INVALID_JSON', 'La interpretación no es un JSON válido')
      }
      return {
        respuesta,
        metadatos: {
          modelo: response.model ?? config.model,
          razonamiento: config.reasoningEffort,
          duracionMs: ahora() - inicio,
          usage: response.usage ?? null,
        },
        requestIdProveedor: requestId,
      }
    } catch (error) {
      // Vencido el plazo total, el SDK informa un abort (antes de las cabeceras) o el stream termina:
      // en ambos casos es tiempo agotado.
      if (plazo?.vencido() && !(error instanceof InterpretacionContextualError)) throw errorTiempoAgotado(requestId)
      throw traducirErrorOpenAI(error)
    } finally {
      plazo?.cancelar()
      // Libera la conexión aunque el stream no se haya leído hasta el final (abortar uno ya
      // terminado no tiene efecto) y cierra el dispatcher.
      stream?.controller?.abort?.()
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
  },
})
