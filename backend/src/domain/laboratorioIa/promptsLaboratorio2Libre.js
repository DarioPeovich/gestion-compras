import { createHash } from 'node:crypto'

import {
  AMPLIACION_PROMPT_6, INSTRUCCIONES_PROMPT_3,
} from './promptsLaboratorio2.js'
import { AMPLIACION_PROMPT_7 } from './promptsLaboratorio2PieFiscal.js'

// Laboratorio 2 — variante EXPERIMENTAL LABORATORIO_2_PROMPT_7_LIBRE (sin uso operativo). No modifica ninguna versión existente.
//
// Conserva la interpretación económica y fiscal de PROMPT_7 (criterios por renglón de PROMPT_3, combustibles, impuestos internos de
// PROMPT_6 y pie fiscal estructurado de PROMPT_7) y recupera el principio de PROMPT_3: la presentación comercial de un artículo no
// determina por sí sola la magnitud de la cantidad documental. Lo que PROMPT_5 volvió obligatorio (el modo UNIDAD / PACK como dato
// dado, la prohibición de contrastarlo con la evidencia y de devolver null por dudar) se reemplaza por una sección que distingue lo
// CONFIRMADO (matching, PackCompra y, sólo si existe, el modo confirmado expresamente por el operador) de lo SUGERIDO por SES, que la IA
// puede aceptar o cuestionar con la evidencia del documento. No impone operaciones matemáticas, no nombra proveedores y no cambia el
// esquema de la respuesta (COMPACTA_2): una discrepancia con la sugerencia se informa en las incertidumbres del renglón.
//
// Construcción (todas las piezas son las de las versiones existentes):
//   PROMPT_3 con las dos frases de impuestos internos de PROMPT_6 reemplazadas · modalidad sugerida · impuestos internos (PROMPT_6) · pie (PROMPT_7)
// Cada reemplazo se verifica al cargar el módulo: si el texto base cambiara, falla en lugar de seguir.

export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_LIBRE = 'LABORATORIO_2_PROMPT_7_LIBRE'

const reemplazarExacto = (texto, antes, despues) => {
  if (texto.split(antes).length !== 2) throw new Error(`PROMPT_7_LIBRE: el texto base no contiene exactamente una vez: ${antes.slice(0, 60)}…`)
  return texto.replace(antes, () => despues)
}

// Las mismas dos frases que PROMPT_6 reemplaza (REEMPLAZOS_PROMPT_6 no se exporta): se repiten aquí sin cambios.
const REEMPLAZOS_IMPUESTO_INTERNO = Object.freeze([
  [
    '- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón; null si el documento no muestra ninguno.',
    '- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón. Si el documento no lo muestra, el valor se define en la sección final «Interpretación de impuestos internos».',
  ],
  [
    '5. Si no hay evidencia suficiente del impuesto interno, declaralo desconocido (null) y explicalo en incertidumbres.',
    '5. Si hay indicios de impuesto interno pero no evidencia suficiente para determinar su importe, declaralo desconocido (null) y explicalo en incertidumbres. Si no hay indicios, rige la sección final «Interpretación de impuestos internos».',
  ],
])

export const AMPLIACION_MODALIDAD_SUGERIDA = `Modalidad de facturación sugerida (reemplaza lo que las instrucciones anteriores dicen sobre modoFacturacion y unidadesPorPackConfirmadas; no cambia ningún otro criterio):
Qué está confirmado y qué es una sugerencia:
- articuloSesId y packCompraConfirmadoRevision de cada renglón son datos confirmados por el operador. packCompraConfirmadoRevision describe la presentación de compra SES del artículo: no determina por sí solo en qué magnitud está expresada la cantidad impresa ni a qué magnitud se refiere el precio unitario impreso.
- modoFacturacion y unidadesPorPackConfirmadas, cuando no son null, los confirmó expresamente el operador para ese renglón: son un dato dado que no cuestionás. Cuando son null, el operador NO confirmó la modalidad de ese renglón.
- sugerenciasSES, si viene, contiene la modalidad que SES sugiere por renglón (modalidadSugerida: UNIDAD o PACK, y unidadesPorPackSugeridas) y su origen. Una sugerencia no es una confirmación del operador ni una conclusión: es una hipótesis de trabajo que podés aceptar o cuestionar.
Cómo usar una sugerencia:
- Interpretá la cantidad impresa y el precio unitario impreso conjuntamente con el resto de la evidencia del documento (bonificaciones, impuestos, importe de la línea y pie), con las mismas reglas de interpretación de cantidad que rigen cuando la magnitud es desconocida. Aceptá la sugerencia sólo si esa evidencia la sostiene.
- Si la evidencia la contradice, apartate de ella: devolvé la cantidad física que la evidencia sostiene y explicá en las incertidumbres del renglón cuál era la sugerencia, qué interpretación adoptaste y por qué.
- Si la evidencia no alcanza para decidir entre interpretaciones posibles, devolvé null en los valores que dependen de la cantidad física y explicá la incertidumbre.
- No multipliques ni dividas ninguna cantidad por packCompraConfirmadoRevision ni por unidadesPorPackSugeridas por el solo hecho de que exista la sugerencia: la cantidad física es la que surge de la evidencia.
- No uses criterios propios de un proveedor ni de una marca.`

export const INSTRUCCIONES_PROMPT_7_LIBRE = [
  REEMPLAZOS_IMPUESTO_INTERNO.reduce((texto, [antes, despues]) => reemplazarExacto(texto, antes, despues), INSTRUCCIONES_PROMPT_3),
  AMPLIACION_MODALIDAD_SUGERIDA,
  AMPLIACION_PROMPT_6,
  AMPLIACION_PROMPT_7,
].join('\n\n')

export const HUELLA_INSTRUCCIONES_PROMPT_7_LIBRE = createHash('sha256').update(INSTRUCCIONES_PROMPT_7_LIBRE).digest('hex')
