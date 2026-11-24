import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 } from './promptsLaboratorio2FiscalOrientativa3.js'

// Laboratorio 2 — PROMPT_8.8 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1). Derivado de PROMPT_8.7, que NO se modifica: se parte de su texto exacto y se elimina
// ÚNICAMENTE la oración que anuncia la orientación de modalidad documental (agregada en PROMPT_8.5: «Entre ellos puede venir la modalidad con que el operador anticipa…»).
// Se conservan sin cambios el costo de referencia de SES y su instrucción aprobada, el mecanismo de incertidumbre y alternativas de cantidad y el contrato JSON de 8.2.
// Hipótesis: con el documento, los artículos vinculados, el Pack Compra y el costo de referencia, Terra interpreta las cantidades físicas sin que el operador indique UNIDADES,
// PACKS o MIXTO. Desde el 24/11/2026 es la interpretación habitual de Laboratorio 2 (reemplaza a PROMPT_8.2); el texto del prompt no cambió.

export const VERSION_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 = 'LABORATORIO_2_PROMPT_8_8_FISCAL_AUTONOMA_1'

const INICIO_ORACION = '. Entre ellos puede venir la modalidad con que el operador anticipa'
const FIN_ORACION = 'rige lo definido para alternativasCantidad'

const quitarOracionDeModalidad = (texto) => {
  if (texto.split(INICIO_ORACION).length !== 2 || texto.split(FIN_ORACION).length !== 2) throw new Error('PROMPT_8.8: la oración de modalidad no existe exactamente una vez en PROMPT_8.7')
  const inicio = texto.indexOf(INICIO_ORACION)
  const fin = texto.indexOf(FIN_ORACION) + FIN_ORACION.length
  if (!(fin > inicio) || texto.slice(inicio, fin).includes('\n')) throw new Error('PROMPT_8.8: la oración de modalidad de PROMPT_8.7 no tiene la forma esperada')
  return `${texto.slice(0, inicio)}${texto.slice(fin)}`
}

export const INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 = quitarOracionDeModalidad(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3)

export const HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1).digest('hex')
