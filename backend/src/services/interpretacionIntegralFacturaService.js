import {
  OPENAI_INTEGRAL_MODEL,
  obtenerOpenAIIntegralConfig,
} from '../config/openaiIntegralConfig.js'
import { conceptosPieDocumento } from '../domain/interpretacionFactura/documento.js'
import {
  AMBITOS_AMBIGUEDAD_INTEGRAL,
  CLASIFICACIONES_PIE_INTEGRAL,
  ESTADOS_RESPUESTA_IA_INTEGRAL,
  ESTADOS_TRIBUTO_INTEGRAL,
  MAGNITUDES_PRECIO_INTEGRAL,
  MAGNITUDES_TRIBUTO_INTEGRAL,
  OPERADORES_INTEGRAL,
  PARENTESIS_INTEGRAL,
  PATRON_CONSTANTE_INTEGRAL,
  ROLES_RENGLON_INTEGRAL,
  SEMANTICAS_CANTIDAD_INTEGRAL,
  SEMANTICAS_COLUMNA_INTEGRAL,
  VERSION_CONTRATO_RESPUESTA_INTEGRAL,
} from '../domain/interpretacionFactura/propuestaIntegral.js'
import { SEMANTICAS_PIE } from '../schemas/comprasDocumentoV2.schema.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import {
  InterpretacionContextualError,
  obtenerTextoEstructurado,
  traducirErrorOpenAI,
} from './interpretacionEconomicaContextualService.js'

// Interpretación INTEGRAL de una Factura V2 con IA (frontera con OpenAI). La IA propone semántica
// de columnas, cantidad, roles y relaciones de renglones, reglas económicas en la gramática actual
// y decisiones del pie, siempre con enums y referencias. No es autoridad de importes: SES verifica,
// proyecta y calcula todo después (domain/interpretacionFactura/propuestaIntegral.js). Una única
// inferencia, sin reintentos y sin almacenamiento. Usa su propia configuración (openaiIntegralConfig.js)
// y comparte con la interpretación contextual de descuentos el cliente y el contrato de errores.

export const NOMBRE_SCHEMA_INTEGRAL = 'propuesta_interpretacion_integral_factura_ses_v2'

export const CONTEXTO_SES_INTEGRAL = Object.freeze({
  descripcion: 'Contexto general de SES para interpretar una factura de compra y registrar sus artículos.',
  reglas: [
    'SES lleva stock y costo de cada artículo en su unidad de inventario SES (unidad mínima con la que registra existencias).',
    'Cantidad SES: cantidad del artículo en su unidad de inventario SES. SES la calcula a partir de la cantidad impresa y, si la cantidad está expresada en presentaciones, de las unidades por presentación.',
    'Precio de costo SES: costo unitario neto de IVA por unidad SES, después de los descuentos que correspondan al artículo y sin los impuestos que SES registra aparte (impuesto interno, ICL, IDC).',
    'Cuando el pie discrimina el IVA por separado, los importes de los renglones están netos de IVA.',
    'Un renglón negativo que reduce el costo de un artículo es un descuento comercial asociado a ese artículo; otro renglón no artículo es un concepto independiente.',
    'Cada renglón y cada columna impresos deben recibir exactamente una decisión; cada concepto y cada aparición del pie, también.',
    'SES verifica todas las propuestas y calcula todos los importes con aritmética decimal exacta: no informes importes calculados como decisiones.',
  ],
  contratoExpresion: {
    forma: 'secuencia que alterna operando y OPERADOR, con PARENTESIS opcionales; precedencia usual',
    operandos: {
      COLUMNA: 'valor de la celda de la columna indicada por ordenColumna en el renglón del artículo',
      DESCUENTO_ASOCIADO: 'suma absoluta de los descuentos comerciales asociados al artículo, como total de línea',
      CONSTANTE: 'decimal con punto',
    },
    magnitudes: {
      UNITARIO_DOCUMENTAL: 'importe por unidad impresa: SES lo multiplica por la cantidad impresa',
      UNITARIO_SES: 'importe por unidad SES: SES lo multiplica por la Cantidad SES',
      UNITARIO_PRESENTACION: 'importe por presentación: SES lo convierte con las unidades por presentación',
      TOTAL_LINEA: 'importe total del renglón',
      ESCALAR: 'número adimensional (por ejemplo, un porcentaje)',
    },
    resultado: 'la expresión de PRECIO_COSTO debe dar el importe neto total del artículo; SES lo divide por la Cantidad SES',
  },
  tributosDeLinea: {
    destinos: 'impInterno (artículos no combustibles), icl e idc (combustibles)',
    COLUMNA: 'el tributo sale de la columna indicada con la magnitud indicada',
    MAESTRO_SES: 'el documento no lo informa por renglón: SES usa el valor de su maestro',
    NO_DETERMINABLE: 'no puede determinarse',
  },
})

