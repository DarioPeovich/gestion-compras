import { createHash } from 'node:crypto'

import {
  HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1, INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1,
} from './promptsLaboratorio2FiscalAutonoma.js'

// Laboratorio 2 — PROMPT_8.8_SIN_PACK (EXPERIMENTAL, SÓLO PARA EL EXPERIMENTO DE COMPARACIÓN; no se registra como familia del servicio ni se expone al operador).
// Hipótesis del propietario: Terra no necesita recibir el PackCompra para interpretar bien las facturas, sobre todo desde que dispone del costo de referencia del
// artículo SES vinculado.
//
// Se parte del texto EXACTO de PROMPT_8.8 (que NO se modifica: se importa sin tocarlo y se verifica su huella) y se cambia ÚNICAMENTE la descripción de
// `confirmadoPorOperador`: en 8.8 se presenta como «la presentación de compra confirmada por el operador» y, sin PackCompra, ese bloque sólo conserva el artículo SES
// confirmado de cada renglón. Se conservan sin cambios el costo de referencia, el mecanismo de incertidumbre y alternativas de cantidad, las referencias a
// packs, cajas o presentaciones impresas en la factura y el contrato de respuesta.
export const VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK = 'LABORATORIO_2_PROMPT_8_8_SIN_PACK_FISCAL_AUTONOMA_1'

// Debe ser la huella vigente de PROMPT_8.8: si alguien lo cambia, el experimento deja de ser una comparación válida y falla ruidosamente.
export const HUELLA_PROMPT_8_8_ORIGINAL_REQUERIDA = '7caaa4aafdc286f82eeec6def7e673bcf54c8560389fba60aceb8ce31ea38932'

export const FRASE_ORIGINAL_8_8 = 'confirmadoPorOperador (la presentación de compra confirmada por el operador: es un dato dado)'
export const FRASE_SIN_PACK = 'confirmadoPorOperador (el artículo SES confirmado por el operador: es un dato dado)'

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export const derivarInstruccionesSinPack = (original) => {
  if (sha256(original) !== HUELLA_PROMPT_8_8_ORIGINAL_REQUERIDA) throw new Error('PROMPT_8.8 cambió: la variante SIN_PACK sólo se deriva del texto aprobado')
  if (original.split(FRASE_ORIGINAL_8_8).length !== 2) throw new Error('PROMPT_8.8_SIN_PACK: la frase del PackCompra no existe exactamente una vez en PROMPT_8.8')
  return original.replace(FRASE_ORIGINAL_8_8, FRASE_SIN_PACK)
}

if (HUELLA_INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1 !== HUELLA_PROMPT_8_8_ORIGINAL_REQUERIDA) throw new Error('La huella exportada de PROMPT_8.8 no coincide con la aprobada')

export const INSTRUCCIONES_PROMPT_8_8_SIN_PACK = derivarInstruccionesSinPack(INSTRUCCIONES_PROMPT_8_8_FISCAL_AUTONOMA_1)
export const HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK = sha256(INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
