import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { consultaLaboratorioIaHabilitada, directorioResultadosLaboratorioIa, preciosLaboratorio2 } from '../config/laboratorioIaConfig.js'
import { obtenerOpenAIIntegralConfig } from '../config/openaiIntegralConfig.js'
import { verificarResultadoFiscal } from '../domain/laboratorioIa/contratoFiscalCompleto.js'
import { comoFiscalExperimental1, verificarClasificacionRenglones } from '../domain/laboratorioIa/contratoFiscalClasificado.js'
import {
  VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, comoFiscalClasificado1, huellaEsquemaFiscalIncertidumbre1, verificarAlternativasCantidad,
} from '../domain/laboratorioIa/contratoFiscalIncertidumbre.js'
import {
  CLAVE_CATALOGOS_EN_ENTRADA, ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1, NOMBRE_ESQUEMA_FISCAL_CATALOGOS_1, VERSION_CATALOGOS_TRIBUTARIOS_ENTRADA,
  VERSION_RESPUESTA_FISCAL_CATALOGOS_1, comoFiscalIncertidumbre1, compararConReferencia, huellaEsquemaFiscalCatalogos1, revisarEstructuraFiscalCatalogos1,
  verificarPropuestasTributarias,
} from '../domain/laboratorioIa/contratoFiscalCatalogos.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1,
} from '../domain/laboratorioIa/promptsLaboratorio2FiscalIncertidumbre.js'
import {
  HUELLA_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1,
} from '../domain/laboratorioIa/promptsLaboratorio2FiscalCatalogos.js'
import {
  CatalogoTributarioNoDisponibleError, construirUrlCatalogoTributario, rolTributarioValido, tributoCatalogoValido,
} from './catalogoTributarioEmpresaService.js'
import { claseRolTributarioCalculo } from './calculoComprobanteComprasService.js'
import { crearClienteOpenAIContextual } from './clienteOpenAIContextual.js'
import { DocumentosComprasError, validarDocumentoId } from './documentosComprasService.js'
import { InterpretacionContextualError } from './errorInterpretacionContextual.js'
import { consultarIAConGuarda, guardaIAContextualProceso, registradorIAConsola } from './iaContextualOperacion.js'
import { obtenerTextoEstructurado, traducirErrorOpenAI } from './interpretacionEconomicaContextualService.js'
import {
  DETALLE_PDF_LABORATORIO_IA, MECANISMO_PDF_LABORATORIO_IA, MODALIDAD_ENTRADA_LABORATORIO_IA, contenidoConsultaLaboratorioIa, estimarCostoUsd,
} from './laboratorioIaInterpretacionService.js'
import { crearEjecucionesLaboratorioIaStore } from './laboratorioIaEjecucionesStore.js'
import laboratorioIaService from './laboratorioIaService.js'
import { fetchWinDev } from './windevHttp.js'

// Laboratorio 2 — PROMPT_8.3 EXPERIMENTAL: propuesta del tributo y del rol SES de cada percepción a partir de los catálogos reales de la empresa.
//
// AISLAMIENTO. Este servicio no forma parte del circuito operativo: no está registrado en rutas, controladores, selector ni hidratación, y no modifica
// PROMPT_8.2 ni su contrato. Sólo LEE la ejecución 8.2 de referencia (jamás la actualiza) y guarda sus propias ejecuciones en un directorio distinto
// (`laboratorio-2-catalogos-tributarios`), de modo que las ejecuciones operativas (`laboratorio-2`) no las listan ni las reconocen.
//
// ENTRADA. Se reutilizan, sin volver a ejecutar OCR, matching ni Pack Compra, el PDF y la entrada efectiva de la ejecución 8.2, y se agrega únicamente la
// instantánea de los catálogos de tributos y roles. Los catálogos salen del contexto empresarial autenticado (`windevApiUrl` del contexto): el llamador no
// puede indicar empresas ni direcciones, y la instantánea guarda su huella para trazabilidad.