export const INSTRUCCIONES_INTEGRALES = `Interpretá integralmente esta factura de compra para que SES pueda registrarla. Recibís sólo la evidencia impresa del documento y definiciones generales de SES.

Decidí, usando exclusivamente los enums y referencias del esquema:
- Para cada columna impresa (por ordenColumna), su semántica, o NO_APLICA si no participa.
- La semántica de la cantidad: UNIDADES, PRESENTACION (indicando la columna de unidades por presentación) o NO_DETERMINABLE.
- Para cada renglón (por numeroLinea), su rol: ARTICULO (mercadería que ingresa a stock), CONCEPTO (cargo o importe que no es mercadería) o DESCUENTO_COMERCIAL; un descuento indica en articuloAsociado el número del renglón ARTICULO al que reduce. La evidencia no trae una clasificación previa de los renglones: decidila vos.
- La regla del precio de costo como expresión con columnas por ordenColumna y magnitud explícita, y la fuente de impuesto interno, ICL e IDC.
- Para cada concepto posicional del pie (por claveConcepto) y para cada aparición impresa del pie (por orden): ESTRUCTURAL (con su concepto), TRIBUTO, INFORMACION_ADICIONAL o PENDIENTE. Una aparición TRIBUTO se vincula al concepto posicional que la representa; dos apariciones con la misma etiqueta pueden recibir decisiones distintas.

Reglas:
- No uses conocimiento previo del proveedor ni supongas el significado de una etiqueta: justificá con relaciones entre columnas, renglones y pie.
- No inventes renglones, columnas ni conceptos; no omitas ni dupliques decisiones.
- Si una decisión no puede demostrarse, usá PENDIENTE o NO_DETERMINABLE y declarala en ambiguedades; en ese caso estado no es RESUELTO.
- estado RESUELTO sólo si todas las decisiones están tomadas sin dudas; requiereOperador true si el operador debe decidir algo.
- Los importes que calcules sólo pueden ir en controles como apoyo: SES no los usa.
- La salida debe cumplir estrictamente el JSON Schema solicitado.`

// ───────────────────────────── esquema de salida estructurada ─────────────────────────────

