import {
  VERSION_ENTRADA_LABORATORIO_IA,
  VERSION_RESPUESTA_LABORATORIO_IA,
  VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR,
  VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO,
} from './contratoInterpretacionIntegral.js'

// Laboratorio IA — Etapa 2.2: qué contrato (versión de la respuesta de la IA) tiene una ejecución guardada y qué puede hacer SES
// con ella. Puro, sin I/O. Los identificadores son los reales del repositorio; no se inventan formatos:
//   LABORATORIO_IA_INTEGRAL_1 / _2 / _3  → históricos (entrada LABORATORIO_IA_ENTRADA_1); INTEGRAL_3 fue el de la consulta hasta la Etapa 2.3
//   LABORATORIO_IA_INTEGRAL_5            → vigente desde la Etapa 2.4: es el que usa «Nueva consulta IA» (entrada LABORATORIO_IA_ENTRADA_2)
// La versión que manda es la que declara la respuesta guardada; sólo si no hay respuesta se usa la registrada al crear la
// ejecución. Nunca se reinterpreta una ejecución con el contrato de otra versión.

export const VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO = 'LABORATORIO_IA_INTEGRAL_5'
export const VERSION_ENTRADA_INTEGRAL_5_LABORATORIO = 'LABORATORIO_IA_ENTRADA_2'

export const ESTADOS_CONTRATO = Object.freeze({
  ACTIVO: 'ACTIVO',
  HISTORICO: 'HISTORICO',
  EXPERIMENTAL: 'EXPERIMENTAL',
  NO_ADMITIDO: 'NO_ADMITIDO',
  SIN_VERSION: 'SIN_VERSION',
})

// `soporte` indica lo que el laboratorio sabe hacer con ese contrato en esta etapa.
const SOPORTE_CIRCUITO_ACTUAL = Object.freeze({
  visualizacion: true, visualizacionIntegral5: false, derivaciones: true, reverificacion: true, decisiones: true, aprendizaje: false, validacionEstructural: true,
})
const SOPORTE_NINGUNO = Object.freeze({
  visualizacion: false, visualizacionIntegral5: false, derivaciones: false, reverificacion: false, decisiones: false, aprendizaje: false, validacionEstructural: false,
})

const CONTRATOS = Object.freeze([
  { version: VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR, nombre: 'INTEGRAL_1', estado: ESTADOS_CONTRATO.HISTORICO, entrada: VERSION_ENTRADA_LABORATORIO_IA, soporte: SOPORTE_CIRCUITO_ACTUAL },
  { version: VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO, nombre: 'INTEGRAL_2', estado: ESTADOS_CONTRATO.HISTORICO, entrada: VERSION_ENTRADA_LABORATORIO_IA, soporte: SOPORTE_CIRCUITO_ACTUAL },
  { version: VERSION_RESPUESTA_LABORATORIO_IA, nombre: 'INTEGRAL_3', estado: ESTADOS_CONTRATO.HISTORICO, entrada: VERSION_ENTRADA_LABORATORIO_IA, soporte: SOPORTE_CIRCUITO_ACTUAL },
  // INTEGRAL_5: contrato de la consulta vigente. Se valida su estructura y su detalle se evalúa con el evaluador existente (Etapa 2.3); la
  // reverificación, las decisiones del operador y el aprendizaje llegan después. Que la ejecución esté COMPLETADA no significa que la
  // interpretación económica esté verificada: eso lo informa la evaluación.
  {
    version: VERSION_RESPUESTA_INTEGRAL_5_LABORATORIO,
    nombre: 'INTEGRAL_5',
    estado: ESTADOS_CONTRATO.ACTIVO,
    entrada: VERSION_ENTRADA_INTEGRAL_5_LABORATORIO,
    // Visor propio (visualizacionIntegral5), distinto del de INTEGRAL_3; sin reverificación histórica, decisiones ni aprendizaje.
    soporte: Object.freeze({
      visualizacion: false, visualizacionIntegral5: true, derivaciones: false, reverificacion: false, decisiones: false, aprendizaje: false, validacionEstructural: true,
    }),
  },
])
const porVersion = new Map(CONTRATOS.map((contrato) => [contrato.version, contrato]))

export const VERSIONES_CONTRATO_RECONOCIDAS = Object.freeze(CONTRATOS.map(({ version }) => version))
export const contratoActivo = () => CONTRATOS.find(({ estado }) => estado === ESTADOS_CONTRATO.ACTIVO)
export const descriptorDeVersion = (version) => porVersion.get(version) ?? null

// Contrato de una ejecución guardada (`registro`, tal como está en el archivo). No modifica el registro.
export const identificarContratoEjecucion = (registro) => {
  // Con respuesta JSON, la versión es SOLO la que ella declara: si no declara una versión textual no se usa la registrada.
  // La versión registrada al crear la ejecución sólo vale cuando no hay respuesta JSON (por ejemplo, una ejecución fallida).
  const respuesta = registro?.respuestaOriginal?.json ?? null
  const textual = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor : null)
  const origen = respuesta !== null ? 'RESPUESTA' : 'VERSIONES_GUARDADAS'
  const version = respuesta !== null ? textual(respuesta.version) : textual(registro?.versiones?.respuesta)
  if (version == null) return { version: null, nombre: null, estado: ESTADOS_CONTRATO.SIN_VERSION, entrada: null, origen: respuesta !== null ? 'RESPUESTA' : null, soporte: SOPORTE_NINGUNO }
  const descriptor = porVersion.get(version)
  if (descriptor == null) return { version, nombre: null, estado: ESTADOS_CONTRATO.NO_ADMITIDO, entrada: null, origen, soporte: SOPORTE_NINGUNO }
  return { ...descriptor, origen }
}
