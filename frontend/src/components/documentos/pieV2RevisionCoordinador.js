import {
  ESTADOS_PIE_V2_REVIEW,
  aceptarDecisionesPrecargadasPieV2,
  claveInsumosPieV2,
  crearEstadoPieV2,
  decisionesPrecargadasPieV2,
  decisionesQuitadasPendientesPieV2,
  editarDecisionPieV2,
  elegirSeleccionTributariaPieV2,
  hidratarDecisionesPersistidasPieV2,
  iniciarPreparacionPieV2,
  invalidarPreparacionPieV2,
  quitarDecisionPieV2,
  quitarSeleccionTributariaPieV2,
  registrarFallaPieV2,
  registrarPreparacionPieV2,
  requiereReverificacionPieV2,
  sincronizarInsumosPieV2,
} from './pieV2ReviewState.js'

// Coordinador del ciclo de vida del pie v2 en Review (P7C-1), sin React: guarda el estado de
// pieV2ReviewState como fuente única, aplica sus transiciones públicas y notifica cada cambio. Las
// llamadas a POST /pie-v2/preparar pasan sólo por acá:
//   - una sola petición por combinación de insumos dentro de esta instancia (se deduplica por clave en
//     curso: un re-render o el doble efecto no duplican). Entre instancias independientes (otro
//     montaje) deduplica el transporte (prepararInterpretacionPieV2), no este coordinador;
//   - la primera de unos insumos usa SI_CORRESPONDE y las siguientes NO_CONSULTAR (lo decide
//     iniciarPreparacionPieV2); sólo un reintento explícito vuelve a consultar a la IA;
//   - «Interpretar con IA» (interpretarConIA) es la ÚNICA forma de pedir CONSULTAR: con un perfil
//     aprendido aplicado la IA nunca se consulta sola.
// `preparar(solicitud)` es el servicio (documentoId ya aplicado).

