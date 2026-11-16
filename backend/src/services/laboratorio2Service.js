import { createHash } from 'node:crypto'
import { join } from 'node:path'

import {
  consultaLaboratorioIaHabilitada,
  directorioResultadosLaboratorioIa,
  preciosLaboratorio2,
} from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIIntegralConfig } from '../config/openaiIntegralConfig.js'
import { renglonesRequeridos } from '../domain/laboratorioIa/preparacionEntradaIntegral5.js'
import { confirmacionDocumental, resolverModosPorRenglon, validarModoDocumental } from '../domain/laboratorioIa/modoDocumentalLaboratorio2.js'
import { PROMPTS_LABORATORIO_2, PROMPT_ACTIVO_LABORATORIO_2 } from '../domain/laboratorioIa/promptsLaboratorio2.js'
import { ESQUEMA_RESPUESTA, revisarEstructura } from '../../scripts/experimentos/laboratorio2Lincoln254179.mjs'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { DocumentosComprasError } from './documentosComprasService.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { consultarIAConGuarda, guardaIAContextualProceso, registradorIAConsola } from './iaContextualOperacion.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import laboratorioIaInterpretacionService, {
  DETALLE_PDF_LABORATORIO_IA, MECANISMO_PDF_LABORATORIO_IA, MODALIDAD_ENTRADA_LABORATORIO_IA,
  contenidoConsultaLaboratorioIa, estimarCostoUsd,
} from './laboratorioIaInterpretacionService.js'
import { crearEjecucionesLaboratorioIaStore } from './laboratorioIaEjecucionesStore.js'
import { CODIGO_CASO_NO_ADMITIDO, cargarFuenteDesdeEjecucionesGuardadas, cargarFuenteHidratacionLaboratorio2 } from './laboratorio2HidratacionService.js'
import { crearModoDocumentalStore } from './laboratorio2ModoDocumentalStore.js'
import laboratorioIaPresentacionesService from './laboratorioIaPresentacionesService.js'
import laboratorioIaService from './laboratorioIaService.js'
import { buscarProveedorUnicoPorCuit } from './resolucionDocumentoComprasService.js'

// Laboratorio 2 (experimental): matching de artículos SES + Pack Compra operativo por renglón, y UNA consulta a la IA con la
// versión activa del prompt (LABORATORIO_2_PROMPT_6; ver promptsLaboratorio2.js) y el esquema compacto probado en
// laboratorio2Lincoln254179.mjs (se importan de ahí sin copiarlos y se comprueban sus huellas SHA-256). Versiones: PROMPT_2 (base
// histórica), PROMPT_3 (+ impuesto interno de combustibles), PROMPT_5 (modo de facturación documental confirmado por el operador) y
// PROMPT_6 (PROMPT_5 + interpretación de impuestos internos: importe, 0 sin indicios, null con indicios sin importe o con
// contradicción). Todas se conservan con su huella y pueden reconstruirse; cada ejecución guarda la versión y la huella con que se
// hizo, y las ejecuciones nuevas usan la activa. La respuesta de la IA se conserva íntegra (el backend no completa ni convierte
// valores: ni siquiera null en 0); este servicio NO
// verifica la economía (eso lo hace una auditoría independiente), no ejecuta fórmulas, no escribe en HFSQL, no registra
// comprobantes ni toca stock, costos o precios. Las ejecuciones se guardan en archivos JSON propios, sin sobrescribir.
//
// Matching y Pack Compra se guardan con el almacén experimental de presentaciones que ya existe (presentaciones-matching.json):
// un registro con artículo SES, matchingCorrecto y packCompraConfirmadoRevision. El modo de facturación documental (cómo expresa la
// factura sus cantidades: UNIDADES, PACKS o MIXTO) lo confirma explícitamente el operador antes de consultar; se guarda aparte
// (modo-documental-laboratorio-2.json), se resuelve a UNIDAD / PACK por renglón y llega a la IA en modoFacturacion y
// unidadesPorPackConfirmadas. La decisión queda atada al hash del PDF: si el PDF es otro, no vale y vuelve a quedar pendiente. Sin esa
// confirmación la entrada no se prepara y la consulta no se ejecuta. Nada se infiere de descripciones ni de datos maestros.

