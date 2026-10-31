import { ejecutarDerivacionesLaboratorioIa } from '../domain/laboratorioIa/ejecutorDerivaciones.js'
import { VERSION_ENTRADA_INTEGRAL_5_LABORATORIO } from '../domain/laboratorioIa/contratosLaboratorioIa.js'
import { verificarInterpretacionLaboratorioIa } from '../domain/laboratorioIa/verificadorInterpretacionIntegral.js'

// Laboratorio IA — Etapa 2.3: evaluación económica de una ejecución guardada INTEGRAL_5 al abrir su detalle. NO reimplementa nada:
// delega en el evaluador existente `evaluarRespuestaIntegral5` (que a su vez usa el ejecutor de derivaciones, las condiciones
// JavaScript, la clasificación de selección, el verificador SES y la conversión a magnitudes SES) sobre COPIAS de la entrada y de
// la respuesta guardadas. No consulta a la IA, no persiste nada y no corrige ni reemplaza ningún valor: SES ejecuta las fórmulas
// originales y verifica; la confirmación del operador es posterior.
//
// Los módulos de scripts/experimentos se cargan con import() recién cuando hace falta (una respuesta INTEGRAL_5): importan el
// servicio de interpretación y una importación estática crearía un ciclo.

export const MOTIVOS_NO_EVALUADA = Object.freeze({
  RESPUESTA_INVALIDA: 'RESPUESTA_INVALIDA',
  ENTRADA_NO_ES_ENTRADA_2: 'ENTRADA_NO_ES_ENTRADA_2',
  ERROR_DE_EVALUACION: 'ERROR_DE_EVALUACION',
})

// Comparación entre el valor que declaró la IA y el que reconstruyó SES, con el VEREDICTO ORIGINAL del ejecutor genérico de
// derivaciones (ejecutorDerivaciones.js): EXACTO · PRECISION_INTERMEDIA · POR_REDONDEO (hasta media unidad del último decimal
// declarado) · DIFERENCIA. No hay una segunda política de comparación ni tolerancias nuevas: el servicio sólo ubica, para cada
// destino, el resultado que el ejecutor ya calculó para la derivación declarada de ese destino. NO_COMPARABLE cuando ese veredicto
// no es aplicable (no se aplicó la derivación declarada, no se pudo reproducir o la IA no declaró valor).
const idEjecutado = (objetivo, renombres) => {
  if (objetivo.claveConcepto != null) return `PIE.${objetivo.claveConcepto}`
  if (objetivo.componente === 'descuento') return `R${objetivo.numeroLinea}.descuento.${objetivo.ordenDescuento}`
  return `R${objetivo.numeroLinea}.${renombres[objetivo.componente] ?? objetivo.componente}`
}

const comparar = ({ casos, ejecucion, renombres }) => {
  const items = [...ejecucion.renglones.flatMap(({ derivaciones }) => derivaciones), ...ejecucion.pie.derivaciones]
  const veredictos = new Map(items.map((item) => [idEjecutado(item.objetivo, renombres), item]))
  return casos.map((caso) => {
    // El veredicto vale para el valor de la derivación declarada: sólo si SES aplicó esa misma derivación.
    const item = caso.estado === 'APLICADA' && caso.clasificacion === 'SELECCION_CORRECTA' ? veredictos.get(caso.historica) : null
    const comparacion = item?.comparacion ?? null
    const comparable = comparacion != null && item.estado !== 'NO_REPRODUCIBLE' && comparacion.resultado !== 'SIN_VALOR_DECLARADO'
    return {
      ambito: caso.ambito,
      destino: caso.destino,
      valorSes: caso.valor ?? null,
      valorIa: caso.valorDeclaradoIa ?? null,
      resultado: comparable ? comparacion.resultado : 'NO_COMPARABLE',
      diferencia: comparable ? comparacion.diferencia : null,
      tolerancia: comparable ? comparacion.tolerancia : null,
    }
  })
}

const noEvaluada = (motivo, mensaje, extra = {}) => ({ evaluada: false, motivo, mensaje, ...extra })

// `validacion`: resultado de la validación estructural de la respuesta contra su contrato (ya hecha por quien llama).
export const evaluarEjecucionIntegral5 = async ({ entrada, respuesta, validacion }) => {
  if (validacion?.valida !== true) {
    return noEvaluada(MOTIVOS_NO_EVALUADA.RESPUESTA_INVALIDA, 'La respuesta no cumple la estructura del contrato INTEGRAL_5: no se ejecuta ninguna fórmula.', { errores: validacion?.errores ?? [] })
  }
  if (entrada?.version !== VERSION_ENTRADA_INTEGRAL_5_LABORATORIO) {
    return noEvaluada(
      MOTIVOS_NO_EVALUADA.ENTRADA_NO_ES_ENTRADA_2,
      `La entrada guardada (${entrada?.version ?? 'sin versión'}) no es ${VERSION_ENTRADA_INTEGRAL_5_LABORATORIO}: no se ejecuta ninguna fórmula.`,
    )
  }
  try {
    const [{ evaluarRespuestaIntegral5, adaptarParaEjecucionIntegral5 }, { proyectarAIntegral3 }, { RENOMBRES_INTEGRAL_5 }] = await Promise.all([
      import('../../scripts/experimentos/evaluacionIntegral5LaboratorioIa.js'),
      import('../../scripts/experimentos/contratoIntegral4LaboratorioIa.js'),
      import('../../scripts/experimentos/contratoIntegral5LaboratorioIa.js'),
    ])
    const evaluacion = evaluarRespuestaIntegral5({ entrada: structuredClone(entrada), respuesta: structuredClone(respuesta) })
    if (evaluacion.evaluada !== true) return { ...evaluacion, motivo: 'EVALUACION_NO_COMPLETADA', mensaje: 'El evaluador no pudo completar la evaluación de esta respuesta.' }
    // Comprobaciones documentales por renglón: las mismas del verificador SES que usa el evaluador (sin modificarlo), que el
    // informe del evaluador sólo resume. Y los veredictos por derivación del mismo ejecutor y con las mismas entradas con que el
    // evaluador calculó su resumen.
    const { entradaEjecucion, respuestaEjecucion } = adaptarParaEjecucionIntegral5({ entrada, respuesta })
    const proyectada = proyectarAIntegral3(respuestaEjecucion)
    const verificacion = verificarInterpretacionLaboratorioIa({ entrada: structuredClone(entradaEjecucion), respuesta: structuredClone(proyectada) })
    const ejecucion = ejecutarDerivacionesLaboratorioIa({ entrada: structuredClone(entradaEjecucion), respuesta: structuredClone(proyectada) })
    return {
      ...evaluacion,
      comparacionesIa: comparar({ casos: evaluacion.casos, ejecucion, renombres: RENOMBRES_INTEGRAL_5 }),
      diagnosticosDocumentales: verificacion.renglones.map(({ numeroLinea, comprobaciones }) => ({ numeroLinea, comprobaciones })),
    }
  } catch (error) {
    return noEvaluada(MOTIVOS_NO_EVALUADA.ERROR_DE_EVALUACION, `La evaluación falló y no se muestra ningún resultado: ${error?.message ?? 'error desconocido'}`)
  }
}
