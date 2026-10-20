// Estado PURO del pie v2 en Review (P7C-0). Sin React, sin red y sin mutar argumentos: cada operación
// devuelve un estado nuevo. Representa la preparación pública que devuelve el backend
// (POST /pie-v2/preparar), las decisiones visibles y las selecciones tributarias locales, y arma el
// bloque `pieV2` exacto de confirmar-revision (R2).
//
// Dos canales de decisión, nunca mezclados en silencio:
//   OPERADOR   decisión explícita del operador (la edita, la acepta o la heredó de lo persistido)
//   PRECARGA   propuesta verificada de la IA mostrada para editar; NO es del operador ni está persistida
// Lo APRENDIDO del perfil del proveedor (procedencia PERFIL_LOCAL) no es un canal del frontend: vive sólo
// en la preparación (el backend lo proyecta y lo verifica) y nunca pasa a ser del operador. La
// confirmación envía la referencia del perfil que el operador vio; el servidor lo vuelve a proyectar.
// Editar una observación aprendida crea una decisión del OPERADOR (que prevalece).
// Una preparación sólo envía como `decisiones` las del operador. Una precarga pasa a ser del operador
// por un acto explícito (aceptarDecisionesPrecargadasPieV2) o al confirmar: el bloque de R2 sólo se
// arma sobre una combinación que el backend ya verificó (ver evaluarConfirmacionPieV2).
//
// Borrado explícito (P7C-1D): `decisionesQuitadas` es la lista ordenada de ids cuya decisión el operador
// vació a propósito (selector vacío o incompleto). Es estado TRANSITORIO del frontend: nunca viaja al
// backend (ni en `decisiones`, ni en resoluciones, ni en R2). Una observación quitada se muestra sin
// decisión y pendiente, no vuelve a la decisión de la preparación (determinística, persistida, enviada o
// propuesta), no se precarga desde la IA y bloquea el avance hasta que el operador la decida otra vez.

export const ESTADOS_PIE_V2_REVIEW = Object.freeze({
  INACTIVA: 'INACTIVA',
  CARGANDO: 'CARGANDO',
  LISTA: 'LISTA',
  ERROR: 'ERROR',
  CONFLICTO_VERSION: 'CONFLICTO_VERSION',
})
export const FUENTES_DECISION_PIE_V2 = Object.freeze({ OPERADOR: 'OPERADOR', PRECARGA: 'PRECARGA' })
// CONSULTAR: «Interpretar con IA», acción explícita del operador (con un perfil aplicado, SI_CORRESPONDE
// no consulta: lo decide el backend).
export const MODOS_IA_PIE_V2 = Object.freeze({ SI_CORRESPONDE: 'SI_CORRESPONDE', NO_CONSULTAR: 'NO_CONSULTAR', CONSULTAR: 'CONSULTAR' })

// Códigos públicos cerrados que puede conservar un error de preparación (cualquier otro → null).
export const CODIGOS_ERROR_PREPARACION_PIE_V2 = Object.freeze([
  'PIE_V2_NO_HABILITADO', 'PIE_V2_SOLICITUD_INVALIDA', 'PIE_V2_CONTINGENCIA_NO_PERMITIDA', 'PIE_V2_EVIDENCIA_CLIENTE_NO_PERMITIDA',
  'PIE_V2_BLOQUE_CLIENTE_NO_PERMITIDO', 'PIE_V2_DOCUMENTO_NO_ENCONTRADO', 'PIE_V2_DOCUMENTO_NO_REVISABLE',
  'PIE_V2_REVISION_NO_PREPARABLE', 'PIE_V2_CONCURRENCIA', 'CONFIGURACION_TRIBUTARIA_INVALIDA',
])
const MENSAJE_ERROR_PREPARACION = 'No se pudo preparar la interpretación del pie.'

export class PieV2ReviewStateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PieV2ReviewStateError'
  }
}

