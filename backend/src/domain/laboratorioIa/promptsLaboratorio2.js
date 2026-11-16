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

// LABORATORIO_2_PROMPT_5 = contrato coherente con el modo de facturación documental que el operador confirma antes de consultar
// (UNIDAD / PACK por renglón). Parte del texto de PROMPT_2 y de la sección de combustibles de PROMPT_3, que NO se modifican, y
// reemplaza SOLO las frases que hacían que la IA decidiera por su cuenta la magnitud de la cantidad impresa (la «presentación
// confirmada» como dato que «por sí solo no establece la magnitud», la validación independiente de la cantidad y el null por
// evidencia no inequívoca). Cada reemplazo se verifica al cargar el módulo: si el texto base cambiara, falla en lugar de seguir.
// Con modoFacturacion null (magnitud desconocida) se conservan las reglas anteriores. No cambia el esquema de la respuesta, no nombra
// proveedores ni agrega fórmulas por proveedor. (El número 4 queda reservado: lo usa la línea de economía V2.)
// PROMPT_5 quedó congelado: ya tiene ejecuciones reales; cualquier cambio posterior va en una versión nueva (PROMPT_6).
export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_5 = 'LABORATORIO_2_PROMPT_5'

const reemplazarExacto = (texto, antes, despues) => {
  if (texto.split(antes).length !== 2) throw new Error(`PROMPT_5: el texto base no contiene exactamente una vez: ${antes.slice(0, 60)}…`)
  return texto.replace(antes, () => despues)
}
const REEMPLAZOS_PROMPT_5 = Object.freeze([
  [
    'la presentación confirmada por el operador para cada renglón (UNIDAD, o PACK con sus unidades por pack). Es un dato dado: no lo discutas ni lo reinterpretes.',
    'lo que el operador confirmó para cada renglón: modoFacturacion (UNIDAD o PACK: la magnitud en que está expresada la cantidad impresa), unidadesPorPackConfirmadas (las unidades por pack, sólo con PACK) y packCompraConfirmadoRevision (la presentación de compra SES del artículo). Son datos dados: no los discutas ni los reinterpretes.',
  ],
  [
    'No se obtiene por una regla fija: se determina interpretando conjuntamente la cantidad impresa, la presentación confirmada, el precio unitario documental (y la magnitud a que se refiere: por bulto, por unidad u otra), las bonificaciones, los impuestos, el importe de la línea y el pie fiscal. La presentación confirmada describe cómo se presenta el artículo, pero por sí sola no establece en qué magnitud está expresada la cantidad impresa: eso lo establece la evidencia económica del documento.',
    'Se obtiene de la cantidad impresa según modoFacturacion, como se define en la sección final «Confirmación del operador del modo de facturación documental». packCompraConfirmadoRevision describe la presentación de compra SES del artículo y no se usa para convertir la cantidad impresa. Sólo si modoFacturacion fuese null (magnitud desconocida) se determina interpretando conjuntamente la cantidad impresa, el precio unitario documental (y la magnitud a que se refiere: por bulto, por unidad u otra), las bonificaciones, los impuestos, el importe de la línea y el pie fiscal.',
  ],
  [
    'Se obtiene recién después de validar cantidadFisica de forma independiente (ver Comprobaciones). ',
    'Se obtiene a partir de cantidadFisica ya determinada. ',
  ],
  [
    '- Que el neto dividido por una cantidad produzca un costo unitario no valida esa cantidad: esa división siempre da un resultado. Para aceptar una cantidad física, contrastala con evidencia independiente del documento: el precio unitario impreso y las bonificaciones, aplicados a la cantidad impresa según la magnitud a que se refiere ese precio, deben reproducir los importes impresos de la línea (neto, impuestos y total del renglón).\n- Considerá las interpretaciones posibles de la cantidad (por ejemplo, que esté expresada en la unidad de venta del precio, en la unidad física, o en otra magnitud) y quedate sólo con la que reproduce los importes impresos sin forzarlos. El costo unitario resultante debe ser coherente con la magnitud del precio impreso y con la presentación confirmada.',
    '- Con modoFacturacion UNIDAD o PACK la magnitud de la cantidad impresa está confirmada: no la verifiques ni compares interpretaciones alternativas. Contrastá igualmente la cantidad confirmada y el precio unitario impreso, con las bonificaciones, contra los importes impresos de la línea (neto, impuestos y total del renglón). Si no los reproducen, no cambies la cantidad ni fuerces importes: devolvé los valores que resultan de la confirmación e informá la discrepancia real, con ambos valores, en incertidumbres.\n- Sólo con modoFacturacion null: que el neto dividido por una cantidad produzca un costo unitario no valida esa cantidad, porque esa división siempre da un resultado. Para aceptarla, contrastala con evidencia independiente del documento: el precio unitario impreso y las bonificaciones, aplicados a la cantidad impresa según la magnitud a que se refiere ese precio, deben reproducir los importes impresos de la línea. Considerá las interpretaciones posibles de la cantidad (por ejemplo, expresada en la unidad de venta del precio, en la unidad física o en otra magnitud) y quedate sólo con la que reproduce los importes impresos sin forzarlos.',
  ],
  [
    '- Si la evidencia no permite una interpretación inequívoca de un valor, devolvelo en null y explicá la incertidumbre en incertidumbres; no elijas el valor más cómodo.',
    '- Si la evidencia no permite una interpretación inequívoca de un valor económico, devolvelo en null y explicá la incertidumbre en incertidumbres; no elijas el valor más cómodo. Esto no se aplica a la magnitud de la cantidad impresa de un renglón con modoFacturacion confirmado: esa magnitud no se duda.',
  ],
])

