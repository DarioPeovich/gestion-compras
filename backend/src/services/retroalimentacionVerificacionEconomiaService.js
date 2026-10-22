import {
  CLASIFICACIONES_VERIFICACION_ECONOMIA,
  clasificarVerificacionEconomia,
} from './clasificacionVerificacionEconomiaService.js'
import { respuestaEtapaValida } from './verificacionEtapasReviewService.js'

// Review V3 — Paso 2. Construye la retroalimentación estructurada SES → IA para un segundo intento
// de la etapa ECONOMIA, a partir de la respuesta del intento anterior y de su verificación SES.
// Pura y determinística: no muta sus argumentos, no recalcula importes (copia los valores que SES ya
// calculó) y no consulta base, WinDev ni OpenAI. Sólo habilita reintento cuando el clasificador del
// Paso 1 devuelve RECHAZADA_CORREGIBLE.
//
// Protección contra contaminación: todo se proyecta con listas blancas. Nunca se incluyen reglas
// confirmadas, perfiles, valores confirmados, explicaciones o ambigüedades del modelo, ni la evidencia
// documental (que el Paso 3 reenvía tal cual). Las decisiones del operador tampoco se duplican: ya
// viajan en la evidencia original; aquí sólo se declara que son inmutables.

export const VERSION_RETROALIMENTACION_ECONOMIA = 'REVIEW_V3_FEEDBACK_1'

export const MOTIVOS_SIN_RETROALIMENTACION = Object.freeze({
  INTENTO_ANTERIOR_INVALIDO: 'INTENTO_ANTERIOR_INVALIDO',
  VEREDICTO_NO_CORREGIBLE: 'VEREDICTO_NO_CORREGIBLE',
  HIPOTESIS_NO_DISPONIBLE: 'HIPOTESIS_NO_DISPONIBLE',
})

export const RESTRICCIONES_RETROALIMENTACION_ECONOMIA = Object.freeze([
  Object.freeze({ codigo: 'DECISIONES_OPERADOR_INMUTABLES', texto: 'Las decisiones confirmadas por el operador que figuran en la evidencia son inmutables.' }),
  Object.freeze({ codigo: 'SOLO_HIPOTESIS_MODIFICABLE', texto: 'Podés modificar tu hipótesis anterior, pero no las decisiones del operador.' }),
  Object.freeze({ codigo: 'SIN_DATOS_INVENTADOS', texto: 'No inventes datos documentales ni valores de maestros faltantes.' }),
  Object.freeze({ codigo: 'SIN_FORZAR_CONCILIACION', texto: 'No alteres valores originales para forzar una conciliación.' }),
])

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
// Copia sólo las claves de la lista blanca; una clave ausente queda en null (nunca se inventa un valor).
const proyectar = (origen, clavesPermitidas) => Object.fromEntries(clavesPermitidas.map((clave) => {
  const valor = origen?.[clave]
  return [clave, valor === undefined ? null : structuredClone(valor)]
}))
const enteros = (lista) => (Array.isArray(lista) ? lista.filter(Number.isSafeInteger) : [])

// ── Hipótesis anterior: sólo las decisiones económicas que la IA puede revisar ──
const CLAVES_TOKEN = Object.freeze({
  COLUMNA: ['tipo', 'ordenColumna', 'magnitud'],
  DESCUENTO_ASOCIADO: ['tipo', 'magnitud'],
  CONSTANTE: ['tipo', 'valor'],
  OPERADOR: ['tipo', 'valor'],
  PARENTESIS: ['tipo', 'valor'],
})
const proyectarToken = (token) => proyectar(token, CLAVES_TOKEN[token?.tipo] ?? ['tipo'])
const proyectarTributo = (tributo) => proyectar(tributo, ['estado', 'ordenColumna', 'magnitud'])

// También es la forma canónica de la hipótesis para comparar intentos (Paso 3): sin explicaciones,
// ambigüedades, estado ni pedido de operador.
export const proyectarHipotesisEconomica = (respuesta) => ({
  precioCosto: { estado: respuesta.precioCosto.estado, tokens: respuesta.precioCosto.tokens.map(proyectarToken) },
  impInterno: proyectarTributo(respuesta.impInterno),
  icl: proyectarTributo(respuesta.icl),
  idc: proyectarTributo(respuesta.idc),
  // Roles de renglones no artículo; la asociación de un descuento a su artículo es su interpretación.
  renglonesNoArticulo: respuesta.renglonesNoArticulo
    .map((item) => proyectar(item, ['numeroLinea', 'rol', 'articuloAsociado', 'alicuotaIva']))
    .sort((a, b) => a.numeroLinea - b.numeroLinea),
})

// ── Diagnósticos: la categoría sale del clasificador del Paso 1 ──
const diagnosticos = (resultado, clasificacion) => {
  const originales = [...resultado.incoherencias, ...resultado.pendientes, ...resultado.contradicciones]
  return clasificacion.diagnosticos.map((diagnostico, indice) => ({
    origen: diagnostico.origen,
    codigo: diagnostico.codigo,
    categoria: diagnostico.categoria,
    motivoEvaluador: diagnostico.motivoEvaluador,
    renglones: [...diagnostico.renglones],
    columnas: enteros(originales[indice]?.columnas),
    mensaje: typeof originales[indice]?.mensaje === 'string' ? originales[indice].mensaje : null,
  }))
}