const ID_OBSERVACION = /^obs:[0-9a-f]{16}$/
const HUELLA = /^[0-9a-f]{64}$/
const esObjeto = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)
const clavesExactas = (valor, claves) => esObjeto(valor)
  && Object.keys(valor).length === claves.length && claves.every((clave) => Object.hasOwn(valor, clave))
const textoONulo = (valor) => valor === null || typeof valor === 'string'
const listaTextos = (valor) => Array.isArray(valor) && valor.every((item) => typeof item === 'string')
const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// JSON canónico (claves ordenadas): identidad determinística de insumos y comparación de conjuntos.
const ordenar = (valor) => {
  if (Array.isArray(valor)) return valor.map(ordenar)
  if (esObjeto(valor)) return Object.fromEntries(Object.keys(valor).sort().map((clave) => [clave, ordenar(valor[clave])]))
  return valor
}
const canonico = (valor) => JSON.stringify(ordenar(valor))
const porId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

// Identificador determinístico de los insumos de una preparación: la `revision` enviada (incluye la
// versión pública del documento). Las decisiones del pie no son insumos de la huella.
export const claveInsumosPieV2 = (revision) => canonico(revision)

// Decisión con EXACTAMENTE los seis campos del contrato R2 (sin origen, explicación, procedencia ni
// ningún metadato). Lanza si la forma no es la del contrato.
export const decisionContratoPieV2 = (decision) => {
  const valida = clavesExactas(decision, ['rol', 'concepto', 'incluye', 'alicuotaIva', 'identidadTributaria', 'operacion'])
    && typeof decision.rol === 'string' && textoONulo(decision.concepto) && listaTextos(decision.incluye)
    && textoONulo(decision.alicuotaIva)
    && (decision.identidadTributaria === null || (clavesExactas(decision.identidadTributaria, ['clase', 'impuesto', 'jurisdiccion'])
      && typeof decision.identidadTributaria.clase === 'string'
      && textoONulo(decision.identidadTributaria.impuesto) && textoONulo(decision.identidadTributaria.jurisdiccion)))
    && (decision.operacion === null || (clavesExactas(decision.operacion, ['tipo', 'objetivo', 'sumandos', 'columnas'])
      && typeof decision.operacion.tipo === 'string' && textoONulo(decision.operacion.objetivo)
      && listaTextos(decision.operacion.sumandos)
      && Array.isArray(decision.operacion.columnas) && decision.operacion.columnas.every(enteroPositivo)))
  if (!valida) throw new PieV2ReviewStateError('La decisión del pie no cumple el contrato')
  return {
    rol: decision.rol,
    concepto: decision.concepto,
    incluye: [...decision.incluye],
    alicuotaIva: decision.alicuotaIva,
    identidadTributaria: decision.identidadTributaria === null ? null : { ...decision.identidadTributaria },
    operacion: decision.operacion === null ? null : {
      tipo: decision.operacion.tipo,
      objetivo: decision.operacion.objetivo,
      sumandos: [...decision.operacion.sumandos],
      columnas: [...decision.operacion.columnas],
    },
  }
}
const exigirIdObservacion = (id) => {
  if (typeof id !== 'string' || !ID_OBSERVACION.test(id)) throw new PieV2ReviewStateError('La observación del pie no es válida')
  return id
}
const seleccionContrato = ({ tributoSesId, tributosRolesID } = {}) => {
  if (!enteroPositivo(tributoSesId) || !enteroPositivo(tributosRolesID)) {
    throw new PieV2ReviewStateError('La selección tributaria local no es válida')
  }
  return { tributoSesId, tributosRolesID }
}

