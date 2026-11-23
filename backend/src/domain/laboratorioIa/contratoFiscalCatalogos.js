import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'

import {
  ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1, VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, revisarEstructuraFiscalIncertidumbre1,
} from './contratoFiscalIncertidumbre.js'

// Laboratorio 2 — contrato EXPERIMENTAL LABORATORIO_2_RESPUESTA_FISCAL_CATALOGOS_1 (PROMPT_8.3). Es FISCAL_INCERTIDUMBRE_1 (contrato de PROMPT_8.2, que NO se
// modifica: se clona) MÁS un campo por cada elemento de resultadoFiscal.percepciones[]:
//  - propuestaTributaria: { estado, tributoSesId, tributosRolesID, explicacion }.
//      · PROPUESTA: tributo y rol SES presentes (IDs de los catálogos que recibió Terra).
//      · SIN_CORRESPONDENCIA_CONFIABLE: ambos null (no hay una correspondencia suficientemente confiable).
// Terra propone; SES sólo verifica que los IDs pertenezcan a los catálogos usados y que el estado sea coherente; el operador decidiría. Una propuesta válida
// técnicamente no es una confirmación ni garantiza que sea semánticamente correcta. No cambia ningún importe ni la clase de la percepción.

export const VERSION_RESPUESTA_FISCAL_CATALOGOS_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_CATALOGOS_1'
export const NOMBRE_ESQUEMA_FISCAL_CATALOGOS_1 = 'laboratorio_2_respuesta_fiscal_catalogos_1'
export const ESTADOS_PROPUESTA_TRIBUTARIA = Object.freeze(['PROPUESTA', 'SIN_CORRESPONDENCIA_CONFIABLE'])
export const VERSION_CATALOGOS_TRIBUTARIOS_ENTRADA = 'LABORATORIO_2_CATALOGOS_TRIBUTARIOS_1'
export const CLAVE_CATALOGOS_EN_ENTRADA = 'catalogoTributarioSes'

const construirEsquema = () => {
  const esquema = structuredClone(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
  esquema.properties.version = { type: 'string', enum: [VERSION_RESPUESTA_FISCAL_CATALOGOS_1] }
  const percepcion = esquema.properties?.resultadoFiscal?.properties?.percepciones?.items
  if (percepcion?.properties == null) throw new Error('FISCAL_CATALOGOS_1: el contrato de PROMPT_8.2 no tiene resultadoFiscal.percepciones[]')
  const entero = { type: ['integer', 'null'], minimum: 1 }
  percepcion.properties = {
    ...percepcion.properties,
    propuestaTributaria: {
      type: 'object',
      additionalProperties: false,
      required: ['estado', 'tributoSesId', 'tributosRolesID', 'explicacion'],
      properties: {
        estado: { type: 'string', enum: [...ESTADOS_PROPUESTA_TRIBUTARIA] },
        tributoSesId: entero,
        tributosRolesID: entero,
        explicacion: { type: 'string' },
      },
    },
  }
  percepcion.required = [...percepcion.required, 'propuestaTributaria']
  return esquema
}
export const ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1 = construirEsquema()
export const huellaEsquemaFiscalCatalogos1 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1)).digest('hex')

const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1)

// Forma FISCAL_INCERTIDUMBRE_1 de una respuesta 8.3 (sin propuestaTributaria): permite reutilizar sin cambios la revisión estructural y las verificaciones
// económicas de PROMPT_8.2. No altera la respuesta original.
export const comoFiscalIncertidumbre1 = (json) => {
  if (json == null || typeof json !== 'object') return json
  const resultadoFiscal = json.resultadoFiscal
  return {
    ...json,
    version: VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1,
    ...(resultadoFiscal == null || !Array.isArray(resultadoFiscal.percepciones)
      ? {}
      : { resultadoFiscal: { ...resultadoFiscal, percepciones: resultadoFiscal.percepciones.map(({ propuestaTributaria, ...percepcion }) => percepcion) } }), // eslint-disable-line no-unused-vars
  }
}

export const revisarEstructuraFiscalCatalogos1 = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], compacta2: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  let base = null
  try { base = revisarEstructuraFiscalIncertidumbre1({ json: comoFiscalIncertidumbre1(json), entrada }) } catch { base = null }
  if (errores.length > 0) {
    return { valida: false, errores: [...errores, ...(base?.errores ?? [])], cobertura: base?.cobertura ?? null, referencias: base?.referencias ?? null, compacta2: base?.compacta2 ?? null }
  }
  return base ?? { valida: false, errores: ['no se pudo revisar la estructura'], compacta2: null }
}

// ── Verificación SES de las propuestas (sólo informa: no elige, no corrige, no completa, no confirma) ────────────────────────────────────────────
// `catalogos`: { tributos: [{ id }], roles: [{ id, clase }] } — los MISMOS catálogos que recibió Terra (instantánea de la ejecución).
const CLASES_ROL_REGISTRABLES = new Set(['IMPUESTO', 'PERCEPCION'])

