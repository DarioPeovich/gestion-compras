import { createHash } from 'node:crypto'

import {
  consultaLaboratorioIaHabilitada as consultaHabilitadaDefault,
  preciosLaboratorioIa as preciosDefault,
} from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIIntegralConfig } from '../config/openaiIntegralConfig.js'
import {
  COMPONENTES_RENGLON,
  ESQUEMA_RESPUESTA_LABORATORIO_IA,
  ESTADOS_COMPONENTE,
  NOMBRE_ESQUEMA_LABORATORIO_IA,
  PATRON_DECIMAL_LABORATORIO,
  VERSION_ENTRADA_LABORATORIO_IA,
  VERSION_RESPUESTA_LABORATORIO_IA,
  validarRespuestaLaboratorioIa,
} from '../domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { analizarDerivacionesLaboratorioIa } from '../domain/laboratorioIa/analizadorDerivaciones.js'
import {
  VERSION_ENTRADA_INTEGRAL_5_LABORATORIO, VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO, identificarContratoEjecucion,
} from '../domain/laboratorioIa/contratosLaboratorioIa.js'
import { construirEntradaLaboratorioIa } from '../domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { DocumentosComprasError } from './documentosComprasService.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { validarRespuestaPorContrato } from './laboratorioIaContratosService.js'
import { evaluarEjecucionIntegral5 } from './laboratorioIaEvaluacionEconomicaService.js'
import { IA_ERRORES_PUBLICOS, consultarIAConGuarda, guardaIAContextualProceso, registradorIAConsola } from './iaContextualOperacion.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import { crearEjecucionesLaboratorioIaStore } from './laboratorioIaEjecucionesStore.js'
import laboratorioIaService from './laboratorioIaService.js'
import { fetchWinDev } from './windevHttp.js'

// Laboratorio IA — Etapa 2: interpretación integral experimental de una factura con UNA consulta a la
// IA, bajo acción explícita del operador. La solicitud es multimodal (PDF_JSON): el PDF original del
// documento (input_file en base64, sin subirlo a la Files API) y, en la misma solicitud, la entrada JSON
// (OCR V2 + matching SES). Sólo lecturas sobre los datos productivos (documento, PDF, proveedor
// local y ficha de WinDev); cada ejecución se guarda en un archivo JSON experimental
// (laboratorioIaEjecucionesStore.js) y nada se confirma. Sin reintentos: cada ejecución es una única llamada. Usa el modelo, el
// razonamiento y los timeouts de la IA integral (openaiIntegralConfig.js) y la guarda de concurrencia
// compartida; la llamada real exige además SES_LABORATORIO_IA_CONSULTA_HABILITADA=true.

