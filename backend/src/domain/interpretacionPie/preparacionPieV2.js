import { validarResultadoConfirmablePieV2 } from './persistenciaPieV2.js'
import { residuoPieV2 } from './propuestaIAPieV2.js'

// Proyección PÚBLICA y cerrada de la preparación del pie v2 (P7B-1 y P7B-3). Pura: recibe la salida de
// P2, de P1 y, si hubo, la evaluación de la propuesta de IA, y no consulta nada. Nunca inventa una
// decisión donde P1 no la produjo, nunca persiste y nunca expone la versión interna de los datos,
// configuración, catálogo, filas de configuración, mappings, la respuesta cruda de la IA, su evidencia
// ni metadatos del proveedor.
//
// estado
//   LISTA_PARA_CONFIRMAR  sin IA, el resultado ya cumple validarResultadoConfirmablePieV2
//   PROPUESTA_VERIFICADA  la IA se ejecutó y, si el operador acepta lo precargable, R2 confirmaría
//   REQUIERE_OPERADOR     cualquier otro resultado apto (pendientes, incoherencias, contradicciones,
//                         ambigüedades, selecciones tributarias o una falla de la IA)
//   NO_APLICABLE          P2 no construible o resultado no apto (huella null si P2 no construyó)
//
// perfil (PIE_V2_PREPARACION_2): qué aportó el pie aprendido del proveedor, sin exponer la sección
// portable ni el perfil:
//   estado       SIN_PERFIL (no hay pie aprendido aplicable ni decisiones aprendidas del documento),
//                INCOMPATIBLE (la estructura del perfil no corresponde: no se aplicó), APLICADO (todo lo
//                material quedó decidido), PARCIAL (quedó residuo) o NO_APLICADO (se intentó y ninguna
//                regla se pudo aplicar)
//   referencia   { perfilId, revision } del perfil usado (la confirmación la exige) o null
//   aplicadas    ids decididos con origen PERFIL_LOCAL en el resultado sin IA
//   sinResolver  ids con importe sin decisión del operador ni del perfil (lo único que la IA podría ver)
//   noAplicadas  reglas aprendidas que no se aplicaron: { etiqueta, id | null, motivo }

export const VERSION_PREPARACION_PIE_V2 = 'PIE_V2_PREPARACION_2'
export const ESTADOS_PERFIL_PREPARACION_PIE_V2 = Object.freeze(['SIN_PERFIL', 'INCOMPATIBLE', 'APLICADO', 'PARCIAL', 'NO_APLICADO'])
export const PERFIL_PREPARACION_SIN_PERFIL = Object.freeze({ estado: 'SIN_PERFIL', referencia: null, aplicadas: [], sinResolver: [], noAplicadas: [] })

// Resumen público del perfil (puro). `lectura` es la de leerPerfilPieV2Compatible; `aplicacion`, la de
// aplicarPerfilPieV2; `resultadoSinIA`, el resultado de P1 con las decisiones del perfil.
export const resumirPerfilPreparacionPieV2 = ({ lectura, aplicacion, resultadoSinIA }) => {
  const sinPerfil = () => ({ ...PERFIL_PREPARACION_SIN_PERFIL, aplicadas: [], sinResolver: [], noAplicadas: [] })
  if (lectura?.estado === 'INCOMPATIBLE') return { ...sinPerfil(), estado: 'INCOMPATIBLE', referencia: { ...lectura.referencia } }
  const intento = lectura?.estado === 'COMPATIBLE' || (aplicacion?.persistidas.length ?? 0) > 0
  if (!intento || resultadoSinIA?.apto !== true) return sinPerfil()
  const aplicadas = resultadoSinIA.observaciones
    .filter(({ decision, decisionValida }) => decision?.origen === 'PERFIL_LOCAL' && decisionValida === true)
    .map(({ id }) => id)
  const sinResolver = residuoPieV2(resultadoSinIA)
  return {
    estado: aplicadas.length === 0 ? 'NO_APLICADO' : sinResolver.length === 0 ? 'APLICADO' : 'PARCIAL',
    referencia: lectura?.estado === 'COMPATIBLE' ? { ...lectura.referencia } : null,
    aplicadas,
    sinResolver,
    noAplicadas: (aplicacion?.noAplicadas ?? []).map(({ etiqueta, id, motivo }) => ({ etiqueta, id, motivo })),
  }
}
export const ESTADOS_PREPARACION_PIE_V2 = Object.freeze(['LISTA_PARA_CONFIRMAR', 'PROPUESTA_VERIFICADA', 'REQUIERE_OPERADOR', 'NO_APLICABLE'])
export const ESTADOS_IA_PREPARACION_PIE_V2 = Object.freeze(['NO_REQUERIDA', 'NO_SOLICITADA', 'NO_HABILITADA', 'OMITIDA', 'EJECUTADA', 'FALLIDA'])
export const CODIGOS_FALLA_IA_PREPARACION_PIE_V2 = Object.freeze([
  'IA_RESPUESTA_INVALIDA', 'IA_TIEMPO_AGOTADO', 'IA_SALDO_AGOTADO', 'IA_NO_DISPONIBLE', 'IA_ANALISIS_EN_CURSO', 'IA_CAPACIDAD_AGOTADA',
])

