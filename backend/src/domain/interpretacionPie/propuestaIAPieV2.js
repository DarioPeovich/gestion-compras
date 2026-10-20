import { camposDecisionPieV2, validarRespuestaIAPieV2 } from './contratoPieV2.js'
import { validarResultadoConfirmablePieV2 } from './persistenciaPieV2.js'
import { decidirAplicacionAutomaticaPieV2, verificarPieV2 } from './verificadorPieV2.js'

// Residuo, decisión de consulta y evaluación de una propuesta de IA del pie v2 (P7B-2). Puro: sin I/O,
// sin entorno ni reloj, sin mutar argumentos. Reutiliza P1 (verificarPieV2, el contrato de la IA y la
// decisión de aplicación automática) y la regla de confirmación de R2. La decisión del operador
// siempre prevalece: la IA sólo puede proponer sobre el residuo.

export const ESTADOS_CONSULTA_IA_PIE_V2 = Object.freeze(['NO_REQUERIDA', 'REQUERIDA', 'OMITIDA', 'NO_APLICABLE'])

// Residuo: observaciones CON importe sin una decisión válida del operador ni del perfil aprendido. Nunca
// incluye las sin importe (SES_ESTRUCTURAL), las decididas por el operador o por el perfil ni las
// selecciones o configuraciones tributarias locales pendientes (no son observaciones sin decisión).
const ORIGENES_FIJOS = new Set(['OPERADOR', 'PERFIL_LOCAL'])
export const residuoPieV2 = (resultadoSinIA) => (resultadoSinIA?.apto === true ? resultadoSinIA.observaciones : [])
  .filter(({ material, decision, decisionValida }) => material && !(ORIGENES_FIJOS.has(decision?.origen) && decisionValida === true))
  .map(({ id }) => id)

// ¿Corresponde consultar a la IA? Sin banderas de empresa ni disponibilidad del proveedor (eso es del
// servicio). Con un residuo vacío no hace falta; con incoherencias (causadas por decisiones del
// operador, que la IA no puede reemplazar) se omite.
export const decidirConsultaIAPieV2 = ({ construible = true, resultadoSinIA }) => {
  if (construible !== true || resultadoSinIA?.apto !== true) return { estado: 'NO_APLICABLE', residuo: [], motivos: [] }
  const residuo = residuoPieV2(resultadoSinIA)
  if (residuo.length === 0) return { estado: 'NO_REQUERIDA', residuo, motivos: [] }
  const { incoherencias } = resultadoSinIA.verificacionV2
  if (incoherencias.length > 0) {
    return { estado: 'OMITIDA', residuo, motivos: [...new Set(incoherencias.map(({ codigo }) => codigo))] }
  }
  return { estado: 'REQUERIDA', residuo, motivos: [] }
}

// ── Frontera global / local de las precargas (P7C-1F) ──
// Una duda localizada no vacía las decisiones independientes que SES sí verificó: cada diagnóstico se
// clasifica en una de estas listas CERRADAS. Cualquier código no clasificado, o uno localizable que
// llegue sin ids, bloquea TODA precarga (no puede saberse qué decisiones son independientes).
//
// RESUMEN: no señalan observaciones por naturaleza; lo que resumen ya está localizado en otros
// diagnósticos (PENDIENTE, ambigüedades, observaciones sin total decidido). Siguen en la preparación
// y siguen impidiendo confirmar, pero no vacían las precargas.
const DIAGNOSTICOS_RESUMEN = new Set(['IA_RESPUESTA_PARCIAL', 'IA_REQUIERE_OPERADOR', 'TOTAL_ANCLA_SIN_DECIDIR'])
// SELECCIÓN LOCAL: falta o no vale el par tributario LOCAL (tributo/rol de la empresa); la decisión
// semántica portable sigue valiendo y se precarga.
const DIAGNOSTICOS_SELECCION_LOCAL = new Set([
  'TRIBUTO_NO_VERIFICABLE', 'TRIBUTO_IDENTIDAD_SUBESPECIFICADA', 'TRIBUTO_IDENTIDAD_NO_PORTABLE', 'TRIBUTO_SIN_RESOLUCION_UNIVOCA',
  'CONFIGURACION_TRIBUTARIA_NO_VIGENTE', 'CONFIGURACION_TRIBUTARIA_ROL_INCOMPATIBLE',
])
// LOCALIZADOS: con ids, bloquean sólo esas observaciones (son exactamente las que la decisión o la
// ecuación involucra; la identidad económica y las proyecciones informan sus participantes).
const DIAGNOSTICOS_LOCALIZADOS = new Set([
  // Dudas de la propia propuesta.
  'AMBIGUEDAD_IA', 'OBSERVACION_PENDIENTE', 'OBSERVACION_SIN_DECISION',
  // Decisiones semánticamente incoherentes (no participan de los cálculos).
  'DECISION_INCOHERENTE', 'TOTAL_ANCLA', 'IVA_COMPONENTES_MIXTOS', 'INCLUYE_DUPLICADO', 'INCLUYE_DESTINO_NO_REGISTRADO',
  'IDENTIDAD_TRIBUTARIA_INVALIDA', 'DOBLE_REGISTRO_TRIBUTO_LINEA',
  // Ecuaciones económicas y proyecciones, en sus participantes.
  'COMPONENTE_NO_EXPLICADO', 'IDENTIDAD_NO_CIERRA', 'IDENTIDAD_INCOMPLETA', 'PROYECCION_DISCREPANTE',
  // Controles (el id es el control; los operandos no se invalidan por un control que no cierra).
  'OPERACION_MAL_FORMADA', 'REPETICION_TOTAL_INVALIDA', 'AUTORREFERENCIA', 'OPERANDO_INEXISTENTE', 'OPERANDO_SIN_IMPORTE',
  'OPERANDO_NO_ECONOMICO', 'COLUMNA_NO_CONFIRMADA', 'CONTROL_NO_CIERRA', 'CONTROL_NO_EVALUABLE',
])
// Todo lo demás es GLOBAL; en particular, explícitamente: la respuesta que no cumple el contrato, ids
// desconocidos o duplicados, decisiones o ambigüedades sobre observaciones sin importe o inexistentes,
// una respuesta que omite ids del residuo, un ciclo de controles (su id no señala a todos los
// participantes), un total ausente con todo decidido y cualquier contradicción con el operador: la IA
// decidió sobre una observación fuera del residuo, así que no respetó la consulta y nada de lo que
// propuso puede tomarse como independiente.

