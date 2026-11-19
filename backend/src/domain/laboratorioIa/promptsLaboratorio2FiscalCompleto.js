import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_7_VOCABULARIO } from './promptsLaboratorio2Vocabulario.js'

// Laboratorio 2 — variante EXPERIMENTAL LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1 (sin uso operativo, aislada).
// = PROMPT_7_VOCABULARIO íntegro (criterios de cantidad, costo, neto y bonificaciones; combustibles; vocabulario; pie fiscal de PROMPT_7) +
// una sección final que sólo pide las dos estructuras fiscales nuevas. No cambia ningún criterio por renglón, no nombra proveedores, no usa
// valores de ejemplo y no pide ajustar importes. No modifica ninguna versión existente.

export const VERSION_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 = 'LABORATORIO_2_PROMPT_7_FISCAL_EXPERIMENTAL_1'

export const AMPLIACION_FISCAL_EXPERIMENTAL_1 = `Interpretación fiscal completa (LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1). Esta sección reemplaza únicamente lo que las instrucciones anteriores dicen sobre la FORMA de la respuesta: el campo version debe valer LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1. La respuesta conserva todo lo anterior sin cambios (renglones con los mismos campos, criterios y valores; pieFiscal; observaciones) y agrega dos estructuras: fiscalLinea dentro de cada renglón y el objeto resultadoFiscal. Todas las propiedades del esquema deben estar presentes. Los criterios de cantidad, costo, neto, bonificaciones e impuestoInterno de cada renglón no cambian en nada. El flujo que sigue es: el sistema transporta lo que informás, sin completarlo ni reinterpretarlo; por eso lo que no informes explícitamente quedará sin resolver.

Procedencia de cada importe fiscal (campo origen): OBSERVADO si el importe figura impreso en el PDF; INFERIDO si no figura impreso pero lo sostiene evidencia documental que citás en la evidencia, y lo calculás vos con los importes del propio documento (nunca una estimación sin respaldo); INCIERTO si no podés determinarlo, y entonces el importe es null. Nunca uses 0 para un importe desconocido: 0 sólo si el documento muestra un cero.

fiscalLinea (una por renglón, incluidos los renglones sin artículo SES):
- iva: el IVA de ese renglón. alicuota (porcentaje como texto decimal, sin símbolo), base (el neto del renglón sobre el que se aplica) e importe (el IVA del renglón). Si el renglón imprime su IVA, informalo con origen OBSERVADO. Si el renglón no lo imprime, pero el resto del documento sostiene la alícuota que le corresponde, informá el IVA con origen INFERIDO: la base es el neto del renglón, el importe es base × alícuota redondeado a centavos, y la evidencia dice en qué te apoyás. Si el documento no permite determinar la alícuota del renglón, informá null en alicuota, base e importe con origen INCIERTO.
- iclItc: el importe TOTAL del renglón (no unitario) del impuesto ICL/ITC (ITC e ICL son denominaciones del mismo componente) que el renglón discrimina; 0 sólo si el documento muestra un cero; null con origen INCIERTO si no podés determinarlo.
- idc: ídem para el IDC.
- otroImpuestoInterno: ídem para cualquier otro impuesto interno distinto de ICL/ITC e IDC que el renglón discrimine.
- impuestoInterno del renglón (campo que ya existía) sigue definiéndose como hasta ahora; fiscalLinea no lo reemplaza: lo detalla.
- evidencia: una frase breve que cite dónde está lo que informás para el renglón.

resultadoFiscal: el pie económico FINAL del comprobante, canónico y sin duplicaciones. Es lo que el comprobante registra: no repite la lista de apariciones del pie (eso sigue en pieFiscal).
- netos: gravado, noGravado y exento tal como los determina el documento; sumaNetosRenglones es la suma de netoLinea de todos los renglones; origen indica la procedencia de los netos del documento.
- ivaPorAlicuota: una entrada por cada alícuota de IVA distinta, con su base, su importe y la evidencia. Cada importe de IVA se informa UNA sola vez, aunque el documento lo imprima en varias representaciones.
- impuestosInternos: para iclItc, idc y otros, el importe canónico que el comprobante debe registrar (importe), la suma de lo que informaste por renglón para el mismo impuesto (importeEnRenglones) y su origen. Cada impuesto se cuenta una sola vez: si el pie lo imprime y los renglones ya lo discriminan, es el mismo importe, no dos. Si el pie y la suma de los renglones difieren, informá el importe que el documento imprime en importe, la suma de los renglones en importeEnRenglones y explicá la diferencia en conciliacion.diferenciasDocumentales.
- percepciones: una entrada por cada percepción u otro tributo que el comprobante suma aparte del IVA y de los impuestos internos, con su clase, etiqueta, importe, origen y evidencia. No incluyas el IVA ni los impuestos internos.
- total: el total del comprobante y su origen.
- representacionesRepetidas: cada importe que el documento imprime más de una vez (por ejemplo en un resumen y en un detalle de impuestos), con las etiquetas de todas sus representaciones. Una representación repetida no genera un importe adicional en ningún otro campo.
- conciliacion: totalComponentes es la suma de netos gravado, noGravado y exento, el IVA por alícuota, los impuestos internos canónicos y las percepciones; diferenciaConTotal es total menos totalComponentes. diferenciasDocumentales lista, con ambos valores, toda diferencia de redondeo o de transcripción entre importes del documento. No ajustes ningún importe para que cierre: informá la diferencia tal como es.
- incertidumbres: lo que no pudiste determinar del resultado fiscal.

Reglas:
- Clasificá por lo que el documento muestra; no uses criterios, perfiles ni aprendizajes de otras facturas ni criterios propios de un proveedor.
- Un importe que es el IVA no se informa como otro tributo, y un impuesto que informaste por renglón no se suma otra vez.
- Si el PDF y el OCR difieren, prevalece el PDF.
- Importes como texto decimal con punto, sin separador de miles.`

export const INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 = `${INSTRUCCIONES_PROMPT_7_VOCABULARIO}\n\n${AMPLIACION_FISCAL_EXPERIMENTAL_1}`
export const HUELLA_INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_7_FISCAL_EXPERIMENTAL_1).digest('hex')
