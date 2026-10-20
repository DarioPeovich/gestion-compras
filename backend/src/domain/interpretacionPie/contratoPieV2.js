import Ajv2020 from 'ajv/dist/2020.js'

// Contrato v2 de interpretación del PIE de Factura (dominio puro, sin I/O).
//
// Unidad de decisión: la OBSERVACIÓN física del pie, identificada por un `id` que SES calcula a
// partir de su evidencia (no por su posición). Hay exactamente una decisión por observación con
// importe; las observaciones sin importe las clasifica SES estructuralmente. La IA (o el operador)
// decide significado; SES verifica aritmética, consolidación, identidad tributaria local e
// identidad económica. Una relación entre evidencias se declara una sola vez, en el CONTROL que la
// resume, con una operación verificable.

export const VERSION_CONTRATO_PIE_V2 = 'PIE_V2_1'

export const ROLES_PIE_V2 = Object.freeze(['COMPONENTE', 'TOTAL', 'CONTROL', 'INFORMATIVO', 'PENDIENTE'])
export const CONCEPTOS_PIE_V2 = Object.freeze([
  'NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA', 'TRIBUTO', 'SUBTOTAL', 'TOTAL_COMPROBANTE',
])
export const CONCEPTOS_NETO_PIE_V2 = Object.freeze(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO'])
// Conceptos admitidos por rol.
export const CONCEPTOS_POR_ROL_PIE_V2 = Object.freeze({
  COMPONENTE: Object.freeze([...CONCEPTOS_NETO_PIE_V2, 'IVA', 'TRIBUTO']),
  TOTAL: Object.freeze(['TOTAL_COMPROBANTE']),
  CONTROL: CONCEPTOS_PIE_V2,
  INFORMATIVO: Object.freeze([]),
  PENDIENTE: Object.freeze([]),
})
export const OPERACIONES_CONTROL_PIE_V2 = Object.freeze(['IGUAL_A_OBSERVACION', 'SUMA_OBSERVACIONES', 'SUMA_COLUMNAS'])
// Destinos de tributo por renglón que la etapa económica registra.
export const DESTINOS_TRIBUTO_LINEA_PIE_V2 = Object.freeze(['IMP_INTERNO', 'ICL', 'IDC'])
export const MAGNITUDES_COLUMNA_PIE_V2 = Object.freeze(['TOTAL_LINEA', 'UNITARIO_DOCUMENTAL', 'UNITARIO_SES'])

// Identidad tributaria PORTABLE (independiente de la empresa y del proveedor). La propone la IA o
// el operador; SES nunca la deriva de una etiqueta impresa. `OTRO` nunca se resuelve sólo.
export const CLASES_TRIBUTO_PORTABLE = Object.freeze(['PERCEPCION', 'IMPUESTO_INTERNO', 'ICL', 'IDC', 'TASA', 'OTRO'])
export const IMPUESTOS_PERCEPCION_PORTABLE = Object.freeze(['IVA', 'IIBB', 'GANANCIAS', 'OTRO'])
// Jurisdicciones ISO 3166-2:AR.
export const JURISDICCIONES_PORTABLES = Object.freeze([
  'AR-A', 'AR-B', 'AR-C', 'AR-D', 'AR-E', 'AR-F', 'AR-G', 'AR-H', 'AR-J', 'AR-K', 'AR-L', 'AR-M',
  'AR-N', 'AR-P', 'AR-Q', 'AR-R', 'AR-S', 'AR-T', 'AR-U', 'AR-V', 'AR-W', 'AR-X', 'AR-Y', 'AR-Z',
])
// Clase portable que coincide con un destino de tributo por renglón (doble registro).
export const DESTINO_LINEA_POR_CLASE_PORTABLE = Object.freeze({ IMPUESTO_INTERNO: 'IMP_INTERNO', ICL: 'ICL', IDC: 'IDC' })

// Clase de cálculo de un rol del catálogo local. La provee quien arma el snapshot del catálogo (con
// el contrato de roles del cálculo vigente): el dominio nunca la infiere por ID ni por nombre.
export const CLASES_ROL_TRIBUTARIO = Object.freeze(['IMPUESTO', 'PERCEPCION', 'RETENCION'])
// Clases de rol admitidas por cada clase portable: una percepción sólo con un rol de percepción; un
// impuesto (interno, ICL, IDC) sólo con un rol de impuesto; TASA y OTRO con cualquiera registrable.
// RETENCION nunca: no es un cargo del comprobante de compra.
export const ROLES_ADMITIDOS_POR_CLASE_PORTABLE = Object.freeze({
  PERCEPCION: Object.freeze(['PERCEPCION']),
  IMPUESTO_INTERNO: Object.freeze(['IMPUESTO']),
  ICL: Object.freeze(['IMPUESTO']),
  IDC: Object.freeze(['IMPUESTO']),
  TASA: Object.freeze(['IMPUESTO', 'PERCEPCION']),
  OTRO: Object.freeze(['IMPUESTO', 'PERCEPCION']),
})
// Fuente de una resolución tributaria local. No existe una fuente determinística para los tributos
// globales del pie: sólo la elección explícita del operador o la configuración de la empresa.
export const FUENTES_RESOLUCION_TRIBUTARIA = Object.freeze(['OPERADOR', 'CONFIGURACION'])
export const ORIGENES_CONFIGURACION_TRIBUTARIA = Object.freeze(['IDENTIDAD_EMPRESA', 'DESTINO_EMPRESA'])
export const ESTADOS_SELECCION_TRIBUTARIA = Object.freeze(['APLICADA', 'INACTIVA', 'INVALIDA'])

export const ESTADOS_VERIFICACION_PIE_V2 = Object.freeze(['VERIFICADA', 'CON_PENDIENTES', 'NO_APLICABLE'])
// PERFIL_LOCAL: regla portable aprendida del perfil compatible del proveedor, proyectada por SES sobre la
// evidencia de ESTE documento (nunca copia importes ni ids de otra factura).
export const ORIGENES_DECISION_PIE_V2 = Object.freeze(['IA', 'OPERADOR', 'PERFIL_LOCAL', 'SES_ESTRUCTURAL'])
export const RESULTADOS_CONTROL_PIE_V2 = Object.freeze(['EXACTA', 'DENTRO_DE_TOLERANCIA', 'FUERA_DE_TOLERANCIA', 'NO_EVALUABLE'])

export const PATRON_ID_OBSERVACION = '^obs:[0-9a-f]{16}$'
const PATRON_ALICUOTA = '^\\d{1,3}\\.\\d{6}$'

// ───────────────────────── esquema de la respuesta de la IA (estricto) ─────────────────────────

const nulo = { type: 'null' }
const idObservacion = { type: 'string', pattern: PATRON_ID_OBSERVACION }
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const objeto = (properties) => ({
  type: 'object', additionalProperties: false, required: Object.keys(properties), properties,
})
const enteroColumna = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }

