export { obtenerCicloEconomiaV3Config, obtenerReviewV3EconomiaHabilitado } from '../config/openaiEtapasConfig.js'
import {
  CATEGORIAS_DIAGNOSTICO_ECONOMIA,
  CLASIFICACIONES_VERIFICACION_ECONOMIA,
  clasificarVerificacionEconomia,
} from './clasificacionVerificacionEconomiaService.js'
import {
  construirRetroalimentacionEconomiaV3,
  proyectarHipotesisEconomica,
} from './retroalimentacionVerificacionEconomiaService.js'
import {
  MODOS_ECONOMIA,
  RESULTADOS_INTENTO_ECONOMIA,
  telemetriaIntentoEconomia,
} from './observabilidadEconomiaService.js'
import { respuestaEtapaValida } from './verificacionEtapasReviewService.js'

// Review V3 — Paso 3. Ciclo acotado de autocorrección de la etapa ECONOMIA: hasta DOS inferencias.
// IA interpreta → SES verifica → (sólo si el Paso 1 la clasifica corregible) IA corrige con la
// retroalimentación del Paso 2 → SES vuelve a verificar → se elige determinísticamente un resultado.
// No confirma, no aplica y no persiste nada: devuelve el resultado verificado elegido, con el mismo
// contrato de V2. La guarda de concurrencia y la traducción de errores las aporta el llamador.

export const MAXIMO_INFERENCIAS_ECONOMIA_V3 = 2

export const DETENCIONES_CICLO_ECONOMIA = Object.freeze({
  PRIMERA_ACEPTADA: 'PRIMERA_ACEPTADA',
  PRIMERA_NO_CORREGIBLE: 'PRIMERA_NO_CORREGIBLE',
  SIN_RETROALIMENTACION: 'SIN_RETROALIMENTACION',
  PRESUPUESTO_AGOTADO: 'PRESUPUESTO_AGOTADO',
  SEGUNDA_FALLIDA: 'SEGUNDA_FALLIDA',
  SEGUNDA_INVALIDA: 'SEGUNDA_INVALIDA',
  VERIFICACION_SEGUNDA_FALLIDA: 'VERIFICACION_SEGUNDA_FALLIDA',
  HIPOTESIS_REPETIDA: 'HIPOTESIS_REPETIDA',
  SEGUNDA_ACEPTADA: 'SEGUNDA_ACEPTADA',
  SEGUNDA_MEJORA_ESTRICTA: 'SEGUNDA_MEJORA_ESTRICTA',
  SEGUNDA_EMPATE: 'SEGUNDA_EMPATE',
  SEGUNDA_PEOR: 'SEGUNDA_PEOR',
  SEGUNDA_INCOMPARABLE: 'SEGUNDA_INCOMPARABLE',
})
const D = DETENCIONES_CICLO_ECONOMIA
const { ACEPTADA_DETERMINISTICAMENTE, RECHAZADA_CORREGIBLE, REQUIERE_DATOS_O_OPERADOR } = CLASIFICACIONES_VERIFICACION_ECONOMIA
const { DIFERIDO } = CATEGORIAS_DIAGNOSTICO_ECONOMIA

