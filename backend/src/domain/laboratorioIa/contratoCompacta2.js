import { createHash } from 'node:crypto'

import Ajv2020 from 'ajv/dist/2020.js'
import Decimal from 'decimal.js'

import { ESQUEMA_RESPUESTA, revisarEstructura } from '../../../scripts/experimentos/laboratorio2Lincoln254179.mjs'

// Laboratorio 2 — contrato LABORATORIO_2_RESPUESTA_COMPACTA_2: COMPACTA_1 (intacta, renglón por renglón) + pie fiscal estructurado.
// No reemplaza ni modifica COMPACTA_1 ni LABORATORIO_2_RESPUESTA_ECONOMICA_2 (otra línea de trabajo): es una extensión mínima del contrato
// compacto que ya funciona. Etapa aislada: todavía no lo consumen el servicio de Laboratorio 2, Review ni NuevoComprobante.
//
// Principio rector: la IA interpreta → SES verifica → el operador confirma.
//  - La IA devuelve, para cada concepto del pie, su clase, su alícuota, su importe, de dónde sale ese importe (OBSERVADO, INFERIDO o
//    INCIERTO), si debe registrarse, si ya está representado en los renglones y la evidencia en que se apoya.
//  - SES (`analizarPieFiscal`) sólo VERIFICA y informa: estructura, conciliación del pie y posibles duplicaciones con los impuestos de
//    los renglones. No deduce el significado fiscal de un importe, no completa ni corrige ningún valor.
//  - La confirmación del operador es de una etapa posterior.

export const VERSION_RESPUESTA_COMPACTA_2 = 'LABORATORIO_2_RESPUESTA_COMPACTA_2'
export const NOMBRE_ESQUEMA_COMPACTA_2 = 'laboratorio_2_respuesta_compacta_2'

export const CLASES_PIE_FISCAL = Object.freeze([
  'NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA', 'IMPUESTO_INTERNO', 'ICL_ITC', 'IDC', 'PERCEPCION_IVA', 'PERCEPCION_IIBB',
  'PERCEPCION_MUNICIPAL', 'OTRO_TRIBUTO', 'SUBTOTAL', 'TOTAL', 'INFORMATIVO', 'NO_IDENTIFICADO',
])
// OBSERVADO: el importe figura impreso en el PDF. INFERIDO: no figura impreso pero lo sostiene evidencia documental citada. INCIERTO: no se
// puede determinar (importe null).
export const ORIGENES_IMPORTE = Object.freeze(['OBSERVADO', 'INFERIDO', 'INCIERTO'])
export const TRATAMIENTOS_PIE = Object.freeze(['REGISTRAR', 'NO_REGISTRAR', 'INDETERMINADO'])
// Relación con los impuestos que ya llevan los renglones (detección de duplicaciones).
export const RELACIONES_CON_RENGLONES = Object.freeze(['SIN_RELACION', 'INCLUIDO_EN_RENGLONES', 'ADICIONAL_A_RENGLONES', 'INDETERMINADO'])

const decimalNulo = ESQUEMA_RESPUESTA.properties.renglones.items.properties.netoLinea
const objeto = (propiedades) => ({ type: 'object', additionalProperties: false, required: Object.keys(propiedades), properties: propiedades })
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })

const CONCEPTO_PIE_FISCAL = objeto({
  ordenAparicion: { type: ['integer', 'null'] },
  etiqueta: { type: 'string' },
  clase: enumerado(CLASES_PIE_FISCAL),
  alicuota: decimalNulo,
  base: decimalNulo,
  importe: decimalNulo,
  origenImporte: enumerado(ORIGENES_IMPORTE),
  tratamiento: enumerado(TRATAMIENTOS_PIE),
  relacionConRenglones: enumerado(RELACIONES_CON_RENGLONES),
  importeEnRenglones: decimalNulo,
  evidencia: { type: 'string' },
})

export const ESQUEMA_RESPUESTA_COMPACTA_2 = objeto({
  version: { type: 'string', enum: [VERSION_RESPUESTA_COMPACTA_2] },
  renglones: ESQUEMA_RESPUESTA.properties.renglones,
  pieFiscal: objeto({
    totalImpreso: decimalNulo,
    origenTotal: enumerado(ORIGENES_IMPORTE),
    conceptos: { type: 'array', items: CONCEPTO_PIE_FISCAL },
    incertidumbres: { type: 'array', items: { type: 'string' } },
  }),
  observaciones: ESQUEMA_RESPUESTA.properties.observaciones,
})

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
export const huellaEsquemaCompacta2 = () => sha256(JSON.stringify(ESQUEMA_RESPUESTA_COMPACTA_2))
// Congelada: si el esquema cambia, no se consulta (ver el test del contrato).
export const HUELLA_ESQUEMA_COMPACTA_2 = 'a7d66e73136275121519d844a1208bead9dd80591428011195eac8ff05b29fd8'