const identidadTributariaSchema = objeto({
  clase: enumerado(CLASES_TRIBUTO_PORTABLE),
  impuesto: { anyOf: [enumerado(IMPUESTOS_PERCEPCION_PORTABLE), nulo] },
  jurisdiccion: { anyOf: [enumerado(JURISDICCIONES_PORTABLES), nulo] },
})

const operacionSchema = objeto({
  tipo: enumerado(OPERACIONES_CONTROL_PIE_V2),
  objetivo: { anyOf: [idObservacion, nulo] },
  sumandos: { type: 'array', items: idObservacion },
  columnas: { type: 'array', items: enteroColumna },
})

// Forma plana y uniforme (todos los campos presentes, nulos cuando no corresponden): la coherencia
// entre rol, concepto y campos la verifica SES con mensajes precisos.
export const ESQUEMA_RESPUESTA_IA_PIE_V2 = objeto({
  estado: enumerado(['RESUELTO', 'PARCIAL', 'NO_SE_PUEDE_INFERIR']),
  requiereOperador: { type: 'boolean' },
  observaciones: {
    type: 'array',
    items: objeto({
      id: idObservacion,
      rol: enumerado(ROLES_PIE_V2),
      concepto: { anyOf: [enumerado(CONCEPTOS_PIE_V2), nulo] },
      incluye: { type: 'array', items: enumerado(DESTINOS_TRIBUTO_LINEA_PIE_V2) },
      alicuotaIva: { anyOf: [{ type: 'string', pattern: PATRON_ALICUOTA }, nulo] },
      identidadTributaria: { anyOf: [identidadTributariaSchema, nulo] },
      operacion: { anyOf: [operacionSchema, nulo] },
      explicacion: { type: 'string' },
    }),
  },
  ambiguedades: {
    type: 'array',
    // Cada ambigüedad señala al menos una observación (la UI debe poder marcar qué quedó pendiente).
    // La unicidad de los ids la verifica el dominio: no se usa uniqueItems en el esquema de la IA.
    items: objeto({ ids: { type: 'array', minItems: 1, items: idObservacion }, descripcion: { type: 'string' } }),
  },
})

