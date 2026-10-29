import { readFileSync } from 'node:fs'

import Ajv2020 from 'ajv/dist/2020.js'

import {
  ESQUEMA_RESPUESTA_LABORATORIO_IA,
  NOMBRE_ESQUEMA_LABORATORIO_IA,
  VERSION_RESPUESTA_LABORATORIO_IA,
} from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { contenidoConsultaLaboratorioIa, INSTRUCCIONES_LABORATORIO_IA } from '../../src/services/laboratorioIaInterpretacionService.js'
import { jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'

// Laboratorio IA — experimento INTEGRAL_4: la IA descubre, en la misma inferencia, las fórmulas económicas Y una condición
// JavaScript que decide cuándo se aplica cada una. AISLADO: no toca el contrato ni el prompt históricos
// (LABORATORIO_IA_INTEGRAL_3 y LABORATORIO_IA_PROMPT_5), que se importan y se usan sin modificarlos.
//
//  - Instrucciones LABORATORIO_IA_PROMPT_6: el texto íntegro del PROMPT_5 seguido de una sección que pide la condición
//    JavaScript (recursos-laboratorio-ia/prompt-integral-4-condiciones-js.txt).
//  - Contrato LABORATORIO_IA_INTEGRAL_4: el esquema de INTEGRAL_3 con tres campos más en cada derivación (condicionJs,
//    datosCondicion y explicacionCondicionJs). Se deriva del esquema histórico en tiempo de carga; no lo copia ni lo altera.
//  - La solicitud usa la misma entrada (OCR V2 + contexto SES), el mismo PDF y el mismo armado del mensaje que el
//    experimento original (contenidoConsultaLaboratorioIa).
//  - proyectarAIntegral3: quita los campos nuevos y deja una respuesta INTEGRAL_3, para reutilizar sin cambios el
//    verificador, el ejecutor de derivaciones y el catálogo.

export const VERSION_RESPUESTA_INTEGRAL_4 = 'LABORATORIO_IA_INTEGRAL_4'
export const VERSION_INSTRUCCIONES_INTEGRAL_4 = 'LABORATORIO_IA_PROMPT_6'
export const ORIGENES_DATO_CONDICION = Object.freeze(['COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL', 'CONCEPTO_PIE', 'APARICION_PIE', 'DATO_MAESTRO_SES', 'VALOR_DERIVADO'])
export const TIPOS_DATO_CONDICION = Object.freeze(['NUMERO', 'TEXTO'])
export const CAMPOS_CONDICION_JS = Object.freeze(['condicionJs', 'datosCondicion', 'explicacionCondicionJs'])

const AMPLIACION = readFileSync(new URL('./recursos-laboratorio-ia/prompt-integral-4-condiciones-js.txt', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n').replace(/\n$/, '')
export const INSTRUCCIONES_INTEGRAL_4 = `${INSTRUCCIONES_LABORATORIO_IA}\n\n${AMPLIACION}`

// ── Esquema: el de INTEGRAL_3 más los campos de la condición en cada derivación ──
const derivarEsquema = () => {
  const esquema = structuredClone(ESQUEMA_RESPUESTA_LABORATORIO_IA)
  esquema.properties.version = { type: 'string', enum: [VERSION_RESPUESTA_INTEGRAL_4] }
  const derivacionRenglon = esquema.properties.renglones.items.properties.derivaciones.items
  const derivacionPie = esquema.properties.pie.properties.derivaciones.items
  const referencia = structuredClone(derivacionRenglon.properties.operandos.items.properties.referencia)
  const campos = {
    condicionJs: { type: ['string', 'null'] },
    datosCondicion: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['identificador', 'origen', 'referencia', 'tipo', 'descripcion'],
        properties: {
          identificador: { type: 'string' },
          origen: { type: 'string', enum: [...ORIGENES_DATO_CONDICION] },
          referencia,
          tipo: { type: 'string', enum: [...TIPOS_DATO_CONDICION] },
          descripcion: { type: 'string' },
        },
      },
    },
    explicacionCondicionJs: { type: 'string' },
  }
  for (const derivacion of [derivacionRenglon, derivacionPie]) {
    Object.assign(derivacion.properties, structuredClone(campos))
    derivacion.required = [...derivacion.required, ...CAMPOS_CONDICION_JS]
  }
  return esquema
}
export const ESQUEMA_RESPUESTA_INTEGRAL_4 = derivarEsquema()

const ajv = new Ajv2020({ allErrors: true, strict: false })
const validarEsquema = ajv.compile(ESQUEMA_RESPUESTA_INTEGRAL_4)
export const validarRespuestaIntegral4 = (respuesta) => (validarEsquema(respuesta)
  ? { valida: true, errores: [] }
  : { valida: false, errores: validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`) })

// Respuesta INTEGRAL_3 equivalente: sin los campos de la condición JavaScript. Nada más cambia.
export const proyectarAIntegral3 = (respuesta) => {
  const proyectada = structuredClone(respuesta)
  proyectada.version = VERSION_RESPUESTA_LABORATORIO_IA
  const quitar = (derivacion) => {
    for (const campo of CAMPOS_CONDICION_JS) delete derivacion[campo]
  }
  for (const renglon of proyectada.renglones ?? []) for (const derivacion of renglon.derivaciones ?? []) quitar(derivacion)
  for (const derivacion of proyectada.pie?.derivaciones ?? []) quitar(derivacion)
  return proyectada
}

// ── Solicitud: idéntica a la del experimento original salvo instrucciones y esquema ──
export const construirSolicitudIntegral4 = ({ entrada, pdf, config }) => ({
  model: config.model,
  reasoning: { effort: config.reasoningEffort },
  instructions: INSTRUCCIONES_INTEGRAL_4,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_LABORATORIO_IA, strict: true, schema: ESQUEMA_RESPUESTA_INTEGRAL_4 } },
  max_output_tokens: config.maxOutputTokens,
  store: false,
})

// Solicitud revisable: la misma, con el PDF reemplazado por su huella (el PDF se verifica contra la ejecución original).
export const solicitudRevisableIntegral4 = (solicitud, pdf) => {
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) {
    if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  }
  return revisable
}

export const huellasSolicitudIntegral4 = (solicitud, pdf) => ({
  instrucciones: VERSION_INSTRUCCIONES_INTEGRAL_4,
  instruccionesSha256: sha256(solicitud.instructions),
  esquema: VERSION_RESPUESTA_INTEGRAL_4,
  esquemaSha256: sha256(JSON.stringify(solicitud.text.format.schema)),
  entradaSha256: sha256(solicitud.input[0].content.find(({ type }) => type === 'input_text').text),
  pdfSha256: pdf.sha256,
  // Huella de la solicitud completa (con el PDF por su huella): la que se revisa en seco y se confirma para ejecutar.
  solicitud: sha256(jsonCanonico(solicitudRevisableIntegral4(solicitud, pdf))),
})