const validarEsquema = new Ajv2020({ allErrors: true, strict: false }).compile(ESQUEMA_RESPUESTA_COMPACTA_2)

// ── Evidencia de entrada ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Conserva como evidencia para la IA la clasificación documental que el OCR dejó en cada aparición del pie (`semantica` de
// conceptosPieObservados) y marca las apariciones cuyo importe el OCR no pudo extraer. Sólo agrega campos informativos: no cambia ni quita
// ninguno de la entrada original. Un OCR que no clasificó deja `claseOcr` en null (no disponible), nunca una clase supuesta.
export const enriquecerEntradaCompacta2 = ({ entrada, datos }) => {
  const clasificadas = new Map((datos?.conceptosPieObservados ?? []).map((concepto) => [concepto.orden, concepto.semantica ?? null]))
  const copia = structuredClone(entrada)
  const pie = copia.observadoEnDocumento?.pie
  if (pie == null || !Array.isArray(pie.apariciones)) return copia
  pie.apariciones = pie.apariciones.map((aparicion) => ({
    ...aparicion,
    claseOcr: clasificadas.get(aparicion.orden) ?? null,
    importeExtraido: aparicion.valorNumerico != null && aparicion.valorNumerico !== '',
  }))
  return copia
}

// ── Estructura e integridad ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// Estructura (esquema), cobertura de los renglones (reutiliza la revisión de COMPACTA_1: todos los renglones, mismo orden y mismo artículo)
// y referencias del pie a las apariciones del OCR. No valida la economía.
export const revisarEstructuraCompacta2 = ({ json, entrada }) => {
  if (json == null) return { valida: false, errores: ['la respuesta no es JSON'], cobertura: null, referencias: null }
  const errores = validarEsquema(json) ? [] : validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`)
  // Los renglones se revisan exactamente como en COMPACTA_1 (esquema y cobertura): sobre la parte compacta de la respuesta.
  const compacta = { ...json }
  delete compacta.pieFiscal
  const renglones = revisarEstructura({ json: { ...compacta, version: 'LABORATORIO_2_RESPUESTA_COMPACTA_1' }, entrada })
  const erroresRenglones = renglones.errores
  const ordenesOcr = new Set((entrada?.observadoEnDocumento?.pie?.apariciones ?? []).map((aparicion) => aparicion.orden))
  const ordenesUsados = (json.pieFiscal?.conceptos ?? []).map((concepto) => concepto.ordenAparicion).filter((orden) => orden != null)
  const inexistentes = ordenesUsados.filter((orden) => !ordenesOcr.has(orden))
  const repetidos = ordenesUsados.filter((orden, indice, lista) => lista.indexOf(orden) !== indice)
  const sinConcepto = [...ordenesOcr].filter((orden) => !ordenesUsados.includes(orden))
  const referencias = { inexistentes, repetidos, sinConcepto, completa: inexistentes.length === 0 && repetidos.length === 0 && sinConcepto.length === 0 }
  const incoherencias = []
  for (const [indice, concepto] of (json.pieFiscal?.conceptos ?? []).entries()) {
    if (concepto.origenImporte === 'INCIERTO' && concepto.importe != null) incoherencias.push(`conceptos[${indice}]: un importe INCIERTO debe ser null`)
    if (concepto.origenImporte !== 'INCIERTO' && concepto.importe == null) incoherencias.push(`conceptos[${indice}]: un importe ${concepto.origenImporte} no puede ser null`)
    if (concepto.origenImporte === 'INFERIDO' && String(concepto.evidencia ?? '').trim() === '') incoherencias.push(`conceptos[${indice}]: un importe INFERIDO exige su evidencia`)
  }
  if (json.pieFiscal?.origenTotal === 'INCIERTO' && json.pieFiscal.totalImpreso != null) incoherencias.push('totalImpreso: un total INCIERTO debe ser null')
  if (json.pieFiscal?.origenTotal !== 'INCIERTO' && json.pieFiscal?.totalImpreso == null) incoherencias.push('totalImpreso: un total no incierto no puede ser null')
  const todos = [...errores, ...incoherencias]
  return {
    valida: todos.length === 0 && renglones.cobertura?.completa === true,
    errores: todos,
    cobertura: renglones.cobertura,
    referencias,
  }
}

// ── Verificación SES del pie (sólo informa) ─────────────────────────────────────────────────────────────────────────────────────────
const D = (valor) => new Decimal(valor)
const sumar = (valores) => valores.reduce((total, valor) => total.plus(D(valor)), new Decimal(0))
const CLASES_TRIBUTO_RENGLON = new Set(['IMPUESTO_INTERNO', 'ICL_ITC', 'IDC'])
const CLASES_BASE = new Set(['NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO'])
const CLASES_TRIBUTO_PIE = new Set(['IMPUESTO_INTERNO', 'ICL_ITC', 'IDC', 'PERCEPCION_IVA', 'PERCEPCION_IIBB', 'PERCEPCION_MUNICIPAL', 'OTRO_TRIBUTO'])
const TOLERANCIA = new Decimal('0.05')
const TOLERANCIA_IVA = new Decimal('0.10')

// Devuelve hallazgos; no corrige nada. Los códigos son estables para que una etapa posterior los muestre al operador.
//  - CONCILIACION_PIE: netos + exento + IVA + tributos adicionales del pie difieren del total impreso. Es la identidad contable del comprobante
//    aplicada a lo que la IA clasificó, sólo para informar: no se ajusta ningún importe. Dos decisiones, ambas con evidencia del propio
//    documento y nunca probando combinaciones hasta que la suma cierre:
//      · Subtotal como base: un SUBTOTAL se toma como base cuando el pie no trae ninguna base clasificada y ese subtotal reproduce la suma
//        de los netos de los renglones (o esa suma más sus impuestos internos). Un subtotal que no la reproduce, o más de uno que la
//        reproduzca, no se usa.
//      · Impuestos internos del pie «incluidos en los renglones»: que el pie reproduzca los internos informados por renglón NO dice si
//        están dentro del neto. Lo dice la base del pie contra los renglones: el contrato define netoLinea SIN impuestos internos, de modo
//        que una base igual a la suma de netoLinea los excluye (el pie los suma aparte: se cuentan una vez) y una base igual a netoLinea
//        más sus internos ya los incorpora (no se cuentan otra vez). Si la base no coincide con ninguna de las dos, o no está completa, no
//        se decide y rige el criterio conservador anterior: no se cuentan y el hallazgo se conserva.
//  - IVA_INCOHERENTE: base × alícuota no reproduce el importe de IVA informado.
//  - DUPLICACION_POSIBLE: un tributo del pie a registrar también está en los renglones (relación declarada o importes coincidentes).
//  - IMPORTE_NO_DETERMINADO: un concepto a registrar no tiene importe determinado.
//  - RELACION_INDETERMINADA: no se pudo establecer si un tributo del pie ya está en los renglones.
export const analizarPieFiscal = ({ json }) => {
  const hallazgos = []
  const conceptos = json?.pieFiscal?.conceptos ?? []
  const aRegistrar = conceptos.filter((concepto) => concepto.tratamiento === 'REGISTRAR')
  for (const concepto of aRegistrar) {
    if (concepto.importe == null) hallazgos.push({ codigo: 'IMPORTE_NO_DETERMINADO', etiqueta: concepto.etiqueta, ordenAparicion: concepto.ordenAparicion })
  }

  const internosEnRenglones = sumar((json?.renglones ?? []).map((renglon) => renglon.impuestoInterno ?? '0'))
  for (const concepto of conceptos.filter((actual) => CLASES_TRIBUTO_RENGLON.has(actual.clase))) {
    if (concepto.relacionConRenglones === 'INDETERMINADO' && concepto.tratamiento === 'REGISTRAR') {
      hallazgos.push({ codigo: 'RELACION_INDETERMINADA', etiqueta: concepto.etiqueta, ordenAparicion: concepto.ordenAparicion })
    }
    const incluido = concepto.relacionConRenglones === 'INCLUIDO_EN_RENGLONES'
    const coincideConRenglones = concepto.importe != null && internosEnRenglones.greaterThan(0) && D(concepto.importe).minus(internosEnRenglones).abs().lte(TOLERANCIA)
    if (concepto.tratamiento === 'REGISTRAR' && (incluido || (coincideConRenglones && concepto.relacionConRenglones !== 'ADICIONAL_A_RENGLONES'))) {
      hallazgos.push({ codigo: 'DUPLICACION_POSIBLE', etiqueta: concepto.etiqueta, ordenAparicion: concepto.ordenAparicion, importe: concepto.importe, importeEnRenglones: internosEnRenglones.toFixed(2) })
    }
  }

  for (const concepto of aRegistrar.filter((actual) => actual.clase === 'IVA' && actual.importe != null && actual.base != null && actual.alicuota != null)) {
    const esperado = D(concepto.base).times(D(concepto.alicuota)).dividedBy(100)
    if (esperado.minus(D(concepto.importe)).abs().greaterThan(TOLERANCIA_IVA)) {
      hallazgos.push({ codigo: 'IVA_INCOHERENTE', etiqueta: concepto.etiqueta, importe: concepto.importe, importeEsperado: esperado.toFixed(2) })
    }
  }

  // Componentes del total: bases netas (cualquiera sea su tratamiento: ya están en los renglones) + IVA + tributos que el pie suma aparte
  // (los ya incluidos en los renglones no se suman otra vez).
  let conciliacion = null
  const total = json?.pieFiscal?.totalImpreso
  const netosEnRenglones = sumar((json?.renglones ?? []).map((renglon) => renglon.netoLinea ?? '0'))
  const coincide = (a, b) => D(a).minus(D(b)).abs().lte(TOLERANCIA)
  const internosConNeto = netosEnRenglones.plus(internosEnRenglones)

  // Subtotal usable como base: sólo si el pie no trae una base clasificada y exactamente UN subtotal reproduce los netos de los renglones.
  let subtotalComoBase = null
  if (!conceptos.some((concepto) => CLASES_BASE.has(concepto.clase)) && netosEnRenglones.greaterThan(0)) {
    const candidatos = conceptos.filter((concepto) => concepto.clase === 'SUBTOTAL' && concepto.importe != null
      && (coincide(concepto.importe, netosEnRenglones) || coincide(concepto.importe, internosConNeto)))
    if (candidatos.length === 1) [subtotalComoBase] = candidatos
  }
  const esBase = (concepto) => CLASES_BASE.has(concepto.clase) || concepto === subtotalComoBase

  // Impuestos internos del pie que reproducen los de los renglones: ¿están dentro de la base del pie o se suman aparte?
  const internosDelPie = conceptos.filter((concepto) => concepto.clase === 'IMPUESTO_INTERNO' && concepto.relacionConRenglones === 'INCLUIDO_EN_RENGLONES' && concepto.importe != null)
  const bases = conceptos.filter(esBase)
  let impuestosInternos = null
  if (internosDelPie.length > 0 && internosEnRenglones.greaterThan(TOLERANCIA) && coincide(sumar(internosDelPie.map((concepto) => concepto.importe)), internosEnRenglones)) {
    impuestosInternos = 'INDETERMINADO'
    if (bases.length > 0 && bases.every((concepto) => concepto.importe != null)) {
      const base = sumar(bases.map((concepto) => concepto.importe))
      const sinInternos = coincide(base, netosEnRenglones)
      const conInternos = coincide(base, internosConNeto)
      if (sinInternos && !conInternos) impuestosInternos = 'ADICIONALES_AL_NETO'
      else if (conInternos && !sinInternos) impuestosInternos = 'INCORPORADOS_AL_NETO'
    }
  }
  const sumaAparte = (concepto) => impuestosInternos === 'ADICIONALES_AL_NETO' && internosDelPie.includes(concepto)

  const componentesDelTotal = conceptos.filter((concepto) => esBase(concepto) || concepto.clase === 'IVA' || sumaAparte(concepto)
    || (CLASES_TRIBUTO_PIE.has(concepto.clase) && concepto.tratamiento === 'REGISTRAR' && concepto.relacionConRenglones !== 'INCLUIDO_EN_RENGLONES'))
  const determinados = componentesDelTotal.filter((concepto) => concepto.importe != null)
  if (total != null && determinados.length > 0 && determinados.length === componentesDelTotal.length) {
    const componentes = sumar(determinados.map((concepto) => concepto.importe))
    const diferencia = D(total).minus(componentes)
    conciliacion = { total, componentes: componentes.toFixed(2), diferencia: diferencia.toFixed(2), cierra: diferencia.abs().lte(TOLERANCIA) }
    if (!conciliacion.cierra) hallazgos.push({ codigo: 'CONCILIACION_PIE', ...conciliacion })
  }
  // `criterios`: evidencia usada (informativo): orden del subtotal tomado como base y tratamiento de los internos del pie.
  return { hallazgos, conciliacion, sinHallazgos: hallazgos.length === 0, criterios: { subtotalComoBase: subtotalComoBase?.ordenAparicion ?? null, impuestosInternos } }
}