export const clasificarDiagnosticoPieV2 = (codigo, ids) => {
  if (DIAGNOSTICOS_RESUMEN.has(codigo) || DIAGNOSTICOS_SELECCION_LOCAL.has(codigo)) return 'NO_BLOQUEA'
  if (DIAGNOSTICOS_LOCALIZADOS.has(codigo) && ids.length > 0) return 'LOCAL'
  return 'GLOBAL'
}

const bloqueoGlobal = ({ resultado, huellaRespuesta }) => {
  if (resultado.apto !== true) return 'NO_APTO'
  if (typeof huellaRespuesta !== 'string' || huellaRespuesta !== resultado.huellaInsumos) return 'HUELLA_DISTINTA'
  const { incoherencias, contradicciones, pendientes, advertencias: _advertencias } = resultado.verificacionV2
  if (incoherencias.some(({ codigo, ids }) => clasificarDiagnosticoPieV2(codigo, ids) === 'GLOBAL')) return 'INCOHERENCIAS'
  if (contradicciones.length > 0) return 'CONTRADICCIONES'
  const global = pendientes.find(({ codigo, ids }) => clasificarDiagnosticoPieV2(codigo, ids) === 'GLOBAL')
  return global == null ? null : global.codigo
}

// ids bloqueados individualmente: ambigüedades y diagnósticos localizados (pendientes o incoherencias).
const idsBloqueados = (resultado) => new Set([
  ...resultado.ambiguedades.flatMap(({ ids }) => ids),
  ...[...resultado.verificacionV2.incoherencias, ...resultado.verificacionV2.pendientes]
    .filter(({ codigo, ids }) => clasificarDiagnosticoPieV2(codigo, ids) === 'LOCAL')
    .flatMap(({ ids }) => ids),
])

const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Evalúa una respuesta de IA. `entrada` es la de P2 (con las decisiones del operador, las del perfil
// aprendido si las hay y sus selecciones tributarias locales, sin IA); `huellaRespuesta`, la huella de
// los insumos para los que se obtuvo. Las decisiones del perfil se conservan en todas las variantes.
export const evaluarPropuestaIAPieV2 = ({ entrada, resultadoSinIA, respuestaIA, huellaRespuesta }) => {
  if (!validarRespuestaIAPieV2(respuestaIA).valida) {
    // Sin detalles del validador: el código es el contrato.
    return {
      estado: 'IA_RESPUESTA_INVALIDA', codigo: 'IA_RESPUESTA_INVALIDA', bloqueo: null,
      resultadoConIA: null, aplicacionAutomatica: null, decisionesPrecargables: [], resultadoAlAceptar: null, confirmableAlAceptar: false,
    }
  }
  const operador = entrada.decisiones.operador
  const resolucionesTributariasOperador = entrada.decisiones.resolucionesTributariasOperador
  const perfil = entrada.decisiones.perfil == null ? {} : { perfil: structuredClone(entrada.decisiones.perfil) }
  const resultadoConIA = verificarPieV2({
    ...entrada,
    decisiones: {
      ia: structuredClone(respuestaIA), operador: structuredClone(operador), ...perfil, resolucionesTributariasOperador: structuredClone(resolucionesTributariasOperador),
    },
  })
  const aplicacionAutomatica = decidirAplicacionAutomaticaPieV2({ resultado: resultadoConIA, huellaPropuesta: huellaRespuesta })

  const bloqueo = bloqueoGlobal({ resultado: resultadoConIA, huellaRespuesta })
  const residuo = new Set(residuoPieV2(resultadoSinIA))
  const decisionesPrecargables = []
  if (bloqueo === null) {
    const bloqueados = idsBloqueados(resultadoConIA)
    for (const observacion of resultadoConIA.observaciones) {
      if (!residuo.has(observacion.id) || bloqueados.has(observacion.id)) continue
      if (observacion.decision?.origen !== 'IA' || observacion.decisionValida !== true) continue
      decisionesPrecargables.push({ id: observacion.id, decision: camposDecisionPieV2(observacion.decision) })
    }
  }

  // Qué haría R2 si el operador acepta la precarga: las precargables pasan a ser decisiones del
  // operador, sin IA, con las mismas selecciones tributarias locales.
  const resultadoAlAceptar = verificarPieV2({
    ...entrada,
    decisiones: {
      ia: null,
      operador: [...structuredClone(operador), ...structuredClone(decisionesPrecargables)].sort(porId),
      ...structuredClone(perfil),
      resolucionesTributariasOperador: structuredClone(resolucionesTributariasOperador),
    },
  })
  return {
    estado: 'EVALUADA',
    codigo: null,
    bloqueo,
    resultadoConIA,
    aplicacionAutomatica,
    decisionesPrecargables,
    resultadoAlAceptar,
    confirmableAlAceptar: resultadoAlAceptar.apto === true && validarResultadoConfirmablePieV2(resultadoAlAceptar).valido,
  }
}
