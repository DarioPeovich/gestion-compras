import { readFileSync } from 'node:fs'

import Ajv2020 from 'ajv/dist/2020.js'

import { NOMBRE_ESQUEMA_LABORATORIO_IA } from '../../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { contenidoConsultaLaboratorioIa } from '../../src/services/laboratorioIaInterpretacionService.js'
import { jsonCanonico, sha256 } from './catalogoDerivacionesIntegral3.js'
import { ESQUEMA_RESPUESTA_INTEGRAL_4, INSTRUCCIONES_INTEGRAL_4 } from './contratoIntegral4LaboratorioIa.js'

// Laboratorio IA — experimento INTEGRAL_5: igual que INTEGRAL_4 (fórmulas y condiciones JavaScript en la misma inferencia,
// mismo PDF, misma evidencia OCR, mismo matching y mismos datos maestros) más la presentación que el operador confirmó por
// renglón, y con la responsabilidad repartida de otro modo: la IA descubre cantidad y costo en UNIDADES FÍSICAS y SES
// convierte a unidades SES. AISLADO: importa sin modificarlos los contratos y prompts anteriores (INTEGRAL_3/4, PROMPT_5/6).
//
//  - Instrucciones LABORATORIO_IA_PROMPT_7: el texto de PROMPT_6 con cuatro frases reemplazadas (las que hablaban de
//    cantidad y precio SES) seguido de una sección propia
//    (recursos-laboratorio-ia/prompt-integral-5-presentacion-confirmada.txt).
//  - Contrato LABORATORIO_IA_INTEGRAL_5: el esquema de INTEGRAL_4 con tres diferencias, derivadas al cargar:
//      1. cantidadSes → cantidadFisica y precioCostoUnitarioSes → costoUnitarioFisico (también en los componentes
//         derivables y en las magnitudes CANTIDAD_SES / UNITARIO_SES → CANTIDAD_FISICA / UNITARIO_FISICO);
//      2. un origen nuevo, PRESENTACION_CONFIRMADA, para operandos y datos de condición;
//      3. referencia.campoPresentacion (modoFacturacion | unidadesPorPackConfirmadas) en toda referencia estructurada.
//  - Entrada LABORATORIO_IA_ENTRADA_2: la original más confirmadoPorOperador. Nada de INTEGRAL_4 (fórmulas, condiciones o
//    valores) forma parte de lo que recibe la IA.

export const VERSION_RESPUESTA_INTEGRAL_5 = 'LABORATORIO_IA_INTEGRAL_5'
export const VERSION_INSTRUCCIONES_INTEGRAL_5 = 'LABORATORIO_IA_PROMPT_7'
export const VERSION_ENTRADA_INTEGRAL_5 = 'LABORATORIO_IA_ENTRADA_2'
export const ORIGEN_PRESENTACION_CONFIRMADA = 'PRESENTACION_CONFIRMADA'
export const CAMPOS_PRESENTACION = Object.freeze(['modoFacturacion', 'unidadesPorPackConfirmadas'])
export const RENOMBRES_INTEGRAL_5 = Object.freeze({
  cantidadSes: 'cantidadFisica',
  precioCostoUnitarioSes: 'costoUnitarioFisico',
  CANTIDAD_SES: 'CANTIDAD_FISICA',
  UNITARIO_SES: 'UNITARIO_FISICO',
})

