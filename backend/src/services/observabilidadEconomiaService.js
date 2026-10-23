// Review V3 — Paso 4.1. Observabilidad de la interpretación de ECONOMIA (V2 o V3).
// Describe lo que realmente ocurrió: modo, inferencias iniciadas, qué pasó con cada intento, por qué
// se detuvo el ciclo, cuál se eligió, cómo lo clasificó SES y cuánto tardó. No es una decisión
// económica: no interviene en la verificación, la selección, la aplicación ni la confirmación.
// Sólo identificadores, estados, duraciones, modelo y tokens: nunca prompts, evidencia, respuestas,
// hipótesis, importes ni retroalimentación.

export const VERSION_OBSERVABILIDAD_ECONOMIA = 'REVIEW_V3_OBSERVABILIDAD_1'

export const MODOS_ECONOMIA = Object.freeze({ V2: 'V2', V3: 'V3' })

// Qué pasó con un intento iniciado: VERIFICADO (respuesta recibida y verificada por SES),
// RESPUESTA_INVALIDA (recibida pero fuera de contrato, no verificada), VERIFICACION_FALLIDA (recibida,
// la verificación SES falló) o INFERENCIA_FALLIDA (sin respuesta: error de API, timeout, saldo).
export const RESULTADOS_INTENTO_ECONOMIA = Object.freeze({
  VERIFICADO: 'VERIFICADO',
  RESPUESTA_INVALIDA: 'RESPUESTA_INVALIDA',
  VERIFICACION_FALLIDA: 'VERIFICACION_FALLIDA',
  INFERENCIA_FALLIDA: 'INFERENCIA_FALLIDA',
})
const R = RESULTADOS_INTENTO_ECONOMIA

const numero = (valor) => (Number.isFinite(valor) ? valor : null)
const texto = (valor) => (typeof valor === 'string' ? valor : null)
const CODIGO = /^[A-Z][A-Z0-9_]{0,59}$/
export const codigoErrorObservable = (error) => (CODIGO.test(error?.code ?? '') ? error.code : 'ERROR')

// Telemetría interna de un intento (común a V2 y V3). `clasificacion` es la del Paso 1 y sólo existe
// en V3: en V2 no se clasifica para observar.
export const telemetriaIntentoEconomia = ({
  numeroIntento, motivoEjecucion, resultadoIntento, metadatos = null, clasificacion = null, resultado = null, error = null,
}) => ({
  intento: numeroIntento,
  motivoEjecucion,
  resultadoIntento,
  clasificacion: clasificacion?.clasificacion ?? null,
  conciliacion: resultado?.calculos?.conciliacionEconomica?.estado ?? null,
  duracionMs: numero(metadatos?.duracionMs),
  modelo: texto(metadatos?.modelo),
  inputTokens: numero(metadatos?.usage?.input_tokens),
  outputTokens: numero(metadatos?.usage?.output_tokens),
  totalTokens: numero(metadatos?.usage?.total_tokens),
  error: error === null ? null : codigoErrorObservable(error),
})

// V2: una única inferencia, ya verificada (si falló, el error se propaga y no hay observabilidad).
export const telemetriaEconomiaV2 = ({ metadatos, resultado, duracionMs }) => ({
  modo: MODOS_ECONOMIA.V2,
  inferencias: 1,
  detencion: null,
  intentoSeleccionado: 1,
  duracionCicloMs: duracionMs,
  intentos: [telemetriaIntentoEconomia({
    numeroIntento: 1, motivoEjecucion: 'PRIMERA_INFERENCIA', resultadoIntento: R.VERIFICADO, metadatos, resultado,
  })],
})

const intentoPublico = (intento) => ({
  numero: intento.intento,
  motivoEjecucion: intento.motivoEjecucion,
  resultado: intento.resultadoIntento,
  clasificacionSES: intento.clasificacion,
  estadoConciliacion: intento.conciliacion,
  duracionMs: intento.duracionMs,
  error: intento.error,
})

// Campo público, opcional y aditivo de la respuesta HTTP de ECONOMIA.
export const construirObservabilidadEconomia = (telemetria) => {
  const seleccionado = telemetria.intentos.find(({ intento }) => intento === telemetria.intentoSeleccionado) ?? null
  return {
    version: VERSION_OBSERVABILIDAD_ECONOMIA,
    modo: telemetria.modo,
    inferenciasIniciadas: telemetria.inferencias,
    respuestasRecibidas: telemetria.intentos.filter(({ resultadoIntento }) => resultadoIntento !== R.INFERENCIA_FALLIDA).length,
    intentosVerificados: telemetria.intentos.filter(({ resultadoIntento }) => resultadoIntento === R.VERIFICADO).length,
    intentoSeleccionado: telemetria.intentoSeleccionado,
    motivoDetencion: telemetria.detencion,
    clasificacionSES: seleccionado?.clasificacion ?? null,
    estadoConciliacion: seleccionado?.conciliacion ?? null,
    duracionTotalMs: numero(telemetria.duracionCicloMs),
    intentos: telemetria.intentos.map(intentoPublico),
  }
}

// Registro operativo: el mismo resumen más modelo y tokens por intento (lista blanca).
export const construirRegistroEconomia = ({ empresaId, usuarioId, documentoId, telemetria }) => {
  const { intentos, ...resumen } = construirObservabilidadEconomia(telemetria)
  return {
    evento: 'ia_review_economia',
    empresaId: texto(empresaId),
    usuarioId: texto(usuarioId),
    documentoId: documentoId == null ? null : String(documentoId),
    ...resumen,
    intentos: intentos.map((intento, indice) => ({
      ...intento,
      modelo: telemetria.intentos[indice].modelo,
      inputTokens: telemetria.intentos[indice].inputTokens,
      outputTokens: telemetria.intentos[indice].outputTokens,
      totalTokens: telemetria.intentos[indice].totalTokens,
    })),
  }
}

export const registradorEconomiaConsola = (evento) => {
  console.info(JSON.stringify(construirRegistroEconomia(evento)))
}

// Ni construir la observabilidad ni registrarla pueden alterar un resultado que SES ya resolvió:
// ante cualquier falla, el resultado sale sin el campo y sin registro.
export const adjuntarObservabilidadEconomia = ({ resultado, telemetria, registrar, empresaId, usuarioId, documentoId }) => {
  let observabilidadEconomia
  try {
    observabilidadEconomia = construirObservabilidadEconomia(telemetria)
  } catch {
    return resultado
  }
  try { registrar({ empresaId, usuarioId, documentoId, telemetria }) } catch { /* el log nunca altera el resultado */ }
  return { ...resultado, observabilidadEconomia }
}
