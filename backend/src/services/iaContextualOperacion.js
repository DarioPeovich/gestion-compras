import {
  OPENAI_CONTEXTUAL_MODEL,
  empresaHabilitadaParaIAContextual,
  obtenerHabilitacionContextual,
} from '../config/openaiContextualConfig.js'
import { CODIGO_ERROR_TIEMPO_AGOTADO, InterpretacionContextualError } from './errorInterpretacionContextual.js'

// Contrato público cerrado de errores de la IA contextual. Son los únicos 5xx cuyo mensaje se
// expone al cliente (errorHandler); ningún otro dato interno (proveedor, credencial, cuerpo,
// prompt, evidencia, respuesta) forma parte del contrato.
export const IA_ERRORES_PUBLICOS = Object.freeze({
  IA_NO_HABILITADA: { status: 403, mensaje: 'El análisis con IA no está habilitado para esta empresa' },
  IA_ANALISIS_EN_CURSO: { status: 409, mensaje: 'Ya hay un análisis con IA en curso para este documento' },
  IA_CAPACIDAD_AGOTADA: { status: 429, mensaje: 'El análisis con IA está ocupado. Intentá nuevamente en unos minutos' },
  IA_TIEMPO_AGOTADO: { status: 504, mensaje: 'El análisis con IA excedió el tiempo máximo. Intentá nuevamente' },
  IA_SALDO_AGOTADO: { status: 503, mensaje: 'El saldo del servicio de IA está agotado. Recargalo o avisá al administrador antes de volver a intentar' },
  IA_NO_DISPONIBLE: { status: 503, mensaje: 'El análisis con IA no está disponible en este momento' },
})

export { empresaHabilitadaParaIAContextual }
// Habilitación propia de la interpretación integral (allowlist separada, falla cerrada).
export { empresaHabilitadaParaIAIntegral } from '../config/openaiIntegralConfig.js'

export const esCodigoPublicoIA = (codigo) => typeof codigo === 'string'
  && Object.hasOwn(IA_ERRORES_PUBLICOS, codigo)

export class IAContextualPublicaError extends Error {
  constructor(code) {
    const definicion = IA_ERRORES_PUBLICOS[code]
    super(definicion.mensaje)
    this.name = 'IAContextualPublicaError'
    this.code = code
    this.status = definicion.status
  }
}

// Guarda de concurrencia EN MEMORIA, POR PROCESO: no es distribuida. Con varias instancias de
// Node cada una aplica sus propios límites. No encola, no cachea, no deduplica ni impone cooldown:
// rechaza. Envuelve una única llamada observable y no reintenta.
export const crearGuardaConcurrenciaIA = ({
  obtenerMaximo = () => obtenerHabilitacionContextual().maxSimultaneas,
} = {}) => {
  const documentosEnCurso = new Set()
  const usuariosEnCurso = new Set()
  let activas = 0

  return {
    ejecutar: async ({ empresaId, usuarioId, documentoId }, operacion) => {
      const claveDocumento = `${empresaId}:${documentoId}`
      const claveUsuario = `${empresaId}:${usuarioId}`
      if (documentosEnCurso.has(claveDocumento)) throw new IAContextualPublicaError('IA_ANALISIS_EN_CURSO')
      if (usuariosEnCurso.has(claveUsuario)) throw new IAContextualPublicaError('IA_CAPACIDAD_AGOTADA')
      if (activas >= obtenerMaximo()) throw new IAContextualPublicaError('IA_CAPACIDAD_AGOTADA')
      documentosEnCurso.add(claveDocumento)
      usuariosEnCurso.add(claveUsuario)
      activas += 1
      try {
        return await operacion()
      } finally {
        documentosEnCurso.delete(claveDocumento)
        usuariosEnCurso.delete(claveUsuario)
        activas -= 1
      }
    },
    activas: () => activas,
  }
}

export const guardaIAContextualProceso = crearGuardaConcurrenciaIA()

// Review V3: un ciclo de varias inferencias sobre el mismo documento ocupa UNA sola entrada de la
// guarda durante todo el ciclo (no se libera entre intentos). Un rechazo de la guarda se registra
// como en consultarIAConGuarda; los errores de la operación ya fueron registrados por cada llamada.
export const ejecutarCicloConGuardaIA = async ({ guardaIA, registrarIA, empresaId, usuarioId, documentoId }, operacion) => {
  const contexto = { empresaId, usuarioId, documentoId: String(documentoId) }
  let iniciada = false
  try {
    return await guardaIA.ejecutar(contexto, () => {
      iniciada = true
      return operacion()
    })
  } catch (error) {
    if (!iniciada && error instanceof IAContextualPublicaError) {
      try { registrarIA({ ...contexto, resultado: 'rechazado', codigoPublico: error.code, duracionMs: 0 }) } catch { /* el log nunca altera el resultado */ }
    }
    throw error
  }
}

// Guarda para las llamadas internas de un ciclo que ya ocupa la guarda del documento.
export const guardaYaOcupadaPorCiclo = Object.freeze({ ejecutar: (_contexto, operacion) => operacion() })

// ── Logging seguro ──
const PATRONES_CREDENCIAL = [
  /sk-[A-Za-z0-9_-]{6,}/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]{6,}/gi,
  /(?:api[_-]?key|authorization)["'\s:=]+[A-Za-z0-9._~+/=-]{6,}/gi,
]

export const redactarCredenciales = (texto) => PATRONES_CREDENCIAL
  .reduce((acumulado, patron) => acumulado.replace(patron, '[REDACTADO]'), String(texto))

const textoSeguro = (valor) => (
  typeof valor === 'string' && /^[\w.:-]{1,120}$/.test(valor) ? redactarCredenciales(valor) : null
)
const numeroSeguro = (valor) => (Number.isFinite(valor) ? valor : null)