// Decisión de una observación (IA u operador): mismos campos que un ítem de la respuesta, sin
// `id` ni `explicacion`.
export const ESQUEMA_DECISION_PIE_V2 = (() => {
  const { id: _id, explicacion: _explicacion, ...campos } = ESQUEMA_RESPUESTA_IA_PIE_V2.properties.observaciones.items.properties
  return objeto(campos)
})()

// ───────────────────────── entrada del verificador (exacta, serializable) ─────────────────────────

const idLocal = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }
const origenConfiguracionSchema = objeto({
  fuente: enumerado(ORIGENES_CONFIGURACION_TRIBUTARIA),
  id: idLocal,
  updatedAt: { anyOf: [{ type: 'string' }, nulo] },
})
const decimalTexto = { type: 'string', pattern: '^-?\\d+(?:\\.\\d+)?$' }
const decimalNoNegativo = { type: 'string', pattern: '^\\d+(?:\\.\\d+)?$' }
const anulable = (esquema) => ({ anyOf: [esquema, nulo] })

export const ESQUEMA_ENTRADA_PIE_V2 = objeto({
  // Opcional: identifica el documento y su versión de datos dentro de la huella.
  contexto: anulable(objeto({ documentoId: anulable({ type: 'string' }), versionDatos: anulable({ type: 'string' }) })),
  // Subconjunto del documento v2 tal como quedó tras la Verificación Documental.
  documento: objeto({
    conceptosPieObservados: anulable({ type: 'array', items: { type: 'object' } }),
    totalesExtraidos: anulable({ type: 'object' }),
    ivaExtraido: anulable({ type: 'array', items: { type: 'object' } }),
    tributosGlobalesExtraidos: anulable({ type: 'array', items: { type: 'object' } }),
  }),
  // Detalle CONFIRMADO en las etapas anteriores, calculado por SES (no por la IA).
  detalle: objeto({
    columnas: {
      type: 'array',
      items: objeto({
        ordenColumna: enteroColumna,
        encabezado: anulable({ type: 'string' }),
        magnitud: anulable({ type: 'string' }),
      }),
    },
    renglones: {
      type: 'array',
      items: objeto({
        numeroLinea: enteroColumna,
        cantidadDocumental: anulable(decimalTexto),
        cantidadSes: anulable(decimalTexto),
        celdas: {
          type: 'array',
          items: objeto({ ordenColumna: enteroColumna, valorImpreso: anulable({ type: 'string' }), valorNumerico: anulable(decimalTexto) }),
        },
      }),
    },
    // Neto SES sin IVA y sin ningún tributo, por naturaleza.
    netoSes: objeto({ NETO_GRAVADO: decimalTexto, NETO_NO_GRAVADO: decimalTexto, EXENTO: decimalTexto }),
    ivaSes: { type: 'array', items: objeto({ alicuota: decimalNoNegativo, importe: decimalTexto }) },
    // Total registrado por destino de tributo de línea (un ítem por destino).
    tributosLinea: { type: 'array', items: objeto({ destino: enumerado(DESTINOS_TRIBUTO_LINEA_PIE_V2), importe: decimalTexto }) },
    // Tolerancias del lado SES, derivadas por el llamador con la precisión documental vigente.
    tolerancias: objeto({ neto: decimalNoNegativo, iva: decimalNoNegativo, tributosLinea: decimalNoNegativo }),
  }),
  // Configuración tributaria LOCAL de la empresa: identidad portable → tributo y rol locales, con su
  // origen (tabla y fila) para auditoría y control optimista.
  configuracionTributos: {
    type: 'array',
    items: objeto({
      identidadTributaria: identidadTributariaSchema,
      tributoSesId: idLocal,
      tributosRolesID: idLocal,
      origenConfiguracion: origenConfiguracionSchema,
    }),
  },
  // Snapshot del catálogo tributario local (WinDev) con la clase de cálculo de cada rol. null: no
  // disponible (ninguna resolución local puede verificarse).
  catalogoTributario: anulable(objeto({
    tributos: { type: 'array', items: idLocal },
    roles: { type: 'array', items: objeto({ tributosRolesID: idLocal, clase: enumerado(CLASES_ROL_TRIBUTARIO) }) },
  })),
  decisiones: {
    type: 'object',
    additionalProperties: false,
    // `perfil` es opcional: una entrada sin perfil aprendido la omite.
    required: ['ia', 'operador', 'resolucionesTributariasOperador'],
    properties: {
      ia: anulable({ type: 'object' }),
      operador: { type: 'array', items: objeto({ id: idObservacion, decision: { type: 'object' } }) },
      // Decisiones PERFIL_LOCAL: proyectadas por SES desde el perfil compatible del proveedor sobre la
      // evidencia de este documento, o ya confirmadas con ese origen en el documento. Valen donde el
      // operador no decidió y antes que la IA.
      perfil: { type: 'array', items: objeto({ id: idObservacion, decision: { type: 'object' } }) },
      // Elección LOCAL explícita del operador (separada de la decisión semántica; la IA nunca la ve ni
      // la produce). Tipos laxos a propósito: ids desconocidos o no positivos son incoherencias de
      // dominio, no errores de forma de la entrada.
      resolucionesTributariasOperador: {
        type: 'array',
        items: objeto({ id: { type: 'string' }, tributoSesId: { type: 'integer' }, tributosRolesID: { type: 'integer' } }),
      },
    },
  },
})

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validadorRespuesta = ajv.compile(ESQUEMA_RESPUESTA_IA_PIE_V2)
const validadorDecision = ajv.compile(ESQUEMA_DECISION_PIE_V2)
const validadorEntrada = ajv.compile(ESQUEMA_ENTRADA_PIE_V2)

