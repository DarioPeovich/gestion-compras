// Error interno de las inferencias contextuales con IA (económica, integral, por etapas y pie v2).
// Módulo hoja: lo comparten el transporte de OpenAI y la guarda de iaContextualOperacion.js sin
// ciclos de importación. interpretacionEconomicaContextualService.js lo reexporta (misma clase).

export const CODIGO_ERROR_TIEMPO_AGOTADO = 'OPENAI_TIMEOUT'

export class InterpretacionContextualError extends Error {
  constructor(codigo, mensaje, status = 502) {
    super(mensaje)
    this.name = 'InterpretacionContextualError'
    this.code = codigo
    this.status = status
  }
}
