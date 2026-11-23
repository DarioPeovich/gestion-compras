import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1 } from './promptsLaboratorio2FiscalIncertidumbre.js'
import { VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from './contratoFiscalIncertidumbre.js'
import { CLAVE_CATALOGOS_EN_ENTRADA, VERSION_RESPUESTA_FISCAL_CATALOGOS_1 } from './contratoFiscalCatalogos.js'

// Laboratorio 2 — PROMPT_8.3 EXPERIMENTAL (LABORATORIO_2_PROMPT_8_3_FISCAL_CATALOGOS_1). Derivado de PROMPT_8.2, que NO se modifica: se parte de su texto exacto
// y se le agregan (1) la versión de su contrato y (2) la propuesta del tributo y del rol SES de cada percepción a partir de los catálogos reales de la
// empresa que recibe en la entrada. Sin catálogo suficiente o con duda, Terra no propone. No forma parte del selector habitual ni de las familias operativas.

export const VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1 = 'LABORATORIO_2_PROMPT_8_3_FISCAL_CATALOGOS_1'

const reemplazarUnaVez = (texto, ancla, nuevo) => {
  if (texto.split(ancla).length !== 2) throw new Error(`PROMPT_8.3: el ancla no existe exactamente una vez en PROMPT_8.2: ${ancla.slice(0, 60)}`)
  return texto.replace(ancla, () => nuevo)
}

const ANCLA_VERSION = `version ${VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1}`
const ANCLA_PERCEPCION_RENGLON = 'Cada renglón PERCEPCION es el origen de una única percepción.'

const PROPUESTA_TRIBUTARIA = `

Propuesta del tributo y del rol SES de cada percepción (propuestaTributaria): el JSON que recibís incluye ${CLAVE_CATALOGOS_EN_ENTRADA}, con los tributos (id, nombre, abreviatura, tipo) y los roles tributarios (id, nombre, clase) reales de la empresa que registra este comprobante. Para cada elemento de resultadoFiscal.percepciones proponé qué tributo del catálogo y qué rol corresponden a ese importe, según lo que el documento imprime (su etiqueta, el régimen, la jurisdicción y las leyendas) y lo que describe el catálogo. estado PROPUESTA: tributoSesId y tributosRolesID con identificadores tomados exactamente del catálogo recibido. estado SIN_CORRESPONDENCIA_CONFIABLE: ambos en null, cuando el catálogo no permite identificar con razonable certeza el tributo y el rol, o hay más de una opción plausible. Preferí no proponer antes que adivinar: no inventes identificadores, no uses ninguno que no figure en el catálogo recibido y no decidas por el nombre del proveedor ni por criterios de otras facturas. explicacion: en una frase, la evidencia del documento y del catálogo que sostiene la propuesta, o por qué no hay una correspondencia confiable. Es sólo una propuesta que el operador revisa y confirma: no cambia ningún importe ni la clase de la percepción.`

export const INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1 = [
  [ANCLA_VERSION, `version ${VERSION_RESPUESTA_FISCAL_CATALOGOS_1}`],
  [ANCLA_PERCEPCION_RENGLON, `${ANCLA_PERCEPCION_RENGLON}${PROPUESTA_TRIBUTARIA}`],
].reduce((texto, [ancla, nuevo]) => reemplazarUnaVez(texto, ancla, nuevo), INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1)

export const HUELLA_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1).digest('hex')
