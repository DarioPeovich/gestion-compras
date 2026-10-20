// Orquestación (sin React) de la solicitud explícita de la sugerencia contextual de IA. Un único
// controlador por pantalla garantiza que: nada se ejecuta al construirlo, cada `iniciar` produce
// como máximo una llamada, no se duplica mientras hay una en curso, no se reintenta ante un error y
// una respuesta tardía u obsoleta (insumos que cambiaron, solicitud superada o pantalla desmontada)
// nunca se registra.

export const RESULTADOS_SOLICITUD = Object.freeze({
  REGISTRADA: 'REGISTRADA',
  DIAGNOSTICO: 'DIAGNOSTICO',
  OBSOLETA: 'OBSOLETA',
  DESCARTADA: 'DESCARTADA',
  IGNORADA: 'IGNORADA',
  ERROR: 'ERROR',
})

export const MENSAJE_SUGERENCIA_OBSOLETA = 'Los datos cambiaron mientras se analizaba el documento. '
  + 'Volvé a solicitar el análisis.'
const MENSAJE_ERROR_GENERICO = 'No se pudo analizar la interpretación económica.'

// Contrato público de errores de la IA contextual: el mensaje se decide por `code`, nunca por el
// texto del servidor. Un código desconocido usa el mensaje genérico (sin detalles internos).
export const MENSAJES_ERROR_ANALISIS_IA = Object.freeze({
  IA_NO_HABILITADA: 'El análisis con IA no está habilitado para esta empresa.',
  IA_ANALISIS_EN_CURSO: 'Ya hay un análisis en curso para este documento. Esperá a que termine.',
  IA_CAPACIDAD_AGOTADA: 'El servicio de análisis está ocupado. Intentá nuevamente en unos minutos.',
  IA_TIEMPO_AGOTADO: 'El análisis excedió el tiempo máximo. Podés intentarlo nuevamente.',
  IA_SALDO_AGOTADO: 'El saldo del servicio de IA está agotado. Recargalo o avisá al administrador antes de volver a intentar.',
  IA_NO_DISPONIBLE: 'El análisis con IA no está disponible en este momento.',
})

// Error producido localmente por SES (p. ej. verificación de coherencia): su mensaje es confiable.
export class ErrorLocalAnalisis extends Error {
  constructor(message) {
    super(message)
    this.name = 'ErrorLocalAnalisis'
  }
}

// Código público conocido => mensaje local; error local confiable => su mensaje; cualquier otro
// (código desconocido, HTTP sin código, red) => mensaje genérico. Nunca texto recibido del servidor.
export const mensajeErrorAnalisis = (error) => {
  if (typeof error?.code === 'string' && Object.hasOwn(MENSAJES_ERROR_ANALISIS_IA, error.code)) {
    return MENSAJES_ERROR_ANALISIS_IA[error.code]
  }
  if (error instanceof ErrorLocalAnalisis && error.message) return error.message
  return MENSAJE_ERROR_GENERICO
}

// `esRegistrable` decide qué respuesta se registra como sugerencia aplicable; el resto se muestra
// como diagnóstico. Por omisión, el criterio de la sugerencia contextual de descuentos.
const esSugerenciaContextualAplicable = (respuesta) => respuesta?.estado === 'APLICABLE' && respuesta?.aplicable === true

export const crearControladorSugerenciaContextual = ({
  solicitar,
  obtenerClaveVigente,
  validarRespuesta,
  alRegistrar,
  alCambio,
  esRegistrable = esSugerenciaContextualAplicable,
}) => {
  let solicitudActual = 0
  let enCurso = false
  let activo = true
  const notificar = (cambio) => alCambio?.(cambio)

  return {
    // Dispara, como máximo, una llamada. Debe invocarse sólo por una acción expresa del operador.
    iniciar: async () => {
      if (!activo || enCurso) return RESULTADOS_SOLICITUD.IGNORADA
      const claveInicial = obtenerClaveVigente()
      solicitudActual += 1
      const identificador = solicitudActual
      enCurso = true
      notificar({ solicitando: true, error: null, obsoleta: false, diagnostico: null })
      try {
        const respuesta = await solicitar()
        if (!activo || identificador !== solicitudActual) return RESULTADOS_SOLICITUD.DESCARTADA
        if (obtenerClaveVigente() !== claveInicial) {
          notificar({ obsoleta: true })
          return RESULTADOS_SOLICITUD.OBSOLETA
        }
        if (esRegistrable(respuesta)) {
          // Una respuesta incoherente (lo mostrado no es lo aplicable) se rechaza antes de registrarla.
          validarRespuesta?.(respuesta)
          alRegistrar(respuesta, claveInicial)
          return RESULTADOS_SOLICITUD.REGISTRADA
        }
        notificar({ diagnostico: respuesta })
        return RESULTADOS_SOLICITUD.DIAGNOSTICO
      } catch (error) {
        if (activo && identificador === solicitudActual) {
          notificar({ error: mensajeErrorAnalisis(error) })
        }
        return RESULTADOS_SOLICITUD.ERROR
      } finally {
        if (activo && identificador === solicitudActual) {
          enCurso = false
          notificar({ solicitando: false })
        }
      }
    },
    // Se invoca al montar (también en el doble montaje de desarrollo).
    activar: () => {
      activo = true
    },
    // Se invoca al desmontar: cualquier respuesta posterior queda descartada.
    cancelar: () => {
      activo = false
      enCurso = false
      solicitudActual += 1
    },
    estaEnCurso: () => enCurso,
  }
}
