import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_6 } from './promptsLaboratorio2.js'

// Laboratorio 2 — prompt para el contrato LABORATORIO_2_RESPUESTA_COMPACTA_2.
// LABORATORIO_2_PROMPT_7 = LABORATORIO_2_PROMPT_6 íntegro (criterios económicos por renglón probados con Terra Low) + una sección final que
// define únicamente el pie fiscal estructurado. PROMPT_2, PROMPT_3, PROMPT_5 y PROMPT_6 no se modifican y siguen reproduciendo sus
// ejecuciones. La sección no agrega criterios económicos por renglón ni reglas por proveedor, no pide fórmulas y no usa valores de ejemplo.

export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7 = 'LABORATORIO_2_PROMPT_7'

export const AMPLIACION_PROMPT_7 = `Pie fiscal estructurado (LABORATORIO_2_RESPUESTA_COMPACTA_2). Esta sección reemplaza únicamente lo que las instrucciones anteriores dicen sobre la FORMA de la respuesta: el campo version debe valer LABORATORIO_2_RESPUESTA_COMPACTA_2 y la respuesta incluye, además de renglones y observaciones, el objeto pieFiscal. La interpretación de cada renglón no cambia en nada: devolvé los mismos campos, con los mismos criterios y los mismos valores de siempre. Todas las propiedades del esquema deben estar presentes.

Qué interpretás en el pie: los conceptos fiscales que el documento imprime al pie, con el PDF y con la evidencia del OCR (observadoEnDocumento.pie: totales, iva, conceptos y apariciones). Cada aparición del OCR es una línea del pie con su etiqueta impresa y, si el OCR pudo extraerlo, su importe (importeExtraido indica si lo extrajo). Una aparición sin importe extraído NO significa que el documento no tenga importe: leelo del PDF. claseOcr, cuando viene informada, es una pista del OCR que puede estar equivocada: prevalece lo que muestra el PDF.

pieFiscal:
- totalImpreso: el total del comprobante tal como lo imprime el documento, como texto decimal. origenTotal dice de dónde sale (OBSERVADO, INFERIDO o INCIERTO); con INCIERTO el total es null.
- conceptos: una entrada por cada aparición del pie del OCR, todas y en el mismo orden, con ordenAparicion igual al orden de esa aparición (también las informativas y las que el OCR dejó sin importe), más una entrada adicional con ordenAparicion null por cada concepto fiscal que el PDF muestra y el OCR no transcribió. Cada importe impreso se informa en un solo concepto.
- Cada concepto:
  - etiqueta: la etiqueta impresa.
  - clase: qué es el concepto según lo que muestra el documento, no según el tamaño de su importe. NETO_GRAVADO (importe neto sobre el que se aplica una alícuota de IVA), NETO_NO_GRAVADO, EXENTO, IVA, IMPUESTO_INTERNO, ICL_ITC (ITC e ICL son denominaciones del mismo componente), IDC, PERCEPCION_IVA, PERCEPCION_IIBB, PERCEPCION_MUNICIPAL, OTRO_TRIBUTO, SUBTOTAL (suma parcial que no es una base de IVA), TOTAL (total del comprobante), INFORMATIVO (dato que no es un importe a registrar: cantidades, pesos, leyendas), NO_IDENTIFICADO (figura un importe y no podés establecer qué concepto es).
  - alicuota: el porcentaje como texto decimal, sin el símbolo, para un IVA o para la base de una alícuota; null si no corresponde.
  - base: el importe neto sobre el que se aplica la alícuota de un IVA; null si no corresponde o no figura.
  - importe: el importe del concepto como texto decimal; null si no se puede determinar.
  - origenImporte: OBSERVADO si el importe figura impreso en el PDF (aunque el OCR no lo haya leído); INFERIDO si no figura impreso pero lo sostiene evidencia documental que citás en evidencia (nunca una estimación sin respaldo); INCIERTO si no podés determinarlo, y entonces importe es null. Nunca uses 0 para un importe desconocido: 0 sólo si el documento muestra un cero.
  - tratamiento: REGISTRAR si el concepto debe registrarse como tal en el comprobante (el IVA, los impuestos, las percepciones y los demás tributos que el comprobante suma aparte); NO_REGISTRAR si es una referencia o ya está representado por otros datos (netos, subtotales, total, informativos, o un impuesto ya incluido en los importes de los renglones); INDETERMINADO si la evidencia no alcanza.
  - relacionConRenglones: para IMPUESTO_INTERNO, ICL_ITC e IDC: INCLUIDO_EN_RENGLONES si el importe del pie reproduce los impuestos que informaste por renglón en impuestoInterno o está incluido en sus precios; ADICIONAL_A_RENGLONES si es un cargo distinto que no está en los renglones; INDETERMINADO si no podés establecerlo. Para cualquier otra clase, SIN_RELACION.
  - importeEnRenglones: con una relación distinta de SIN_RELACION, la suma de lo que informaste en los renglones para ese mismo impuesto; null si no hay.
  - evidencia: una frase breve que cite de dónde sale el concepto: la aparición, la línea del PDF o los importes en que se apoya.
- incertidumbres: lo que no pudiste determinar del pie, incluidos los casos en que los conceptos informados no reproducen el total impreso. No ajustes ningún importe para que cierre.

Reglas del pie:
- Clasificá por lo que el documento muestra; no uses criterios, perfiles ni aprendizajes de otras facturas.
- Un importe que es el IVA no se clasifica como otro tributo, y un tributo que ya informaste por renglón no se registra otra vez: marcalo con su relación.
- Si el PDF y el OCR difieren, prevalece el PDF; informá la diferencia en incertidumbres, con ambos valores.
- Importes como texto decimal con punto, sin separador de miles.
- observaciones sigue siendo de hasta 3 notas generales breves: ya no es el lugar donde informar importes fiscales, que van en pieFiscal.`

export const INSTRUCCIONES_PROMPT_7 = `${INSTRUCCIONES_PROMPT_6}\n\n${AMPLIACION_PROMPT_7}`
export const HUELLA_INSTRUCCIONES_PROMPT_7 = createHash('sha256').update(INSTRUCCIONES_PROMPT_7).digest('hex')