export const crearEstadoPieV2 = () => ({
  estado: ESTADOS_PIE_V2_REVIEW.INACTIVA,
  secuencia: 0,
  claveInsumos: null,
  revision: null,
  // Pedido en curso y pedido que produjo la preparación vigente (lo que el backend verificó).
  enCurso: null,
  solicitudPreparada: null,
  preparacion: null,
  // id → { decision, fuente }
  decisiones: {},
  // id → { tributoSesId, tributosRolesID } (sólo elecciones explícitas del operador)
  resolucionesTributarias: {},
  // ids (ordenados, sin repetir) vaciados explícitamente por el operador.
  decisionesQuitadas: [],
  // Clave de insumos para la que ya se pidió una consulta a la IA (no se repite sola).
  iaConsultadaPara: null,
  error: null,
})

// ── Lecturas ──
const decisionesDeFuente = (estado, fuente) => Object.entries(estado.decisiones)
  .filter(([, entrada]) => entrada.fuente === fuente)
  .map(([id, entrada]) => ({ id, decision: decisionContratoPieV2(entrada.decision) }))
  .sort(porId)
export const decisionesOperadorPieV2 = (estado) => decisionesDeFuente(estado, FUENTES_DECISION_PIE_V2.OPERADOR)
export const decisionesPrecargadasPieV2 = (estado) => decisionesDeFuente(estado, FUENTES_DECISION_PIE_V2.PRECARGA)
export const decisionesVisiblesPieV2 = (estado) => Object.entries(estado.decisiones)
  .map(([id, { decision, fuente }]) => ({ id, fuente, decision: decisionContratoPieV2(decision) }))
  .sort(porId)
const quitadas = (estado) => estado.decisionesQuitadas ?? []
export const decisionQuitadaPieV2 = (estado, id) => quitadas(estado).includes(id)
// Quitadas que hoy bloquean: con preparación, las de observaciones con importe de esa preparación; sin
// preparación todavía no se sabe cuáles siguen existiendo (se resuelve al registrar la próxima).
export const decisionesQuitadasPendientesPieV2 = (estado) => {
  if (estado.preparacion == null) return [...quitadas(estado)]
  const materiales = new Set(estado.preparacion.observaciones.filter(({ material }) => material).map(({ id }) => id))
  return quitadas(estado).filter((id) => materiales.has(id))
}
export const resolucionesTributariasOperadorPieV2 = (estado) => Object.entries(estado.resolucionesTributarias)
  .map(([id, seleccion]) => ({ id, ...seleccionContrato(seleccion) }))
  .sort(porId)

// La última preparación ya no refleja las decisiones o selecciones explícitas del operador: hace falta
// reverificar (sin IA).
export const requiereReverificacionPieV2 = (estado) => estado.estado === ESTADOS_PIE_V2_REVIEW.LISTA
  && estado.solicitudPreparada != null
  && (canonico(decisionesOperadorPieV2(estado)) !== canonico(estado.solicitudPreparada.decisiones)
    || canonico(resolucionesTributariasOperadorPieV2(estado)) !== canonico(estado.solicitudPreparada.resolucionesTributariasOperador))

const soloOperador = (decisiones) => Object.fromEntries(Object.entries(decisiones)
  .filter(([, entrada]) => entrada.fuente === FUENTES_DECISION_PIE_V2.OPERADOR)
  .map(([id, entrada]) => [id, { fuente: entrada.fuente, decision: decisionContratoPieV2(entrada.decision) }]))
const copiaDecisiones = (decisiones) => Object.fromEntries(Object.entries(decisiones)
  .map(([id, entrada]) => [id, { fuente: entrada.fuente, decision: decisionContratoPieV2(entrada.decision) }]))

// ── Invalidación por cambio de insumos ──
// Descarta la preparación y las precargas (calculadas para otros insumos); conserva lo explícito del
// operador, incluidas las marcas de borrado: siguen valiendo mientras el id (derivado del contenido de la
// observación) exista; al registrar la próxima preparación se descartan las de ids que ya no están.
// Un pedido en curso queda obsoleto (su respuesta se ignora).
export const invalidarPreparacionPieV2 = (estado) => ({
  ...estado,
  estado: ESTADOS_PIE_V2_REVIEW.INACTIVA,
  claveInsumos: null,
  revision: null,
  enCurso: null,
  solicitudPreparada: null,
  preparacion: null,
  decisiones: soloOperador(estado.decisiones),
  resolucionesTributarias: structuredClone(estado.resolucionesTributarias),
  decisionesQuitadas: [...quitadas(estado)],
  error: null,
})

