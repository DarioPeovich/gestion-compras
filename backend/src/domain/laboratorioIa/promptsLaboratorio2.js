import { createHash } from 'node:crypto'

import { INSTRUCCIONES as INSTRUCCIONES_PROMPT_2 } from '../../../scripts/experimentos/laboratorio2Lincoln254179.mjs'

// Laboratorio 2 — versiones del prompt. LABORATORIO_2_PROMPT_2 es el texto probado y no se modifica (vive en
// scripts/experimentos/laboratorio2Lincoln254179.mjs; sus ejecuciones históricas siguen siendo reproducibles).
// LABORATORIO_2_PROMPT_3 = PROMPT_2 íntegro + una sección final con el contrato económico SES de los impuestos internos de
// combustibles. Es una definición general (no de un proveedor) y no cambia el esquema ni la estructura de la respuesta.
//
// Por qué una sección adicional: PROMPT_2 define impuestoInterno como «el impuesto interno que el documento muestra para ese
// renglón; null si no muestra ninguno». En una factura de combustibles, ICL/ITC e IDC se muestran como componentes con esos
// nombres, no como «impuesto interno», y la IA devolvía null aunque tenía todos los datos. La sección fija, para combustibles,
// qué es impuesto interno para SES y precisa esa definición sin tocar el resto del contrato.

export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_2 = 'LABORATORIO_2_PROMPT_2'
export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3 = 'LABORATORIO_2_PROMPT_3'

export const AMPLIACION_PROMPT_3 = `Contrato económico SES — impuesto interno de artículos combustibles (precisa la definición de impuestoInterno; el resto de las reglas no cambia):
Para un renglón cuyo artículo SES es combustible (conocidoPorSes...maestro.esCombustible), SES considera impuesto interno el importe conjunto de ICL/ITC e IDC de ese renglón. Aplicalo en lugar de «el impuesto interno que el documento muestra» cuando el documento no use ese nombre.
1. ITC e ICL son denominaciones alternativas del mismo componente a efectos de interpretar la factura. Nunca los sumes entre sí.
2. Si ICL/ITC e IDC están discriminados, identificá cada uno por separado y devolvé impuestoInterno = ICL/ITC + IDC, como importe TOTAL del renglón.
3. Si la factura informa únicamente un impuesto interno total para el renglón, devolvé ese importe en impuestoInterno aunque no discrimine los componentes.
4. Si informa sólo un componente y no permite determinar el otro ni el total, devolvé impuestoInterno null y explicá la incertidumbre.
5. Si no hay evidencia suficiente del impuesto interno, declaralo desconocido (null) y explicalo en incertidumbres.
6. No inventes valores ni uses tablas fiscales externas para estimar componentes ausentes.
7. Identificá si esos impuestos están incluidos en el precio o son adicionales, y no los dupliques: un impuesto ya incluido en un importe del renglón no se suma de nuevo.
8. Mantené el IVA y las percepciones separados del impuesto interno.
El importe de impuestoInterno debe corresponder al artículo (renglón), no sólo al pie fiscal global.`

export const INSTRUCCIONES_PROMPT_3 = `${INSTRUCCIONES_PROMPT_2}\n\n${AMPLIACION_PROMPT_3}`

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
export const HUELLA_PROMPT_2 = '4e29209c33c372577c07c24610e57c89ffa1ddd9c48176195955433ad0dc2d77'

export const PROMPTS_LABORATORIO_2 = Object.freeze({
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_2]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_2, instrucciones: INSTRUCCIONES_PROMPT_2, sha256: sha256(INSTRUCCIONES_PROMPT_2) }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3, instrucciones: INSTRUCCIONES_PROMPT_3, sha256: sha256(INSTRUCCIONES_PROMPT_3) }),
})
// Versión que usan las ejecuciones nuevas.
export const PROMPT_ACTIVO_LABORATORIO_2 = VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3
