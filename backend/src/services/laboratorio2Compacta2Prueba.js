import { createHash } from 'node:crypto'

import { preciosLaboratorio2 } from '../config/laboratorioIaConfig.js'
import {
  ESQUEMA_RESPUESTA_COMPACTA_2, NOMBRE_ESQUEMA_COMPACTA_2, enriquecerEntradaCompacta2, huellaEsquemaCompacta2,
} from '../domain/laboratorioIa/contratoCompacta2.js'
import { INSTRUCCIONES_PROMPT_6 } from '../domain/laboratorioIa/promptsLaboratorio2.js'
import { HUELLA_INSTRUCCIONES_PROMPT_7, INSTRUCCIONES_PROMPT_7 } from '../domain/laboratorioIa/promptsLaboratorio2PieFiscal.js'
import { ESQUEMA_RESPUESTA } from '../../scripts/experimentos/laboratorio2Lincoln254179.mjs'
import { contenidoConsultaLaboratorioIa, estimarCostoUsd } from './laboratorioIaInterpretacionService.js'

// Prueba aislada de LABORATORIO_2_RESPUESTA_COMPACTA_2 (pie fiscal estructurado). Sólo PREPARA la solicitud y la revisa: no llama a OpenAI,
// no lee ni escribe bases de datos y no toca archivos. La llamada real (una sola, con autorización expresa) la hace el script de la
// prueba aislada; el servicio de Laboratorio 2, Review y NuevoComprobante no usan todavía este contrato.

export const MODELO_COMPACTA_2 = 'gpt-6.1-terra'
export const RAZONAMIENTO_COMPACTA_2 = 'low'
export const MAX_SALIDA_COMPACTA_2 = 32_000

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export const construirSolicitudCompacta2 = ({ entrada, pdf, seleccion = { model: MODELO_COMPACTA_2, reasoningEffort: RAZONAMIENTO_COMPACTA_2 } }) => ({
  model: seleccion.model,
  reasoning: { effort: seleccion.reasoningEffort },
  instructions: INSTRUCCIONES_PROMPT_7,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_COMPACTA_2, strict: true, schema: ESQUEMA_RESPUESTA_COMPACTA_2 } },
  max_output_tokens: MAX_SALIDA_COMPACTA_2,
  store: false,
})

// Estimación de costo ANTES de llamar, a partir de una ejecución de referencia con COMPACTA_1 (mismo PDF y mismo modelo): a sus tokens de
// entrada se suma el texto agregado (sección del pie, esquema ampliado y una reserva para la evidencia enriquecida) a razón de 4 caracteres por
// token; la salida se estima por rango sobre la de referencia (el pie agrega entre 500 y 1.500 tokens). Es una cota orientativa con la tarifa
// configurada, no un costo facturado.
const RESERVA_EVIDENCIA_TOKENS = 200
export const estimarCostoCompacta2 = ({ solicitud, referencia, precios = preciosLaboratorio2 }) => {
  const tarifa = precios(solicitud.model)
  const caracteresAgregados = (solicitud.instructions.length - INSTRUCCIONES_PROMPT_6.length)
    + (JSON.stringify(solicitud.text.format.schema).length - JSON.stringify(ESQUEMA_RESPUESTA).length)
  const tokensAgregados = Math.ceil(caracteresAgregados / 4) + RESERVA_EVIDENCIA_TOKENS
  const tokensEntrada = referencia?.entrada == null ? null : referencia.entrada + tokensAgregados
  const salida = referencia?.salida == null ? null : { minimo: referencia.salida + 500, maximo: referencia.salida + 1500 }
  if (tarifa == null || tokensEntrada == null || salida == null) return { tarifa, tokensAgregados, tokensEntrada, salida, costoUsd: null }
  return {
    tarifa, tokensAgregados, tokensEntrada, salida,
    costoUsd: {
      minimo: estimarCostoUsd({ entrada: tokensEntrada, salida: salida.minimo }, tarifa),
      maximo: estimarCostoUsd({ entrada: tokensEntrada, salida: salida.maximo }, tarifa),
    },
  }
}

export const prepararPruebaCompacta2 = ({ entrada, datos, pdf, seleccion }) => {
  const entradaEnriquecida = enriquecerEntradaCompacta2({ entrada, datos })
  const solicitud = construirSolicitudCompacta2({ entrada: entradaEnriquecida, pdf, seleccion })
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes ?? pdf.bytes.length} bytes, sha256 ${pdf.sha256}]`
  return {
    entrada: entradaEnriquecida,
    solicitud,
    solicitudRevisable: revisable,
    huellas: {
      instrucciones: 'LABORATORIO_2_PROMPT_7', instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_7,
      esquema: 'LABORATORIO_2_RESPUESTA_COMPACTA_2', esquemaSha256: huellaEsquemaCompacta2(),
      solicitud: sha256(JSON.stringify(revisable)),
    },
  }
}
