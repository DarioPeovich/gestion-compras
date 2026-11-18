import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_3 } from './promptsLaboratorio2.js'

// Laboratorio 2 — prompt para el contrato LABORATORIO_2_RESPUESTA_ECONOMICA_2.
// LABORATORIO_2_PROMPT_4 = LABORATORIO_2_PROMPT_3 íntegro (criterios económicos probados con Terra Low) + una sección final que define
// únicamente la forma ampliada de la respuesta. PROMPT_2 y PROMPT_3 no se modifican y siguen reproduciendo las ejecuciones COMPACTA_1.
// La sección no agrega criterios económicos ni reglas por proveedor, no pide fórmulas y no usa valores de ejemplo.

export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_4 = 'LABORATORIO_2_PROMPT_4'

export const AMPLIACION_PROMPT_4 = `Forma de la respuesta ampliada (LABORATORIO_2_RESPUESTA_ECONOMICA_2). Esta sección reemplaza únicamente lo que las instrucciones anteriores dicen sobre la FORMA de la respuesta: el campo version, el contenido de «importesDocumentales» y los demás campos de salida. Los criterios económicos anteriores no cambian: las comprobaciones independientes, la conciliación del documento y el contrato de impuestos internos de combustibles siguen vigentes, y los cuatro valores interpretados (cantidadFisica, costoUnitarioFisico, netoLinea, impuestoInterno) se determinan exactamente como antes.

Estructura: version con el valor LABORATORIO_2_RESPUESTA_ECONOMICA_2, renglones (uno por cada renglón del JSON recibido, todos y en el mismo orden), pieFiscal y observaciones (hasta 3). Todas las propiedades del esquema deben estar presentes: un dato ausente se informa con null (o con su situación) y una colección sin elementos con una lista vacía.

Cada renglón:
- numeroLinea y articuloSesId exactamente como figuran en el JSON recibido. tipoRenglon es ARTICULO si el renglón tiene artículo SES en conocidoPorSes, y CONCEPTO si no lo tiene (articuloSesId null). No inventes un artículo para un concepto ni lo clasifiques por tu cuenta.
- cantidadDocumental: lo que el documento imprime. situacion, valor (la cantidad impresa como texto decimal), unidadObservada (la unidad impresa, o null), magnitudInterpretada (qué magnitud interpretaste que representa: UNIDAD_FISICA, PACK, OTRA_UNIDAD_DOCUMENTAL, INDETERMINADA o NO_APLICA) y evidencia (texto breve impreso que lo respalda, o null).
- cantidadFisica, costoUnitarioFisico, netoLinea e impuestoInterno: los mismos valores interpretados de siempre (null si no se pueden determinar). En «situaciones» informá, para cada uno, por qué tiene o no valor:
  - DETERMINADO: lo determinaste y el valor no es null.
  - CERO_DOCUMENTADO: el documento muestra un valor cero respaldado por un importe documental que vale cero y por su evidencia; el valor es 0.
  - AUSENTE_COMPROBADO: revisaste el documento y ese dato no figura en él (valor null).
  - CONCEPTO_NO_IDENTIFICADO: figura un importe que no podés asignar a un concepto conocido (valor null).
  - INDETERMINADO: la evidencia no alcanza para determinarlo (valor null).
  - NO_APLICA: no corresponde a ese renglón, por ejemplo la cantidad física de un concepto que no es un artículo (valor null).
  Nunca uses 0 para un valor desconocido: eso es INDETERMINADO con valor null.
- importesDocumentales: los importes IMPRESOS en que se apoyan tus valores, cada uno UNA sola vez, con un id propio del renglón (I1, I2, I3… sin repetir dentro del renglón), tipo, magnitud (qué mide el importe: UNITARIO_DOCUMENTAL si es por la unidad en que está expresada la cantidad impresa, UNITARIO_FISICO si es por unidad física, TOTAL_LINEA, TOTAL_DOCUMENTO, PORCENTAJE, OTRA o INDETERMINADA), valor tal como figura impreso (texto decimal con punto, sin separador de miles, hasta 12 decimales), columna (el encabezado impreso, o null) y evidencia (texto breve impreso que lo respalda). Un importe documental es lo que el documento imprime: no lo corrijas, no lo redondees y no registres como importe un valor que calculaste vos. Si no podés clasificar su tipo o su magnitud, usá NO_IDENTIFICADO o INDETERMINADA en lugar de forzar una clasificación.
- descuentosBonificaciones: una entrada por cada descuento o bonificación del renglón (lista vacía si no hay), con tipo, situacion, importeId (el id del importe que lo contiene), baseImporteId (el id del importe sobre el que se aplica, o null si no está identificado) e incorporadoEnNeto (true si el precio o el importe que usaste ya lo incluye, false si no, null si no podés determinarlo). No repitas su valor: se referencia por id.
- impuestos: una entrada por cada impuesto que el renglón muestra (lista vacía si no hay), con tipo (IVA, ICL_ITC, IDC, IMPUESTO_INTERNO_NO_COMBUSTIBLE u OTRO), situacion, importeId, tratamiento (INCLUIDO si ya está comprendido en un importe impreso del renglón, ADICIONAL si se suma aparte, INDETERMINADO o NO_APLICA) y referenciaImporteId (el importe en el que está incluido o al que se adiciona). Si el tratamiento es INCLUIDO o ADICIONAL, referenciaImporteId es obligatorio; si no podés determinarlo, el tratamiento es INDETERMINADO. ITC e ICL son el mismo componente (tipo ICL_ITC): nunca los registres como dos componentes ni los sumes.
- totalDocumentalLinea: situacion e importeId del importe de tipo TOTAL_LINEA que imprime el documento para el renglón (importeId null si no se puede determinar).
- fundamentos: por cada valor interpretado que tenga apoyo (CANTIDAD_FISICA, COSTO_UNITARIO_FISICO, NETO_LINEA, IMPUESTO_INTERNO), una entrada con los id de los importes del renglón en que se apoya. Son referencias, no fórmulas.
- explicacion e incertidumbres: como antes (breves).

pieFiscal: situacion; importesDocumentales (los importes impresos del pie, con ids propios del pie —I1, I2…— independientes de los de los renglones y con las mismas reglas); netos (cada neto del pie con su tipo GRAVADO, NO_GRAVADO, EXENTO u OTRO, su situacion y el importeId); iva (una fila por cada alícuota, con la situación y la referencia de su base —importe de tipo BASE_IVA o NETO—, de su alícuota —ALICUOTA_IVA— y de su importe de IVA —IVA—); tributos (cada impuesto, percepción o retención del pie, con tipo, rolDocumental, situacion, importeId, tratamiento y referenciaImporteId); totalFinalDocumental (situacion e importeId del importe de tipo TOTAL_FINAL); incertidumbres del pie.

Consistencia (se verifica después de tu respuesta):
- Toda referencia debe ser el id de un importe definido en el MISMO renglón, o en el MISMO pie para las referencias del pie. Nunca referencies un id de otro renglón ni inventes ids.
- Toda situación DETERMINADO lleva valor o referencia no nulos. Las situaciones AUSENTE_COMPROBADO, CONCEPTO_NO_IDENTIFICADO, INDETERMINADO y NO_APLICA llevan valor o referencia null.
- Los valores interpretados van sólo en los cuatro campos del renglón; los importes documentales conservan lo impreso. No agregues fórmulas ni derivaciones.
- Las diferencias de redondeo o de conciliación se informan en incertidumbres u observaciones; no se corrigen ni se ajustan importes para que cierren.`

export const INSTRUCCIONES_PROMPT_4 = `${INSTRUCCIONES_PROMPT_3}\n\n${AMPLIACION_PROMPT_4}`

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export const PROMPTS_LABORATORIO_2_ECONOMICA_V2 = Object.freeze({
  [VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_4]: Object.freeze({
    version: VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_4,
    instrucciones: INSTRUCCIONES_PROMPT_4,
    sha256: sha256(INSTRUCCIONES_PROMPT_4),
  }),
})
export const PROMPT_ACTIVO_ECONOMICA_V2 = VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_4