export const DIRECTORIO_CATALOGOS_TRIBUTARIOS = 'laboratorio-2-catalogos-tributarios'
export const TIPO_EJECUCION_CATALOGOS = 'LABORATORIO_2_CATALOGOS_TRIBUTARIOS'
// Mismos parámetros que Laboratorio 2 (Terra Low); una prueba comprueba que no se aparten de CONFIG_LABORATORIO_2.
export const CONFIG_CATALOGOS_TRIBUTARIOS = Object.freeze({
  model: 'gpt-6.1-terra', reasoningEffort: 'low', maxOutputTokens: 32_000, timeoutMs: 900_000, transporteTimeoutMs: 960_000,
})
const TIMEOUT_CATALOGO_MS = 10_000
// Referencia de tokens por carácter para estimar sin llamadas reales (texto JSON en español: conservadora, 3 caracteres por token).
const CARACTERES_POR_TOKEN_ESTIMADO = 3
const TOKENS_SALIDA_POR_PERCEPCION_ESTIMADOS = 80

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
const falla = (mensaje, codigo, estado = 422) => new DocumentosComprasError(mensaje, estado, codigo)

// ── Instantánea de catálogos ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Forma compacta que recibe Terra. Los roles llevan su clase de cálculo (IMPUESTO, PERCEPCION, RETENCION o null) con la única fuente de SES.
export const construirInstantaneaCatalogos = ({ tributos, roles }) => {
  const entero = (valor) => (Number.isSafeInteger(valor) && valor > 0 ? valor : null)
  const listaTributos = (tributos ?? []).filter((t) => entero(t?.tributosSubTablaID) != null).map((t) => ({
    id: t.tributosSubTablaID,
    nombre: t.tributoNombre ?? null,
    abreviatura: t.tributoNombreAbrev ?? null,
    tipo: t.tributoTablaDescripcion ?? null,
    afipId: t.tributoAfipId ?? null,
  })).sort((a, b) => a.id - b.id)
  const listaRoles = (roles ?? []).filter((r) => entero(r?.tributosRolesID) != null).map((r) => ({
    id: r.tributosRolesID, nombre: r.nombre ?? null, clase: claseRolTributarioCalculo(r.tributosRolesID),
  })).sort((a, b) => a.id - b.id)
  const cuerpo = { version: VERSION_CATALOGOS_TRIBUTARIOS_ENTRADA, tributos: listaTributos, roles: listaRoles }
  return { ...cuerpo, sha256: sha256(JSON.stringify(cuerpo)) }
}

const leerCatalogo = async ({ windevApiUrl, recurso, validar, fetchImpl, timeoutMs }) => {
  const respuesta = await fetchImpl(construirUrlCatalogoTributario(windevApiUrl, recurso), {}, { timeoutMs })
  if (!respuesta || respuesta.ok === false) throw new Error(`HTTP ${respuesta?.status}`)
  const datos = await respuesta.json()
  if (!Array.isArray(datos) || datos.length === 0 || !datos.every(validar)) throw new Error('catálogo inválido')
  return datos
}

// Carga estricta de los catálogos (con nombres) de la empresa del contexto autenticado; cualquier falla se informa como catálogo no disponible.
export const cargarCatalogosTributariosEmpresa = async ({ windevApiUrl, fetchImpl = fetchWinDev, timeoutMs = TIMEOUT_CATALOGO_MS }) => {
  try {
    const [tributos, roles] = await Promise.all([
      leerCatalogo({ windevApiUrl, recurso: 'tributos', validar: tributoCatalogoValido, fetchImpl, timeoutMs }),
      leerCatalogo({ windevApiUrl, recurso: 'tributos-roles', validar: rolTributarioValido, fetchImpl, timeoutMs }),
    ])
    return { tributos, roles }
  } catch {
    throw new CatalogoTributarioNoDisponibleError()
  }
}