// Motivos de un tributo global (identidad semántica ya decidida) que exigen una elección LOCAL del
// operador: identidad insuficiente o no portable (TASA, OTRO, IIBB sin jurisdicción), sin configuración
// unívoca, sin catálogo o con un par local (configurado o elegido) inexistente o incompatible. No
// incluye la identidad inválida ni el doble registro: son incoherencias de la decisión semántica.
const MOTIVOS_SELECCION_LOCAL = new Set([
  'IDENTIDAD_SUBESPECIFICADA', 'IDENTIDAD_NO_PORTABLE', 'SIN_CONFIGURACION', 'CONFIGURACION_AMBIGUA',
  'CATALOGO_NO_DISPONIBLE', 'TRIBUTO_INEXISTENTE', 'ROL_INEXISTENTE', 'ROL_INCOMPATIBLE',
])

const IA_SIN_CONSULTA = Object.freeze({ estado: 'NO_REQUERIDA', codigo: null, modelo: null, duracionMs: null })
const iaPublica = (ia) => ({
  estado: ESTADOS_IA_PREPARACION_PIE_V2.includes(ia?.estado) ? ia.estado : 'NO_REQUERIDA',
  codigo: CODIGOS_FALLA_IA_PREPARACION_PIE_V2.includes(ia?.codigo) ? ia.codigo : null,
  modelo: typeof ia?.modelo === 'string' && /^[\w.:-]{1,80}$/.test(ia.modelo) ? ia.modelo : null,
  duracionMs: Number.isFinite(ia?.duracionMs) ? ia.duracionMs : null,
})

const diagnosticos = (lista) => lista.map(({ codigo, mensaje, ids }) => ({ codigo, mensaje, ids: [...ids] }))
const sinOrigen = ({ origen: _origen, ...decision }) => structuredClone(decision)

const base = ({ documento, huellaInsumos, estado, ia, perfil }) => ({
  version: VERSION_PREPARACION_PIE_V2,
  persistido: false,
  documento: { id: documento.id, updatedAt: documento.updatedAt },
  huellaInsumos,
  estado,
  motivosNoAplicable: [],
  ia: iaPublica(ia),
  perfil: structuredClone(perfil ?? PERFIL_PREPARACION_SIN_PERFIL),
  observaciones: [],
  decisionesPrecargables: [],
  resolucionesTributariasPendientes: [],
  seleccionesTributariasSugeridas: [],
  verificacion: { estado: 'NO_APLICABLE', incoherencias: [], pendientes: [], contradicciones: [], advertencias: [] },
  ambiguedades: [],
  compatibilidadV1: { materializada: false, motivos: [] },
  aplicacionAutomatica: { aplicable: false, motivos: [] },
  confirmable: false,
  confirmableAlAceptar: false,
})

// Motivos cerrados (códigos) que involucran a una observación.
const motivosPorObservacion = (resultado) => {
  const porId = new Map()
  const anotar = (id, codigo) => {
    const lista = porId.get(id) ?? []
    if (!lista.includes(codigo)) lista.push(codigo)
    porId.set(id, lista)
  }
  const { incoherencias, pendientes, contradicciones } = resultado.verificacionV2
  for (const { codigo, ids } of [...incoherencias, ...pendientes, ...contradicciones]) for (const id of ids) anotar(id, codigo)
  for (const { ids } of resultado.ambiguedades) for (const id of ids) anotar(id, 'AMBIGUEDAD')
  return porId
}