// Huellas congeladas por versión: si el texto de un prompt cambia, no se consulta.
export const HUELLA_INSTRUCCIONES_LABORATORIO_2 = '4e29209c33c372577c07c24610e57c89ffa1ddd9c48176195955433ad0dc2d77' // PROMPT_2 (histórico)
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3 = '33661192d1e1963b11f55e3ffd74c20426a941f93e895f959860675cc8100aa1'
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5 = '04192674094cfca11a1bd5f9e610de9cc67061fa7596f10792c6481614e5955f'
export const HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6 = 'eaac26e7c574441682bfe098d311725864450b2805863760c1292ff685fdc480'
const HUELLAS_PROMPT = Object.freeze({
  LABORATORIO_2_PROMPT_2: HUELLA_INSTRUCCIONES_LABORATORIO_2,
  LABORATORIO_2_PROMPT_3: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_3,
  LABORATORIO_2_PROMPT_5: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_5,
  LABORATORIO_2_PROMPT_6: HUELLA_INSTRUCCIONES_LABORATORIO_2_PROMPT_6,
})
export const HUELLA_ESQUEMA_LABORATORIO_2 = '6fd1250177e6d3c4b3b4b9c5fa8af2e330060088608acd9a1ea48945eb67b2af'
export const VERSION_INSTRUCCIONES_LABORATORIO_2 = PROMPT_ACTIVO_LABORATORIO_2
export const VERSION_RESPUESTA_LABORATORIO_2 = 'LABORATORIO_2_RESPUESTA_COMPACTA_1'
export const NOMBRE_ESQUEMA_LABORATORIO_2 = 'laboratorio_2_respuesta_compacta'
export const CONFIG_LABORATORIO_2 = Object.freeze({
  model: 'gpt-6-astra', reasoningEffort: 'low', maxOutputTokens: 32_000, timeoutMs: 900_000, transporteTimeoutMs: 960_000,
})
export const EVALUACIONES_OPERADOR = Object.freeze(['EXITO', 'PARCIAL', 'FALLO'])

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
export const huellasPromptYEsquema = (version = PROMPT_ACTIVO_LABORATORIO_2) => ({
  instruccionesSha256: sha256(PROMPTS_LABORATORIO_2[version].instrucciones),
  esquemaSha256: sha256(JSON.stringify(ESQUEMA_RESPUESTA)),
})
// El prompt y el esquema son los probados: si cambian, no se consulta.
export const exigirPromptYEsquemaOriginales = (version = PROMPT_ACTIVO_LABORATORIO_2) => {
  const huellas = huellasPromptYEsquema(version)
  if (huellas.instruccionesSha256 !== HUELLAS_PROMPT[version] || huellas.esquemaSha256 !== HUELLA_ESQUEMA_LABORATORIO_2) {
    throw new DocumentosComprasError('El prompt o el esquema del Laboratorio 2 no coinciden con los originales: la consulta no se ejecutó', 500, 'LABO2_PROMPT_MODIFICADO')
  }
  return huellas
}

// Selector manual de modelo y razonamiento. El catálogo es una lista cerrada del servidor: no se ofrecen ni se aceptan otras
// combinaciones. «verificados» son los niveles que ya se usaron con éxito en este repositorio (Lab 2 / experimentos); el resto
// está habilitado para investigar pero no verificado: si el proveedor lo rechaza, la ejecución queda FALLIDA y registrada.
// La API no se consulta para descubrir modelos (no hay llamadas reales fuera de «Consultar IA»).
export const CATALOGO_MODELOS_LABORATORIO_2 = Object.freeze({
  'gpt-6-astra': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze(['low', 'medium']) }),
  'gpt-5.6-sol': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze(['high']) }),
  // Identificadores confirmados con GET /v1/models. Niveles low/medium/high documentados por OpenAI para Luna; para Terra según
  // fuentes secundarias. Ninguno se usó todavía en este repositorio (sin verificar con nuestra integración).
  'gpt-6-luna': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze([]) }),
  'gpt-6.1-terra': Object.freeze({ niveles: Object.freeze(['low', 'medium', 'high']), verificados: Object.freeze([]) }),
})
export const SELECCION_PREDETERMINADA_LABORATORIO_2 = Object.freeze({ model: CONFIG_LABORATORIO_2.model, reasoningEffort: CONFIG_LABORATORIO_2.reasoningEffort })

