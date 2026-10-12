import {
  OPENAI_CONTEXTUAL_MODEL,
  empresaHabilitadaParaIAContextual,
  obtenerHabilitacionContextual,
} from '../config/openaiContextualConfig.js'

// Contrato público cerrado de errores de la IA contextual. Son los únicos 5xx cuyo mensaje se
// expone al cliente (errorHandler); ningún otro dato interno (proveedor, credencial, cuerpo,
// prompt, evidencia, respuesta) forma parte del contrato.
export const IA_ERRORES_PUBLICOS = Object.freeze({
  IA_NO_HABILITADA: { status: 403, mensaje: 'El análisis con IA no está habilitado para esta empresa' },
  IA_ANALISIS_EN_CURSO: { status: 409, mensaje: 'Ya hay un análisis con IA en curso para este documento' },
  IA_CAPACIDAD_AGOTADA: { status: 429, mensaje: 'El análisis con IA está ocupado. Intentá nuevamente en unos minutos' },
  IA_TIEMPO_AGOTADO: { status: 504, mensaje: 'El análisis con IA excedió el tiempo máximo. Intentá nuevamente' },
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

// Extrae del error del SDK únicamente campos acotados; jamás message, stack, cause ni body.
export const diagnosticoSeguroOpenAI = (error) => ({
  openaiStatus: numeroSeguro(error?.status),
  openaiType: textoSeguro(error?.type ?? error?.error?.type),
  requestId: textoSeguro(error?.requestID ?? error?.request_id),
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
