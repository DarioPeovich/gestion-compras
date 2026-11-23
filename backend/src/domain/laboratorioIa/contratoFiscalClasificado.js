import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'
import Decimal from 'decimal.js'

import {
  ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1, VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1, revisarEstructuraFiscalExperimental1,
} from './contratoFiscalCompleto.js'

// Laboratorio 2 — contrato LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1 (PROMPT_8.1). Es FISCAL_EXPERIMENTAL_1 (contrato de PROMPT_8, que NO se
// modifica) MÁS dos campos estructurados que entrega Terra:
//  - renglones[].tipoRenglon: la naturaleza económica del renglón documental (ARTICULO, CONCEPTO_COMERCIAL o PERCEPCION).
//  - resultadoFiscal.percepciones[].numeroLineaOrigen: el numeroLinea del renglón documental donde aparece la percepción, o null si sólo figura en el pie.
// Principio: Terra interpreta; SES verifica la coherencia de las referencias (sin deducir relaciones por importes ni descripciones) y las traslada;
// el operador confirma.

export const VERSION_RESPUESTA_FISCAL_CLASIFICADO_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_CLASIFICADO_1'
export const NOMBRE_ESQUEMA_FISCAL_CLASIFICADO_1 = 'laboratorio_2_respuesta_fiscal_clasificado_1'
export const TIPOS_RENGLON = Object.freeze(['ARTICULO', 'CONCEPTO_COMERCIAL', 'PERCEPCION'])

const clon = (valor) => structuredClone(valor)
const construirEsquema = () => {
  const esquema = clon(ESQUEMA_RESPUESTA_FISCAL_EXPERIMENTAL_1)
  esquema.properties.version = { type: 'string', enum: [VERSION_RESPUESTA_FISCAL_CLASIFICADO_1] }
  const renglon = esquema.properties.renglones.items
  renglon.properties = { ...renglon.properties, tipoRenglon: { type: 'string', enum: [...TIPOS_RENGLON] } }
  renglon.required = [...renglon.required, 'tipoRenglon']
  const percepcion = esquema.properties.resultadoFiscal.properties.percepciones.items
  percepcion.properties = { ...percepcion.properties, numeroLineaOrigen: { type: ['integer', 'null'] } }
  percepcion.required = [...percepcion.required, 'numeroLineaOrigen']
  return esquema
}
export const ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1 = construirEsquema()
export const huellaEsquemaFiscalClasificado1 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1)).digest('hex')

const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1)

// Forma FISCAL_EXPERIMENTAL_1 de una respuesta clasificada (sin los dos campos nuevos): permite reutilizar sin cambios la revisión estructural
// y la verificación fiscal de ese contrato. No altera la respuesta original.
export const comoFiscalExperimental1 = (json) => ({
  ...json,
  version: VERSION_RESPUESTA_FISCAL_EXPERIMENTAL_1,
  // Defensivo: una respuesta incompleta (fuera del esquema) se conserva y se revisa; no debe hacer fallar la conversión.
  renglones: Array.isArray(json.renglones) ? json.renglones.map(({ tipoRenglon, ...renglon }) => renglon) : json.renglones, // eslint-disable-line no-unused-vars
  resultadoFiscal: Array.isArray(json.resultadoFiscal?.percepciones)
    ? { ...json.resultadoFiscal, percepciones: json.resultadoFiscal.percepciones.map(({ numeroLineaOrigen, ...percepcion }) => percepcion) } // eslint-disable-line no-unused-vars
    : json.resultadoFiscal,
})

export const revisarEstructuraFiscalClasificado1 = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], compacta2: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  if (errores.length > 0) {
    // Una respuesta fuera del esquema se conserva y se informa igual que en las demás familias: además de los errores propios, se da la cobertura que se pueda calcular.
    let base = null
    try { base = revisarEstructuraFiscalExperimental1({ json: comoFiscalExperimental1(json), entrada }) } catch { base = null }
    return { valida: false, errores: [...errores, ...(base?.errores ?? [])], cobertura: base?.cobertura ?? null, referencias: base?.referencias ?? null, compacta2: base?.compacta2 ?? null }
  }
  const base = revisarEstructuraFiscalExperimental1({ json: comoFiscalExperimental1(json), entrada })
  return { ...base }
}