// Selección del operador: {modelo, razonamiento}. Sin datos, la predeterminada; cualquier otra clave o combinación se rechaza.
export const resolverSeleccionLaboratorio2 = (cuerpo) => {
  if (cuerpo == null) return { ...SELECCION_PREDETERMINADA_LABORATORIO_2 }
  if (typeof cuerpo !== 'object' || Array.isArray(cuerpo) || Object.keys(cuerpo).some((clave) => !['modelo', 'razonamiento'].includes(clave))) {
    throw new DocumentosComprasError('La consulta sólo admite «modelo» y «razonamiento» del navegador: la entrada sale de lo guardado en el servidor', 400, 'CAMPOS_NO_ADMITIDOS')
  }
  const model = cuerpo.modelo ?? SELECCION_PREDETERMINADA_LABORATORIO_2.model
  const reasoningEffort = cuerpo.razonamiento ?? SELECCION_PREDETERMINADA_LABORATORIO_2.reasoningEffort
  const catalogo = Object.hasOwn(CATALOGO_MODELOS_LABORATORIO_2, model) ? CATALOGO_MODELOS_LABORATORIO_2[model] : null
  if (catalogo == null) throw new DocumentosComprasError(`El modelo «${String(model)}» no está habilitado en el Laboratorio 2`, 400, 'MODELO_NO_ADMITIDO')
  if (!catalogo.niveles.includes(reasoningEffort)) {
    throw new DocumentosComprasError(`El modelo ${model} no admite el razonamiento «${String(reasoningEffort)}» (admitidos: ${catalogo.niveles.join(', ')})`, 400, 'RAZONAMIENTO_NO_ADMITIDO')
  }
  return { model, reasoningEffort }
}

export const construirSolicitudLaboratorio2 = ({ entrada, pdf, version = PROMPT_ACTIVO_LABORATORIO_2, seleccion = SELECCION_PREDETERMINADA_LABORATORIO_2 }) => ({
  model: seleccion.model,
  reasoning: { effort: seleccion.reasoningEffort },
  instructions: PROMPTS_LABORATORIO_2[version].instrucciones,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_LABORATORIO_2, strict: true, schema: ESQUEMA_RESPUESTA } },
  max_output_tokens: CONFIG_LABORATORIO_2.maxOutputTokens,
  store: false,
})
const solicitudRevisable = (solicitud, pdf) => {
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) {
    if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  }
  return revisable
}

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const packValido = (valor) => typeof valor === 'string' && /^\d+(\.\d{1,6})?$/.test(valor) && Number(valor) > 0

const usoTokens = (usage) => (usage == null ? null : {
  entrada: Number.isFinite(usage.input_tokens) ? usage.input_tokens : null,
  salida: Number.isFinite(usage.output_tokens) ? usage.output_tokens : null,
  razonamiento: Number.isFinite(usage.output_tokens_details?.reasoning_tokens) ? usage.output_tokens_details.reasoning_tokens : null,
  total: Number.isFinite(usage.total_tokens) ? usage.total_tokens : null,
})