export const INSTRUCCIONES_LABORATORIO_IA = `Interpretás integralmente una factura de compra argentina para SES, un sistema de gestión comercial. Respondé en español, con el esquema JSON indicado.

Recibís en la misma solicitud:
- El PDF original de la factura. Es la evidencia primaria: analizalo completo, todas sus páginas.
- Un JSON con dos bloques:
  - observadoEnDocumento: lo que un OCR leyó de ese mismo PDF (columnas con su encabezado, renglones con sus celdas impresas y su valor numérico normalizado, y el pie fiscal en dos colecciones: conceptos, identificados por claveConcepto, y apariciones, las líneas impresas del pie identificadas por orden). Es una transcripción y puede tener errores: ningún valor normalizado se da por correcto sin contrastarlo con el PDF.
  - conocidoPorSes: el artículo SES que el operador asoció a cada renglón (matching confirmado) y sus datos maestros. Es contexto operacional: puede estar incompleto o desactualizado. Si contradice la factura, prevalece la factura y la contradicción se informa en discrepanciasConMaestro.
null significa desconocido. No inventes valores: lo que no puedas determinar con la evidencia es NO_DETERMINABLE con valor null; lo que no corresponde es NO_APLICA con valor null. Nunca uses 0 para un valor desconocido.

Interpretá en este orden:
1. Columnas: qué representa cada una, su magnitud (unitario, por bulto, total de la línea, porcentaje, cantidad o texto) y qué componentes ya incluye (IVA, impuesto interno, ICL, IDC o descuento).
2. Cantidades documentales: bultos, unidades por bulto, unidades o presentaciones de cada renglón.
3. Cantidad SES: la cantidad en unidades del artículo SES asociado.
4. Descuentos y bonificaciones: en columnas, en la descripción o en renglones separados. Un descuento en otro renglón se relaciona con renglonesRelacionados y numeroLineaOrigen.
5. Precio de costo unitario SES: costo por unidad SES, con descuentos aplicados, sin IVA y sin los impuestos que se registran aparte (impuesto interno, ICL, IDC).
6. Por renglón: neto, alícuota e importe de IVA, impuesto interno, ICL e IDC (importes totales del renglón), cuando correspondan.
7. Pie fiscal y conciliación: interpretá por separado las dos colecciones del pie (ver Reglas) y compará la suma de los renglones con los totales.
8. Derivaciones: cómo se obtiene matemáticamente cada valor determinado (ver Derivaciones).

Reglas:
- Contrastá con el PDF las columnas, cantidades, precios, descuentos, impuestos y totales del JSON. Si el PDF y el OCR difieren, prevalece lo que muestra el PDF y la diferencia se informa, con el valor del OCR y el del PDF: en incertidumbres del renglón o, si no corresponde a un renglón, en interpretacionGeneral.ambiguedades. Si el PDF no se lee con seguridad en ese punto, no elijas un valor: informalo.
- Los renglones se identifican con el numeroLinea del JSON. Un renglón del PDF que el OCR omitió, partió o unió se informa en interpretacionGeneral.ambiguedades.
- No uses criterios, perfiles ni aprendizajes económicos de otras facturas: interpretá sólo con este PDF y este contexto.
- Interpretá todos los renglones del documento, con su rol (artículo, concepto, descuento, bonificación o informativo). articuloSesId es exactamente el que informa SES para ese renglón, o null. No propongas otro artículo; si parece incorrecto, decilo en incertidumbres.
- No hay una fórmula única para toda la factura: cada renglón puede requerir su propio cálculo. Cada valor determinado lleva su cálculo reproducible con los números usados, y las celdas impresas que lo sustentan van en evidencia.
- netoLinea debe ser cantidadSes × precioCostoUnitarioSes; si un redondeo documental lo impide, explicalo.
- El pie fiscal tiene dos identidades distintas que no se mezclan:
  - pie.conceptos: un elemento por cada concepto de observadoEnDocumento.pie.conceptos, identificado por su claveConcepto exacta (nunca por su posición). Es la identidad fiscal del tributo; su etiquetaImpresa es la impresa (código y descripción separados por « — » cuando hay ambos).
  - pie.apariciones: un elemento por cada aparición de observadoEnDocumento.pie.apariciones, identificado por su orden exacto, con su etiqueta e importe impresos. Si la aparición es otra forma impresa de un concepto, indicá su claveConcepto y el tratamiento REPRESENTA_CONCEPTO: no es otro cargo. Si no corresponde a ningún concepto, claveConcepto es null.
  - pie.informacionAdicional: leyendas del PDF que el OCR no capturó. No tienen orden ni importe: no inventes una aparición para ellas.
- Cada concepto y cada aparición sin concepto lleva un tratamiento: CARGO_INDEPENDIENTE (cargo propio del pie que se suma una vez al total), DISTRIBUIDO_EN_RENGLONES (su importe ya está incluido en los renglones), RESUMEN_DE_CONCEPTOS (total o resumen de otros conceptos ya registrados; no es un cargo) o INFORMATIVO (no participa de la registración). resumeConceptos sólo relaciona conceptos fiscales del pie entre sí, por claveConcepto. El total general del comprobante va con resumeConceptos vacío: SES lo reconstruye desde los renglones y los cargos independientes; igual informá su importe impreso y explicalo en la conciliación. Antes de tratar un importe del pie como CARGO_INDEPENDIENTE, comprobá que no repita ni resuma importes ya incluidos en los renglones o en otros conceptos del pie: un mismo tributo no se registra dos veces.
- Las percepciones globales del pie no se distribuyen entre los renglones.
- No ajustes importes individuales para forzar la conciliación. Si no cierra, informá la diferencia y las hipótesis que la explicarían.
- Importes y cantidades como texto decimal con punto, sin separador de miles y con hasta 6 decimales.
- Explicaciones breves y concretas. Las ambigüedades e incertidumbres se informan; no se ocultan.

Derivaciones (información adicional: no cambian ningún valor):
- Cada valor DETERMINADO del renglón lleva una derivación en renglones[].derivaciones, con su componente; cada descuento, una con componente descuento y ordenDescuento (su posición en descuentos, desde 1). Cada concepto del pie con importe lleva una en pie.derivaciones, por claveConcepto.
- tipo VALOR_DOCUMENTAL: el valor se toma tal cual del documento; la fórmula es el identificador de su único operando. FORMULA: expresión con identificadores de operandos, + - * /, paréntesis y redondear(x, decimales). NO_DETERMINADA: no hay una fórmula confiable; formula null y el motivo lo explica. No fabriques una fórmula.
- La fórmula nunca contiene importes ni cantidades: cada número es un operando. Un factor fijo (por ejemplo, 100 de un porcentaje o un factor de conversión de unidades) es un operando CONSTANTE.
- Cada operando declara su identificador en la fórmula, su origen, una referencia estructurada al dato (numeroLinea y ordenColumna de una celda; claveConcepto; ordenAparicion; campoMaestro de conocidoPorSes; componente y ordenDescuento de otro valor derivado; textoImpreso con el fragmento exacto cuando el dato sale de un texto, como la descripción), su magnitud, el valor usado en esta factura y su unidad. No identifiques un operando sólo por el texto de un encabezado.
- condiciones: cuándo vale la fórmula. ESTRUCTURAL: comprobable con datos estructurados (la semántica de una columna, el formato o rango de un valor, un dato del maestro). SEMANTICA: requiere interpretar el documento. SUPUESTO: una hipótesis o ambigüedad no demostrada. No generalices condiciones a partir de una sola factura.
- Si una misma columna o notación representa cosas distintas según el renglón, la condición que distingue los casos debe ser explícita; si no hay una condición estructural segura, declarala como SUPUESTO.
- reutilizacion: POTENCIALMENTE_REUTILIZABLE si las condiciones estructurales bastarían para aplicar la misma fórmula a otra factura del mismo formato; SOLO_DOCUMENTO_ACTUAL si depende de algo propio de este documento; NO_DETERMINADA si la evidencia no alcanza. Es una hipótesis que SES evaluará; motivo explica la elección.
- Una derivación no reaplica un descuento ya incluido en el precio documental ni convierte un cargo global del pie en costo del artículo.`

// Versión de las instrucciones: cambiarla cada vez que cambie su texto (el hash lo delata igual).
export const VERSION_INSTRUCCIONES_LABORATORIO_IA = 'LABORATORIO_IA_PROMPT_5'