const entero = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const enteroNulo = { type: ['integer', 'null'], minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const texto = { type: 'string' }
const textoNulo = { type: ['string', 'null'] }
const textoNoVacio = { type: 'string', minLength: 1 }
const textoNoVacioNulo = { anyOf: [textoNoVacio, { type: 'null' }] }
const nulo = { type: 'null' }
const objeto = (properties) => ({
  type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
})
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const arreglo = (items) => ({ type: 'array', items })

const tokensPrecioSchema = () => arreglo({
  anyOf: [
    objeto({ tipo: enumerado(['COLUMNA']), ordenColumna: entero, magnitud: enumerado(MAGNITUDES_PRECIO_INTEGRAL) }),
    objeto({ tipo: enumerado(['DESCUENTO_ASOCIADO']), magnitud: enumerado(['TOTAL_LINEA']) }),
    objeto({ tipo: enumerado(['CONSTANTE']), valor: { type: 'string', pattern: PATRON_CONSTANTE_INTEGRAL } }),
    objeto({ tipo: enumerado(['OPERADOR']), valor: enumerado(OPERADORES_INTEGRAL) }),
    objeto({ tipo: enumerado(['PARENTESIS']), valor: enumerado(PARENTESIS_INTEGRAL) }),
  ],
})

const precioCostoSchema = {
  anyOf: [
    objeto({
      estado: enumerado(['PROPUESTA']),
      tokens: { ...tokensPrecioSchema(), minItems: 1 },
    }),
    objeto({
      estado: enumerado(['NO_DETERMINABLE']),
      tokens: { ...tokensPrecioSchema(), maxItems: 0 },
    }),
  ],
}

const tributoSchema = {
  anyOf: [
    objeto({
      estado: enumerado(['COLUMNA']),
      ordenColumna: entero,
      magnitud: enumerado(MAGNITUDES_TRIBUTO_INTEGRAL),
    }),
    objeto({
      estado: enumerado(ESTADOS_TRIBUTO_INTEGRAL.filter((estado) => estado !== 'COLUMNA')),
      ordenColumna: nulo,
      magnitud: nulo,
    }),
  ],
}

const conceptoPieSchema = {
  anyOf: [
    objeto({
      claveConcepto: textoNoVacio,
      clasificacion: enumerado(['ESTRUCTURAL']),
      conceptoEstructural: enumerado(SEMANTICAS_PIE),
    }),
    objeto({
      claveConcepto: textoNoVacio,
      clasificacion: enumerado(CLASIFICACIONES_PIE_INTEGRAL.filter((clasificacion) => clasificacion !== 'ESTRUCTURAL')),
      conceptoEstructural: nulo,
    }),
  ],
}

const aparicionPieSchema = {
  anyOf: [
    objeto({
      orden: entero,
      clasificacion: enumerado(['ESTRUCTURAL']),
      conceptoEstructural: enumerado(SEMANTICAS_PIE),
      claveConcepto: textoNoVacioNulo,
    }),
    objeto({
      orden: entero,
      clasificacion: enumerado(CLASIFICACIONES_PIE_INTEGRAL.filter(
        (clasificacion) => !['ESTRUCTURAL', 'PENDIENTE'].includes(clasificacion),
      )),
      conceptoEstructural: nulo,
      claveConcepto: textoNoVacioNulo,
    }),
    objeto({
      orden: entero,
      clasificacion: enumerado(['PENDIENTE']),
      conceptoEstructural: nulo,
      claveConcepto: nulo,
    }),
  ],
}

export const ESQUEMA_RESPUESTA_INTEGRAL = objeto({
  estado: enumerado(ESTADOS_RESPUESTA_IA_INTEGRAL),
  requiereOperador: { type: 'boolean' },
  columnas: arreglo(objeto({ ordenColumna: entero, semantica: enumerado(SEMANTICAS_COLUMNA_INTEGRAL) })),
  cantidad: objeto({
    semantica: enumerado(SEMANTICAS_CANTIDAD_INTEGRAL),
    ordenColumnaUnidadesPorPresentacion: enteroNulo,
  }),
  renglones: arreglo(objeto({
    numeroLinea: entero, rol: enumerado(ROLES_RENGLON_INTEGRAL), articuloAsociado: enteroNulo,
  })),
  reglas: objeto({
    precioCosto: precioCostoSchema,
    impInterno: tributoSchema,
    icl: tributoSchema,
    idc: tributoSchema,
  }),
  pie: objeto({
    conceptos: arreglo(conceptoPieSchema),
    apariciones: arreglo(aparicionPieSchema),
  }),
  ambiguedades: arreglo(objeto({
    ambito: enumerado(AMBITOS_AMBIGUEDAD_INTEGRAL), referencias: arreglo(texto), descripcion: texto,
  })),
  controles: arreglo(objeto({ descripcion: texto, valor: textoNulo })),
})

// ───────────────────────────── evidencia documental ─────────────────────────────

// Sólo lo impreso, con identidades estables (orden de columna, número de renglón, clave posicional
// y orden de aparición del pie). Excluye proveedor, IDs, semánticas OCR, la clasificación OCR de
// cada renglón (artículo o concepto: la decide la IA), resoluciones humanas, reglas aprendidas e
// interpretaciones confirmadas: `datos` debe ser el documento base.
export const construirEvidenciaIntegral = (datos) => {
  const economicas = new Map((datos.estructuraColumnasEconomicas ?? []).map((columna) => [columna.ordenColumna, columna]))
  return {
    evidenciaDocumental: {
      comprobante: {
        categoria: datos.tipoDocumento?.categoriaExtraida ?? null,
        letra: datos.tipoDocumento?.letraExtraida ?? null,
        fechaEmision: datos.encabezado?.fechaEmision ?? null,
        moneda: datos.encabezado?.moneda ?? null,
      },
      columnas: (datos.estructuraColumnasDetalle ?? []).map((columna) => ({
        ordenColumna: columna.ordenColumna,
        encabezadoImpreso: columna.encabezadoObservado ?? null,
        encabezadoGrupoImpreso: economicas.get(columna.ordenColumna)?.encabezadoGrupoObservado ?? null,
        columnaEconomica: economicas.has(columna.ordenColumna),
      })),
      renglones: (datos.lineas ?? []).map((linea) => ({
        numeroLinea: linea.numeroLinea,
        descripcionImpresa: linea.extraido?.descripcion ?? null,
        unidadImpresa: linea.extraido?.unidad ?? null,
        cantidadImpresa: linea.extraido?.cantidad ?? null,
        celdas: (linea.extraido?.valoresColumnasDetalleObservados ?? []).map((celda) => ({
          ordenColumna: celda.ordenColumna, valorImpreso: celda.valorObservado, valorNumerico: celda.valorDecimal,
        })),
      })),
      pie: {
        totales: {
          netoGravado: datos.totalesExtraidos?.netoGravado ?? null,
          netoNoGravado: datos.totalesExtraidos?.netoNoGravado ?? null,
          exento: datos.totalesExtraidos?.exento ?? null,
          iva: datos.totalesExtraidos?.iva ?? null,
          total: datos.totalesExtraidos?.total ?? null,
        },
        iva: (datos.ivaExtraido ?? []).map((fila) => ({
          alicuota: fila.alicuota ?? null, baseImponible: fila.baseImponible ?? null, importe: fila.importe ?? null,
        })),
        conceptos: conceptosPieDocumento(datos)
          .filter((concepto) => concepto.conceptoEstructural === null)
          .map((concepto) => ({
            claveConcepto: concepto.claveConcepto,
            codigoImpreso: concepto.codigoObservado,
            descripcionImpresa: concepto.descripcionObservada,
            importe: concepto.importe,
          })),
        apariciones: (datos.conceptosPieObservados ?? []).map((concepto) => ({
          orden: concepto.orden,
          etiquetaImpresa: concepto.etiquetaObservada,
          valorImpreso: concepto.valorObservado,
          valorNumerico: concepto.valorDecimal,
        })),
      },
    },
    contextoSES: CONTEXTO_SES_INTEGRAL,
  }
}

// ───────────────────────────── llamada a OpenAI ─────────────────────────────

export const crearServicioInterpretacionIntegral = ({
  obtenerConfig = obtenerOpenAIIntegralConfig,
  crearCliente = crearClienteOpenAIContextual,
  ahora = () => Date.now(),
} = {}) => ({
  // Una única inferencia, sin reintentos. No escribe en la base ni confirma nada. Todo lo que puede
  // lanzar queda dentro del try y se traduce sin message, stack, cause ni body del proveedor.
  consultarIA: async ({ datos }) => {
    let cliente = null
    try {
      const config = obtenerConfig()
      if (!config.apiKey) {
        throw new InterpretacionContextualError(
          'OPENAI_NOT_CONFIGURED', 'La interpretación con IA no está configurada', 503,
        )
      }
      const evidencia = construirEvidenciaIntegral(datos)
      cliente = crearCliente({
        apiKey: config.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs,
      })
      const inicio = ahora()
      const response = await cliente.responses.create({
        model: config.model ?? OPENAI_INTEGRAL_MODEL,
        reasoning: { effort: config.reasoningEffort },
        instructions: INSTRUCCIONES_INTEGRALES,
        input: [{
          role: 'user',
          content: [{ type: 'input_text', text: `Evidencia y contexto:\n${JSON.stringify(evidencia)}` }],
        }],
        text: {
          format: {
            type: 'json_schema', name: NOMBRE_SCHEMA_INTEGRAL, strict: true, schema: ESQUEMA_RESPUESTA_INTEGRAL,
          },
        },
        max_output_tokens: config.maxOutputTokens,
        store: false,
      })
      const textoSalida = obtenerTextoEstructurado(response)
      let respuesta
      try {
        respuesta = JSON.parse(textoSalida)
      } catch {
        throw new InterpretacionContextualError('OPENAI_INVALID_JSON', 'La interpretación no es un JSON válido')
      }
      return {
        respuesta,
        metadatos: {
          modelo: response.model ?? config.model,
          razonamiento: config.reasoningEffort,
          contratoVersion: VERSION_CONTRATO_RESPUESTA_INTEGRAL,
          duracionMs: ahora() - inicio,
          usage: response.usage ?? null,
        },
        requestIdProveedor: typeof response._request_id === 'string' ? response._request_id : null,
      }
    } catch (error) {
      throw traducirErrorOpenAI(error)
    } finally {
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
  },
})