export const crearLaboratorio2Service = ({
  contextoService = laboratorioIaService,
  presentacionesService = laboratorioIaPresentacionesService,
  interpretacionService = laboratorioIaInterpretacionService,
  crearCliente = crearClienteOpenAIContextual,
  obtenerConfig = obtenerOpenAIIntegralConfig,
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  consultaHabilitada = consultaLaboratorioIaHabilitada,
  precios = preciosLaboratorio2,
  cargarFuenteHidratacion = cargarFuenteHidratacionLaboratorio2,
  ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  modosDocumentales = crearModoDocumentalStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  ahora = () => Date.now(),
} = {}) => {
  // Entrada dinámica para cualquier factura: evidencia OCR + datos maestros del artículo confirmado de cada renglón + Pack
  // Compra confirmado. Sólo se arma con lo que el servidor guardó; el navegador no aporta datos.
  const prepararConContexto = async ({ db, id, empresaId, windevApiUrl }) => {
    const contexto = await contextoService.obtenerContexto({ db, id })
    if (contexto.evidencia == null || !contexto.ocrV2) {
      throw new DocumentosComprasError('El Laboratorio 2 sólo interpreta documentos con OCR V2', 422)
    }
    const base = { documentoId: contexto.documento.id }
    const requeridos = renglonesRequeridos(contexto.matching)
    let modoGuardado = null
    const modoDocumental = () => (modoGuardado == null ? null : { general: modoGuardado.general, renglones: modoGuardado.renglones })
    const noPreparada = (problemas, confirmados = 0) => ({ resultado: { ...base, preparada: false, entrada: null, requeridos: requeridos.length, confirmados, problemas, modoDocumental: modoDocumental() }, contexto })

    let guardadas
    try {
      guardadas = await presentacionesService.obtener({ db, id, empresaId })
    } catch (error) {
      if (error instanceof DocumentosComprasError && (error.status === 409 || error.status === 422)) {
        return noPreparada([{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: error.message }])
      }
      throw error
    }
    const registros = new Map(guardadas.renglones.map((registro) => [registro.numeroLinea, registro]))
    const problemas = []
    const confirmaciones = []
    if (requeridos.length === 0) problemas.push({ numeroLinea: null, codigo: 'SIN_RENGLONES_ECONOMICOS', mensaje: 'El documento no tiene renglones con artículo.' })
    // Modo de facturación documental confirmado por el operador (UNIDADES / PACKS / MIXTO), resuelto a UNIDAD o PACK por renglón.
    modoGuardado = await modosDocumentales.leer({ empresaId, documentoId: contexto.documento.id, pdfSha256: contexto.documento.pdfSha256 })
    const { modos: modosPorRenglon, pendientes: modosPendientes } = resolverModosPorRenglon(modoGuardado, requeridos.map(({ numeroLinea }) => numeroLinea))
    problemas.push(...modosPendientes)
    for (const { numeroLinea } of requeridos) {
      const registro = registros.get(numeroLinea)
      const problema = (codigo, mensaje) => problemas.push({ numeroLinea, codigo, mensaje })
      if (registro == null) problema('SIN_ASOCIACION', 'El renglón no tiene artículo SES ni Pack Compra guardados.')
      else if (registro.vigencia?.vigente !== true) problema('EVIDENCIA_OCR_MODIFICADA', 'La evidencia del renglón cambió o no se puede verificar: volvé a guardar el artículo y el Pack Compra.')
      else if (!enteroPositivo(registro.articuloSesId) || registro.matchingCorrecto !== true) problema('MATCHING_PENDIENTE', 'El artículo SES del renglón no está confirmado.')
      else if (!packValido(registro.packCompraConfirmadoRevision)) problema('PACK_COMPRA_PENDIENTE', 'El Pack Compra del renglón no está confirmado.')
      else if (modosPorRenglon.has(numeroLinea)) {
        confirmaciones.push({
          numeroLinea,
          articuloSesId: registro.articuloSesId,
          // Confirmados por el operador: UNIDAD o PACK (con las unidades del Pack Compra); null en unidadesPorPackConfirmadas = no corresponde.
          ...confirmacionDocumental(modosPorRenglon.get(numeroLinea), registro.packCompraConfirmadoRevision),
          packCompraConfirmadoRevision: registro.packCompraConfirmadoRevision,
        })
      }
    }
    if (problemas.length > 0) return noPreparada(problemas, confirmaciones.length)

    const articulos = new Map(confirmaciones.map(({ numeroLinea, articuloSesId }) => [numeroLinea, articuloSesId]))
    const matching = contexto.matching.map(({ numeroLinea }) => ({ numeroLinea, articuloId: articulos.get(numeroLinea) ?? null }))
    const { entrada: entradaBase, contexto: contextoEntrada } = await interpretacionService.prepararEntradaConContexto({ db, id, cuerpo: { matching }, windevApiUrl })
    if (contextoEntrada?.documento?.id !== contexto.documento.id
      || contextoEntrada.documento.pdfSha256?.toLowerCase() !== contexto.documento.pdfSha256?.toLowerCase()) {
      return noPreparada([{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: 'El documento o su PDF cambió durante la preparación: volvé a consultar.' }])
    }
    const entrada = {
      ...entradaBase,
      version: 'LABORATORIO_IA_ENTRADA_2',
      confirmadoPorOperador: { origen: 'PANTALLA_LABORATORIO_2', documentoId: contexto.documento.id, modoFacturacionGeneral: modoGuardado.general, renglones: confirmaciones },
    }
    return { resultado: { ...base, preparada: true, entrada, requeridos: requeridos.length, confirmados: confirmaciones.length, problemas: [], modoDocumental: modoDocumental() }, contexto }
  }

  const huellasPrompt = () => {
    const huellas = exigirPromptYEsquemaOriginales()
    return {
      instrucciones: PROMPT_ACTIVO_LABORATORIO_2,
      esquema: VERSION_RESPUESTA_LABORATORIO_2,
      ...huellas,
    }
  }

  // «solicitado» es lo que eligió el operador; «utilizado» lo que informó el proveedor (null si no lo informó). El costo es
  // ESTIMADO con la tarifa configurada para ese modelo; el costo efectivamente facturado no está disponible desde la API
  // (siempre null): sin tarifa no hay estimación y nunca se asume cero.
  const metricasDe = ({ duracionMs, usage, respuestaProveedor }, seleccion) => {
    const tokens = usoTokens(usage)
    const tarifa = precios(seleccion.model)
    const estimadoUsd = estimarCostoUsd(tokens, tarifa)
    const modeloUtilizado = respuestaProveedor?.modelo ?? null
    const razonamientoUtilizado = respuestaProveedor?.razonamiento ?? null
    return {
      modeloSolicitado: seleccion.model,
      modeloUtilizado,
      razonamientoSolicitado: seleccion.reasoningEffort,
      razonamientoUtilizado,
      modelo: modeloUtilizado ?? seleccion.model,
      razonamiento: razonamientoUtilizado ?? seleccion.reasoningEffort,
      maxOutputTokens: CONFIG_LABORATORIO_2.maxOutputTokens,
      duracionMs: duracionMs ?? null,
      tokens,
      costoEstimadoUsd: estimadoUsd,
      costo: { estimadoUsd, facturadoUsd: null, tarifaUsdPorMillon: tarifa, nota: tarifa == null ? 'Sin tarifa configurada para este modelo: no se estima costo.' : 'Estimado con la tarifa configurada; no es el costo facturado.' },
    }
  }

  const publico = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estado: registro.estado,
    creadaEn: registro.creadaEn,
    actualizadaEn: registro.actualizadaEn,
    documento: registro.documento,
    configuracion: registro.configuracion,
    versiones: registro.versiones,
    pdfEnviado: registro.pdfEnviado,
    matching: registro.matching,
    entrada: registro.entrada,
    respuesta: registro.respuestaOriginal?.json ?? null,
    respuestaTexto: registro.estructura?.valida === false ? registro.respuestaOriginal?.texto ?? null : null,
    respuestaProveedor: registro.respuestaProveedor ?? null,
    metricas: registro.metricas,
    estructura: registro.estructura,
    error: registro.error,
    evaluacionOperador: registro.evaluacionOperador ?? null,
  })
  const resumen = (registro) => ({
    ejecucionId: registro.ejecucionId,
    estado: registro.estado,
    creadaEn: registro.creadaEn,
    modelo: registro.metricas?.modelo ?? registro.configuracion?.model ?? null,
    razonamiento: registro.metricas?.razonamiento ?? registro.configuracion?.reasoningEffort ?? null,
    modeloSolicitado: registro.configuracion?.model ?? registro.metricas?.modeloSolicitado ?? null,
    razonamientoSolicitado: registro.configuracion?.reasoningEffort ?? registro.metricas?.razonamientoSolicitado ?? null,
    prompt: registro.versiones?.instrucciones ?? null,
    duracionMs: registro.metricas?.duracionMs ?? null,
    tokens: registro.metricas?.tokens ?? null,
    costoEstimadoUsd: registro.metricas?.costoEstimadoUsd ?? null,
    estructuraValida: registro.estructura?.valida ?? null,
    coberturaCompleta: registro.estructura?.cobertura?.completa ?? null,
    evaluacionOperador: registro.evaluacionOperador?.resultado ?? null,
    error: registro.error?.codigo ?? null,
  })

  return {
    CONFIG: CONFIG_LABORATORIO_2,

    // Prueba local y de sólo lectura: reutiliza la entrada Luna mínima y la respuesta COMPACTA_1
    // ya guardadas. No prepara ni ejecuta una consulta nueva.
    fuenteHidratacion: async ({ db, id, empresaId }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      const pdfSha256 = contexto?.documento?.pdfSha256 ?? contexto?.documento?.pdf?.sha256 ?? null
      // Los casos de prueba originales conservan su fuente; cualquier otro documento usa su última ejecución guardada de Laboratorio 2.
      let fuente
      try {
        fuente = await cargarFuenteHidratacion({ documentoId: id, pdfSha256 })
      } catch (error) {
        if (error?.code !== CODIGO_CASO_NO_ADMITIDO) throw error
        fuente = await cargarFuenteDesdeEjecucionesGuardadas({ ejecuciones, empresaId, documentoId: id, pdfSha256 })
      }
      const cuit = fuente.entrada?.observadoEnDocumento?.comprobante?.proveedorImpreso?.cuit ?? null
      const proveedorId = await buscarProveedorUnicoPorCuit(db, cuit)
      return { ...fuente, proveedor: { cuit, proveedorId, requiereOperador: proveedorId == null } }
    },

    // Sólo lectura: la entrada exacta que recibiría la IA, o los renglones que faltan. No consulta a la IA ni escribe.
    preparar: async (parametros) => {
      const { resultado } = await prepararConContexto(parametros)
      return {
        ...resultado,
        configuracion: { ...CONFIG_LABORATORIO_2, ...SELECCION_PREDETERMINADA_LABORATORIO_2 },
        modelosDisponibles: Object.entries(CATALOGO_MODELOS_LABORATORIO_2).map(([modelo, { niveles, verificados }]) => ({ modelo, niveles: [...niveles], verificados: [...verificados] })),
        seleccionPredeterminada: { modelo: SELECCION_PREDETERMINADA_LABORATORIO_2.model, razonamiento: SELECCION_PREDETERMINADA_LABORATORIO_2.reasoningEffort },
        huellas: huellasPrompt(),
      }
    },

    // Confirmación del operador: cómo expresa la factura sus cantidades (UNIDADES, PACKS o MIXTO con UNIDAD/PACK por renglón). Sólo
    // guarda esa decisión en el archivo del laboratorio: no consulta a la IA, no toca el matching, el Pack Compra ni la base.
    guardarModoDocumental: async ({ db, id, empresaId, cuerpo }) => {
      const contexto = await contextoService.obtenerContexto({ db, id })
      if (typeof contexto.documento?.pdfSha256 !== 'string' || contexto.documento.pdfSha256 === '') {
        throw new DocumentosComprasError('El documento no tiene registrado el hash de su PDF: no se puede vincular la confirmación a la factura exacta', 422, 'DOCUMENTO_SIN_HASH')
      }
      const validado = validarModoDocumental(cuerpo, renglonesRequeridos(contexto.matching).map(({ numeroLinea }) => numeroLinea))
      if (validado.error) throw new DocumentosComprasError(validado.error, 400, 'MODO_DOCUMENTAL_INVALIDO')
      const guardado = await modosDocumentales.guardar({ empresaId, documentoId: contexto.documento.id, pdfSha256: contexto.documento.pdfSha256, modo: validado.modo })
      return { documentoId: contexto.documento.id, modoDocumental: guardado }
    },

    // UNA consulta, sin reintentos. La ejecución se crea antes de llamar (INICIADA) y se completa con la respuesta íntegra.
    consultar: async ({ db, id, cuerpo, windevApiUrl, empresaId, usuarioId }) => {
      if (consultaHabilitada() !== true) {
        throw new DocumentosComprasError('La consulta a la IA del laboratorio no está habilitada en el servidor', 403)
      }
      const seleccion = resolverSeleccionLaboratorio2(cuerpo)
      const huellas = huellasPrompt()
      const { resultado: preparacion, contexto } = await prepararConContexto({ db, id, empresaId, windevApiUrl })
      if (preparacion.preparada !== true) {
        const detalle = preparacion.problemas.map(({ numeroLinea, codigo }) => `${numeroLinea == null ? 'documento' : `renglón ${numeroLinea}`}: ${codigo}`).join('; ')
        throw new DocumentosComprasError(`La entrada del Laboratorio 2 no está preparada (${detalle}); la consulta no se ejecutó`, 422, 'LABO2_ENTRADA_NO_PREPARADA')
      }
      const { entrada } = preparacion
      const { documento } = contexto
      const pdf = await contextoService.leerPdfOriginal({ db, empresaId, id: documento.id })
      if (pdf.documentoId !== documento.id || pdf.sha256 !== documento.pdfSha256?.toLowerCase()) {
        throw new DocumentosComprasError('El PDF leído no corresponde al documento; la consulta PDF + JSON no se ejecutó', 422, 'PDF_NO_DISPONIBLE')
      }
      const solicitud = construirSolicitudLaboratorio2({ entrada, pdf, seleccion })
      const revisable = solicitudRevisable(solicitud, pdf)
      const textoEntrada = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
      const huellasSolicitud = { ...huellas, entradaSha256: sha256(textoEntrada), pdfSha256: pdf.sha256, solicitudSha256: sha256(JSON.stringify(revisable)) }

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
          tipo: 'LABORATORIO_2',
          configuracion: { ...CONFIG_LABORATORIO_2, model: seleccion.model, reasoningEffort: seleccion.reasoningEffort, store: false },
          versiones: huellasSolicitud,
          // Solicitud reproducible: sin credenciales y con el PDF identificado por su huella, no copiado.
          solicitud: revisable,
          modalidadEntrada: MODALIDAD_ENTRADA_LABORATORIO_IA,
          pdfEnviado: {
            nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas, tamanoBytes: pdf.tamanoBytes,
            mecanismo: MECANISMO_PDF_LABORATORIO_IA, detalle: DETALLE_PDF_LABORATORIO_IA,
          },
          matching: entrada.confirmadoPorOperador.renglones.map(({ numeroLinea, articuloSesId, packCompraConfirmadoRevision, modoFacturacion, unidadesPorPackConfirmadas }) => ({ numeroLinea, articuloSesId, packCompraConfirmadoRevision, modoFacturacion, unidadesPorPackConfirmadas })),
          entrada,
          estructura: null,
          evaluacionOperador: null,
        },
      })
      const ubicacion = { empresaId, documentoId: documento.id, ejecucionId: iniciada.ejecucionId }

      const captura = {}
      let resultado
      try {
        resultado = await consultarIAConGuarda({
          interpretacionContextual: {
            consultarIA: async () => {
              let cliente = null
              try {
                const config = obtenerConfig()
                if (!config.apiKey) throw new InterpretacionContextualError('OPENAI_NOT_CONFIGURED', 'La IA no está configurada', 503)
                cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: CONFIG_LABORATORIO_2.timeoutMs, transporteTimeoutMs: CONFIG_LABORATORIO_2.transporteTimeoutMs })
                const inicio = ahora()
                const response = await cliente.responses.create(solicitud)
                Object.assign(captura, {
                  estadoProveedor: response.status ?? null,
                  usage: response.usage ?? null,
                  duracionMs: ahora() - inicio,
                  respuestaProveedor: {
                    id: typeof response.id === 'string' ? response.id : null,
                    estado: response.status ?? null,
                    modelo: response.model ?? null,
                    razonamiento: typeof response.reasoning?.effort === 'string' ? response.reasoning.effort : null,
                    requestId: typeof response._request_id === 'string' ? response._request_id : null,
                    incompleteDetails: response.status === 'incomplete' ? (response.incomplete_details ?? null) : null,
                  },
                })
                const texto = obtenerTextoEstructurado(response)
                captura.texto = texto
                let json = null
                try { json = JSON.parse(texto) } catch { /* se conserva el texto; la revisión estructural lo informa */ }
                return { respuesta: { texto, json } }
              } catch (error) {
                captura.codigoInterno = typeof error?.code === 'string' ? error.code : null
                throw traducirErrorOpenAI(error)
              } finally {
                await cliente?.cerrar?.()?.catch?.(() => {})
              }
            },
          },
          guardaIA,
          registrarIA,
          datos: entrada,
          empresaId,
          usuarioId,
          documentoId: documento.id,
        })
      } catch (error) {
        await ejecuciones.actualizar({
          ...ubicacion,
          cambios: () => ({
            estado: 'FALLIDA',
            error: { codigo: typeof error?.code === 'string' ? error.code : 'ERROR_DESCONOCIDO', mensaje: String(error?.message ?? 'La consulta no se completó'), estadoProveedor: captura.estadoProveedor ?? null },
            respuestaOriginal: captura.texto == null ? null : { texto: captura.texto, json: null },
            respuestaProveedor: captura.respuestaProveedor ?? null,
            metricas: captura.usage == null && captura.duracionMs == null ? null : metricasDe(captura, seleccion),
          }),
        }).catch(() => {})
        throw error
      }
      const { respuesta } = resultado
      const estructura = revisarEstructura({ json: respuesta.json, entrada })
      const cambios = {
        // «COMPLETADA» sólo indica que la IA respondió: no es un juicio económico (lo da la evaluación del operador / la auditoría).
        estado: 'COMPLETADA',
        respuestaOriginal: respuesta,
        respuestaProveedor: captura.respuestaProveedor ?? null,
        metricas: metricasDe(captura, seleccion),
        estructura,
      }
      try {
        return { ...publico(await ejecuciones.actualizar({ ...ubicacion, cambios: () => cambios })), guardada: true }
      } catch {
        return { ...publico({ ...iniciada, ...cambios }), guardada: false }
      }
    },

    listar: async ({ empresaId, id }) => (await ejecuciones.listar({ empresaId, documentoId: id })).map(resumen),

    obtener: async ({ empresaId, id, ejecucionId }) => publico(await ejecuciones.obtener({ empresaId, documentoId: id, ejecucionId })),

    // Evaluación manual del operador sobre la ejecución (éxito, parcial o fallo). Nunca se declara automáticamente.
    evaluar: async ({ empresaId, id, ejecucionId, usuarioId, cuerpo }) => {
      if (cuerpo == null || typeof cuerpo !== 'object' || Array.isArray(cuerpo) || !EVALUACIONES_OPERADOR.includes(cuerpo.resultado)) {
        throw new DocumentosComprasError('«resultado» debe ser EXITO, PARCIAL o FALLO', 400, 'EVALUACION_INVALIDA')
      }
      const nota = cuerpo.nota == null ? null : String(cuerpo.nota).slice(0, 2000)
      const actualizada = await ejecuciones.actualizar({
        empresaId,
        documentoId: id,
        ejecucionId,
        cambios: () => ({ evaluacionOperador: { resultado: cuerpo.resultado, nota, usuarioId: typeof usuarioId === 'string' ? usuarioId : null, evaluadaEn: new Date(ahora()).toISOString() } }),
      })
      return publico(actualizada)
    },
  }
}

const laboratorio2Service = crearLaboratorio2Service()
export default laboratorio2Service
