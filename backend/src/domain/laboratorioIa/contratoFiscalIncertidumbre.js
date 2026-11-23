import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'
import Decimal from 'decimal.js'

import {
  ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1, VERSION_RESPUESTA_FISCAL_CLASIFICADO_1, revisarEstructuraFiscalClasificado1,
} from './contratoFiscalClasificado.js'

// Laboratorio 2 — contrato LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1 (PROMPT_8.2). Es FISCAL_CLASIFICADO_1 (contrato de PROMPT_8.1, que NO se
// modifica) MÁS un campo por renglón:
//  - renglones[].alternativasCantidad: null cuando Terra determina la cantidad física; o la lista (2 o más) de interpretaciones plausibles de la
//    cantidad documental (UNIDADES_FISICAS o PACKS) con la cantidad y el costo unitario físicos de cada una, cuando no puede determinarla.
// La incertidumbre se limita a esta magnitud: el neto del renglón, los precios impresos, los descuentos y los impuestos no se ofrecen como alternativas.
// Principio: Terra interpreta y declara su duda; SES verifica las alternativas (sin elegir ninguna); el operador decide cuál rige en Review.

export const VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 = 'LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1'
export const NOMBRE_ESQUEMA_FISCAL_INCERTIDUMBRE_1 = 'laboratorio_2_respuesta_fiscal_incertidumbre_1'
export const INTERPRETACIONES_CANTIDAD = Object.freeze(['UNIDADES_FISICAS', 'PACKS'])

const clon = (valor) => structuredClone(valor)
const construirEsquema = () => {
  const esquema = clon(ESQUEMA_RESPUESTA_FISCAL_CLASIFICADO_1)
  esquema.properties.version = { type: 'string', enum: [VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1] }
  const renglon = esquema.properties.renglones.items
  const decimal = { type: 'string', pattern: '^-?[0-9]+(\\.[0-9]+)?$' }
  const alternativa = {
    type: 'object',
    additionalProperties: false,
    required: ['interpretacion', 'cantidadFisica', 'costoUnitarioFisico', 'explicacion'],
    properties: { interpretacion: { type: 'string', enum: [...INTERPRETACIONES_CANTIDAD] }, cantidadFisica: decimal, costoUnitarioFisico: decimal, explicacion: { type: 'string' } },
  }
  renglon.properties = { ...renglon.properties, alternativasCantidad: { type: ['array', 'null'], items: alternativa } }
  renglon.required = [...renglon.required, 'alternativasCantidad']
  return esquema
}
export const ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1 = construirEsquema()
export const huellaEsquemaFiscalIncertidumbre1 = () => createHash('sha256').update(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)).digest('hex')

const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)

// Forma FISCAL_CLASIFICADO_1 de una respuesta con incertidumbre (sin el campo nuevo): permite reutilizar sin cambios la revisión estructural y la
// verificación de 8.1. No altera la respuesta original.
export const comoFiscalClasificado1 = (json) => ({
  ...json,
  version: VERSION_RESPUESTA_FISCAL_CLASIFICADO_1,
  renglones: Array.isArray(json.renglones) ? json.renglones.map(({ alternativasCantidad, ...renglon }) => renglon) : json.renglones, // eslint-disable-line no-unused-vars
})

export const revisarEstructuraFiscalIncertidumbre1 = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], compacta2: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  if (errores.length > 0) {
    // Una respuesta fuera del esquema se conserva y se informa igual que en las demás familias: además de los errores propios, se da la cobertura que se pueda calcular.
    let base = null
    try { base = revisarEstructuraFiscalClasificado1({ json: comoFiscalClasificado1(json), entrada }) } catch { base = null }
    return { valida: false, errores: [...errores, ...(base?.errores ?? [])], cobertura: base?.cobertura ?? null, referencias: base?.referencias ?? null, compacta2: base?.compacta2 ?? null }
  }
  return { ...revisarEstructuraFiscalClasificado1({ json: comoFiscalClasificado1(json), entrada }) }
}

// ── Verificación SES de las alternativas de cantidad (sólo informa; no elige, no corrige, no completa) ─────────────────────────────────────
const D = (valor) => new Decimal(valor)
const hay = (valor) => valor != null && valor !== ''
const esDecimal = (valor) => hay(valor) && /^-?\d+(\.\d+)?$/.test(String(valor))
// Tolerancia de redondeo ya usada por SES: un centavo por importe de renglón (TOL_CENTAVO), más medio centavo por unidad física, que es lo que puede
// acumular un costo unitario impreso con dos decimales al multiplicarse por la cantidad. No exige igualdad exacta.
const TOL_CENTAVO = new Decimal('0.01')
const MEDIO_CENTAVO = new Decimal('0.005')
export const toleranciaCantidadPorCosto = (cantidad) => TOL_CENTAVO.plus(MEDIO_CENTAVO.mul(D(cantidad).abs()))
const IGUAL_CANTIDAD = new Decimal('0.0001')