// ── Verificación SES de las referencias estructuradas (sólo informa; no reclasifica, no asocia por importes ni descripciones) ──────────────
const D = (valor) => new Decimal(valor)
const hay = (valor) => valor != null && valor !== ''
const importesPositivos = (renglon) => (renglon.importesDocumentales ?? []).map((i) => i.valor).filter((v) => hay(v) && /^-?\d+(\.\d+)?$/.test(String(v)) && D(v).greaterThan(0))
const TOLERANCIA = '0.01'

export const verificarClasificacionRenglones = ({ json }) => {
  const hallazgos = []
  const agregar = (codigo, mensaje, extra = {}) => hallazgos.push({ codigo, mensaje, ...extra })
  const renglones = json.renglones ?? []
  const porLinea = new Map(renglones.map((renglon) => [renglon.numeroLinea, renglon]))
  for (const renglon of renglones) {
    const { numeroLinea, tipoRenglon, articuloSesId } = renglon
    if (tipoRenglon === 'ARTICULO' && articuloSesId == null) agregar('ARTICULO_SIN_ARTICULO_SES', `El renglón ${numeroLinea} fue clasificado como artículo pero no tiene artículo SES.`, { numeroLinea })
    if (tipoRenglon !== 'ARTICULO' && articuloSesId != null) agregar('TIPO_NO_ARTICULO_CON_ARTICULO_SES', `El renglón ${numeroLinea} fue clasificado como ${tipoRenglon} pero tiene un artículo SES asociado.`, { numeroLinea })
    if (tipoRenglon === 'PERCEPCION' && ['cantidadFisica', 'costoUnitarioFisico', 'netoLinea'].some((campo) => hay(renglon[campo]))) {
      agregar('PERCEPCION_CON_VALORES_DE_ARTICULO', `El renglón ${numeroLinea} fue clasificado como percepción pero informa cantidad, costo o neto de artículo.`, { numeroLinea })
    }
  }
  const origenes = new Map()
  ;(json.resultadoFiscal?.percepciones ?? []).forEach((percepcion, indice) => {
    const origen = percepcion.numeroLineaOrigen
    if (origen == null) return
    const renglon = porLinea.get(origen)
    if (renglon == null) { agregar('ORIGEN_INEXISTENTE', `La percepción «${percepcion.etiqueta}» referencia el renglón ${origen}, que no existe.`, { indice, numeroLineaOrigen: origen }); return }
    if (renglon.tipoRenglon !== 'PERCEPCION') agregar('ORIGEN_NO_ES_PERCEPCION', `La percepción «${percepcion.etiqueta}» referencia el renglón ${origen}, que no fue clasificado como percepción (${renglon.tipoRenglon}).`, { indice, numeroLineaOrigen: origen })
    origenes.set(origen, [...(origenes.get(origen) ?? []), indice])
    const impresos = importesPositivos(renglon)
    if (renglon.tipoRenglon === 'PERCEPCION' && hay(percepcion.importe) && impresos.length > 0 && !impresos.some((valor) => D(valor).minus(D(percepcion.importe)).abs().lte(TOLERANCIA))) {
      agregar('ORIGEN_IMPORTE_DISTINTO', `La percepción «${percepcion.etiqueta}» (${percepcion.importe}) no coincide con ningún importe documental que la IA informó para el renglón ${origen} (${impresos.join(', ')}).`, { indice, numeroLineaOrigen: origen })
    }
  })
  for (const [origen, indices] of origenes) {
    if (indices.length > 1) agregar('ORIGEN_REPETIDO', `El renglón ${origen} es el origen de más de una percepción.`, { numeroLineaOrigen: origen, indices })
  }
  for (const renglon of renglones.filter((r) => r.tipoRenglon === 'PERCEPCION')) {
    if (!origenes.has(renglon.numeroLinea)) agregar('PERCEPCION_SIN_ORIGEN_EN_RESULTADO', `El renglón ${renglon.numeroLinea} fue clasificado como percepción pero ninguna percepción del resultado fiscal lo referencia como origen.`, { numeroLinea: renglon.numeroLinea })
  }
  return { consistente: hallazgos.length === 0, hallazgos }
}