// ── Referencia 8.2 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const textoEntradaDe = (entrada) => `JSON de la factura del PDF adjunto (OCR V2) y contexto SES:\n${JSON.stringify(entrada)}`

// La referencia debe ser una ejecución PROMPT_8.2 completada, íntegra y de ESTA empresa y ESTE documento. Devuelve un resumen de lo verificado.
export const verificarReferencia82 = ({ registro, empresaId, documentoId, pdf, documento }) => {
  const motivos = []
  const exigir = (condicion, codigo) => { if (!condicion) motivos.push(codigo) }
  exigir(registro?.empresaId === String(empresaId).toLowerCase(), 'EMPRESA_DISTINTA')
  exigir(registro?.documento?.id === String(documentoId).toLowerCase(), 'DOCUMENTO_DISTINTO')
  exigir(registro?.estado === 'COMPLETADA', 'EJECUCION_NO_COMPLETADA')
  exigir(registro?.versiones?.instrucciones === VERSION_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, 'PROMPT_NO_ES_8_2')
  exigir(registro?.versiones?.esquema === VERSION_RESPUESTA_FISCAL_INCERTIDUMBRE_1, 'CONTRATO_NO_ES_8_2')
  exigir(registro?.versiones?.instruccionesSha256 === HUELLA_INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1, 'HUELLA_PROMPT_8_2_DISTINTA')
  exigir(registro?.versiones?.esquemaSha256 === huellaEsquemaFiscalIncertidumbre1(), 'HUELLA_ESQUEMA_8_2_DISTINTA')
  exigir(registro?.configuracion?.model === CONFIG_CATALOGOS_TRIBUTARIOS.model && registro?.configuracion?.reasoningEffort === CONFIG_CATALOGOS_TRIBUTARIOS.reasoningEffort, 'MODELO_NO_ES_TERRA_LOW')
  exigir(registro?.estructura?.valida === true, 'ESTRUCTURA_NO_VALIDA')
  exigir(registro?.respuestaOriginal?.json != null && typeof registro.respuestaOriginal.json === 'object', 'SIN_RESPUESTA')
  exigir(registro?.entrada != null && typeof registro.entrada === 'object', 'SIN_ENTRADA')
  exigir(pdf?.sha256 != null && registro?.versiones?.pdfSha256 === pdf.sha256 && registro?.documento?.pdf?.sha256?.toLowerCase() === pdf.sha256, 'PDF_DISTINTO')
  exigir(documento?.id === String(documentoId).toLowerCase(), 'DOCUMENTO_NO_VIGENTE')
  // Integridad de la entrada: la huella guardada debe corresponder a la entrada que se va a reutilizar.
  exigir(registro?.entrada != null && registro?.versiones?.entradaSha256 === sha256(textoEntradaDe(registro.entrada)), 'ENTRADA_ALTERADA')
  exigir(registro?.entrada == null || !Object.hasOwn(registro.entrada, CLAVE_CATALOGOS_EN_ENTRADA), 'ENTRADA_YA_TIENE_CATALOGOS')
  if (motivos.length > 0) {
    throw falla(`La ejecución ${registro?.ejecucionId ?? ''} no es una referencia PROMPT_8.2 válida (${motivos.join(', ')}); no se ejecutó PROMPT_8.3`, 'LABO2_CATALOGOS_REFERENCIA_INVALIDA')
  }
  return {
    ejecucionId: registro.ejecucionId,
    creadaEn: registro.creadaEn,
    versiones: { instrucciones: registro.versiones.instrucciones, esquema: registro.versiones.esquema, instruccionesSha256: registro.versiones.instruccionesSha256, esquemaSha256: registro.versiones.esquemaSha256 },
    configuracion: { model: registro.configuracion.model, reasoningEffort: registro.configuracion.reasoningEffort },
    respuestaSha256: sha256(JSON.stringify(registro.respuestaOriginal.json)),
    tokens: registro.metricas?.tokens ?? null,
  }
}

