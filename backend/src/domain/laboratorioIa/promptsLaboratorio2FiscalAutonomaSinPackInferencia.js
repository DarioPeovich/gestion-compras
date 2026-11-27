import { createHash } from 'node:crypto'

import { ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1 } from './contratoFiscalIncertidumbre.js'
import { HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK, INSTRUCCIONES_PROMPT_8_8_SIN_PACK } from './promptsLaboratorio2FiscalAutonomaSinPack.js'

// Laboratorio 2 — PROMPT_8.8_SIN_PACK_INFERENCIA (EXPERIMENTAL, SEGUNDO EXPERIMENTO; no se registra como familia del servicio ni se expone al operador).
// Parte del texto EXACTO de PROMPT_8.8_SIN_PACK (que NO se modifica: se verifica su huella) y le AGREGA, al final, un único bloque que pide propuestas de PackCompra
// inferidas de la evidencia documental y del artículo SES vinculado. No se envía PackCompra como entrada y los resultados económicos se interpretan como antes.
// El esquema de respuesta es el vigente MÁS una propiedad: `propuestasPackCompra`. Es sólo informativa: no se persiste ni alimenta ninguna economía.
export const VERSION_INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA = 'LABORATORIO_2_PROMPT_8_8_SIN_PACK_INFERENCIA_1'
export const HUELLA_SIN_PACK_REQUERIDA = 'c80065f0c1317371ffbfb976b8044641394f8078d4c9b35435ed034a63324546'

export const BLOQUE_INFERENCIA_PACK = `

Propuestas de PackCompra (propuestasPackCompra): además de todo lo anterior, por cada renglón de tipo ARTICULO informá en propuestasPackCompra, con su numeroLinea y su articuloSesId, los valores posibles de PackCompra que puedas inferir de la evidencia documental (descripción impresa, cantidades, precios y cualquier indicación de bulto, caja o presentación) y del artículo SES asociado. PackCompra es la cantidad de unidades de stock SES (la unidad mínima en que SES lleva el artículo) que contiene la presentación en que el proveedor vende ese artículo, por ejemplo el bulto o la caja. No es la cantidad facturada en el renglón ni el contenido del producto (gramos, mililitros, unidades dentro de un envase que SES no lleva como unidad de stock): distinguí siempre estas tres magnitudes. Si la evidencia admite más de una presentación, listalas todas; cada una lleva unidadesPorPack (entero positivo, como texto) y una justificacion breve que cite la evidencia. Si no hay evidencia suficiente, devolvé la lista vacía: no inventes ni fuerces una propuesta. Las propuestas son sólo informativas: no modifican ninguno de los resultados económicos anteriores, que se interpretan exactamente como si no se pidieran. Los renglones que no son ARTICULO llevan una lista vacía.`

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')

export const derivarInstruccionesInferencia = (sinPack) => {
  if (sha256(sinPack) !== HUELLA_SIN_PACK_REQUERIDA) throw new Error('PROMPT_8.8_SIN_PACK cambió: la variante de inferencia sólo se deriva del texto aprobado')
  return `${sinPack}${BLOQUE_INFERENCIA_PACK}`
}

// Esquema vigente + `propuestasPackCompra`. No muta el esquema original.
export const derivarEsquemaInferencia = (esquema) => {
  const copia = structuredClone(esquema)
  copia.properties.propuestasPackCompra = {
    type: 'array',
    items: {
      type: 'object',
      additionalProperties: false,
      required: ['numeroLinea', 'articuloSesId', 'propuestas'],
      properties: {
        numeroLinea: { type: 'integer' },
        articuloSesId: { type: ['integer', 'null'] },
        propuestas: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['unidadesPorPack', 'justificacion'],
            properties: { unidadesPorPack: { type: 'string', pattern: '^[1-9][0-9]*$' }, justificacion: { type: 'string' } },
          },
        },
      },
    },
  }
  copia.required = [...copia.required, 'propuestasPackCompra']
  return copia
}

if (HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK !== HUELLA_SIN_PACK_REQUERIDA) throw new Error('La huella exportada de PROMPT_8.8_SIN_PACK no coincide con la aprobada')

export const INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA = derivarInstruccionesInferencia(INSTRUCCIONES_PROMPT_8_8_SIN_PACK)
export const HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA = sha256(INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA)
export const ESQUEMA_RESPUESTA_INFERENCIA_PACK = derivarEsquemaInferencia(ESQUEMA_RESPUESTA_FISCAL_INCERTIDUMBRE_1)
export const HUELLA_ESQUEMA_INFERENCIA_PACK = sha256(JSON.stringify(ESQUEMA_RESPUESTA_INFERENCIA_PACK))

// Separa la respuesta en la parte económica (contrato vigente, idéntico al de siempre) y las propuestas (informativas).
export const separarPropuestas = (json) => {
  if (json == null || typeof json !== 'object') return { economica: json, propuestas: null }
  const { propuestasPackCompra, ...economica } = json
  return { economica, propuestas: propuestasPackCompra ?? null }
}
