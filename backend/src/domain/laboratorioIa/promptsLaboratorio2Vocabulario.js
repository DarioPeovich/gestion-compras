import { createHash } from 'node:crypto'

import { AMPLIACION_MODALIDAD_SUGERIDA, INSTRUCCIONES_PROMPT_7_LIBRE } from './promptsLaboratorio2Libre.js'

// Laboratorio 2 — variante EXPERIMENTAL LABORATORIO_2_PROMPT_7_VOCABULARIO (sin uso operativo). No modifica ninguna versión existente.
//
// Parte de LABORATORIO_2_PROMPT_7_LIBRE y reemplaza ÚNICAMENTE su sección «Modalidad de facturación sugerida» por otra que fija el
// vocabulario sin ambigüedad (unidad física individual, presentación comercial, unidad de venta, cantidad documental) y explica el contexto
// comercial: el sentido de los valores de la modalidad sugerida (UNIDAD_FISICA / PRESENTACION, en lugar de UNIDAD / PACK, que podían leerse
// como «unidad de venta») y qué es modalidadHabitualProveedor (conocimiento comercial aportado por SES, con su procedencia y su nivel de
// confirmación, que no impide contrastar la evidencia documental). Todo lo demás —criterios económicos por renglón, combustibles, impuestos
// internos y pie fiscal— queda literalmente igual. No agrega fórmulas, conversiones obligatorias ni excepciones por proveedor, y no asume
// que la descripción del maestro SES determine la unidad de stock. Las reglas de uso de una sugerencia son las de la variante libre.
// Cada reemplazo se verifica al cargar el módulo: si el texto base cambiara, falla en lugar de seguir.

export const VERSION_INSTRUCCIONES_LABORATORIO_2_PROMPT_7_VOCABULARIO = 'LABORATORIO_2_PROMPT_7_VOCABULARIO'

export const AMPLIACION_VOCABULARIO_Y_MODALIDAD = `Vocabulario y modalidad de facturación sugerida (reemplaza lo que las instrucciones anteriores dicen sobre modoFacturacion y unidadesPorPackConfirmadas y fija el sentido de «unidad», «presentación» y «unidad de venta» donde se usen; no cambia ningún otro criterio):
Vocabulario (estos términos tienen un único significado en toda la respuesta):
- Unidad física individual: la unidad mínima en que SES lleva el stock del artículo SES confirmado (articuloSesId); es lo que se cuenta al recibir la mercadería. cantidadFisica y costoUnitarioFisico se expresan siempre en unidades físicas individuales. La descripción del maestro SES es evidencia sobre el artículo, pero no siempre determina por sí sola su unidad de stock: contrastala con el resto de los datos confirmados y con el documento.
- Presentación comercial: agrupación de varias unidades físicas individuales con la que un artículo se vende o se describe (pack, caja, bulto u otra). Una presentación de una sola unidad física equivale a la unidad física individual. Que una descripción impresa o del maestro mencione una presentación no implica que la cantidad impresa esté expresada en esa presentación.
- Unidad de venta de un renglón: la magnitud a la que se refieren la cantidad impresa y el precio unitario impreso de ese renglón. Puede ser una unidad física individual, una presentación comercial u otra magnitud, y es lo que hay que determinar con la evidencia: no es un dato dado.
- Cantidad documental: la cantidad impresa en el renglón, expresada en la unidad de venta de ese renglón.
- packCompraConfirmadoRevision: cuántas unidades físicas individuales contiene la presentación de compra SES del artículo. Es un dato confirmado del artículo; no declara cuál es la unidad de venta del renglón.
Qué está confirmado y qué es una sugerencia:
- articuloSesId y packCompraConfirmadoRevision de cada renglón son datos confirmados por el operador.
- modoFacturacion y unidadesPorPackConfirmadas, cuando no son null, los confirmó expresamente el operador para ese renglón y son un dato dado que no cuestionás: modoFacturacion UNIDAD significa que la unidad de venta del renglón es la unidad física individual, y PACK que es una presentación comercial de unidadesPorPackConfirmadas unidades físicas individuales. Cuando son null, el operador NO confirmó la modalidad de ese renglón.
- sugerenciasSES, si viene, contiene la modalidad que SES sugiere por renglón y su origen. modalidadSugerida UNIDAD_FISICA significa que la unidad de venta del renglón sería la unidad física individual; PRESENTACION significa que sería una presentación comercial de unidadesFisicasPorPresentacionSugeridas unidades físicas individuales. Una sugerencia no es una confirmación del operador ni una conclusión: es una hipótesis de trabajo que podés aceptar o cuestionar.
- modalidadHabitualProveedor, cuando no es null, es conocimiento comercial que SES aporta sobre el proveedor del documento: valor indica cómo expresa habitualmente ese proveedor la cantidad impresa de sus renglones (UNIDADES_FISICAS: en unidades físicas individuales; PRESENTACIONES: en presentaciones comerciales), procedencia dice de dónde proviene y confirmadaPorOperador indica si el operador lo confirmó. Es información contextual confiable para razonar: no es una conclusión sobre este documento ni una orden, y no te impide contrastarla con la evidencia documental; si el documento la contradice, informá la discrepancia. Cuando es null, SES no tiene una modalidad habitual confirmada de ese proveedor.
Cómo usar una sugerencia:
- Interpretá la cantidad impresa y el precio unitario impreso conjuntamente con el resto de la evidencia del documento (bonificaciones, impuestos, importe de la línea y pie), con las mismas reglas de interpretación de cantidad que rigen cuando la magnitud es desconocida. Aceptá la sugerencia sólo si esa evidencia la sostiene.
- Si la evidencia la contradice, apartate de ella: devolvé la cantidad física que la evidencia sostiene y explicá en las incertidumbres del renglón cuál era la sugerencia, qué interpretación adoptaste y por qué.
- Si la evidencia no alcanza para decidir entre interpretaciones posibles, devolvé null en los valores que dependen de la cantidad física y explicá la incertidumbre.
- No multipliques ni dividas ninguna cantidad por packCompraConfirmadoRevision ni por unidadesFisicasPorPresentacionSugeridas por el solo hecho de que exista la sugerencia: la cantidad física es la que surge de la evidencia.
- No uses criterios propios de un proveedor ni de una marca.`

const reemplazarExacto = (texto, antes, despues) => {
  if (texto.split(antes).length !== 2) throw new Error(`PROMPT_7_VOCABULARIO: el texto base no contiene exactamente una vez: ${antes.slice(0, 60)}…`)
  return texto.replace(antes, () => despues)
}

export const INSTRUCCIONES_PROMPT_7_VOCABULARIO = reemplazarExacto(INSTRUCCIONES_PROMPT_7_LIBRE, AMPLIACION_MODALIDAD_SUGERIDA, AMPLIACION_VOCABULARIO_Y_MODALIDAD)
export const HUELLA_INSTRUCCIONES_PROMPT_7_VOCABULARIO = createHash('sha256').update(INSTRUCCIONES_PROMPT_7_VOCABULARIO).digest('hex')
