import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 } from './promptsLaboratorio2FiscalOrientativa.js'

// Laboratorio 2 — PROMPT_8.6 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2). Derivado de PROMPT_8.5, que NO se modifica: se parte de su texto exacto y se sustituye
// ÚNICAMENTE el bloque de instrucciones de alternativasCantidad por el texto aprobado. Todo lo demás (orientación comercial, Pack Compra, entrada, contrato JSON de 8.2) queda igual.
// No es la interpretación habitual.

export const VERSION_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 = 'LABORATORIO_2_PROMPT_8_6_FISCAL_ORIENTATIVA_2'

const INICIO_BLOQUE = '- alternativasCantidad: null cuando podés determinar'
const FIN_BLOQUE = 'nunca para resolver diferencias de redondeo.'

// Bloque aprobado (texto íntegro de la viñeta).
export const BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6 = '- alternativasCantidad: null cuando lográs determinar las unidades físicas que se reciben utilizando toda la evidencia disponible y el contexto comercial proporcionado. Si no lográs resolver satisfactoriamente la cantidad física de un renglón ARTICULO, informá las interpretaciones alternativas que consideres válidas, con su cantidadFisica, costoUnitarioFisico y explicacion, conservando los importes documentales. En ese caso, los valores generales del renglón representan tu interpretación más probable y quedan sujetos a confirmación del operador.'

const sustituirBloque = (texto) => {
  if (texto.split(INICIO_BLOQUE).length !== 2 || texto.split(FIN_BLOQUE).length !== 2) throw new Error('PROMPT_8.6: el bloque de alternativasCantidad no existe exactamente una vez en PROMPT_8.5')
  const inicio = texto.indexOf(INICIO_BLOQUE)
  const fin = texto.indexOf(FIN_BLOQUE) + FIN_BLOQUE.length
  if (!(fin > inicio) || texto.slice(inicio, fin).includes('\n')) throw new Error('PROMPT_8.6: el bloque de alternativasCantidad de PROMPT_8.5 no tiene la forma esperada')
  return `${texto.slice(0, inicio)}${BLOQUE_ALTERNATIVAS_CANTIDAD_PROMPT_8_6}${texto.slice(fin)}`
}

export const INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 = sustituirBloque(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1)

export const HUELLA_INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2).digest('hex')
