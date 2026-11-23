import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 } from './promptsLaboratorio2FiscalClasificado.js'
import { VERSION_RESPUESTA_FISCAL_CLASIFICADO_1 } from './contratoFiscalClasificado.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from './contratoFiscalIncertidumbre.js'

// Laboratorio 2 — PROMPT_8.2 (LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1). Derivado de PROMPT_8.1, que NO se modifica: se parte de su texto exacto y se
// le agregan (1) la versión de su contrato y (2) la posibilidad de declarar, por renglón, que no puede determinarse si la cantidad documental de un
// artículo son unidades físicas o packs (alternativasCantidad). Sin ambigüedad real, el comportamiento es el de PROMPT_8.1.

export const VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 = 'LABORATORIO_2_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1'

const reemplazarUnaVez = (texto, ancla, nuevo) => {
  if (texto.split(ancla).length !== 2) throw new Error(`PROMPT_8.2: el ancla no existe exactamente una vez en PROMPT_8.1: ${ancla.slice(0, 60)}`)
  return texto.replace(ancla, () => nuevo)
}

const ANCLA_VERSION = `version ${VERSION_RESPUESTA_FISCAL_CLASIFICADO_1}`
const ANCLA_TIPO_RENGLON = 'y su importe se informa en resultadoFiscal.percepciones y no en los netos.'

const ALTERNATIVAS_CANTIDAD = `
- alternativasCantidad: null cuando podés determinar con razonable certeza las unidades físicas que se reciben (es lo habitual: no lo uses por prudencia general). Sólo cuando el documento deja REALMENTE ambiguo si la cantidad impresa de un artículo expresa unidades físicas individuales o presentaciones (packs) y ambas lecturas son plausibles, informá la lista de alternativas: una por cada interpretación plausible, con interpretacion (UNIDADES_FISICAS si la cantidad impresa son unidades individuales, PACKS si son packs), la cantidadFisica y el costoUnitarioFisico que resultan de esa lectura y una explicacion breve. Todas las alternativas respetan el mismo netoLinea y los mismos importes impresos: la duda es sólo la cantidad física, no los precios, descuentos ni impuestos. No confirmes una por tu cuenta: la decisión es del operador. Los campos cantidadFisica y costoUnitarioFisico del renglón repiten la alternativa que te parezca más probable, sólo como valor provisional. Declarala únicamente en renglones ARTICULO y nunca para resolver diferencias de redondeo.`

export const INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 = [
  [ANCLA_VERSION, `version ${VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1}`],
  [ANCLA_TIPO_RENGLON, `${ANCLA_TIPO_RENGLON}${ALTERNATIVAS_CANTIDAD}`],
].reduce((texto, [ancla, nuevo]) => reemplazarUnaVez(texto, ancla, nuevo), INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1)

export const HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1).digest('hex')
