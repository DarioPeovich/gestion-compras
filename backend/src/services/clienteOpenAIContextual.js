import OpenAI from 'openai'
import { Agent, fetch as undiciFetch } from 'undici'

// Margen del transporte HTTP por encima del timeout del SDK: el SDK aborta por su cuenta y undici
// no debe cortar antes la espera de headers de una inferencia con razonamiento alto.
export const MARGEN_TRANSPORTE_MS = 60_000

// Cliente de OpenAI para la interpretación contextual: sin reintentos automáticos y con un
// dispatcher de undici cuyo headersTimeout es mayor o igual que el timeout del SDK (el fetch global
// de Node corta la espera de headers antes de lo que dura una inferencia larga). El llamador debe
// invocar `cerrar()` al terminar para liberar las conexiones.
// `transporteTimeoutMs` es opcional: sin él (interpretación contextual) se usa timeoutMs + margen,
// como hasta ahora; la interpretación integral lo fija explícitamente. Nunca puede ser menor que el
// timeout del SDK.
export const crearClienteOpenAIContextual = ({
  apiKey,
  timeoutMs,
  transporteTimeoutMs = timeoutMs + MARGEN_TRANSPORTE_MS,
  OpenAIClass = OpenAI,
  AgentClass = Agent,
  fetchImpl = undiciFetch,
}) => {
  const tiempoTransporte = Math.max(transporteTimeoutMs, timeoutMs)
  const dispatcher = new AgentClass({
    headersTimeout: tiempoTransporte,
    bodyTimeout: tiempoTransporte,
  })
  const client = new OpenAIClass({
    apiKey,
    timeout: timeoutMs,
    maxRetries: 0,
    fetch: fetchImpl,
    fetchOptions: { dispatcher },
  })
  return {
    responses: client.responses,
    cerrar: async () => {
      await dispatcher.close()
    },
  }
}