export const sincronizarInsumosPieV2 = (estado, revision) => (
  estado.claveInsumos != null && claveInsumosPieV2(revision) !== estado.claveInsumos ? invalidarPreparacionPieV2(estado) : estado
)

// ── Preparación ──
// Devuelve el estado CARGANDO y la solicitud EXACTA de POST /pie-v2/preparar:
//   { revision, decisiones, resolucionesTributariasOperador, ia }
// `decisiones` y `resolucionesTributariasOperador` son sólo lo explícito del operador (nunca una
// precarga). La primera preparación de unos insumos usa SI_CORRESPONDE; las siguientes (por ejemplo,
// tras una edición humana) NO_CONSULTAR, salvo un reintento explícito. `consultarIA` (sólo por el botón
// «Interpretar con IA») pide CONSULTAR.
export const iniciarPreparacionPieV2 = (estado, { revision, reintentarIA = false, consultarIA = false } = {}) => {
  if (!esObjeto(revision) || Object.hasOwn(revision, 'pieV2') || Object.hasOwn(revision, 'salidaRevision')) {
    throw new PieV2ReviewStateError('La revisión para preparar el pie no es válida')
  }
  const claveInsumos = claveInsumosPieV2(revision)
  const base = estado.claveInsumos != null && estado.claveInsumos !== claveInsumos ? invalidarPreparacionPieV2(estado) : estado
  const ia = consultarIA === true ? MODOS_IA_PIE_V2.CONSULTAR
    : base.iaConsultadaPara === claveInsumos && reintentarIA !== true ? MODOS_IA_PIE_V2.NO_CONSULTAR : MODOS_IA_PIE_V2.SI_CORRESPONDE
  const solicitud = {
    revision: structuredClone(revision),
    decisiones: decisionesOperadorPieV2(base),
    resolucionesTributariasOperador: resolucionesTributariasOperadorPieV2(base),
    ia,
  }
  const secuencia = base.secuencia + 1
  return {
    estado: {
      ...base,
      estado: ESTADOS_PIE_V2_REVIEW.CARGANDO,
      secuencia,
      claveInsumos,
      revision: structuredClone(revision),
      enCurso: { secuencia, claveInsumos, solicitud: structuredClone(solicitud) },
      iaConsultadaPara: ia === MODOS_IA_PIE_V2.NO_CONSULTAR ? base.iaConsultadaPara : claveInsumos,
      error: null,
    },
    secuencia,
    solicitud,
  }
}

const pedidoVigente = (estado, secuencia) => estado.estado === ESTADOS_PIE_V2_REVIEW.CARGANDO && estado.enCurso?.secuencia === secuencia