// Identidad de un diagnóstico SES para comparar intentos: código y alcance (renglones y columnas).
// La conciliación global se descompone en sus comprobaciones fallidas (neto, IVA, tributos de línea,
// total, totales impresos) para comparar dimensiones verificables y no sólo el código agregado.
// Los diagnósticos DIFERIDOS (dependen de una etapa posterior, p. ej. el pie) no son atribuibles a
// la propuesta económica: no cuentan como bloqueo de ningún intento.
const claveDiagnostico = ({ origen, codigo, renglones }, columnas) => `${origen}|${codigo}|${renglones.join(',')}|${columnas.join(',')}`
const clavesDiagnosticos = (resultado, clasificacion) => {
  const originales = [...resultado.incoherencias, ...resultado.pendientes, ...resultado.contradicciones]
  const comprobaciones = resultado.calculos?.conciliacionEconomica?.comprobaciones ?? {}
  return new Set(clasificacion.diagnosticos.flatMap((diagnostico, indice) => {
    if (diagnostico.categoria === DIFERIDO) return []
    const clave = claveDiagnostico(diagnostico, Array.isArray(originales[indice]?.columnas) ? originales[indice].columnas : [])
    if (diagnostico.codigo !== 'CONCILIACION_NO_CIERRA') return [clave]
    const fallidas = Object.keys(comprobaciones).filter((nombre) => comprobaciones[nombre] === false).sort()
    return fallidas.length === 0 ? [clave] : fallidas.map((nombre) => `${clave}|${nombre}`)
  }))
}
const incluido = (a, b) => [...a].every((clave) => b.has(clave))
// Comparable: todo lo atribuible a la propuesta es corregible. Una segunda cuyo único bloqueo es
// una comprobación diferida (REQUIERE_DATOS_O_OPERADOR por COMPROBACION_DIFERIDA) también lo es.
const comparable = ({ clasificacion }) => clasificacion.clasificacion === RECHAZADA_CORREGIBLE
  || (clasificacion.clasificacion === REQUIERE_DATOS_O_OPERADOR && clasificacion.motivo === 'COMPROBACION_DIFERIDA')

// Política de selección (determinística, sólo con resultados SES; nunca con la narrativa de la IA):
// aceptada → segunda; con bloqueos no corregibles atribuibles → primera (peor); si no, se comparan
// los bloqueos atribuibles (sin lo diferido): segunda sólo si son un subconjunto ESTRICTO de los del
// primero (reduce bloqueos sin introducir ninguno nuevo ni fallar otra comprobación); mismos →
// empate; superconjunto → peor; cualquier otra combinación → incomparable. Lo diferido sigue en el
// resultado devuelto como pendiente.
export const compararIntentosEconomia = ({ primero, segundo }) => {
  if (segundo.clasificacion.clasificacion === ACEPTADA_DETERMINISTICAMENTE) return D.SEGUNDA_ACEPTADA
  if (!comparable(segundo)) return D.SEGUNDA_PEOR
  const a = clavesDiagnosticos(primero.resultado, primero.clasificacion)
  const b = clavesDiagnosticos(segundo.resultado, segundo.clasificacion)
  if (incluido(b, a)) return b.size < a.size ? D.SEGUNDA_MEJORA_ESTRICTA : D.SEGUNDA_EMPATE
  if (incluido(a, b)) return D.SEGUNDA_PEOR
  return D.SEGUNDA_INCOMPARABLE
}
const SELECCIONAN_SEGUNDA = new Set([D.SEGUNDA_ACEPTADA, D.SEGUNDA_MEJORA_ESTRICTA])

const hipotesisCanonica = (respuesta) => JSON.stringify(proyectarHipotesisEconomica(respuesta))

// Telemetría por intento (observabilidadEconomiaService): sólo estados, duración, modelo y tokens.
const telemetriaIntento = telemetriaIntentoEconomia
const { VERIFICADO, RESPUESTA_INVALIDA, VERIFICACION_FALLIDA, INFERENCIA_FALLIDA } = RESULTADOS_INTENTO_ECONOMIA