// `resultado` es el de P1 sin IA. `evaluacion` (sólo si la IA se ejecutó y su respuesta cumplió el
// contrato) es la de evaluarPropuestaIAPieV2: entonces lo que se muestra es el resultado con IA, cuyas
// decisiones del operador siguen prevaleciendo.
export const proyectarPreparacionPieV2 = ({
  documento, construccion, resultado = null, ia = IA_SIN_CONSULTA, evaluacion = null, perfil = PERFIL_PREPARACION_SIN_PERFIL,
}) => {
  if (!construccion.construible) {
    const vistos = new Set()
    const motivosNoAplicable = construccion.motivos
      .map(({ codigo, numeroLinea }) => ({ codigo, numeroLinea: numeroLinea ?? null }))
      .filter(({ codigo, numeroLinea }) => !vistos.has(`${codigo}:${numeroLinea}`) && vistos.add(`${codigo}:${numeroLinea}`))
    return { ...base({ documento, huellaInsumos: null, estado: 'NO_APLICABLE', ia, perfil: PERFIL_PREPARACION_SIN_PERFIL }), motivosNoAplicable }
  }
  if (resultado?.apto !== true) {
    return {
      ...base({ documento, huellaInsumos: null, estado: 'NO_APLICABLE', ia, perfil: PERFIL_PREPARACION_SIN_PERFIL }),
      motivosNoAplicable: [{ codigo: resultado?.motivoNoApto ?? 'RESULTADO_NO_APTO', numeroLinea: null }],
    }
  }
  const conIA = evaluacion?.resultadoConIA?.apto === true
  const mostrado = conIA ? evaluacion.resultadoConIA : resultado
  const precargables = new Set(conIA ? evaluacion.decisionesPrecargables.map(({ id }) => id) : [])
  const motivos = motivosPorObservacion(mostrado)
  const observaciones = mostrado.observaciones.map((observacion) => {
    const motivosObservacion = motivos.get(observacion.id) ?? []
    const procedencia = observacion.decision?.origen ?? null
    const precargable = precargables.has(observacion.id)
    const sinDecisionUtil = observacion.material && (observacion.decision == null || observacion.decisionValida !== true)
    return {
      id: observacion.id,
      orden: observacion.orden,
      etiquetaImpresa: observacion.etiquetaImpresa,
      valorImpreso: observacion.valorImpreso,
      valorNumerico: observacion.valorNumerico,
      material: observacion.material,
      decision: observacion.decision == null ? null : sinOrigen(observacion.decision),
      // OPERADOR (decisión recibida), PERFIL_LOCAL (aprendida del proveedor), IA (propuesta),
      // SES_ESTRUCTURAL (sin importe) o null.
      procedencia,
      decisionValida: observacion.decisionValida,
      // Sólo una decisión de la IA trae explicación (texto breve para el operador; nunca se persiste).
      explicacion: procedencia === 'IA' && typeof observacion.explicacion === 'string' ? observacion.explicacion : null,
      precargable,
      verificacion: observacion.verificacion == null ? null : { ...observacion.verificacion },
      // Se destaca lo que SES no puede dar por bueno: sin decisión útil, con diagnósticos propios o una
      // propuesta de la IA que no es precargable.
      requiereAtencion: sinDecisionUtil || motivosObservacion.length > 0 || (procedencia === 'IA' && !precargable),
      motivos: motivosObservacion,
    }
  })
  const confirmable = validarResultadoConfirmablePieV2(mostrado).valido
  const confirmableAlAceptar = conIA ? evaluacion.confirmableAlAceptar === true : confirmable
  const estado = conIA
    ? (confirmableAlAceptar ? 'PROPUESTA_VERIFICADA' : 'REQUIERE_OPERADOR')
    : (confirmable ? 'LISTA_PARA_CONFIRMAR' : 'REQUIERE_OPERADOR')
  return {
    ...base({ documento, huellaInsumos: mostrado.huellaInsumos, estado, ia, perfil }),
    observaciones,
    // Forma exacta de R2 (sin origen ni explicación). No están confirmadas ni persistidas: pasan a ser
    // del operador sólo cuando el cliente las envía a la confirmación.
    decisionesPrecargables: conIA ? structuredClone(evaluacion.decisionesPrecargables) : [],
    resolucionesTributariasPendientes: mostrado.tributosGlobales
      .filter(({ estado: estadoTributo, motivo }) => estadoTributo !== 'RESUELTO' && MOTIVOS_SELECCION_LOCAL.has(motivo))
      .map(({ id, identidadTributaria, motivo }) => ({ id, identidadTributaria: structuredClone(identidadTributaria), motivo })),
    // Pares locales que P1 resolvió unívocamente por la configuración de la empresa: SUGERENCIAS no
    // confirmadas. Sólo pasan a ser del operador si la UI las envía como resoluciones explícitas.
    seleccionesTributariasSugeridas: mostrado.tributosGlobales
      .filter(({ estado: estadoTributo, fuente }) => estadoTributo === 'RESUELTO' && fuente === 'CONFIGURACION')
      .map(({ id, tributoSesId, tributosRolesID }) => ({ id, tributoSesId, tributosRolesID, confirmada: false })),
    verificacion: {
      estado: mostrado.verificacionV2.estado,
      incoherencias: diagnosticos(mostrado.verificacionV2.incoherencias),
      pendientes: diagnosticos(mostrado.verificacionV2.pendientes),
      contradicciones: diagnosticos(mostrado.verificacionV2.contradicciones),
      advertencias: diagnosticos(mostrado.verificacionV2.advertencias),
    },
    ambiguedades: mostrado.ambiguedades.map(({ ids, descripcion }) => ({ ids: [...ids], descripcion })),
    compatibilidadV1: {
      materializada: mostrado.compatibilidadV1.materializada,
      motivos: mostrado.compatibilidadV1.motivos.map(({ codigo, claveConcepto, id }) => ({ codigo, claveConcepto, id })),
    },
    aplicacionAutomatica: conIA
      ? { aplicable: evaluacion.aplicacionAutomatica.aplicable === true, motivos: [...evaluacion.aplicacionAutomatica.motivos] }
      : { aplicable: false, motivos: [] },
    confirmable,
    confirmableAlAceptar,
  }
}
