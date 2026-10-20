import { diagnosticoSeguroOpenAI } from './iaContextualOperacion.js'
import {
  CODIGO_ERROR_TIEMPO_AGOTADO,
  InterpretacionContextualError,
} from './interpretacionEconomicaContextualService.js'

// Consumo en backend del stream de la Responses API (IA por etapas de Review). El stream mantiene
// bytes circulando mientras el modelo razona, de modo que la conexión no queda en silencio esperando
// las cabeceras. Nada parcial se reenvía: se lee hasta el primer evento terminal y se devuelve la
// respuesta final completa, que el llamador valida igual que una respuesta no transmitida.
//
// Particularidades del SDK que este módulo cubre explícitamente:
// - el timeout del SDK sólo vigila hasta recibir las cabeceras; el plazo TOTAL lo impone
//   `crearPlazoTotal` con una señal propia sobre toda la llamada;
// - un abort durante la lectura no lanza: el iterador termina en silencio, así que un stream que
//   termina sin evento terminal se trata como interrupción (o como tiempo agotado si venció el plazo);
// - los eventos `{ type: 'error' }` de Responses llegan como datos, no como excepción.
// Sin reintentos: una conexión perdida pudo haber generado consumo.

export const CODIGOS_ERROR_STREAM = Object.freeze({
  FALLIDA: 'OPENAI_RESPONSE_FAILED',
  INCOMPLETA: 'OPENAI_INCOMPLETE',
  EVENTO_ERROR: 'OPENAI_STREAM_ERROR',
  INTERRUMPIDO: 'OPENAI_STREAM_INTERRUPTED',
})

// Diagnóstico acotado: sólo identificadores (código del proveedor y request id); nunca mensajes.
const diagnosticoStream = ({ codigoProveedor = null, requestId = null } = {}) => ({
  ...diagnosticoSeguroOpenAI(null),
  openaiType: typeof codigoProveedor === 'string' ? codigoProveedor : null,
  requestId: typeof requestId === 'string' ? requestId : null,
})

const errorStream = (codigo, mensaje, diagnostico) => Object.assign(
  new InterpretacionContextualError(codigo, mensaje),
  { diagnostico },
)

export const errorTiempoAgotado = (requestId = null) => Object.assign(
  new InterpretacionContextualError(
    CODIGO_ERROR_TIEMPO_AGOTADO, 'El servicio de interpretación excedió el tiempo máximo', 504,
  ),
  { diagnostico: diagnosticoStream({ requestId }) },
)

// Plazo total de la llamada (cabeceras + stream completo).
export const crearPlazoTotal = (ms, { programar = setTimeout, cancelarProgramado = clearTimeout } = {}) => {
  const controller = new AbortController()
  let vencido = false
  const temporizador = programar(() => {
    vencido = true
    controller.abort()
  }, ms)
  return {
    signal: controller.signal,
    vencido: () => vencido,
    cancelar: () => cancelarProgramado(temporizador),
  }
}

// Lee el stream hasta el primer evento terminal. Devuelve la respuesta final de `response.completed`;
// cualquier otro desenlace lanza un InterpretacionContextualError con diagnóstico seguro.
export const consumirStreamRespuestaOpenAI = async ({ stream, requestId = null, plazoVencido = () => false }) => {
  for await (const evento of stream) {
    switch (evento?.type) {
      case 'response.completed':
        return evento.response
      case 'response.failed':
        throw errorStream(CODIGOS_ERROR_STREAM.FALLIDA, 'El servicio de interpretación informó una falla',
          diagnosticoStream({ codigoProveedor: evento.response?.error?.code, requestId }))
      case 'response.incomplete':
        throw errorStream(CODIGOS_ERROR_STREAM.INCOMPLETA, 'La interpretación quedó incompleta',
          diagnosticoStream({ codigoProveedor: evento.response?.incomplete_details?.reason, requestId }))
      case 'error':
        throw errorStream(CODIGOS_ERROR_STREAM.EVENTO_ERROR, 'El servicio de interpretación informó un error',
          diagnosticoStream({ codigoProveedor: evento.code, requestId }))
      default:
        // Eventos intermedios (creación, progreso, deltas): no se reenvían ni se acumulan.
        break
    }
  }
  if (plazoVencido()) throw errorTiempoAgotado(requestId)
  throw errorStream(CODIGOS_ERROR_STREAM.INTERRUMPIDO, 'La conexión con el servicio terminó sin una respuesta final',
    diagnosticoStream({ requestId }))
}