// Verificaciones económicas de PROMPT_8.2 aplicadas a una respuesta (la composición de la hidratación de FISCAL_INCERTIDUMBRE_1, sin modificarla).
export const verificacionEconomicaComoIncertidumbre = (json) => {
  const comoClasificado = comoFiscalClasificado1(json)
  return {
    fiscalCompleto: verificarResultadoFiscal({ json: comoFiscalExperimental1(comoClasificado) }),
    clasificacion: verificarClasificacionRenglones({ json: comoClasificado }),
    alternativas: verificarAlternativasCantidad({ json }),
  }
}

// Solicitud de PROMPT_8.3: el prompt y el contrato de 8.3, con el PDF y la entrada de 8.2 más la instantánea de catálogos.
export const construirSolicitudCatalogos = ({ entrada, pdf, catalogos }) => ({
  model: CONFIG_CATALOGOS_TRIBUTARIOS.model,
  reasoning: { effort: CONFIG_CATALOGOS_TRIBUTARIOS.reasoningEffort },
  instructions: INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1,
  input: [{ role: 'user', content: contenidoConsultaLaboratorioIa({ entrada: { ...entrada, [CLAVE_CATALOGOS_EN_ENTRADA]: catalogos }, pdf }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_FISCAL_CATALOGOS_1, strict: true, schema: ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1 } },
  max_output_tokens: CONFIG_CATALOGOS_TRIBUTARIOS.maxOutputTokens,
  store: false,
})
const solicitudRevisable = (solicitud, pdf) => {
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) {
    if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
  }
  return revisable
}

export const exigirPromptYEsquemaCatalogosOriginales = (huellas = { prompt: HUELLA_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1, esquema: huellaEsquemaFiscalCatalogos1() }) => {
  if (huellas.prompt !== sha256(INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1) || huellas.esquema !== sha256(JSON.stringify(ESQUEMA_RESPUESTA_FISCAL_CATALOGOS_1))) {
    throw falla('El prompt o el contrato de PROMPT_8.3 no coinciden con los originales: no se ejecutó', 'LABO2_CATALOGOS_PROMPT_MODIFICADO', 500)
  }
  return { instruccionesSha256: huellas.prompt, esquemaSha256: huellas.esquema }
}

const usoTokens = (usage) => (usage == null ? null : {
  entrada: Number.isFinite(usage.input_tokens) ? usage.input_tokens : null,
  salida: Number.isFinite(usage.output_tokens) ? usage.output_tokens : null,
  razonamiento: Number.isFinite(usage.output_tokens_details?.reasoning_tokens) ? usage.output_tokens_details.reasoning_tokens : null,
  total: Number.isFinite(usage.total_tokens) ? usage.total_tokens : null,
})

// Estimación del costo ADICIONAL de 8.3 frente a 8.2, sin llamadas reales: el texto agregado (instantánea y cláusula del prompt) como entrada y una
// propuesta breve por percepción como salida. Es una cota informativa; no reemplaza la medición con una ejecución real.
export const estimarCostoAdicionalCatalogos = ({ catalogos, cantidadPercepciones, tarifa = null, tokensReferencia = null }) => {
  const caracteresAgregados = JSON.stringify(catalogos).length + (INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1.length - INSTRUCCIONES_PROMPT_8_2_FISCAL_INCERTIDUMBRE_1.length)
  const entradaAdicional = Math.ceil(caracteresAgregados / CARACTERES_POR_TOKEN_ESTIMADO)
  const salidaAdicional = cantidadPercepciones * TOKENS_SALIDA_POR_PERCEPCION_ESTIMADOS
  const costoAdicionalUsd = estimarCostoUsd({ entrada: entradaAdicional, salida: salidaAdicional }, tarifa)
  const costoReferenciaUsd = tokensReferencia == null ? null : estimarCostoUsd(tokensReferencia, tarifa)
  return {
    entradaAdicionalTokens: entradaAdicional,
    salidaAdicionalTokens: salidaAdicional,
    costoAdicionalUsd,
    costoReferencia82Usd: costoReferenciaUsd,
    costoEstimado83Usd: costoAdicionalUsd == null || costoReferenciaUsd == null ? null : Math.round((costoAdicionalUsd + costoReferenciaUsd) * 10_000) / 10_000,
    nota: tarifa == null
      ? 'Sin tarifa configurada para el modelo: se informan sólo los tokens adicionales estimados.'
      : 'Estimación sin llamadas reales (3 caracteres por token); el costo facturado puede diferir.',
  }
}