// `consultar({ retroalimentacion, plazoMaximoMs })` → { respuesta, metadatos }: una inferencia de
//   ECONOMIA (la del primer intento es idéntica a V2); lanza con el error público ya traducido.
// `verificar({ respuesta, metadatos })` → resultado de verificarRespuestaEtapa('ECONOMIA', …),
//   siempre desde cero sobre la misma base y las mismas decisiones del operador.
// `presupuestoMs` / `minimoSegundoIntentoMs`: presupuesto total del ciclo y mínimo para intentar
//   la segunda inferencia. `ahora` es inyectable para las pruebas.
export const ejecutarCicloEconomiaV3 = async ({
  consultar, verificar, presupuestoMs, minimoSegundoIntentoMs, ahora = () => Date.now(),
}) => {
  const inicio = ahora()
  const intentos = []
  let inferencias = 0
  const inferir = (argumentos) => {
    if (inferencias >= MAXIMO_INFERENCIAS_ECONOMIA_V3) throw new Error('LIMITE_INFERENCIAS_ECONOMIA_V3')
    inferencias += 1
    return consultar(argumentos)
  }
  const cerrar = (seleccionado, detencion) => ({
    resultado: seleccionado.resultado,
    telemetria: { modo: MODOS_ECONOMIA.V3, inferencias, detencion, intentoSeleccionado: seleccionado.numeroIntento, duracionCicloMs: ahora() - inicio, intentos },
  })

  // 1. Primera inferencia y verificación: igual que V2 (sus errores se propagan).
  const llamada1 = await inferir({ retroalimentacion: null, plazoMaximoMs: null })
  const resultado1 = await verificar(llamada1)
  const primero = { numeroIntento: 1, respuesta: llamada1.respuesta, resultado: resultado1, clasificacion: clasificarVerificacionEconomia(resultado1) }
  intentos.push(telemetriaIntento({ ...primero, motivoEjecucion: 'PRIMERA_INFERENCIA', resultadoIntento: VERIFICADO, metadatos: llamada1.metadatos }))
  if (primero.clasificacion.clasificacion === ACEPTADA_DETERMINISTICAMENTE) return cerrar(primero, D.PRIMERA_ACEPTADA)
  if (primero.clasificacion.clasificacion !== RECHAZADA_CORREGIBLE) return cerrar(primero, D.PRIMERA_NO_CORREGIBLE)

  // 2. Retroalimentación del Paso 2 (habilitante sólo con veredicto corregible e hipótesis válida).
  const retroalimentacion = construirRetroalimentacionEconomiaV3({ intentoAnterior: 1, respuesta: llamada1.respuesta, resultado: resultado1 })
  if (retroalimentacion.habilitaReintento !== true) return cerrar(primero, D.SIN_RETROALIMENTACION)

  // 3. Presupuesto: la segunda sólo empieza con tiempo suficiente y su plazo se acota a lo que resta.
  const restante = presupuestoMs - (ahora() - inicio)
  if (!(restante >= minimoSegundoIntentoMs)) return cerrar(primero, D.PRESUPUESTO_AGOTADO)

  // 4. Segunda y última inferencia. Cualquier falla conserva el primer resultado verificado.
  let llamada2
  try {
    llamada2 = await inferir({ retroalimentacion, plazoMaximoMs: restante })
  } catch (error) {
    intentos.push(telemetriaIntento({ numeroIntento: 2, motivoEjecucion: RECHAZADA_CORREGIBLE, resultadoIntento: INFERENCIA_FALLIDA, error }))
    return cerrar(primero, D.SEGUNDA_FALLIDA)
  }
  if (!respuestaEtapaValida('ECONOMIA', llamada2.respuesta)) {
    intentos.push(telemetriaIntento({ numeroIntento: 2, motivoEjecucion: RECHAZADA_CORREGIBLE, resultadoIntento: RESPUESTA_INVALIDA, metadatos: llamada2.metadatos }))
    return cerrar(primero, D.SEGUNDA_INVALIDA)
  }
  let resultado2
  try {
    resultado2 = await verificar(llamada2)
  } catch {
    intentos.push(telemetriaIntento({ numeroIntento: 2, motivoEjecucion: RECHAZADA_CORREGIBLE, resultadoIntento: VERIFICACION_FALLIDA, metadatos: llamada2.metadatos }))
    return cerrar(primero, D.VERIFICACION_SEGUNDA_FALLIDA)
  }
  const segundo = { numeroIntento: 2, respuesta: llamada2.respuesta, resultado: resultado2, clasificacion: clasificarVerificacionEconomia(resultado2) }
  intentos.push(telemetriaIntento({ ...segundo, motivoEjecucion: RECHAZADA_CORREGIBLE, resultadoIntento: VERIFICADO, metadatos: llamada2.metadatos }))

  // 5. Selección determinística.
  if (hipotesisCanonica(segundo.respuesta) === hipotesisCanonica(primero.respuesta)) return cerrar(primero, D.HIPOTESIS_REPETIDA)
  const comparacion = compararIntentosEconomia({ primero, segundo })
  return cerrar(SELECCIONAN_SEGUNDA.has(comparacion) ? segundo : primero, comparacion)
}