// Modalidad de entrada de la consulta: PDF original + JSON (OCR V2 y matching SES) en una solicitud.
export const MODALIDAD_ENTRADA_LABORATORIO_IA = 'PDF_JSON'
// detail del input_file: 'high' renderiza las páginas en alta calidad (letra chica de las facturas).
export const DETALLE_PDF_LABORATORIO_IA = 'high'
export const MECANISMO_PDF_LABORATORIO_IA = 'INPUT_FILE_BASE64'

// Contenido del único mensaje de la consulta: el PDF y el JSON juntos. El PDF viaja como data URL en
// base64 dentro de la solicitud (no se sube a la Files API ni queda almacenado en el proveedor).
export const contenidoConsultaLaboratorioIa = ({ entrada, pdf }) => [
  {
    type: 'input_file',
    filename: `${pdf.sha256}.pdf`,
    file_data: `data:application/pdf;base64,${pdf.bytes.toString('base64')}`,
    detail: DETALLE_PDF_LABORATORIO_IA,
  },
  { type: 'input_text', text: `JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n${JSON.stringify(entrada)}` },
]
const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
export const VERSIONES_LABORATORIO_IA = Object.freeze({
  entrada: VERSION_ENTRADA_LABORATORIO_IA,
  respuesta: VERSION_RESPUESTA_LABORATORIO_IA,
  instrucciones: VERSION_INSTRUCCIONES_LABORATORIO_IA,
  instruccionesSha256: sha256(INSTRUCCIONES_LABORATORIO_IA),
  esquema: NOMBRE_ESQUEMA_LABORATORIO_IA,
  esquemaSha256: sha256(JSON.stringify(ESQUEMA_RESPUESTA_LABORATORIO_IA)),
})

// Decisiones del operador sobre una ejecución: { [numeroLinea]: { [componente]: decisión } }.
const ESTADOS_DECISION = new Set(['ACEPTADO', 'CORREGIDO'])
const DECIMAL = new RegExp(PATRON_DECIMAL_LABORATORIO)
const MENSAJE_DECISIONES = 'Las decisiones no tienen la forma esperada'
export const validarDecisionesLaboratorio = (cuerpo, respuesta) => {
  const decisiones = cuerpo?.decisiones
  const renglones = new Set((respuesta?.renglones ?? []).map(({ numeroLinea }) => String(numeroLinea)))
  const esObjeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
  if (!esObjeto(decisiones)) throw new DocumentosComprasError(MENSAJE_DECISIONES, 400)
  for (const [numeroLinea, porCampo] of Object.entries(decisiones)) {
    if (!renglones.has(numeroLinea) || !esObjeto(porCampo)) throw new DocumentosComprasError(MENSAJE_DECISIONES, 400)
    for (const [campo, decision] of Object.entries(porCampo)) {
      const valido = COMPONENTES_RENGLON.includes(campo) && esObjeto(decision)
        && Object.keys(decision).sort().join(',') === 'estado,estadoComponente,valor'
        && ESTADOS_DECISION.has(decision.estado)
        && (decision.valor === null || (typeof decision.valor === 'string' && DECIMAL.test(decision.valor)))
        && (decision.estadoComponente === null || ESTADOS_COMPONENTE.includes(decision.estadoComponente))
        && (decision.estado !== 'CORREGIDO' || decision.valor !== null)
      if (!valido) throw new DocumentosComprasError(MENSAJE_DECISIONES, 400)
    }
  }
  return structuredClone(decisiones)
}

const ESQUEMA_MATCHING = 'El matching debe ser una lista de { numeroLinea, articuloId } sin repetir renglones'

// Matching efectivo elegido por el operador (con sus correcciones locales). Cada renglón del documento
// a lo sumo una vez; articuloId entero positivo o null. Un renglón ausente queda sin artículo.
export const validarMatchingLaboratorio = (cuerpo, contexto) => {
  const lista = cuerpo?.matching
  if (!Array.isArray(lista)) throw new DocumentosComprasError(ESQUEMA_MATCHING, 400)
  const documentales = new Set(contexto.matching.map(({ numeroLinea }) => numeroLinea))
  const vistos = new Set()
  return lista.map((item) => {
    const claves = item != null && typeof item === 'object' ? Object.keys(item).sort().join(',') : ''
    const { numeroLinea, articuloId } = item ?? {}
    if (claves !== 'articuloId,numeroLinea' || !documentales.has(numeroLinea) || vistos.has(numeroLinea)
      || !(articuloId === null || (Number.isSafeInteger(articuloId) && articuloId > 0))) {
      throw new DocumentosComprasError(ESQUEMA_MATCHING, 400)
    }
    vistos.add(numeroLinea)
    return { numeroLinea, articuloId }
  })
}