// ── Evaluación económica por renglón (valores calculados por SES, sin confirmados) ──
const CLAVES_COMPONENTE = Object.freeze({
  precioCosto: ['estado', 'motivo', 'valorUnitarioDocumental', 'valorUnitarioSesPropuesto'],
  impInterno: ['estado', 'motivo', 'origen', 'valorDocumental', 'magnitudDocumental', 'valorUnitarioSesPropuesto'],
  icl: ['estado', 'motivo', 'origen', 'valorDocumental', 'magnitudDocumental', 'valorUnitarioSesPropuesto'],
  idc: ['estado', 'motivo', 'origen', 'valorDocumental', 'magnitudDocumental', 'valorUnitarioSesPropuesto'],
  ajustePrecisionNeto: ['estado', 'motivo', 'netoDocumental', 'valorPropuesto'],
  iva: ['estado', 'motivo', 'importeDocumental', 'alicuotaPropuesta'],
})
const evaluacionPorRenglon = (resultado) => (resultado.calculos?.propuestasEconomicas ?? [])
  .map((propuesta) => {
    const resolucion = objetoPlano(propuesta?.resolucionEconomica) ? propuesta.resolucionEconomica : null
    return {
      numeroLinea: propuesta?.numeroLinea ?? null,
      estado: propuesta?.estado ?? null,
      motivo: propuesta?.motivo ?? null,
      resolucionEconomica: resolucion === null ? null : Object.fromEntries(Object.entries(CLAVES_COMPONENTE)
        .filter(([componente]) => objetoPlano(resolucion[componente]))
        .map(([componente, claves]) => [componente, proyectar(resolucion[componente], claves)])),
    }
  })
  .sort((a, b) => (a.numeroLinea ?? 0) - (b.numeroLinea ?? 0))

// ── Conciliación global: tal como la devuelve conciliarEconomiaDocumentoCompras ──
const CLAVES_CONCILIACION = Object.freeze([
  'estado', 'motivo', 'comprobaciones',
  'netoCalculado', 'netoDocumental', 'ivaCalculado', 'ivaDocumental',
  'tributosLineaCalculados', 'tributosLineaDocumentales', 'tributosGlobalesObservados', 'tributosGlobalesNoDistribuidos',
  'totalCalculado', 'totalDocumental', 'totalComprobante', 'conceptosGlobalesExcluidosDeLineas',
  'totalEsperadoLineas', 'sumaTotalesImpresos', 'diferenciaTotalesImpresos',
  'toleranciaNeto', 'toleranciaIva', 'toleranciaTributos', 'toleranciaTotal', 'toleranciaTotalImpreso',
  'toleranciaAcumulada', 'toleranciaDerivadaAplicada',
])
const CLAVES_COMPROBACIONES = Object.freeze(['neto', 'iva', 'tributosLinea', 'total', 'totalesImpresos'])
const conciliacion = (resultado) => {
  const original = resultado.calculos?.conciliacionEconomica
  if (!objetoPlano(original)) return null
  const proyectada = proyectar(original, CLAVES_CONCILIACION)
  proyectada.comprobaciones = objetoPlano(original.comprobaciones) ? proyectar(original.comprobaciones, CLAVES_COMPROBACIONES) : null
  return proyectada
}

const sinRetroalimentacion = ({ intentoAnterior, clasificacion, motivo }) => ({
  version: VERSION_RETROALIMENTACION_ECONOMIA,
  etapa: 'ECONOMIA',
  intentoAnterior,
  veredicto: { clasificacion: clasificacion?.clasificacion ?? CLASIFICACIONES_VERIFICACION_ECONOMIA.NO_EVALUABLE, motivo: clasificacion?.motivo ?? null },
  habilitaReintento: false,
  motivoSinRetroalimentacion: motivo,
  retroalimentacion: null,
})

// `respuesta`: respuesta estructurada de la IA en el intento anterior (contrato de la etapa ECONOMIA).
// `resultado`: su verificación SES (`verificarRespuestaEtapa` con etapa ECONOMIA).
export const construirRetroalimentacionEconomiaV3 = ({ intentoAnterior, respuesta, resultado }) => {
  const intento = Number.isSafeInteger(intentoAnterior) && intentoAnterior > 0 ? intentoAnterior : null
  const clasificacion = clasificarVerificacionEconomia(resultado)
  if (intento === null) {
    return sinRetroalimentacion({ intentoAnterior: null, clasificacion, motivo: MOTIVOS_SIN_RETROALIMENTACION.INTENTO_ANTERIOR_INVALIDO })
  }
  if (clasificacion.clasificacion !== CLASIFICACIONES_VERIFICACION_ECONOMIA.RECHAZADA_CORREGIBLE) {
    return sinRetroalimentacion({ intentoAnterior: intento, clasificacion, motivo: MOTIVOS_SIN_RETROALIMENTACION.VEREDICTO_NO_CORREGIBLE })
  }
  if (!respuestaEtapaValida('ECONOMIA', respuesta)) {
    return sinRetroalimentacion({ intentoAnterior: intento, clasificacion, motivo: MOTIVOS_SIN_RETROALIMENTACION.HIPOTESIS_NO_DISPONIBLE })
  }
  return {
    version: VERSION_RETROALIMENTACION_ECONOMIA,
    etapa: 'ECONOMIA',
    intentoAnterior: intento,
    veredicto: { clasificacion: clasificacion.clasificacion, motivo: clasificacion.motivo },
    habilitaReintento: true,
    motivoSinRetroalimentacion: null,
    retroalimentacion: {
      hipotesisAnterior: proyectarHipotesisEconomica(respuesta),
      diagnosticos: diagnosticos(resultado, clasificacion),
      evaluacionPorRenglon: evaluacionPorRenglon(resultado),
      conciliacion: conciliacion(resultado),
      restricciones: RESTRICCIONES_RETROALIMENTACION_ECONOMIA.map((restriccion) => ({ ...restriccion })),
    },
  }
}