const usoSeguro = (usage) => {
  if (usage == null || typeof usage !== 'object') return null
  return {
    input_tokens: numeroSeguro(usage.input_tokens),
    output_tokens: numeroSeguro(usage.output_tokens),
    total_tokens: numeroSeguro(usage.total_tokens),
    reasoning_tokens: numeroSeguro(usage.output_tokens_details?.reasoning_tokens),
  }
}

// Extrae del error del SDK únicamente campos acotados; jamás message, stack, cuerpo ni la causa
// completa. DIAGNÓSTICO TEMPORAL de transporte (corte a ~60 s), sólo identificadores: clase y código
// del error y códigos de su causa y de la causa de ésta. En el SDK la cadena de un corte es
// APIConnectionError (name 'Error') → TypeError('fetch failed') de undici → SocketError
// (UND_ERR_SOCKET, FIN del remoto) o Error (ECONNRESET, RST): el código útil está en cause.cause.
export const diagnosticoSeguroOpenAI = (error) => ({
  openaiStatus: numeroSeguro(error?.status),
  openaiType: textoSeguro(error?.type ?? error?.error?.type),
  requestId: textoSeguro(error?.requestID ?? error?.request_id),
  errorName: textoSeguro(error?.name === 'Error' ? error?.constructor?.name : error?.name),
  errorCode: textoSeguro(error?.code),
  causaCode: textoSeguro(error?.cause?.code),
  causaRaizCode: textoSeguro(error?.cause?.cause?.code),
})

export const diagnosticoSeguroProveedor = diagnosticoSeguroOpenAI

// Proyección por lista blanca: cualquier otro campo del evento se descarta.
export const construirRegistroIA = (evento) => ({
  evento: 'ia_contextual',
  resultado: textoSeguro(evento.resultado),
  codigoInterno: textoSeguro(evento.codigoInterno),
  codigoPublico: textoSeguro(evento.codigoPublico),
  openaiStatus: numeroSeguro(evento.openaiStatus),
  openaiType: textoSeguro(evento.openaiType),
  requestId: textoSeguro(evento.requestId),
  errorName: textoSeguro(evento.errorName),
  errorCode: textoSeguro(evento.errorCode),
  causaCode: textoSeguro(evento.causaCode),
  causaRaizCode: textoSeguro(evento.causaRaizCode),
  duracionMs: numeroSeguro(evento.duracionMs),
  modelo: textoSeguro(evento.modelo) ?? OPENAI_CONTEXTUAL_MODEL,
  usage: usoSeguro(evento.usage),
  empresaId: textoSeguro(evento.empresaId),
  usuarioId: textoSeguro(evento.usuarioId),
  documentoId: textoSeguro(evento.documentoId),
})

export const registradorIAConsola = (evento) => {
  const linea = JSON.stringify(construirRegistroIA(evento))
  if (evento.resultado === 'ok') console.info(linea)
  else console.error(linea)
}

// Una única llamada observable (sin reintentos) protegida por la guarda de concurrencia, que es
// por proceso y no distribuida. Traduce los errores internos al contrato público cerrado y deja un
// log acotado (sin message/stack/cause/body/prompt/evidencia/respuesta/credenciales). Cualquier
// proxy delante de Node debe tolerar más que el timeout de transporte (300 s + margen de 60 s).
export const consultarIAConGuarda = async ({
  interpretacionContextual, guardaIA, registrarIA, datos, empresaId, usuarioId, documentoId,
}) => {
  const contexto = { empresaId, usuarioId, documentoId: String(documentoId) }
  const inicio = Date.now()
  const registrar = (evento) => {
    try { registrarIA({ ...contexto, ...evento }) } catch { /* el log nunca altera el resultado */ }
  }
  try {
    const resultado = await guardaIA.ejecutar(
      { empresaId, usuarioId, documentoId: contexto.documentoId },
      () => interpretacionContextual.consultarIA({ datos }),
    )
    registrar({
      resultado: 'ok',
      duracionMs: resultado.metadatos?.duracionMs ?? Date.now() - inicio,
      modelo: resultado.metadatos?.modelo,
      usage: resultado.metadatos?.usage,
      requestId: resultado.requestIdProveedor,
    })
    // El request ID del proveedor es sólo de log: no integra la respuesta funcional.
    return { respuesta: resultado.respuesta, metadatos: resultado.metadatos }
  } catch (error) {
    if (error instanceof IAContextualPublicaError) {
      registrar({ resultado: 'rechazado', codigoPublico: error.code, duracionMs: Date.now() - inicio })
      throw error
    }
    if (error instanceof InterpretacionContextualError) {
      const codigoPublico = error.code === CODIGO_ERROR_TIEMPO_AGOTADO
        ? 'IA_TIEMPO_AGOTADO'
        : error.diagnostico?.errorCode === 'credit_balance_exhausted'
          ? 'IA_SALDO_AGOTADO'
          : 'IA_NO_DISPONIBLE'
      const publico = new IAContextualPublicaError(
        codigoPublico,
      )
      registrar({
        resultado: 'error',
        codigoInterno: error.code,
        codigoPublico: publico.code,
        duracionMs: Date.now() - inicio,
        ...(error.diagnostico ?? {}),
      })
      throw publico
    }
    // Excepción inesperada: código interno fijo y diagnóstico acotado; jamás message ni stack.
    registrar({
      resultado: 'error',
      codigoInterno: 'IA_ERROR_INESPERADO',
      codigoPublico: 'IA_NO_DISPONIBLE',
      duracionMs: Date.now() - inicio,
      ...diagnosticoSeguroProveedor(error),
    })
    throw new IAContextualPublicaError('IA_NO_DISPONIBLE')
  }
}