export const crearCoordinadorPieV2 = ({ preparar, alCambiar = () => {}, estadoInicial = crearEstadoPieV2() }) => {
  let estado = estadoInicial
  let enCurso = null // { clave, pedido, promesa }
  const fijar = (siguiente) => {
    if (siguiente !== estado) {
      estado = siguiente
      alCambiar(estado)
    }
    return estado
  }

  // No es async: devuelve la misma promesa en curso a quien la pida (identidad estable al deduplicar).
  // Tras un error o un conflicto de versión, sólo las acciones explícitas (Reintentar / Recargar).
  const bloqueado = () => [ESTADOS_PIE_V2_REVIEW.ERROR, ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION].includes(estado.estado)
  // Una decisión vaciada explícitamente (P7C-1D) impide estar «lista» aunque la preparación lo esté.
  const sinQuitadas = (actual) => decisionesQuitadasPendientesPieV2(actual).length === 0
  const listaPara = (clave) => estado.estado === ESTADOS_PIE_V2_REVIEW.LISTA && estado.claveInsumos === clave
    && estado.preparacion?.estado === 'LISTA_PARA_CONFIRMAR' && !requiereReverificacionPieV2(estado) && sinQuitadas(estado)
  // Con una preparación de estos insumos, una quitada con importe ya decide el resultado: no se pide nada.
  const quitadasBloquean = (clave) => estado.preparacion != null && estado.claveInsumos === clave && !sinQuitadas(estado)

  const ejecutar = ({ revision, reintentarIA = false, consultarIA = false }) => {
    const clave = claveInsumosPieV2(revision)
    // Un pedido común se une a cualquiera en curso de los mismos insumos; uno explícito, sólo a otro igual.
    const pedido = consultarIA === true ? 'CONSULTAR' : reintentarIA === true ? 'REINTENTO' : null
    if (enCurso != null && enCurso.clave === clave && (pedido === null || enCurso.pedido === pedido)) return enCurso.promesa
    const { estado: cargando, secuencia, solicitud } = iniciarPreparacionPieV2(estado, { revision, reintentarIA, consultarIA })
    fijar(cargando)
    // La marca existe antes de llamar al servicio: una falla síncrona también la libera.
    const marca = { clave, pedido, promesa: null }
    enCurso = marca
    marca.promesa = (async () => {
      try {
        const preparacion = await preparar(solicitud)
        return fijar(registrarPreparacionPieV2(estado, { secuencia, preparacion }))
      } catch (error) {
        return fijar(registrarFallaPieV2(estado, { secuencia, error }))
      } finally {
        if (enCurso === marca) enCurso = null
      }
    })()
    return marca.promesa
  }

  return {
    estado: () => estado,

    // Reapertura: decisiones del vigente persistido como del operador (la huella histórica no se usa).
    hidratar: (estadoPersistido) => fijar(hidratarDecisionesPersistidasPieV2(estado, estadoPersistido)),
    reiniciar: (estadoPersistido = null) => {
      enCurso = null
      return fijar(hidratarDecisionesPersistidasPieV2(crearEstadoPieV2(), estadoPersistido))
    },

    // Al entrar en el paso (y en cada render mientras se está en él): prepara sólo si no hay una
    // preparación para estos insumos o si una edición humana posterior exige reverificar. Tras una
    // falla no reintenta solo: el reintento es explícito.
    asegurarPreparacion: (revision) => {
      const clave = claveInsumosPieV2(revision)
      if (enCurso?.clave === clave) return enCurso.promesa
      const mismaClave = estado.claveInsumos === clave
      if (mismaClave && [ESTADOS_PIE_V2_REVIEW.ERROR, ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION].includes(estado.estado)) return null
      if (mismaClave && estado.estado === ESTADOS_PIE_V2_REVIEW.LISTA && !requiereReverificacionPieV2(estado)) return null
      return ejecutar({ revision })
    },

    // «Siguiente»: acepta como del operador las precargas visibles (y conserva sus correcciones),
    // reverifica sin IA y devuelve true sólo si el backend responde LISTA_PARA_CONFIRMAR. En ERROR o
    // CONFLICTO_VERSION (también si la petición en curso termina así) no pide nada y devuelve false.
    // Con una decisión vaciada explícitamente en una observación con importe tampoco: devuelve false sin
    // una reverificación inútil (y sin aceptar precargas).
    // `alAceptarPrecargas(cantidad)` se llama en el momento en que alguna precarga pasa a OPERADOR.
    aceptarYReverificar: async (revision, { alAceptarPrecargas = () => {} } = {}) => {
      const clave = claveInsumosPieV2(revision)
      if (listaPara(clave)) return true
      if (bloqueado() || quitadasBloquean(clave)) return false
      if (enCurso != null) {
        await enCurso.promesa
        if (bloqueado() || quitadasBloquean(clave)) return false
        if (listaPara(clave)) return true
      }
      const precargas = decisionesPrecargadasPieV2(estado).length
      fijar(aceptarDecisionesPrecargadasPieV2(estado))
      if (precargas > 0) alAceptarPrecargas(precargas)
      const final = await ejecutar({ revision })
      return final.estado === ESTADOS_PIE_V2_REVIEW.LISTA && final.preparacion?.estado === 'LISTA_PARA_CONFIRMAR' && sinQuitadas(final)
    },

    // Reintento explícito tras una falla (vuelve a consultar a la IA si corresponde). Ante un conflicto
    // de versión no hay reintento: sólo recargar la revisión.
    reintentar: (revision) => (estado.estado === ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION ? null : ejecutar({ revision, reintentarIA: true })),

    // «Interpretar con IA» (acción explícita): la IA recibe sólo el residuo; lo del operador y lo aprendido
    // siguen fijos. Sin efecto ante un conflicto de versión.
    interpretarConIA: (revision) => (estado.estado === ESTADOS_PIE_V2_REVIEW.CONFLICTO_VERSION ? null : ejecutar({ revision, consultarIA: true })),

    // Cambio de insumos anteriores del Wizard: la preparación y las precargas dejan de valer.
    sincronizar: (revision) => fijar(sincronizarInsumosPieV2(estado, revision)),
    invalidar: () => {
      enCurso = null
      return fijar(invalidarPreparacionPieV2(estado))
    },

    // Ediciones humanas (canal OPERADOR). Quitar es también una decisión humana: un selector vaciado o
    // incompleto no conserva la decisión ni la selección anterior (la decisión queda marcada como
    // quitada hasta que el operador vuelva a elegir).
    editarDecision: (id, decision) => fijar(editarDecisionPieV2(estado, id, decision)),
    quitarDecision: (id) => fijar(quitarDecisionPieV2(estado, id)),
    elegirSeleccionTributaria: (id, seleccion) => fijar(elegirSeleccionTributariaPieV2(estado, id, seleccion)),
    quitarSeleccionTributaria: (id) => fijar(quitarSeleccionTributariaPieV2(estado, id)),
  }
}