export const AMPLIACION_PROMPT_5 = `Confirmación del operador del modo de facturación documental:
Antes de consultarte, el operador confirmó explícitamente cómo expresa esta factura las cantidades impresas. Esa decisión llega resuelta por renglón en confirmadoPorOperador.renglones y es un dato dado: no la cuestiones, no la reinterpretes y no la contrastes con la descripción impresa ni con los datos maestros.
- modoFacturacion: UNIDAD o PACK. Declara en qué magnitud está expresada la cantidad impresa de ese renglón y el precio unitario impreso.
- unidadesPorPackConfirmadas: con PACK, las unidades físicas por pack confirmadas por el operador (coinciden con packCompraConfirmadoRevision). Con UNIDAD es null porque no corresponde; no significa desconocido.
- packCompraConfirmadoRevision: unidades físicas que contiene una presentación de compra SES del artículo. Es un dato del artículo, no declara cómo factura el proveedor y no determina por sí solo la magnitud de la cantidad impresa: eso lo declara únicamente modoFacturacion.
Reglas (prevalecen sobre cualquier otra instrucción de este texto que parezca indicar otra cosa):
1. UNIDAD: la cantidad impresa representa unidades físicas y el precio unitario impreso se refiere a una unidad física. cantidadFisica es la cantidad impresa. No la multipliques ni la dividas por packCompraConfirmadoRevision, aunque la descripción impresa o el maestro mencionen una presentación de varias unidades.
2. PACK: la cantidad impresa representa packs y el precio unitario impreso se refiere a un pack. cantidadFisica es la cantidad impresa multiplicada por unidadesPorPackConfirmadas.
3. Con modoFacturacion UNIDAD o PACK no devuelvas cantidadFisica ni costoUnitarioFisico en null por dudar entre unidades y packs: esa duda ya la resolvió el operador.
4. costoUnitarioFisico es el neto del renglón (con los descuentos y bonificaciones aplicados, sin IVA ni los impuestos registrados aparte) dividido por cantidadFisica, con hasta seis decimales y sin redondeos innecesarios. netoLinea sigue siendo el importe neto que surge de los importes impresos, no el resultado de esa división.
5. Interpretá los valores económicos (precio, bonificaciones, neto, impuestos) con la evidencia del documento. Si los importes impresos no reproducen la cantidad confirmada, no cambies la magnitud ni ajustes importes: informá la discrepancia real, con ambos valores, en incertidumbres.
6. Si modoFacturacion de un renglón fuese null, la magnitud es desconocida: para ese renglón aplicá las reglas de interpretación de cantidad para magnitud desconocida.
7. No inventes información faltante ni uses criterios propios de un proveedor.`

export const INSTRUCCIONES_PROMPT_5 = `${REEMPLAZOS_PROMPT_5.reduce((texto, [antes, despues]) => reemplazarExacto(texto, antes, despues), INSTRUCCIONES_PROMPT_2)}\n\n${AMPLIACION_PROMPT_3}\n\n${AMPLIACION_PROMPT_5}`