// Quién hace qué. La IA no ve ni calcula la conversión a unidades SES: su esquema no tiene esos campos.
export const RESPONSABILIDADES_INTEGRAL_5 = Object.freeze({
  ia: Object.freeze([
    'cantidadFisica: unidades físicas del producto, con fórmula reutilizable',
    'costoUnitarioFisico: costo por unidad física (descuentos, bonificaciones e impuestos según corresponda), con fórmula reutilizable',
    'condicionJs de aplicabilidad para cada fórmula',
    'interpretar las cantidades documentales, incluso las no convencionales',
    'valor por renglón y evidencia que lo respalda',
  ]),
  ses: Object.freeze([
    'ejecutar y verificar las fórmulas propuestas',
    'evaluar las condiciones JavaScript',
    'detectar condiciones ambiguas, contradictorias o no aplicables',
    'cantidadSes = cantidadFisica / packVentaEfectivo (unidadesPorPackVenta del maestro; null equivale a 1)',
    'precioCostoUnitarioSes = costoUnitarioFisico × packVentaEfectivo',
    'conciliar los resultados con la factura (económica y fiscal)',
  ]),
})

const AMPLIACION = readFileSync(new URL('./recursos-laboratorio-ia/prompt-integral-5-presentacion-confirmada.txt', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n').replace(/\n$/, '')
// El texto de INTEGRAL_4 (que incluye el PROMPT_5 histórico) habla de cantidadSes y precioCostoUnitarioSes. Para que el
// prompt no se contradiga, esas frases se reemplazan, una por una y por texto exacto, antes de agregar la sección propia:
// si alguna no se encuentra exactamente una vez, el módulo no carga. Los prompts históricos no se modifican.
export const REEMPLAZOS_PROMPT_INTEGRAL_5 = Object.freeze([
  ['3. Cantidad SES: la cantidad en unidades del artículo SES asociado.',
    '3. Cantidad física: la cantidad de unidades físicas del producto que ampara el renglón (cantidadFisica), a partir de la cantidad documental y de la presentación confirmada.'],
  ['5. Precio de costo unitario SES: costo por unidad SES, con descuentos aplicados, sin IVA y sin los impuestos que se registran aparte (impuesto interno, ICL, IDC).',
    '5. Costo por unidad física (costoUnitarioFisico): costo de una unidad física, con descuentos aplicados, sin IVA y sin los impuestos que se registran aparte (impuesto interno, ICL, IDC).'],
  ['- netoLinea debe ser cantidadSes × precioCostoUnitarioSes; si un redondeo documental lo impide, explicalo.',
    '- netoLinea debe ser cantidadFisica × costoUnitarioFisico; si un redondeo documental lo impide, explicalo.'],
  ['Un factor fijo (por ejemplo, 100 de un porcentaje o un factor de conversión de unidades) es un operando CONSTANTE.',
    'Un factor fijo (por ejemplo, 100 de un porcentaje) es un operando CONSTANTE; la presentación del artículo nunca lo es.'],
])
const adaptarPrompt = (texto) => REEMPLAZOS_PROMPT_INTEGRAL_5.reduce((actual, [antes, despues]) => {
  if (actual.split(antes).length !== 2) throw new Error(`El prompt base no contiene exactamente una vez: ${antes.slice(0, 60)}`)
  return actual.replace(antes, () => despues)
}, texto)
export const INSTRUCCIONES_INTEGRAL_5 = `${adaptarPrompt(INSTRUCCIONES_INTEGRAL_4)}\n\n${AMPLIACION}`

// ── Esquema derivado del de INTEGRAL_4 ──
const renombrar = (texto) => RENOMBRES_INTEGRAL_5[texto] ?? texto
const adaptar = (nodo) => {
  if (Array.isArray(nodo)) return nodo.map(adaptar)
  if (nodo == null || typeof nodo !== 'object') return nodo
  const copia = {}
  for (const [clave, valor] of Object.entries(nodo)) {
    if (clave === 'properties') copia[clave] = Object.fromEntries(Object.entries(valor).map(([nombre, hijo]) => [renombrar(nombre), adaptar(hijo)]))
    else if ((clave === 'required' || clave === 'enum') && Array.isArray(valor)) copia[clave] = valor.map((item) => (typeof item === 'string' ? renombrar(item) : item))
    else copia[clave] = adaptar(valor)
  }
  // Toda referencia estructurada (la que tiene campoMaestro) puede citar un campo de la presentación confirmada.
  if (copia.properties?.campoMaestro != null && copia.properties.campoPresentacion == null) {
    copia.properties.campoPresentacion = { type: ['string', 'null'], enum: [...CAMPOS_PRESENTACION, null] }
    copia.required = [...copia.required, 'campoPresentacion']
  }
  // Los orígenes de operandos y de datos de condición (no los de los descuentos) admiten la presentación confirmada.
  const origen = copia.properties?.origen
  if (origen?.enum?.includes('COLUMNA_DOCUMENTAL') && !origen.enum.includes(ORIGEN_PRESENTACION_CONFIRMADA)) origen.enum = [...origen.enum, ORIGEN_PRESENTACION_CONFIRMADA]
  return copia
}
const derivarEsquema = () => {
  const esquema = adaptar(ESQUEMA_RESPUESTA_INTEGRAL_4)
  esquema.properties.version = { type: 'string', enum: [VERSION_RESPUESTA_INTEGRAL_5] }
  return esquema
}
export const ESQUEMA_RESPUESTA_INTEGRAL_5 = derivarEsquema()

const ajv = new Ajv2020({ allErrors: true, strict: false })
const validarEsquema = ajv.compile(ESQUEMA_RESPUESTA_INTEGRAL_5)
export const validarRespuestaIntegral5 = (respuesta) => (validarEsquema(respuesta)
  ? { valida: true, errores: [] }
  : { valida: false, errores: validarEsquema.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`) })

// ── Entrada: la original más las presentaciones confirmadas (sin ninguna salida de INTEGRAL_4) ──
export const construirEntradaIntegral5 = ({ entrada, documentoId, confirmaciones }) => ({
  ...structuredClone(entrada),
  version: VERSION_ENTRADA_INTEGRAL_5,
  confirmadoPorOperador: {
    origen: 'PANTALLA_MATCHING_INTEGRAL_5',
    documentoId,
    renglones: confirmaciones.map(({ numeroLinea, articuloSesId, modoFacturacion, unidadesPorPack, packCompraConfirmadoRevision }) => ({
      numeroLinea,
      articuloSesId,
      modoFacturacion,
      unidadesPorPackConfirmadas: modoFacturacion === 'PACK' ? unidadesPorPack : null,
      // Pack Compra confirmado en la Revisión para esta ejecución; el maestro HFSQL sigue en conocidoPorSes (unidadesPorPackCompra).
      ...(packCompraConfirmadoRevision != null ? { packCompraConfirmadoRevision } : {}),
    })),
  },
})

// ── Solicitud: igual a la de INTEGRAL_4 salvo instrucciones, esquema y entrada ──
export const construirSolicitudIntegral5 = ({ entrada, pdf, config }) => ({
  model: config.model,
  reasoning: { effort: config.reasoningEffort },
  instructions: INSTRUCCIONES_INTEGRAL_5,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_LABORATORIO_IA, strict: true, schema: ESQUEMA_RESPUESTA_INTEGRAL_5 } },
  max_output_tokens: config.maxOutputTokens,
  store: false,
})

export const solicitudRevisableIntegral5 = (solicitud, pdf) => {
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) {
    if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  }
  return revisable
}

export const huellasSolicitudIntegral5 = (solicitud, pdf) => ({
  instrucciones: VERSION_INSTRUCCIONES_INTEGRAL_5,
  instruccionesSha256: sha256(solicitud.instructions),
  esquema: VERSION_RESPUESTA_INTEGRAL_5,
  esquemaSha256: sha256(JSON.stringify(solicitud.text.format.schema)),
  entradaSha256: sha256(solicitud.input[0].content.find(({ type }) => type === 'input_text').text),
  pdfSha256: pdf.sha256,
  solicitud: sha256(jsonCanonico(solicitudRevisableIntegral5(solicitud, pdf))),
})
