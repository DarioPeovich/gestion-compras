import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2 } from './promptsLaboratorio2FiscalOrientativa2.js'

// Laboratorio 2 — PROMPT_8.7 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3). Derivado de PROMPT_8.6, que NO se modifica: se parte de su texto exacto y se agrega
// ÚNICAMENTE la instrucción aprobada sobre el precio de costo unitario de referencia de SES (conocidoPorSes.articulosPorRenglon[].maestro.precioCostoUnitarioReferenciaSes, que sólo esta
// variante envía). Sin fórmulas, porcentajes, tolerancias ni procedimientos de comparación. Las instrucciones de incertidumbre de 8.6 quedan intactas. No es la interpretación habitual.

export const VERSION_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 = 'LABORATORIO_2_PROMPT_8_7_FISCAL_ORIENTATIVA_3'

const ANCLA = 'rige lo definido para alternativasCantidad.'

// Instrucción aprobada (texto íntegro de la viñeta).
export const INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7 = '- El precio de costo unitario de referencia de SES, cuando está disponible, puede ayudarte a discernir incertidumbres sobre la cantidad física recibida. Es información orientativa y no condiciona el costo que debés interpretar del documento.'

const agregarInstruccion = (texto) => {
  if (texto.split(ANCLA).length !== 2) throw new Error('PROMPT_8.7: el ancla no existe exactamente una vez en PROMPT_8.6')
  return texto.replace(ANCLA, () => `${ANCLA}\n${INSTRUCCION_COSTO_REFERENCIA_PROMPT_8_7}`)
}

export const INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 = agregarInstruccion(INSTRUCCIONES_PROMPT_8_6_FISCAL_ORIENTATIVA_2)

export const HUELLA_INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_7_FISCAL_ORIENTATIVA_3).digest('hex')