// LABORATORIO_2_PROMPT_6 = PROMPT_5 (que se conserva intacto, con su huella y sus ejecuciones históricas) con una definición explícita
// del valor de impuestoInterno. Antes, «null si el documento no muestra ninguno» + «lo que no puedas determinar es null» hacían que la
// IA devolviera null aun cuando el documento no tenía ningún impuesto interno. PROMPT_6 distingue cuatro situaciones (identificado y
// cuantificado, sin indicios, indicios sin importe determinable y contradicción) y reemplaza SOLO las dos frases que decían «null» para
// la ausencia de impuesto interno. No toca cantidades, modos UNIDAD/PACK, costos, netos ni IVA, no cambia el esquema y no nombra
// proveedores. El backend no convierte null en 0: el valor lo decide la IA con la evidencia del documento.
export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_6 = 'LABORATORIO_2_PROMPT_6'

const REEMPLAZOS_PROMPT_6 = Object.freeze([
  [
    '- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón; null si el documento no muestra ninguno.',
    '- impuestoInterno: importe TOTAL del renglón (no unitario) del impuesto interno que el documento muestra para ese renglón. Si el documento no lo muestra, el valor se define en la sección final «Interpretación de impuestos internos».',
  ],
  [
    '5. Si no hay evidencia suficiente del impuesto interno, declaralo desconocido (null) y explicalo en incertidumbres.',
    '5. Si hay indicios de impuesto interno pero no evidencia suficiente para determinar su importe, declaralo desconocido (null) y explicalo en incertidumbres. Si no hay indicios, rige la sección final «Interpretación de impuestos internos».',
  ],
])

export const AMPLIACION_PROMPT_6 = `Interpretación de impuestos internos (define el valor de impuestoInterno según lo que el documento muestre; el resto de las reglas no cambia):
Para cada renglón, con el PDF y el OCR, devolvé impuestoInterno según una de estas situaciones:
1. Identificado y cuantificado: si el documento muestra el impuesto interno del renglón con su importe (con ese nombre o con los componentes que SES considera impuesto interno según la sección de combustibles), devolvé ese importe TOTAL del renglón.
2. Sin indicios: si el documento no informa impuestos internos para el renglón ni presenta indicios de que estén incluidos como concepto identificable (ni una columna, ni una leyenda, ni un concepto del pie, ni una mención en el precio), devolvé 0. Ese 0 expresa que no hay impuesto interno identificado documentalmente; no afirma que el artículo esté exento ni que el tributo no corresponda.
3. Indicios sin importe determinable: si hay evidencia de impuestos internos (por ejemplo una columna, una leyenda o un concepto del pie que los menciona, o que estarían incluidos en el precio) pero no podés determinar el importe del renglón, devolvé null y explicá en incertidumbres qué indicio hay y por qué no se determina.
4. Contradicciones: si lo que muestra el documento es contradictorio sobre la existencia o el importe del impuesto interno y la regla de que prevalece el PDF no lo resuelve (por ejemplo, el pie informa un total que los renglones no reproducen), no elijas el valor más cómodo: devolvé null para el renglón afectado e informá la discrepancia, con ambos valores, en incertidumbres.
5. Esta definición del 0 sólo se aplica a impuestoInterno cuando no hay ningún indicio. Para cualquier otro dato desconocido sigue valiendo que null significa desconocido y que nunca se usa 0.
6. El IVA, las percepciones y los demás tributos no son impuestos internos: no los tomes como indicios.
7. No inventes información faltante ni uses criterios propios de un proveedor.`

export const INSTRUCCIONES_PROMPT_6 = `${REEMPLAZOS_PROMPT_6.reduce((texto, [antes, despues]) => reemplazarExacto(texto, antes, despues), INSTRUCCIONES_PROMPT_5)}\n\n${AMPLIACION_PROMPT_6}`

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
export const HUELLA_PROMPT_2 = '4e29209c33c372577c07c24610e57c89ffa1ddd9c48176195955433ad0dc2d77'

export const PROMPTS_LABORATORIO_2 = Object.freeze({
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_2]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_2, instrucciones: INSTRUCCIONES_PROMPT_2, sha256: sha256(INSTRUCCIONES_PROMPT_2) }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_3, instrucciones: INSTRUCCIONES_PROMPT_3, sha256: sha256(INSTRUCCIONES_PROMPT_3) }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_5]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_5, instrucciones: INSTRUCCIONES_PROMPT_5, sha256: sha256(INSTRUCCIONES_PROMPT_5) }),
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_6]: Object.freeze({ version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_6, instrucciones: INSTRUCCIONES_PROMPT_6, sha256: sha256(INSTRUCCIONES_PROMPT_6) }),
})
// Versión que usan las ejecuciones nuevas.
export const PROMPT_ACTIVO_LABORATORIO_2 = VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_6