// Registra la preparación (ya validada por el servicio). Una respuesta de un pedido obsoleto se ignora.
// Si la IA se ejecutó, sus decisionesPrecargables reemplazan las precargas anteriores y se muestran como
// PRECARGA para editar. Una reverificación sin IA (mismos insumos) conserva las precargas visibles
// todavía no aceptadas. Nunca se reemplaza una decisión del operador ni se precarga una observación
// quitada explícitamente; las marcas de ids que ya no existen en esta preparación se descartan.
export const registrarPreparacionPieV2 = (estado, { secuencia, preparacion }) => {
  if (!pedidoVigente(estado, secuencia)) return estado
  const conIA = preparacion.ia?.estado === 'EJECUTADA'
  const decisiones = conIA ? soloOperador(estado.decisiones) : copiaDecisiones(estado.decisiones)
  const existentes = new Set(preparacion.observaciones.map(({ id }) => id))
  const decisionesQuitadas = quitadas(estado).filter((id) => existentes.has(id))
  for (const { id, decision } of conIA ? preparacion.decisionesPrecargables : []) {
    if (Object.hasOwn(decisiones, id) || decisionesQuitadas.includes(id)) continue
    decisiones[exigirIdObservacion(id)] = { fuente: FUENTES_DECISION_PIE_V2.PRECARGA, decision: decisionContratoPieV2(decision) }
  }
  const { solicitud } = estado.enCurso
  return {
    ...estado,
    estado: ESTADOS_PIE_V2_REVIEW.LISTA,
    enCurso: null,
    solicitudPreparada: {
      claveInsumos: estado.enCurso.claveInsumos,
      decisiones: structuredClone(solicitud.decisiones),
      resolucionesTributariasOperador: structuredClone(solicitud.resolucionesTributariasOperador),
      ia: solicitud.ia,
    },
    preparacion: structuredClone(preparacion),
    decisiones,
    decisionesQuitadas,
    error: null,
  }
}

// Falla del pedido: error público cerrado. PIE_V2_CONCURRENCIA → CONFLICTO_VERSION (recargar la
// revisión; las precargas, calculadas para la versión anterior, se descartan). La preparación anterior
// se descarta siempre; lo explícito del operador se conserva.
export const registrarFallaPieV2 = (estado, { secuencia, error }) => {
  if (!pedidoVigente(estado, secuencia)) return estado
  const code = CODIGOS_ERROR_PREPARACION_PIE_V2.includes(error?.code) ? error.code : null
  const conflicto = code === 'PIE_V2_CONCURRENCIA'
  return {
    ...estado,
    estado: conflicto ? ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION : ESTADOS_PIE_V2_REVIEW.ERROR,
    enCurso: null,
    solicitudPreparada: null,
    preparacion: null,
    decisiones: conflicto ? soloOperador(estado.decisiones) : copiaDecisiones(estado.decisiones),
    error: {
      code,
      status: Number.isSafeInteger(error?.status) ? error.status : null,
      mensaje: typeof error?.message === 'string' && error.message.trim() ? error.message : MENSAJE_ERROR_PREPARACION,
    },
  }
}

// ── Ediciones humanas (siempre canal OPERADOR) ──
// Editar guarda la decisión del operador y levanta la marca de quitada de ese id.
export const editarDecisionPieV2 = (estado, id, decision) => ({
  ...estado,
  decisiones: { ...estado.decisiones, [exigirIdObservacion(id)]: { fuente: FUENTES_DECISION_PIE_V2.OPERADOR, decision: decisionContratoPieV2(decision) } },
  decisionesQuitadas: quitadas(estado).filter((quitada) => quitada !== id),
})
// Quitar (selector vaciado o incompleto) borra la decisión visible y marca el id como vaciado: no vuelve
// a mostrarse ni a valer la decisión que la preparación tenía detrás.
export const quitarDecisionPieV2 = (estado, id) => {
  const decisiones = { ...estado.decisiones }
  delete decisiones[exigirIdObservacion(id)]
  return { ...estado, decisiones, decisionesQuitadas: [...new Set([...quitadas(estado), id])].sort() }
}
// Acto explícito del operador: las precargas visibles pasan a ser decisiones suyas.
export const aceptarDecisionesPrecargadasPieV2 = (estado) => ({
  ...estado,
  decisiones: Object.fromEntries(Object.entries(estado.decisiones)
    .map(([id, entrada]) => [id, { fuente: FUENTES_DECISION_PIE_V2.OPERADOR, decision: decisionContratoPieV2(entrada.decision) }])),
})
export const elegirSeleccionTributariaPieV2 = (estado, id, seleccion) => ({
  ...estado,
  resolucionesTributarias: { ...estado.resolucionesTributarias, [exigirIdObservacion(id)]: seleccionContrato(seleccion) },
})
export const quitarSeleccionTributariaPieV2 = (estado, id) => {
  const resolucionesTributarias = { ...estado.resolucionesTributarias }
  delete resolucionesTributarias[exigirIdObservacion(id)]
  return { ...estado, resolucionesTributarias }
}
// Acto explícito del operador: las sugerencias locales de la configuración pasan a ser elecciones suyas.
export const aceptarSeleccionesSugeridasPieV2 = (estado) => {
  const resolucionesTributarias = { ...estado.resolucionesTributarias }
  for (const { id, tributoSesId, tributosRolesID } of estado.preparacion?.seleccionesTributariasSugeridas ?? []) {
    if (!Object.hasOwn(resolucionesTributarias, id)) resolucionesTributarias[exigirIdObservacion(id)] = seleccionContrato({ tributoSesId, tributosRolesID })
  }
  return { ...estado, resolucionesTributarias }
}