export const verificarPropuestasTributarias = ({ json, catalogos }) => {
  const tributos = new Set((catalogos?.tributos ?? []).map(({ id }) => id))
  const roles = new Map((catalogos?.roles ?? []).map(({ id, clase }) => [id, clase ?? null]))
  const propuestas = []
  const hallazgos = []
  const percepciones = json?.resultadoFiscal?.percepciones
  for (const [indice, percepcion] of (Array.isArray(percepciones) ? percepciones : []).entries()) {
    const propuesta = percepcion?.propuestaTributaria
    const base = { indice, estado: propuesta?.estado ?? null, tributoSesId: propuesta?.tributoSesId ?? null, tributosRolesID: propuesta?.tributosRolesID ?? null }
    const motivos = []
    const advertencias = []
    if (propuesta == null || !ESTADOS_PROPUESTA_TRIBUTARIA.includes(propuesta.estado)) motivos.push('ESTADO_INVALIDO')
    else if (propuesta.estado === 'PROPUESTA') {
      const tributoOk = Number.isSafeInteger(propuesta.tributoSesId) && propuesta.tributoSesId > 0
      const rolOk = Number.isSafeInteger(propuesta.tributosRolesID) && propuesta.tributosRolesID > 0
      if (!tributoOk || !rolOk) motivos.push('PROPUESTA_INCOMPLETA')
      if (tributoOk && !tributos.has(propuesta.tributoSesId)) motivos.push('TRIBUTO_FUERA_DE_CATALOGO')
      if (rolOk && !roles.has(propuesta.tributosRolesID)) motivos.push('ROL_FUERA_DE_CATALOGO')
      if (rolOk && roles.has(propuesta.tributosRolesID) && !CLASES_ROL_REGISTRABLES.has(roles.get(propuesta.tributosRolesID))) advertencias.push('ROL_NO_SOPORTADO_PARA_REGISTRO')
    } else if (propuesta.tributoSesId != null || propuesta.tributosRolesID != null) {
      motivos.push('SIN_CORRESPONDENCIA_CON_IDENTIFICADORES')
    }
    const resultado = motivos.length > 0 ? 'INVALIDA' : propuesta.estado === 'PROPUESTA' ? 'VALIDA' : 'SIN_CORRESPONDENCIA'
    propuestas.push({ ...base, resultado, motivos, advertencias })
    for (const codigo of motivos) hallazgos.push({ codigo, indice, mensaje: `Percepción ${indice}: ${codigo}` })
    for (const codigo of advertencias) hallazgos.push({ codigo, indice, mensaje: `Percepción ${indice}: ${codigo}` })
  }
  return { consistente: !propuestas.some(({ resultado }) => resultado === 'INVALIDA'), propuestas, hallazgos }
}

// ── Comparabilidad con la ejecución 8.2 de referencia ──────────────────────────────────────────────────────────────────────────────────────────
// Compara la respuesta 8.3 (sin propuestaTributaria) contra la 8.2: cualquier diferencia económica o fiscal queda identificada por ruta. Las diferencias
// de texto libre (explicaciones, evidencia, observaciones) se informan aparte: dos corridas de la IA pueden redactar distinto sin cambiar la economía.
const CLAVES_TEXTO_LIBRE = new Set(['explicacion', 'evidencia', 'observaciones', 'incertidumbres', 'diferenciasDocumentales', 'etiquetas', 'concepto', 'motivo', 'descripcion', 'nota'])

const recorrer = (a, b, ruta, claveActual, salida) => {
  if (a === b) return
  const esObjeto = (x) => x != null && typeof x === 'object'
  if (!esObjeto(a) || !esObjeto(b) || Array.isArray(a) !== Array.isArray(b)) {
    salida.push({ ruta, clave: claveActual, referencia: a ?? null, experimental: b ?? null })
    return
  }
  if (Array.isArray(a)) {
    if (CLAVES_TEXTO_LIBRE.has(claveActual) && a.every((x) => typeof x === 'string') && b.every((x) => typeof x === 'string')) {
      if (JSON.stringify(a) !== JSON.stringify(b)) salida.push({ ruta, clave: claveActual, referencia: a, experimental: b })
      return
    }
    const largo = Math.max(a.length, b.length)
    for (let i = 0; i < largo; i += 1) recorrer(a[i], b[i], `${ruta}[${i}]`, claveActual, salida)
    return
  }
  for (const clave of new Set([...Object.keys(a), ...Object.keys(b)])) recorrer(a[clave], b[clave], `${ruta}.${clave}`, clave, salida)
}

export const compararConReferencia = ({ referencia, experimental }) => {
  const diferencias = []
  recorrer(comoFiscalIncertidumbre1(referencia), comoFiscalIncertidumbre1(experimental), '', null, diferencias)
  // La versión del contrato es lo único que cambia por construcción y no cuenta como diferencia.
  const reales = diferencias.filter(({ ruta }) => ruta !== '.version')
  const textuales = reales.filter(({ clave }) => CLAVES_TEXTO_LIBRE.has(clave))
  const economicas = reales.filter(({ clave }) => !CLAVES_TEXTO_LIBRE.has(clave))
  return { identicaEconomia: economicas.length === 0, economicas, textuales }
}