export const crearLaboratorio2CatalogosTributariosService = ({
  contextoService = laboratorioIaService,
  crearCliente = crearClienteOpenAIContextual,
  obtenerConfig = obtenerOpenAIIntegralConfig,
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  consultaHabilitada = consultaLaboratorioIaHabilitada,
  precios = preciosLaboratorio2,
  cargarCatalogos = cargarCatalogosTributariosEmpresa,
  // Referencias PROMPT_8.2: se usan SÓLO para leer (obtener). Nunca se actualizan desde este servicio.
  referencias = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), 'laboratorio-2') }),
  // Ejecuciones 8.3: directorio propio, separado de las operativas.
  ejecuciones = crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => join(directorioResultadosLaboratorioIa(), DIRECTORIO_CATALOGOS_TRIBUTARIOS) }),
  ahora = () => Date.now(),
} = {}) => {
  // `contextoEmpresa` es el contexto autenticado de la solicitud ({ empresaId, windevApiUrl }), armado por el servidor.
  const exigirContexto = (contextoEmpresa) => {
    if (typeof contextoEmpresa?.empresaId !== 'string' || contextoEmpresa.empresaId === '' || typeof contextoEmpresa?.windevApiUrl !== 'string' || contextoEmpresa.windevApiUrl === '') {
      throw falla('Falta el contexto empresarial autenticado', 'LABO2_CATALOGOS_SIN_CONTEXTO_EMPRESA', 403)
    }
    return { empresaId: contextoEmpresa.empresaId.toLowerCase(), windevApiUrl: contextoEmpresa.windevApiUrl }
  }

  // Todo lo que se necesita para ejecutar, sin llamar a la IA: referencia verificada, PDF, catálogos de la empresa y solicitud revisable.
  const armar = async ({ db, contextoEmpresa, id, ejecucionReferenciaId }) => {
    const { empresaId, windevApiUrl } = exigirContexto(contextoEmpresa)
    const documentoId = validarDocumentoId(id)
    const registro = await referencias.obtener({ empresaId, documentoId, ejecucionId: ejecucionReferenciaId })
    const contexto = await contextoService.obtenerContexto({ db, id: documentoId })
    const pdf = await contextoService.leerPdfOriginal({ db, empresaId, id: documentoId })
    if (pdf.documentoId !== documentoId) throw falla('El PDF leído no corresponde al documento', 'PDF_NO_DISPONIBLE')
    const referencia = verificarReferencia82({ registro, empresaId, documentoId, pdf, documento: contexto.documento })
    const huellas = exigirPromptYEsquemaCatalogosOriginales()
    const catalogos = construirInstantaneaCatalogos(await cargarCatalogos({ windevApiUrl }))
    if (catalogos.tributos.length === 0 || catalogos.roles.length === 0) throw falla('Los catálogos tributarios de la empresa están vacíos', 'LABO2_CATALOGOS_VACIOS')
    const solicitud = construirSolicitudCatalogos({ entrada: registro.entrada, pdf, catalogos })
    const revisable = solicitudRevisable(solicitud, pdf)
    const textoEntrada = solicitud.input[0].content.find(({ type }) => type === 'input_text').text
    return {
      empresaId, documentoId, registro, contexto, pdf, referencia, catalogos, solicitud, revisable,
      versiones: {
        instrucciones: VERSION_INSTRUCCIONES_PROMPT_8_3_FISCAL_CATALOGOS_1,
        esquema: VERSION_RESPUESTA_FISCAL_CATALOGOS_1,
        ...huellas,
        entradaSha256: sha256(textoEntrada),
        pdfSha256: pdf.sha256,
        catalogosSha256: catalogos.sha256,
        solicitudSha256: sha256(JSON.stringify(revisable)),
      },
    }
  }

  const metricasDe = ({ duracionMs, usage, respuestaProveedor }) => {
    const tokens = usoTokens(usage)
    const tarifa = precios(CONFIG_CATALOGOS_TRIBUTARIOS.model)
    const estimadoUsd = estimarCostoUsd(tokens, tarifa)
    return {
      modeloSolicitado: CONFIG_CATALOGOS_TRIBUTARIOS.model,
      modeloUtilizado: respuestaProveedor?.modelo ?? null,
      razonamientoSolicitado: CONFIG_CATALOGOS_TRIBUTARIOS.reasoningEffort,
      razonamientoUtilizado: respuestaProveedor?.razonamiento ?? null,
      maxOutputTokens: CONFIG_CATALOGOS_TRIBUTARIOS.maxOutputTokens,
      duracionMs: duracionMs ?? null,
      tokens,
      costoEstimadoUsd: estimadoUsd,
      costo: { estimadoUsd, facturadoUsd: null, tarifaUsdPorMillon: tarifa },
    }
  }

  const analizar = ({ json, entrada, catalogos, referenciaJson }) => {
    const estructura = revisarEstructuraFiscalCatalogos1({ json, entrada })
    if (json == null || typeof json !== 'object') return { estructura, verificacionCatalogos: null, verificacionEconomica: null, comparacion: null }
    let verificacionEconomica = null
    try { verificacionEconomica = verificacionEconomicaComoIncertidumbre(comoFiscalIncertidumbre1(json)) } catch { verificacionEconomica = null }
    return {
      estructura,
      verificacionCatalogos: verificarPropuestasTributarias({ json, catalogos }),
      verificacionEconomica,
      comparacion: referenciaJson == null ? null : compararConReferencia({ referencia: referenciaJson, experimental: json }),
    }
  }

  return {
    CONFIG: CONFIG_CATALOGOS_TRIBUTARIOS,

    // Sólo lectura: la referencia verificada, la instantánea de catálogos y la solicitud revisable (sin PDF), más la estimación de costo adicional.
    // No consulta a la IA ni escribe.
    preparar: async (parametros) => {
      const armado = await armar(parametros)
      const cantidadPercepciones = armado.registro.respuestaOriginal.json?.resultadoFiscal?.percepciones?.length ?? 0
      return {
        documentoId: armado.documentoId,
        referencia: armado.referencia,
        versiones: armado.versiones,
        catalogos: { sha256: armado.catalogos.sha256, tributos: armado.catalogos.tributos.length, roles: armado.catalogos.roles.length },
        percepciones: cantidadPercepciones,
        solicitud: armado.revisable,
        costo: estimarCostoAdicionalCatalogos({ catalogos: armado.catalogos, cantidadPercepciones, tarifa: precios(CONFIG_CATALOGOS_TRIBUTARIOS.model), tokensReferencia: armado.referencia.tokens }),
      }
    },

    // UNA consulta, sin reintentos. La ejecución se crea (INICIADA) en el directorio propio antes de llamar y se completa con la respuesta íntegra.
    ejecutar: async ({ usuarioId, ...parametros }) => {
      if (consultaHabilitada() !== true) throw falla('La consulta a la IA del laboratorio no está habilitada en el servidor', 'LABO2_CATALOGOS_CONSULTA_NO_HABILITADA', 403)
      const armado = await armar(parametros)
      const { empresaId, documentoId, registro, contexto, pdf, catalogos, solicitud, revisable, versiones, referencia } = armado
      const documento = contexto.documento
      const iniciada = await ejecuciones.crear({
        empresaId,
        usuarioId,
        documento: {
          id: documentoId, estado: documento.estado, versionOcr: documento.versionOcr, comprobante: documento.comprobante,
          proveedorId: documento.proveedor?.id ?? null,
          pdf: { nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas },
        },
        contenido: {
          tipo: TIPO_EJECUCION_CATALOGOS,
          experimental: true,
          configuracion: { ...CONFIG_CATALOGOS_TRIBUTARIOS, store: false },
          versiones,
          referencia,
          catalogos,
          solicitud: revisable,
          modalidadEntrada: MODALIDAD_ENTRADA_LABORATORIO_IA,
          pdfEnviado: { nombre: pdf.nombre, sha256: pdf.sha256, paginas: pdf.paginas, tamanoBytes: pdf.tamanoBytes, mecanismo: MECANISMO_PDF_LABORATORIO_IA, detalle: DETALLE_PDF_LABORATORIO_IA },
          entrada: { ...registro.entrada, [CLAVE_CATALOGOS_EN_ENTRADA]: catalogos },
          estructura: null,
        },
      })
      const ubicacion = { empresaId, documentoId, ejecucionId: iniciada.ejecucionId }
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
                cliente = crearCliente({ apiKey: config.apiKey, timeoutMs: CONFIG_CATALOGOS_TRIBUTARIOS.timeoutMs, transporteTimeoutMs: CONFIG_CATALOGOS_TRIBUTARIOS.transporteTimeoutMs })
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
          datos: registro.entrada,
          empresaId,
          usuarioId,
          documentoId,
        })
      } catch (error) {
        await ejecuciones.actualizar({
          ...ubicacion,
          cambios: () => ({
            estado: 'FALLIDA',
            error: { codigo: typeof error?.code === 'string' ? error.code : 'ERROR_DESCONOCIDO', mensaje: String(error?.message ?? 'La consulta no se completó'), estadoProveedor: captura.estadoProveedor ?? null },
            respuestaOriginal: captura.texto == null ? null : { texto: captura.texto, json: null },
            respuestaProveedor: captura.respuestaProveedor ?? null,
            metricas: captura.usage == null && captura.duracionMs == null ? null : metricasDe(captura),
          }),
        }).catch(() => {})
        throw error
      }
      const { respuesta } = resultado
      const analisis = analizar({ json: respuesta.json, entrada: registro.entrada, catalogos, referenciaJson: registro.respuestaOriginal.json })
      const cambios = {
        // «COMPLETADA» sólo indica que la IA respondió: no es un juicio económico ni una confirmación de las propuestas.
        estado: 'COMPLETADA',
        respuestaOriginal: respuesta,
        respuestaProveedor: captura.respuestaProveedor ?? null,
        metricas: metricasDe(captura),
        ...analisis,
      }
      try {
        return { ...(await ejecuciones.actualizar({ ...ubicacion, cambios: () => cambios })), guardada: true }
      } catch {
        return { ...iniciada, ...cambios, guardada: false }
      }
    },

    listar: async ({ contextoEmpresa, id }) => (await ejecuciones.listar({ empresaId: exigirContexto(contextoEmpresa).empresaId, documentoId: validarDocumentoId(id) }))
      .map((registro) => ({ ejecucionId: registro.ejecucionId, estado: registro.estado, creadaEn: registro.creadaEn, prompt: registro.versiones?.instrucciones ?? null, referencia: registro.referencia?.ejecucionId ?? null })),

    obtener: async ({ contextoEmpresa, id, ejecucionId }) => ejecuciones.obtener({ empresaId: exigirContexto(contextoEmpresa).empresaId, documentoId: validarDocumentoId(id), ejecucionId }),
  }
}