// Reapertura: las decisiones de un pie v2 VIGENTE (estadoPieV2 de GET /revision) fueron confirmadas por
// el operador, así que se cargan en el canal OPERADOR (nunca como PRECARGA). Su huella es histórica y
// no se conserva: la huella vigente sale siempre de una preparación nueva. Lo ya editado no se pisa.
export const hidratarDecisionesPersistidasPieV2 = (estado, estadoPersistido) => {
  if (estadoPersistido?.vigente !== true) return estado
  let resultado = estado
  for (const { id, decision } of estadoPersistido.decisiones.decisionesOperador) {
    // Lo ya editado o vaciado por el operador no se pisa.
    if (!Object.hasOwn(resultado.decisiones, id) && !decisionQuitadaPieV2(resultado, id)) resultado = editarDecisionPieV2(resultado, id, decision)
  }
  for (const { id, tributoSesId, tributosRolesID } of estadoPersistido.decisiones.resolucionesTributariasOperador) {
    if (!Object.hasOwn(resultado.resolucionesTributarias, id)) {
      resultado = elegirSeleccionTributariaPieV2(resultado, id, { tributoSesId, tributosRolesID })
    }
  }
  return resultado
}

// ── Confirmación (R2) ──
// El bloque `pieV2` sólo se arma sobre una combinación que el backend verificó en la ÚLTIMA preparación:
//   LISTA_PARA_CONFIRMAR + confirmable      decisiones visibles = las enviadas (todas del operador)
//   PROPUESTA_VERIFICADA + confirmableAlAceptar
//                                           decisiones visibles = las enviadas + las precargables
// y además: huella presente, sin ambigüedades, sin selecciones locales pendientes, toda observación con
// importe decidida (por el operador, una precarga o lo aprendido que el backend verificó) y los mismos
// insumos. aplicacionAutomatica.aplicable nunca sustituye la aceptación.
export const MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2 = Object.freeze({
  SIN_PREPARACION: 'SIN_PREPARACION',
  INSUMOS_CAMBIARON: 'INSUMOS_CAMBIARON',
  HUELLA_AUSENTE: 'HUELLA_AUSENTE',
  AMBIGUEDADES: 'AMBIGUEDADES',
  SELECCION_TRIBUTARIA_PENDIENTE: 'SELECCION_TRIBUTARIA_PENDIENTE',
  NO_CONFIRMABLE: 'NO_CONFIRMABLE',
  REQUIERE_REVERIFICACION: 'REQUIERE_REVERIFICACION',
  PENDIENTES_MATERIALES: 'PENDIENTES_MATERIALES',
  DECISIONES_QUITADAS: 'DECISIONES_QUITADAS',
})

const bloqueo = (motivo) => ({ puede: false, motivo, bloque: null })