export const verificarAlternativasCantidad = ({ json }) => {
  const hallazgos = []
  const agregar = (codigo, mensaje, numeroLinea) => hallazgos.push({ codigo, mensaje, numeroLinea })
  const renglonesConIncertidumbre = []
  for (const renglon of json.renglones ?? []) {
    const { numeroLinea, alternativasCantidad: alternativas } = renglon
    if (alternativas == null) continue
    renglonesConIncertidumbre.push(numeroLinea)
    if (renglon.tipoRenglon !== 'ARTICULO') { agregar('ALTERNATIVAS_EN_RENGLON_NO_ARTICULO', `El renglón ${numeroLinea} declara alternativas de cantidad pero no fue clasificado como artículo.`, numeroLinea); continue }
    if (alternativas.length < 2) { agregar('ALTERNATIVAS_INSUFICIENTES', `El renglón ${numeroLinea} declara incertidumbre con menos de dos alternativas.`, numeroLinea); continue }
    if (!esDecimal(renglon.netoLinea)) { agregar('ALTERNATIVAS_SIN_NETO', `El renglón ${numeroLinea} declara alternativas pero no informa su neto.`, numeroLinea); continue }
    const neto = D(renglon.netoLinea)
    const interpretaciones = new Set()
    const cantidades = []
    for (const alternativa of alternativas) {
      if (!esDecimal(alternativa.cantidadFisica) || !esDecimal(alternativa.costoUnitarioFisico) || !D(alternativa.cantidadFisica).greaterThan(0)) {
        agregar('ALTERNATIVA_VALORES_INVALIDOS', `Una alternativa del renglón ${numeroLinea} no tiene cantidad física positiva y costo unitario numéricos.`, numeroLinea)
        continue
      }
      const cantidad = D(alternativa.cantidadFisica)
      if (interpretaciones.has(alternativa.interpretacion)) agregar('ALTERNATIVA_INTERPRETACION_REPETIDA', `El renglón ${numeroLinea} repite la interpretación ${alternativa.interpretacion}.`, numeroLinea)
      interpretaciones.add(alternativa.interpretacion)
      if (cantidades.some((otra) => otra.minus(cantidad).abs().lte(IGUAL_CANTIDAD))) agregar('ALTERNATIVA_CANTIDAD_REPETIDA', `El renglón ${numeroLinea} ofrece dos alternativas con la misma cantidad física (${cantidad.toString()}).`, numeroLinea)
      cantidades.push(cantidad)
      const diferencia = cantidad.mul(D(alternativa.costoUnitarioFisico)).minus(neto).abs()
      if (diferencia.greaterThan(toleranciaCantidadPorCosto(cantidad))) {
        agregar('ALTERNATIVA_NO_CIERRA_CON_NETO', `En el renglón ${numeroLinea}, ${cantidad.toString()} × ${alternativa.costoUnitarioFisico} difiere del neto ${renglon.netoLinea} en ${diferencia.toFixed(2)}, por encima de la tolerancia de redondeo.`, numeroLinea)
      }
    }
    // El valor «general» del renglón es provisional y debe ser una de las alternativas declaradas: no puede ser una tercera interpretación.
    if (esDecimal(renglon.cantidadFisica) && !cantidades.some((cantidad) => cantidad.minus(D(renglon.cantidadFisica)).abs().lte(IGUAL_CANTIDAD))) {
      agregar('CANTIDAD_GENERAL_FUERA_DE_ALTERNATIVAS', `La cantidad física del renglón ${numeroLinea} (${renglon.cantidadFisica}) no coincide con ninguna de sus alternativas.`, numeroLinea)
    }
  }
  return { consistente: hallazgos.length === 0, hallazgos, renglonesConIncertidumbre }
}

// Decisiones del operador sobre las cantidades inciertas: cada renglón con alternativas exige una elección que corresponda exactamente a una de ellas
// (misma interpretación y misma cantidad física), y no se admite una elección para un renglón sin incertidumbre. Devuelve un mensaje o null.
export const motivoDecisionesCantidadInvalidas = ({ json, cantidades }) => {
  const elegidas = cantidades ?? {}
  const conAlternativas = new Map((json?.renglones ?? []).filter((renglon) => Array.isArray(renglon.alternativasCantidad)).map((renglon) => [String(renglon.numeroLinea), renglon.alternativasCantidad]))
  for (const clave of Object.keys(elegidas)) {
    if (!conAlternativas.has(clave)) return `Se informó una cantidad elegida para el renglón ${clave}, que no declaró incertidumbre de cantidad.`
  }
  for (const [clave, alternativas] of conAlternativas) {
    const decision = elegidas[clave]
    if (decision == null) return `Falta elegir la cantidad física del renglón ${clave}: la IA no pudo determinar si son unidades o packs.`
    const corresponde = alternativas.some((alternativa) => alternativa.interpretacion === decision.interpretacion && D(alternativa.cantidadFisica).minus(D(decision.cantidadFisica)).abs().lte(IGUAL_CANTIDAD))
    if (!corresponde) return `La cantidad elegida para el renglón ${clave} no corresponde a ninguna de las alternativas de la IA.`
  }
  return null
}