export const validarEntradaPieV2 = (entrada) => (
  validadorEntrada(entrada) ? { valida: true, errores: [] } : { valida: false, errores: errores(validadorEntrada) }
)

const errores = (validador) => (validador.errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message}`)

export const validarRespuestaIAPieV2 = (respuesta) => (
  validadorRespuesta(respuesta) ? { valida: true, errores: [] } : { valida: false, errores: errores(validadorRespuesta) }
)

export const validarDecisionPieV2 = (decision) => (
  validadorDecision(decision) ? { valida: true, errores: [] } : { valida: false, errores: errores(validadorDecision) }
)

// Campos de una decisión, en forma canónica, para compararla con otra.
export const camposDecisionPieV2 = (decision) => ({
  rol: decision.rol,
  concepto: decision.concepto ?? null,
  incluye: [...(decision.incluye ?? [])].sort(),
  alicuotaIva: decision.alicuotaIva ?? null,
  identidadTributaria: decision.identidadTributaria == null ? null : {
    clase: decision.identidadTributaria.clase,
    impuesto: decision.identidadTributaria.impuesto ?? null,
    jurisdiccion: decision.identidadTributaria.jurisdiccion ?? null,
  },
  operacion: decision.operacion == null ? null : {
    tipo: decision.operacion.tipo,
    objetivo: decision.operacion.objetivo ?? null,
    sumandos: [...(decision.operacion.sumandos ?? [])],
    columnas: [...(decision.operacion.columnas ?? [])],
  },
})