export const evaluarConfirmacionPieV2 = (estado, { revision = undefined } = {}) => {
  const { preparacion, solicitudPreparada } = estado
  if (estado.estado !== ESTADOS_PIE_V2_REVIEW.LISTA || preparacion == null || solicitudPreparada == null) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.SIN_PREPARACION)
  }
  if (revision !== undefined && claveInsumosPieV2(revision) !== estado.claveInsumos) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.INSUMOS_CAMBIARON)
  }
  if (decisionesQuitadasPendientesPieV2(estado).length > 0) return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.DECISIONES_QUITADAS)
  if (typeof preparacion.huellaInsumos !== 'string' || !HUELLA.test(preparacion.huellaInsumos)) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.HUELLA_AUSENTE)
  }
  if (preparacion.ambiguedades.length > 0) return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.AMBIGUEDADES)
  if (preparacion.resolucionesTributariasPendientes.length > 0) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.SELECCION_TRIBUTARIA_PENDIENTE)
  }
  let esperadas
  if (preparacion.estado === 'LISTA_PARA_CONFIRMAR' && preparacion.confirmable === true) {
    esperadas = solicitudPreparada.decisiones
  } else if (preparacion.estado === 'PROPUESTA_VERIFICADA' && preparacion.confirmableAlAceptar === true) {
    esperadas = [...solicitudPreparada.decisiones, ...preparacion.decisionesPrecargables]
  } else {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.NO_CONFIRMABLE)
  }
  const visibles = decisionesVisiblesPieV2(estado).map(({ id, decision }) => ({ id, decision }))
  const esperadasCanonicas = esperadas.map(({ id, decision }) => ({ id, decision: decisionContratoPieV2(decision) })).sort(porId)
  if (canonico(visibles) !== canonico(esperadasCanonicas)
    || canonico(resolucionesTributariasOperadorPieV2(estado)) !== canonico(solicitudPreparada.resolucionesTributariasOperador)) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.REQUIERE_REVERIFICACION)
  }
  const decididas = new Set([
    ...visibles.map(({ id }) => id),
    ...preparacion.observaciones
      .filter(({ procedencia, decisionValida }) => procedencia === 'PERFIL_LOCAL' && decisionValida === true)
      .map(({ id }) => id),
  ])
  if (preparacion.observaciones.some(({ id, material }) => material && !decididas.has(id))) {
    return bloqueo(MOTIVOS_BLOQUEO_CONFIRMACION_PIE_V2.PENDIENTES_MATERIALES)
  }
  return {
    puede: true,
    motivo: null,
    // Todo lo visible entra por el canal del operador: la confirmación es la aceptación humana. Lo
    // aprendido no viaja como decisión: viaja la referencia del perfil que el operador vio.
    bloque: {
      huellaInsumos: preparacion.huellaInsumos,
      decisiones: visibles,
      resolucionesTributariasOperador: structuredClone(solicitudPreparada.resolucionesTributariasOperador),
      perfil: preparacion.perfil?.referencia == null ? null : { ...preparacion.perfil.referencia },
    },
  }
}

export const construirBloqueConfirmacionPieV2 = (estado, opciones = {}) => {
  const evaluacion = evaluarConfirmacionPieV2(estado, opciones)
  if (!evaluacion.puede) throw new PieV2ReviewStateError(`El pie v2 no puede confirmarse (${evaluacion.motivo})`)
  return evaluacion.bloque
}

// Payload completo de confirmar-revision por el camino v2: la MISMA `revision` de la preparación más
// `pieV2`. Con `revisionActual`, exige que los insumos no hayan cambiado.
export const construirPayloadConfirmacionPieV2 = (estado, { revisionActual = undefined } = {}) => {
  const pieV2 = construirBloqueConfirmacionPieV2(estado, { revision: revisionActual })
  return { ...structuredClone(estado.revision), pieV2 }
}

// El camino v2 sólo aplica con la capacidad del backend y un documento OCR v2; si no, Review sigue v1.
export const usaConfirmacionPieV2 = ({ capacidades, datos }) => capacidades?.confirmacionPieV2 === true
  && datos?.schemaVersion === 'compras_documento_v2'
