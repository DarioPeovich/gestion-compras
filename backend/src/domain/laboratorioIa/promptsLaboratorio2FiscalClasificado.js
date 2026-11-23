import { createHash } from 'node:crypto'

import { INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1 } from './promptsLaboratorio2FiscalObjetivos.js'
import { VERSION_RESPUESTA_FISCAL_CLASIFICADO_1 } from './contratoFiscalClasificado.js'

// Laboratorio 2 — PROMPT_8.1 (LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1). Derivado de PROMPT_8, que NO se modifica: se parte de su texto exacto y se
// le agregan, en lugares fijos, (1) la versión de su contrato, (2) la clasificación explícita de cada renglón (tipoRenglon) y (3) el vínculo de cada
// percepción con su renglón de origen (numeroLineaOrigen). Es el mismo estilo de objetivos: SES define qué necesita y la IA decide cómo obtenerlo.

export const VERSION_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 = 'LABORATORIO_2_PROMPT_8_1_FISCAL_CLASIFICADO_1'

const reemplazarUnaVez = (texto, ancla, nuevo) => {
  if (texto.split(ancla).length !== 2) throw new Error(`PROMPT_8.1: el ancla no existe exactamente una vez en PROMPT_8: ${ancla.slice(0, 60)}`)
  return texto.replace(ancla, () => nuevo)
}

const ANCLA_VERSION = 'version LABORATORIO_2_RESPUESTA_FISCAL_EXPERIMENTAL_1'
const ANCLA_FISCAL_LINEA = '- fiscalLinea: el IVA del renglón (alícuota, base e importe), los importes totales del renglón de ICL/ITC, IDC y otro impuesto interno, la procedencia de cada uno y una evidencia breve.'
const ANCLA_RESULTADO = 'Resultado fiscal (resultadoFiscal): el pie económico final y canónico del comprobante, sin duplicaciones:'
const ANCLA_PIE = '\n\nPie impreso (pieFiscal):'

const TIPO_RENGLON = `
- tipoRenglon: la naturaleza económica del renglón documental según tu interpretación. ARTICULO: mercadería o artículo que SES recibe y que tiene artículo SES asociado. CONCEPTO_COMERCIAL: servicio, flete, cargo u otro concepto comercial del proveedor que no es un artículo ni un tributo. PERCEPCION: percepción u otro tributo que el comprobante suma aparte del IVA y de los impuestos internos. Un renglón PERCEPCION no es una entrega ni un servicio: no lleva artículo SES, cantidad, costo ni neto de artículo, y su importe se informa en resultadoFiscal.percepciones y no en los netos.`

const NUMERO_LINEA_ORIGEN = `

Cada percepción de resultadoFiscal.percepciones lleva numeroLineaOrigen: el numeroLinea del renglón PERCEPCION donde el documento la imprime en el detalle, o null si sólo figura en el pie. Una percepción impresa en el detalle y repetida en el pie es una sola: se informa una vez, con su numeroLineaOrigen, y la repetición se registra en representacionesRepetidas. Cada renglón PERCEPCION es el origen de una única percepción.`

export const INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 = [
  [ANCLA_VERSION, `version ${VERSION_RESPUESTA_FISCAL_CLASIFICADO_1}`],
  [ANCLA_FISCAL_LINEA, `${ANCLA_FISCAL_LINEA}${TIPO_RENGLON}`],
  [ANCLA_PIE, `${NUMERO_LINEA_ORIGEN}${ANCLA_PIE}`],
].reduce((texto, [ancla, nuevo]) => reemplazarUnaVez(texto, ancla, nuevo), INSTRUCCIONES_PROMPT_8_FISCAL_OBJETIVOS_1)

export const HUELLA_INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1 = createHash('sha256').update(INSTRUCCIONES_PROMPT_8_1_FISCAL_CLASIFICADO_1).digest('hex')