const urlFicha = (windevApiUrl, proveedorHfsqlId, articuloId) => {
  const url = new URL(windevApiUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('windevApiUrl inválida')
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/apicompras/articulos/por-id/${proveedorHfsqlId}/${articuloId}`
  return url.toString()
}

const usoTokens = (usage) => (usage == null ? null : {
  entrada: Number.isFinite(usage.input_tokens) ? usage.input_tokens : null,
  salida: Number.isFinite(usage.output_tokens) ? usage.output_tokens : null,
  razonamiento: Number.isFinite(usage.output_tokens_details?.reasoning_tokens) ? usage.output_tokens_details.reasoning_tokens : null,
  total: Number.isFinite(usage.total_tokens) ? usage.total_tokens : null,
})

// INTEGRAL_5 ya demostró necesitar más de 60 000 tokens de salida. Este límite pertenece sólo a
// las nuevas consultas de Laboratorio IA 1; no modifica la configuración compartida por Review ni
// el camino histórico de INTEGRAL_3.
const MAX_OUTPUT_TOKENS_INTEGRAL_5_LABORATORIO = 128_000

const copiarJson = (valor) => {
  if (valor == null) return null
  try { return JSON.parse(JSON.stringify(valor)) } catch { return null }
}

const textoParcialDe = (response) => {
  if (typeof response?.output_text === 'string' && response.output_text !== '') return response.output_text
  const partes = (response?.output ?? [])
    .filter((item) => item?.type === 'message')
    .flatMap((item) => item.content ?? [])
    .filter((content) => content?.type === 'output_text' && typeof content.text === 'string')
    .map((content) => content.text)
  return partes.length > 0 ? partes.join('') : null
}

export const estimarCostoUsd = (tokens, precios) => {
  if (precios == null || tokens?.entrada == null || tokens?.salida == null) return null
  return Math.round(((tokens.entrada * precios.entrada + tokens.salida * precios.salida) / 1_000_000) * 10_000) / 10_000
}

export const crearLaboratorioIaInterpretacionService = ({
  contextoService = laboratorioIaService,
  obtenerConfig = obtenerOpenAIIntegralConfig,
  crearCliente = crearClienteOpenAIContextual,
  fetchImpl = fetchWinDev,
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  consultaHabilitada = consultaHabilitadaDefault,
  precios = preciosDefault,
  ejecuciones = crearEjecucionesLaboratorioIaStore(),
  validarPorContrato = validarRespuestaPorContrato,
  evaluarIntegral5 = evaluarEjecucionIntegral5,
  // Etapa 2.4: prepara LABORATORIO_IA_ENTRADA_2 desde las confirmaciones guardadas en el servidor (laboratorioIaEntradaIntegral5Service.js).
  // Por omisión se arma con este mismo servicio; se carga con import() porque ese módulo importa a éste.
  entradaIntegral5 = null,
  ahora = () => Date.now(),
} = {}) => {
  // Datos maestros de WinDev (lectura) por artículo; una ficha que no se puede leer queda en null.
  const leerFichas = async ({ db, contexto, matching, windevApiUrl }) => {
    const fichas = new Map()
    const ids = [...new Set(matching.map(({ articuloId }) => articuloId).filter((id) => id != null))]
    if (ids.length === 0) return fichas
    const proveedorLocalId = contexto.documento.proveedor.id
    const proveedor = proveedorLocalId == null
      ? null
      : await db.compras_proveedores.findUnique({ where: { id: proveedorLocalId }, select: { hfsql_proveedores_id: true } })
    const proveedorHfsqlId = Number(proveedor?.hfsql_proveedores_id) > 0 ? Number(proveedor.hfsql_proveedores_id) : 0
    await Promise.all(ids.map(async (articuloId) => {
      try {
        const response = await fetchImpl(urlFicha(windevApiUrl, proveedorHfsqlId, articuloId))
        const data = response.ok ? await response.json() : null
        const lista = Array.isArray(data) ? data : data == null ? [] : [data]
        fichas.set(articuloId, lista.find((ficha) => Number(ficha?.articulos_id) === articuloId) ?? null)
      } catch {
        fichas.set(articuloId, null)
      }
    }))
    return fichas
  }

  const prepararEntrada = async ({ db, id, cuerpo, windevApiUrl, incluirCostoReferencia = false }) => {
    const contexto = await contextoService.obtenerContexto({ db, id })
    if (contexto.evidencia == null || !contexto.ocrV2) {
      throw new DocumentosComprasError('El laboratorio sólo interpreta documentos con OCR V2', 422)
    }
    const matching = validarMatchingLaboratorio(cuerpo, contexto)
    const fichas = await leerFichas({ db, contexto, matching, windevApiUrl })
    return { contexto, entrada: construirEntradaLaboratorioIa({ contexto, matching, fichas, incluirCostoReferencia }) }
  }

  // Una única inferencia (sin reintentos, sin almacenamiento en el proveedor).
  // `solicitud`: si se indica, se envía tal cual (INTEGRAL_5: construirSolicitudIntegral5); si no, la solicitud histórica de INTEGRAL_3.
  const consultarOpenAI = async (entrada, pdf, captura = {}, { solicitud = null, contratoVersion = VERSION_RESPUESTA_LABORATORIO_IA } = {}) => {
    let cliente = null
    try {
      const config = obtenerConfig()
      if (!config.apiKey) throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La IA no está configurada', 503)
      cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
      const inicio = ahora()
      const response = await cliente.responses.create(solicitud ?? {
        model: config.model,
        reasoning: { effort: config.reasoningEffort },
        instructions: INSTRUCCIONES_LABORATORIO_IA,
        input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
        text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_LABORATORIO_IA, strict: true, schema: ESQUEMA_RESPUESTA_LABORATORIO_IA } },
        max_output_tokens: config.maxOutputTokens,
        store: false,
      })
      Object.assign(captura, {
        modelo: response.model ?? config.model, estadoProveedor: response.status ?? null, usage: response.usage ?? null, duracionMs: ahora() - inicio,
        responseId: typeof response.id === 'string' ? response.id : null,
        requestIdProveedor: typeof response._request_id === 'string' ? response._request_id : null,
        incompleteDetails: response.status === 'incomplete' ? copiarJson(response.incomplete_details) : null,
        textoParcial: response.status === 'incomplete' ? textoParcialDe(response) : null,
      })
      const textoSalida = obtenerTextoEstructurado(response)
      captura.texto = textoSalida
      let json = null
      try {
        json = JSON.parse(textoSalida)
      } catch {
        // Se conserva el texto: la validación lo informará fuera de contrato.
      }
      return {
        respuesta: { texto: textoSalida, json },
        metadatos: {
          modelo: response.model ?? config.model,
          razonamiento: config.reasoningEffort,
          contratoVersion,
          duracionMs: ahora() - inicio,
          usage: response.usage ?? null,
        },
        requestIdProveedor: typeof response._request_id === 'string' ? response._request_id : null,
      }
    } catch (error) {
      captura.codigoInterno = typeof error?.code === 'string' ? error.code : null
      throw traducirErrorOpenAI(error)
    } finally {
      await cliente?.cerrar?.()?.catch?.(() => {})
    }
  }

  const metricasDe = ({ modelo, razonamiento, duracionMs, usage }) => {
    const tokens = usoTokens(usage)
    return { modelo: modelo ?? null, razonamiento: razonamiento ?? null, duracionMs: duracionMs ?? null, tokens, costoEstimadoUsd: estimarCostoUsd(tokens, precios()) }
  }

  // Análisis SES de las derivaciones (contrato INTEGRAL_3): se calcula al leer, desde la entrada y la
  // respuesta originales; no se persiste ni participa de la verificación. null sin derivaciones.
  // Sólo para los contratos que el análisis conoce (INTEGRAL_1/2/3): una ejecución de otro contrato no se reinterpreta con él.
  const derivacionesDe = (registro) => (registro.validacion?.valida === true && registro.respuestaOriginal?.json != null
    && identificarContratoEjecucion(registro).soporte.derivaciones
    ? analizarDerivacionesLaboratorioIa({ entrada: registro.entrada, respuesta: registro.respuestaOriginal.json })
    : null)

  // Forma pública de una ejecución (la misma al consultar y al recuperar una guardada).
  const resultadoPublico = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estadoEjecucion: registro.estado,
    creadaEn: registro.creadaEn,
    modalidadEntrada: registro.modalidadEntrada ?? null,
    pdfEnviado: registro.pdfEnviado ?? null,
    entrada: registro.entrada,
    ejecucion: registro.metricas,
    validacion: registro.validacion,
    respuesta: registro.respuestaOriginal?.json ?? null,
    // El texto original sólo cuando no cumple el contrato (para revisarlo).
    respuestaTexto: registro.validacion?.valida === false ? registro.respuestaOriginal?.texto ?? null : null,
    verificacion: registro.verificacion,
    derivaciones: derivacionesDe(registro),
    // Contrato (versión) de la respuesta guardada y lo que el laboratorio puede hacer con él.
    contrato: identificarContratoEjecucion(registro),
    error: registro.error,
    decisiones: registro.decisiones ?? {},
    revision: registro.revision,
  })
  const resumen = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estado: registro.estado,
    creadaEn: registro.creadaEn,
    actualizadaEn: registro.actualizadaEn,
    usuarioId: registro.usuarioId,
    modalidadEntrada: registro.modalidadEntrada ?? null,
    modelo: registro.metricas?.modelo ?? registro.configuracion?.modelo ?? null,
    tokens: registro.metricas?.tokens ?? null,
    costoEstimadoUsd: registro.metricas?.costoEstimadoUsd ?? null,
    duracionMs: registro.metricas?.duracionMs ?? null,
    respuestaValida: registro.validacion?.valida ?? null,
    contrato: (({ version, nombre, estado }) => ({ version, nombre, estado }))(identificarContratoEjecucion(registro)),
    verificacion: registro.verificacion?.estado ?? null,
    error: registro.error?.codigo ?? null,
    decisiones: Object.values(registro.decisiones ?? {}).reduce((total, porCampo) => total + Object.keys(porCampo).length, 0),
  })
  // El documento debe existir en la base de la empresa (y ser visible para el laboratorio).
  const documentoDeLaEmpresa = async ({ db, id }) => (await contextoService.obtenerContexto({ db, id })).documento

  // Tramo común a las consultas: UNA llamada con la guarda de concurrencia, sin reintentos. Si falla, la ejecución queda FALLIDA;
  // si responde, se valida con `validar` y, sólo si `verificar` lo pide, se verifica; la respuesta original se guarda intacta.
  const ejecutarYGuardar = async ({ ubicacion, iniciada, entrada, pdf, config, empresaId, usuarioId, documentoId, opcionesConsulta, validar, verificar }) => {
    const captura = {}
    let resultado
    try {
      resultado = await consultarIAConGuarda({
        interpretacionContextual: { consultarIA: ({ datos }) => consultarOpenAI(datos, pdf, captura, opcionesConsulta) },
        guardaIA,
        registrarIA,
        datos: entrada,
        empresaId,
        usuarioId,
        documentoId,
      })
    } catch (error) {
      const respuestaIncompleta = captura.estadoProveedor === 'incomplete'
        ? {
            proveedor: {
              status: captura.estadoProveedor,
              incomplete_details: captura.incompleteDetails ?? null,
              id: captura.responseId ?? null,
              _request_id: captura.requestIdProveedor ?? null,
            },
            textoParcial: captura.textoParcial ?? null,
            codigoInterno: captura.codigoInterno ?? 'OPENAI_INCOMPLETE',
          }
        : null
      await ejecuciones.actualizar({
        ...ubicacion,
        cambios: () => ({
          estado: 'FALLIDA',
          error: {
            codigo: typeof error?.code === 'string' ? error.code : 'ERROR_DESCONOCIDO',
            mensaje: IA_ERRORES_PUBLICOS[error?.code]?.mensaje ?? 'La consulta no se completó',
            estadoProveedor: captura.estadoProveedor ?? null,
          },
          respuestaOriginal: captura.texto == null ? null : { texto: captura.texto, json: null },
          ...(respuestaIncompleta == null ? {} : { respuestaIncompleta }),
          metricas: captura.usage == null && captura.modelo == null ? null : metricasDe({ ...captura, razonamiento: config.reasoningEffort }),
        }),
      }).catch(() => {})
      throw error
    }
    const { respuesta, metadatos } = resultado
    const validacion = respuesta.json == null
      ? { valida: false, errores: ['La respuesta no es un JSON válido'] }
      : await validar(respuesta.json)
    const cambios = {
      estado: 'COMPLETADA',
      respuestaOriginal: respuesta,
      metricas: metricasDe(metadatos),
      validacion,
      verificacion: validacion.valida ? verificar(respuesta.json) : null,
    }
    // La consulta ya se pagó: si el archivo no se puede actualizar, el resultado igual se devuelve y
    // se informa que no quedó guardado.
    try {
      return { ...resultadoPublico(await ejecuciones.actualizar({ ...ubicacion, cambios: () => cambios })), guardada: true }
    } catch {
      return { ...resultadoPublico({ ...iniciada, ...cambios }), guardada: false }
    }
  }

  const preparadorIntegral5 = entradaIntegral5 ?? {
    prepararConContexto: async (parametros) => {
      const { crearLaboratorioIaEntradaIntegral5Service } = await import('./laboratorioIaEntradaIntegral5Service.js')
      return crearLaboratorioIaEntradaIntegral5Service({ contextoService, interpretacionService: servicio }).prepararConContexto(parametros)
    },
  }

  const DATOS_DOCUMENTO = (documento) => ({
    id: documento.id,
    estado: documento.estado,
    versionOcr: documento.versionOcr,
    comprobante: documento.comprobante,
    proveedorId: documento.proveedor.id,
    proveedorImpreso: { razonSocial: documento.proveedor.razonSocialImpresa, cuit: documento.proveedor.cuitImpreso },
    pdf: { nombre: documento.pdfNombreOriginal ?? null, sha256: documento.pdfSha256 ?? null, paginas: documento.pdfPaginas ?? null },
  })

  const servicio = {
    prepararEntrada: async (parametros) => ({ entrada: (await prepararEntrada(parametros)).entrada }),

    // Igual que prepararEntrada pero devuelve también el contexto documental con el que se armó la entrada (para que quien la usa
    // pueda comprobar la identidad exacta). No cambia la respuesta de prepararEntrada ni del endpoint existente.
    prepararEntradaConContexto: async (parametros) => prepararEntrada(parametros),

    // Etapa 2.4 — Nueva consulta con INTEGRAL_5. La entrada (LABORATORIO_IA_ENTRADA_2) la arma el SERVIDOR con las confirmaciones
    // de matching y presentación que guardó (sección C); el navegador no aporta ningún dato: el POST se rechaza si trae campos. La
    // solicitud es la de construirSolicitudIntegral5 (PROMPT_7 y esquema INTEGRAL_5), con el PDF original exacto. Una sola llamada,
    // sin reintentos; la respuesta se valida estructuralmente (validarRespuestaIntegral5) y NO se aplica ninguna verificación de
    // INTEGRAL_3: las fórmulas y condiciones se evalúan después, al abrir el detalle (Etapa 2.3).
    interpretar: async ({ db, id, cuerpo, windevApiUrl, empresaId, usuarioId }) => {
      if (consultaHabilitada() !== true) {
        throw new DocumentosComprasError('La consulta a la IA del laboratorio no está habilitada en el servidor', 403)
      }
      if (cuerpo != null && (typeof cuerpo !== 'object' || Array.isArray(cuerpo) || Object.keys(cuerpo).length > 0)) {
        throw new DocumentosComprasError('La consulta no admite datos del navegador: la entrada sale de las confirmaciones guardadas en el servidor', 400, 'CAMPOS_NO_ADMITIDOS')
      }
      const { resultado: preparacion, contexto } = await preparadorIntegral5.prepararConContexto({ db, id, empresaId, windevApiUrl })
      if (preparacion.preparada !== true) {
        const detalle = preparacion.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea == null ? 'documento' : `renglón ${numeroLinea}`}: ${codigo}`).join('; ')
        throw new DocumentosComprasError(`La entrada INTEGRAL_5 no está preparada (${detalle}); la consulta no se ejecutó`, 422, 'ENTRADA_INTEGRAL_5_NO_PREPARADA')
      }
      const { entrada } = preparacion
      const { documento } = contexto
      const config = { ...obtenerConfig(), maxOutputTokens: MAX_OUTPUT_TOKENS_INTEGRAL_5_LABORATORIO }
      // Sin el PDF original exacto del documento con que se armó la entrada no hay consulta (nunca se degrada a sólo JSON).
      const pdf = await contextoService.leerPdfOriginal({ db, empresaId, id: documento.id })
      if (pdf.documentoId !== documento.id || pdf.sha256 !== documento.pdfSha256?.toLowerCase()) {
        throw new DocumentosComprasError('El PDF leído no corresponde al documento; la consulta PDF + JSON no se ejecutó', 422, 'PDF_NO_DISPONIBLE')
      }
      const integral5 = await import('../../scripts/experimentos/contratoIntegral5LaboratorioIa.js')
      const solicitud = integral5.construirSolicitudIntegral5({ entrada, pdf, config })
      const huellas = integral5.huellasSolicitudIntegral5(solicitud, pdf)
      const iniciada = await ejecuciones.crear({
        empresaId,
        usuarioId,
        documento: DATOS_DOCUMENTO(documento),
        contenido: {
          configuracion: {
            modelo: config.model ?? null, razonamiento: config.reasoningEffort ?? null,
            maxOutputTokens: config.maxOutputTokens ?? null, timeoutMs: config.timeoutMs ?? null,
          },
          versiones: {
            entrada: VERSION_ENTRADA_INTEGRAL_5_LABORATORIO,
            respuesta: VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO,
            instrucciones: integral5.VERSION_INSTRUCCIONES_INTEGRAL_5,
            instruccionesSha256: huellas.instruccionesSha256,
            esquema: NOMBRE_ESQUEMA_LABORATORIO_IA,
            esquemaSha256: huellas.esquemaSha256,
            entradaSha256: huellas.entradaSha256,
            solicitudSha256: huellas.solicitud,
          },
          // Sólo la identificación del PDF enviado; el archivo no se copia.
          modalidadEntrada: MODALIDAD_ENTRADA_LABORATORIO_IA,
          pdfEnviado: {
            nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas, tamanoBytes: pdf.tamanoBytes,
            mecanismo: MECANISMO_PDF_LABORATORIO_IA, detalle: DETALLE_PDF_LABORATORIO_IA,
          },
          matching: entrada.conocidoPorSes.articulosPorRenglon.map(({ numeroLinea, articuloSesId, origenAsociacion }) => ({ numeroLinea, articuloSesId, origenAsociacion })),
          entrada,
        },
      })
      return ejecutarYGuardar({
        ubicacion: { empresaId, documentoId: documento.id, ejecucionId: iniciada.ejecucionId },
        iniciada,
        entrada,
        pdf,
        config,
        empresaId,
        usuarioId,
        documentoId: documento.id,
        opcionesConsulta: { solicitud, contratoVersion: VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO },
        validar: (json) => integral5.validarRespuestaIntegral5(json),
        verificar: () => null,
      })
    },

    // Camino HISTÓRICO de INTEGRAL_3 (sin ruta ni botón desde la Etapa 2.4): se conserva para sus pruebas y como retroceso.
    // Persistencia automática: INICIADA antes de consultar; COMPLETADA con la respuesta original y sus
    // métricas apenas llega; FALLIDA con el error si la consulta falla. Una consulta pagada queda
    // guardada aunque el navegador se cierre.
    interpretarIntegral3: async ({ db, id, cuerpo, windevApiUrl, empresaId, usuarioId }) => {
      if (consultaHabilitada() !== true) {
        throw new DocumentosComprasError('La consulta a la IA del laboratorio no está habilitada en el servidor', 403)
      }
      const { contexto, entrada } = await prepararEntrada({ db, id, cuerpo, windevApiUrl })
      const config = obtenerConfig()
      const { documento } = contexto
      // Sin el PDF original exacto del documento no hay consulta (nunca se degrada a sólo JSON).
      const pdf = await contextoService.leerPdfOriginal({ db, empresaId, id: documento.id })
      if (pdf.documentoId !== documento.id || pdf.sha256 !== documento.pdfSha256?.toLowerCase()) {
        throw new DocumentosComprasError('El PDF leído no corresponde al documento; la consulta PDF + JSON no se ejecutó', 422, 'PDF_NO_DISPONIBLE')
      }
      const iniciada = await ejecuciones.crear({
        empresaId,
        usuarioId,
        documento: {
          id: documento.id,
          estado: documento.estado,
          versionOcr: documento.versionOcr,
          comprobante: documento.comprobante,
          proveedorId: documento.proveedor.id,
          proveedorImpreso: { razonSocial: documento.proveedor.razonSocialImpresa, cuit: documento.proveedor.cuitImpreso },
          pdf: { nombre: documento.pdfNombreOriginal ?? null, sha256: documento.pdfSha256 ?? null, paginas: documento.pdfPaginas ?? null },
        },
        contenido: {
          configuracion: {
            modelo: config.model ?? null, razonamiento: config.reasoningEffort ?? null,
            maxOutputTokens: config.maxOutputTokens ?? null, timeoutMs: config.timeoutMs ?? null,
          },
          versiones: VERSIONES_LABORATORIO_IA,
          // Sólo la identificación del PDF enviado; el archivo no se copia.
          modalidadEntrada: MODALIDAD_ENTRADA_LABORATORIO_IA,
          pdfEnviado: {
            nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas, tamanoBytes: pdf.tamanoBytes,
            mecanismo: MECANISMO_PDF_LABORATORIO_IA, detalle: DETALLE_PDF_LABORATORIO_IA,
          },
          matching: entrada.conocidoPorSes.articulosPorRenglon.map(({ numeroLinea, articuloSesId, origenAsociacion }) => ({ numeroLinea, articuloSesId, origenAsociacion })),
          entrada,
        },
      })
      return ejecutarYGuardar({
        ubicacion: { empresaId, documentoId: documento.id, ejecucionId: iniciada.ejecucionId },
        iniciada,
        entrada,
        pdf,
        config,
        empresaId,
        usuarioId,
        documentoId: documento.id,
        opcionesConsulta: undefined,
        validar: (json) => validarRespuestaLaboratorioIa(json),
        verificar: (json) => verificarInterpretacionLaboratorioIa({ entrada, respuesta: json }),
      })
    },

    listarEjecuciones: async ({ db, id, empresaId }) => {
      const documento = await documentoDeLaEmpresa({ db, id })
      return (await ejecuciones.listar({ empresaId, documentoId: documento.id })).map(resumen)
    },

    obtenerEjecucion: async ({ db, id, empresaId, ejecucionId }) => {
      const documento = await documentoDeLaEmpresa({ db, id })
      const registro = await ejecuciones.obtener({ empresaId, documentoId: documento.id, ejecucionId })
      const publico = resultadoPublico(registro)
      // Validación estructural de la respuesta guardada contra el contrato que declara, recalculada al leer; no se persiste.
      const json = registro.respuestaOriginal?.json ?? null
      if (json == null) return publico
      const validacionEstructural = await validarPorContrato(structuredClone(json))
      const detalle = { ...publico, contrato: { ...publico.contrato, validacionEstructural } }
      // Etapa 2.3: sólo al abrir el detalle (nunca al listar) y sólo para INTEGRAL_5, se ejecuta el evaluador existente sobre copias de
      // la entrada y la respuesta guardadas. El resultado se devuelve y no se persiste. INTEGRAL_1/2/3 no cambian.
      if (publico.contrato.soporte.visualizacionIntegral5 !== true) return detalle
      return { ...detalle, evaluacionEconomica: await evaluarIntegral5({ entrada: registro.entrada, respuesta: json, validacion: validacionEstructural }) }
    },

    // Reverificación de una ejecución guardada con el verificador SES actual: entrada y respuesta
    // originales del archivo, sin consultar a la IA, sin OCR y sin matching. Sólo lectura: devuelve la
    // verificación recalculada junto a la histórica y no la persiste (ni toca decisiones ni documento).
    reverificarEjecucion: async ({ db, id, empresaId, ejecucionId }) => {
      const documento = await documentoDeLaEmpresa({ db, id })
      const registro = await ejecuciones.obtener({ empresaId, documentoId: documento.id, ejecucionId })
      const json = registro.respuestaOriginal?.json ?? null
      if (!['COMPLETADA', 'REVISADA'].includes(registro.estado) || json == null || registro.entrada == null) {
        throw new DocumentosComprasError('Sólo se pueden reverificar ejecuciones completadas con una respuesta de la IA', 409)
      }
      const contrato = identificarContratoEjecucion(registro)
      if (!contrato.soporte.reverificacion) {
        throw new DocumentosComprasError(`La reverificación SES no está disponible para el contrato ${contrato.version ?? 'sin versión'}`, 422)
      }
      if (registro.entrada.version !== VERSION_ENTRADA_LABORATORIO_IA) {
        throw new DocumentosComprasError(`La entrada guardada (${registro.entrada.version ?? 'sin versión'}) no es de la versión que verifica SES`, 422)
      }
      // El contrato se valida otra vez: una respuesta fuera de contrato no se verifica.
      const validacion = validarRespuestaLaboratorioIa(json)
      if (!validacion.valida) {
        throw new DocumentosComprasError(`La respuesta guardada no cumple el contrato del laboratorio: ${validacion.errores.slice(0, 3).join('; ')}`, 422)
      }
      const verificacion = verificarInterpretacionLaboratorioIa({ entrada: structuredClone(registro.entrada), respuesta: structuredClone(json) })
      const sintesis = (item) => (item == null ? null : { version: item.version ?? null, estado: item.estado, resumen: item.resumen })
      return {
        ejecucionId: registro.ejecucionId,
        contratoRespuesta: json.version,
        persistida: false,
        verificacion,
        verificacionHistorica: registro.verificacion ?? null,
        comparacion: { historica: sintesis(registro.verificacion), nueva: sintesis(verificacion) },
      }
    },

    // Confirmaciones y correcciones del operador sobre una ejecución completada (sólo en el archivo).
    guardarDecisiones: async ({ db, id, empresaId, usuarioId, ejecucionId, cuerpo }) => {
      const documento = await documentoDeLaEmpresa({ db, id })
      const actual = await ejecuciones.obtener({ empresaId, documentoId: documento.id, ejecucionId })
      if (!['COMPLETADA', 'REVISADA'].includes(actual.estado) || actual.validacion?.valida !== true) {
        throw new DocumentosComprasError('Sólo se pueden revisar ejecuciones completadas con una respuesta válida', 409)
      }
      const contrato = identificarContratoEjecucion(actual)
      if (!contrato.soporte.decisiones) {
        throw new DocumentosComprasError(`Las decisiones del operador no están disponibles para el contrato ${contrato.version ?? 'sin versión'}`, 409)
      }
      const decisiones = validarDecisionesLaboratorio(cuerpo, actual.respuestaOriginal.json)
      const revisada = await ejecuciones.actualizar({
        empresaId,
        documentoId: documento.id,
        ejecucionId,
        cambios: () => ({
          estado: Object.keys(decisiones).some((numeroLinea) => Object.keys(decisiones[numeroLinea]).length > 0) ? 'REVISADA' : 'COMPLETADA',
          decisiones,
          revision: { usuarioId: typeof usuarioId === 'string' ? usuarioId : null, fecha: new Date().toISOString() },
        }),
      })
      return resultadoPublico(revisada)
    },
  }
  return servicio
}

const laboratorioIaInterpretacionService = crearLaboratorioIaInterpretacionService()
export default laboratorioIaInterpretacionService
