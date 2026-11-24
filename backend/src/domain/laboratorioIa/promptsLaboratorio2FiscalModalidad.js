import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from './promptsLaboratorio2FiscalIncertidumbre.js'

// Laboratorio 2 — PROMPT_8.4 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1). Derivado de PROMPT_8.2, que NO se modifica: se parte de su texto exacto y se le
// agrega que la entrada puede traer la modalidad de facturación documental que el operador confirmó antes de consultar (modoFacturacion UNIDAD o PACK y
// unidadesPorPackConfirmadas por renglón), con el significado que tenía en PROMPT_5 y PROMPT_6, SIN quitar la declaración de incertidumbre de 8.2: sólo se
// declara una alternativa de cantidad en un renglón sin modalidad confirmada o cuando la evidencia contradice realmente la modalidad confirmada. Responde con el
// MISMO contrato que PROMPT_8.2 (LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1), que no cambia. No es la interpretación habitual.

export const VERSION_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 = 'LABORATORIO_2_PROMPT_8_4_FISCAL_MODALIDAD_1'

const reemplazarUnaVez = (texto, ancla, nuevo) => {
  if (texto.split(ancla).length !== 2) throw new Error(`PROMPT_8.4: el ancla no existe exactamente una vez en PROMPT_8.2: ${ancla.slice(0, 60)}`)
  return texto.replace(ancla, () => nuevo)
}

const ANCLA_ENTRADA = 'confirmadoPorOperador (la presentación de compra confirmada por el operador: es un dato dado)'
const ANCLA_ALTERNATIVAS = 'Declarala únicamente en renglones ARTICULO y nunca para resolver diferencias de redondeo.'

const MODALIDAD_CONFIRMADA = `
- modoFacturacion y unidadesPorPackConfirmadas (en confirmadoPorOperador.renglones): la modalidad de facturación del documento que el operador confirmó antes de consultarte. Cuando no son null los confirmó expresamente para ese renglón y son un dato dado: modoFacturacion UNIDAD significa que la cantidad impresa del renglón está expresada en unidades físicas individuales; modoFacturacion PACK significa que está expresada en presentaciones comerciales de unidadesPorPackConfirmadas unidades físicas individuales cada una (la cantidad física es la cantidad impresa por unidadesPorPackConfirmadas). packCompraConfirmadoRevision es la presentación de compra SES del artículo: un dato independiente que no se usa para convertir la cantidad impresa de un renglón con modoFacturacion UNIDAD. En un renglón con modoFacturacion confirmado la magnitud de la cantidad impresa no se duda: alternativasCantidad es null, salvo que la evidencia del documento contradiga realmente esa modalidad, es decir, que los importes impresos del renglón no se reproduzcan con la magnitud confirmada y sí con la otra; en ese caso declarás las dos alternativas (la que resulta de la modalidad confirmada y la otra), explicás la contradicción y la decisión es del operador. Si con la modalidad confirmada los importes impresos tampoco se reproducen por otra razón, no cambies la cantidad ni fuerces importes: informá la discrepancia real, con ambos valores, en incertidumbres. En un renglón con modoFacturacion null el operador no confirmó la modalidad: rige lo definido para alternativasCantidad. En esta variante no recibís sugerenciasSES ni modalidadHabitualProveedor.`

export const INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 = [
  [ANCLA_ENTRADA, 'confirmadoPorOperador (la presentación de compra confirmada por el operador y, cuando no son null, la modalidad de facturación documental que confirmó: es un dato dado)'],
  [ANCLA_ALTERNATIVAS, `${ANCLA_ALTERNATIVAS}${MODALIDAD_CONFIRMADA}`],
].reduce((texto, [ancla, nuevo]) => reemplazarUnaVez(texto, ancla, nuevo), INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)

export const HUELLA_INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_4_FISCAL_MODALIDAD_1).digest('hex')
