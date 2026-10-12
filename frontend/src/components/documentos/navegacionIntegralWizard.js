import {
  correspondenciasArticulosPuedenAvanzar,
  encabezadoRevisionPuedeAvanzar,
} from './revisionDocumentoComprasState.js'
import { puedeAnalizarFacturaIntegral } from './sugerenciaIntegralEstado.js'

// Acceso a la interpretación integral con IA antes de que el operador decida manualmente las
// columnas del detalle (Paso 2 del Wizard). No toca el estado de Review: sólo decide qué acción
// ofrecer y si un desvío transitorio hacia Correspondencia impide avanzar. El desvío es estado de
// UI de la página: no se guarda en el estado de Review, no viaja al backend ni sobrevive a una
// recarga, y nunca da por resueltas las columnas.

export const ACCIONES_INTEGRAL_COLUMNAS = Object.freeze({
  ANALIZAR: 'ANALIZAR',
  ASOCIAR_ARTICULOS: 'ASOCIAR_ARTICULOS',
})

export const MENSAJE_DESVIO_COLUMNAS_PENDIENTES = 'Las columnas del detalle siguen pendientes: '
  + 'aplicá la interpretación con IA o volvé al paso de columnas para completarlas.'

// Qué ofrecer en el Paso 2: nada sin IA integral o sin encabezado resuelto; el análisis directo si
// todos los artículos están asociados con su ficha maestra cargada; si no, ir a asociarlos.
export const accionIntegralEnColumnas = ({ iaIntegralHabilitada, estado, duplicado }) => {
  if (iaIntegralHabilitada !== true) return null
  if (estado?.datosDraft?.verificacionDocumental?.confirmada !== true) return null
  if (!encabezadoRevisionPuedeAvanzar({ tipo: estado.tipo, proveedor: estado.proveedor, duplicado })) return null
  return correspondenciasArticulosPuedenAvanzar(estado) && puedeAnalizarFacturaIntegral(estado)
    ? ACCIONES_INTEGRAL_COLUMNAS.ANALIZAR
    : ACCIONES_INTEGRAL_COLUMNAS.ASOCIAR_ARTICULOS
}

// El desvío sólo importa mientras las columnas sigan sin resolver.
export const desvioCorrespondenciaVigente = ({ desvio, columnasResueltas }) => (
  desvio === true && columnasResueltas !== true
)

// Con el desvío vigente, Correspondencia no puede avanzar: el gate de columnas no se saltea.
export const avanceBloqueadoPorDesvio = ({ pasoActual, desvio, columnasResueltas }) => (
  pasoActual === 'CORRESPONDENCIA_ARTICULOS'
  && desvioCorrespondenciaVigente({ desvio, columnasResueltas })
)
