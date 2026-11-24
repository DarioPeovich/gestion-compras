import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from './promptsLaboratorio2FiscalIncertidumbre.js'

// Laboratorio 2 — PROMPT_8.5 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1). Derivado de PROMPT_8.2, que NO se modifica: se parte de su texto exacto y se le agrega
// una única precisión sobre la frase que ya heredó de PROMPT_8 («sugerenciasSES y modalidadHabitualProveedor … son orientativos, no conclusiones ni órdenes»): la modalidad que el
// operador anticipa para este documento llega por ese mismo canal histórico, como orientación comercial, y no reemplaza la evidencia del documento ni la regla de
// alternativasCantidad de 8.2. No hay fórmulas, procedimientos ni transformaciones de cantidades. Responde con el MISMO contrato que PROMPT_8.2
// (LABORATORIO_2_RESPUESTA_FISCAL_INCERTIDUMBRE_1), que no cambia. No es la interpretación habitual. Frente a PROMPT_8.4 (modalidad como dato dado), acá la modalidad es contexto.

export const VERSION_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 = 'LABORATORIO_2_PROMPT_8_5_FISCAL_ORIENTATIVA_1'

const reemplazarUnaVez = (texto, ancla, nuevo) => {
  if (texto.split(ancla).length !== 2) throw new Error(`PROMPT_8.5: el ancla no existe exactamente una vez en PROMPT_8.2: ${ancla.slice(0, 60)}`)
  return texto.replace(ancla, () => nuevo)
}

const ANCLA_ORIENTATIVOS = 'son orientativos, no conclusiones ni órdenes; si la evidencia los contradice, apartate de ellos y explicalo)'

const PRECISION_ORIENTACION = `${ANCLA_ORIENTATIVOS}. Entre ellos puede venir la modalidad con que el operador anticipa que se expresan las cantidades impresas de este documento (modalidadHabitualProveedor.valor: UNIDADES_FISICAS, PRESENTACIONES o MIXTO; en MIXTO, la orientación de cada renglón figura en sugerenciasSES.renglones). Es una orientación comercial para razonar, no una verificación del documento: la evidencia sigue decidiendo, y si no alcanza para saber qué se recibe rige lo definido para alternativasCantidad`

export const INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 = reemplazarUnaVez(
  INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
  ANCLA_ORIENTATIVOS,
  PRECISION_ORIENTACION,
)

export const HUELLA_INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_5_FISCAL_ORIENTATIVA_1).digest('hex')
