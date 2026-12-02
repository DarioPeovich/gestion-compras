// Infraestructura de cliente de la reserva exclusiva de trabajo por factura (el circuito operativo la usa; las pantallas históricas no).
//
// - Las credenciales (token + identidad de la pestaña) viven SÓLO EN MEMORIA de esta pestaña, mientras dura el circuito operativo (Preparación,
//   Revisión, ingreso). No se guardan en sessionStorage: una pestaña duplicada no hereda la identidad y debe adquirir su propia reserva (queda
//   bloqueada si la factura está en uso). Si se recarga la página, la pestaña libera al irse (`pagehide`) y vuelve a adquirir.
// - apiClient agrega X-Reserva-Token / X-Reserva-Instancia a cada petición que pertenece a una factura con reserva activa (ver cabeceraReserva).
// - El servidor decide el vencimiento (30 min de inactividad). Cada actividad real del operador renueva la reserva, con un límite de frecuencia.
// - Si la reserva se pierde (vencida o reemplazada), la pestaña deja de poder editar: `editable` pasa a false y nada se reintenta solo.

export const CODIGOS_RESERVA = Object.freeze({
  EN_USO: 'FACTURA_EN_USO',
  VENCIDA: 'RESERVA_VENCIDA',
  INVALIDA: 'RESERVA_INVALIDA',
  REQUERIDA: 'RESERVA_REQUERIDA',
})
export const ESTADOS_RESERVA = Object.freeze({
  ADQUIRIENDO: 'ADQUIRIENDO',
  ACTIVA: 'ACTIVA',
  EN_USO: 'EN_USO', // otro operador la tiene: no se puede editar
  PERDIDA: 'PERDIDA', // la tuvo esta pestaña y la perdió: no se puede seguir editando
  ERROR: 'ERROR', // no se pudo determinar (red, servidor): no se edita hasta resolverlo
  LIBERADA: 'LIBERADA',
})

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SEGMENTO_DOCUMENTO = /^\/?(?:documentos-compras|laboratorio-ia\/documentos|laboratorio-2\/documentos|matching-operativo\/documentos)\/([0-9a-f-]{36})(?:[/?#]|$)/i
const nuevaInstancia = () => `pestana_${(globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32)}`

export class ReservaDocumentoClienteError extends Error {
  constructor(mensaje, { codigo = null, status = null, detalle = null } = {}) {
    super(mensaje)
    this.name = 'ReservaDocumentoClienteError'
    this.code = codigo
    this.status = status
    this.detalle = detalle
  }
}

const leerJson = async (response) => { try { return await response.json() } catch { return {} } }
const comoError = async (response) => {
  const cuerpo = await leerJson(response)
  const { error, code, ...resto } = cuerpo ?? {}
  const detalle = Object.fromEntries(Object.entries(resto).filter(([clave]) => clave !== 'ok'))
  return new ReservaDocumentoClienteError(error || 'No se pudo completar la operación de reserva', { codigo: code ?? null, status: response.status, detalle })
}

// Cliente HTTP de los cuatro endpoints (adquirir, renovar, estado, liberar). `api` es apiClient (inyectable).
export const crearClienteReservaDocumento = ({ api }) => {
  const ruta = (documentoId) => `/reservas-documento/${encodeURIComponent(documentoId)}`
  const json = { 'Content-Type': 'application/json' }
  const exigir = async (response) => { if (!response.ok) throw await comoError(response); return leerJson(response) }
  return {
    estado: async (documentoId) => (await exigir(await api(ruta(documentoId)))).reserva,
    adquirir: async (documentoId, { instanciaId, token = null }) => (await exigir(await api(ruta(documentoId), { method: 'POST', headers: json, body: JSON.stringify({ instanciaId, token }) }))).reserva,
    renovar: async (documentoId, { token, instanciaId }) => (await exigir(await api(`${ruta(documentoId)}/renovacion`, { method: 'PUT', headers: { 'X-Reserva-Token': token, 'X-Reserva-Instancia': instanciaId } }))).reserva,
    liberar: async (documentoId, { token, instanciaId }) => (await exigir(await api(`${ruta(documentoId)}/liberacion`, { method: 'POST', headers: json, body: JSON.stringify({ token, instanciaId }), keepalive: true }))).liberacion,
  }
}

// Registro de reservas de esta pestaña (en memoria). Una sola identidad de pestaña para todas las facturas.
export const crearRegistroReservas = ({
  cliente,
  ahora = () => Date.now(),
  instanciaId = nuevaInstancia(),
  // Mínimo entre renovaciones: la reserva vence a los 30 min; renovar cada 3 min como máximo sigue siendo muy conservador.
  intervaloMinimoRenovacionMs = 3 * 60 * 1000,
  // Temporizador del vencimiento local (inyectable para probar sin esperar): devuelve la función que lo cancela.
  programar = (accion, ms) => { const temporizador = setTimeout(accion, ms); temporizador.unref?.(); return () => clearTimeout(temporizador) },
} = {}) => {
  const reservas = new Map()
  const oyentes = new Set()
  const temporizadores = new Map()
  const adquisicionesEnCurso = new Map()
  const liberacionesEnCurso = new Map()
  // Último token que tuvo esta pestaña y ya liberó: una modificación tardía lo envía para que el servidor la RECHACE (en vez de salir sin token).
  const retiradas = new Map()
  const operacionesEnCurso = new Map() // modificaciones en vuelo por documento
  const porLiberar = new Set() // documentos abandonados que se liberan cuando terminan sus modificaciones
  const cancelarTemporizador = (documentoId) => { temporizadores.get(documentoId)?.(); temporizadores.delete(documentoId) }
  const notificar = (documentoId) => { for (const oyente of oyentes) { try { oyente(documentoId, reservas.get(documentoId) ?? null) } catch { /* un oyente no altera el registro */ } } }
  const cambiar = (documentoId, cambios) => {
    const nuevo = { ...(reservas.get(documentoId) ?? {}), documentoId, ...cambios }
    nuevo.editable = nuevo.estado === ESTADOS_RESERVA.ACTIVA
    if (!nuevo.editable) cancelarTemporizador(documentoId)
    reservas.set(documentoId, nuevo)
    notificar(documentoId)
    return nuevo
  }
  const perder = (documentoId, error) => cambiar(documentoId, {
    estado: error?.code === CODIGOS_RESERVA.EN_USO ? ESTADOS_RESERVA.EN_USO : ESTADOS_RESERVA.PERDIDA,
    titular: error?.detalle?.titular ?? reservas.get(documentoId)?.titular ?? null,
    adquiridaEn: error?.detalle?.adquiridaEn ?? reservas.get(documentoId)?.adquiridaEn ?? null,
    venceEn: error?.detalle?.venceEn ?? null,
    error: error?.message ?? null,
  })
  const esPerdida = (error) => [CODIGOS_RESERVA.VENCIDA, CODIGOS_RESERVA.INVALIDA, CODIGOS_RESERVA.EN_USO].includes(error?.code)
  // Vencimiento LOCAL del estado editable: se cuenta desde el momento en que la pestaña PIDIÓ la adquisición o renovación (nunca después), con la
  // duración que informa el servidor. Es conservador respecto del reloj del servidor y no depende de que los relojes coincidan. El backend sigue
  // siendo la autoridad: esto sólo evita seguir mostrando como editable una factura cuya reserva ya venció por inactividad.
  const vencimientoLocal = (reserva, inicio) => (Number.isFinite(reserva.vencimientoMs) ? inicio + reserva.vencimientoMs : Date.parse(reserva.venceEn))
  const verificarVencimiento = (documentoId) => {
    const actual = reservas.get(documentoId)
    if (actual?.estado === ESTADOS_RESERVA.ACTIVA && Number.isFinite(actual.venceLocalEn) && ahora() >= actual.venceLocalEn) {
      return perder(documentoId, { code: CODIGOS_RESERVA.VENCIDA, message: 'La reserva de la factura venció por inactividad' })
    }
    return actual ?? null
  }
  const aplicar = (documentoId, reserva, inicio) => {
    cancelarTemporizador(documentoId)
    retiradas.delete(documentoId)
    const venceLocalEn = vencimientoLocal(reserva, inicio)
    const aplicada = cambiar(documentoId, {
      estado: ESTADOS_RESERVA.ACTIVA,
      token: reserva.token,
      instanciaId: reserva.instanciaId,
      titular: reserva.titular,
      adquiridaEn: reserva.adquiridaEn,
      venceEn: reserva.venceEn,
      vencimientoMs: reserva.vencimientoMs ?? null,
      venceLocalEn,
      renovadaEnCliente: inicio,
      error: null,
    })
    if (Number.isFinite(venceLocalEn)) temporizadores.set(documentoId, programar(() => verificarVencimiento(documentoId), Math.max(venceLocalEn - ahora(), 0)))
    return aplicada
  }

  // Libera un documento abandonado, pero nunca mientras haya una adquisición o una modificación en curso (su resultado se perdería).
  const liberarSiCorresponde = (documentoId) => {
    if (!porLiberar.has(documentoId) || adquisicionesEnCurso.has(documentoId) || (operacionesEnCurso.get(documentoId) ?? 0) > 0) return
    porLiberar.delete(documentoId)
    registro.liberar(documentoId).catch(() => {}) // si no llega, la reserva vence sola
  }

  const registro = {
    instanciaId,
    obtener: (documentoId) => verificarVencimiento(documentoId),
    suscribir: (oyente) => { oyentes.add(oyente); return () => oyentes.delete(oyente) },

    // Adquiere (o reanuda con el mismo token) la reserva de la factura. Con la factura en uso por otro operador deja el estado EN_USO con el titular y el momento.
    // Una adquisición ya EN CURSO del mismo documento se reutiliza (misma promesa): dos pedidos simultáneos de la misma pestaña (p. ej. el montaje, la limpieza y el
    // remontaje de React StrictMode) saldrían sin token con la misma instancia y el segundo recibiría FACTURA_EN_USO contra la reserva recién obtenida por esta misma
    // pestaña. La reutilización es sólo dentro de esta instancia: otra pestaña u otro operador sigue siendo un competidor y recibe EN_USO del servidor.
    adquirir: (documentoId) => {
      if (!UUID.test(String(documentoId))) return Promise.reject(new TypeError('documentoId inválido'))
      porLiberar.delete(documentoId) // se volvió a la factura: ya no hay que soltarla
      const enCurso = adquisicionesEnCurso.get(documentoId)
      if (enCurso) return enCurso
      const promesa = (async () => {
        // Con una liberación en vuelo se espera a que termine: si no, la liberación podría borrar la reserva recién reanudada. Sin ella no hay
        // espera (ver el comentario siguiente: el estado ACTIVO no puede cambiar antes de las peticiones de la pantalla).
        const liberando = liberacionesEnCurso.get(documentoId)
        if (liberando) await liberando.catch(() => {})
        // Una reserva todavía ACTIVA (y no vencida) se revalida sin dejar de estarlo: las peticiones que salen mientras tanto (p. ej. la carga de la
        // pantalla siguiente del circuito) siguen llevando el token, que el servidor valida. Si la revalidación se rechaza o falla, se pierde la edición.
        const previa = verificarVencimiento(documentoId)
        if (previa?.estado !== ESTADOS_RESERVA.ACTIVA) cambiar(documentoId, { estado: ESTADOS_RESERVA.ADQUIRIENDO })
        const inicio = ahora()
        try {
          return aplicar(documentoId, await cliente.adquirir(documentoId, { instanciaId, token: previa?.token ?? null }), inicio)
        } catch (error) {
          if (error?.code === CODIGOS_RESERVA.EN_USO) return perder(documentoId, error)
          cambiar(documentoId, { estado: ESTADOS_RESERVA.ERROR, error: error?.message ?? 'No se pudo adquirir la reserva' })
          throw error
        }
      })().finally(() => { adquisicionesEnCurso.delete(documentoId); liberarSiCorresponde(documentoId) }) // al terminar (con éxito o con fallo) se puede volver a adquirir / reintentar
      adquisicionesEnCurso.set(documentoId, promesa)
      return promesa
    },

    // Renueva por actividad REAL del operador (eventos de interacción) o por una acción operativa explícita (`accion: true`, que ignora el límite de
    // frecuencia). El tráfico HTTP genérico NO renueva. Con el vencimiento local cumplido no se renueva: la pestaña pierde la edición. Con límite
    // de frecuencia, varias acciones seguidas generan una sola renovación.
    registrarActividad: async (documentoId, { accion = false } = {}) => {
      const actual = verificarVencimiento(documentoId)
      if (actual?.estado !== ESTADOS_RESERVA.ACTIVA) return actual ?? null
      if (!accion && ahora() - actual.renovadaEnCliente < intervaloMinimoRenovacionMs) return actual
      // Se marca antes de esperar la respuesta para que ráfagas de actividad no disparen renovaciones en paralelo.
      const inicio = ahora()
      cambiar(documentoId, { renovadaEnCliente: inicio })
      try {
        return aplicar(documentoId, await cliente.renovar(documentoId, { token: actual.token, instanciaId }), inicio)
      } catch (error) {
        // Vencida o reemplazada: se pierde el derecho a editar. Un error de red NO la da por perdida (el servidor decide), pero tampoco se oculta.
        if (esPerdida(error)) return perder(documentoId, error)
        return cambiar(documentoId, { error: error?.message ?? 'No se pudo renovar la reserva' })
      }
    },

    // Una respuesta del servidor que dice que la reserva ya no es válida (409 en cualquier mutación) también cierra la edición.
    notificarRespuesta: (documentoId, { status, codigo }) => {
      if (status === 409 && [CODIGOS_RESERVA.VENCIDA, CODIGOS_RESERVA.INVALIDA].includes(codigo) && reservas.get(documentoId)?.estado === ESTADOS_RESERVA.ACTIVA) {
        return perder(documentoId, { code: codigo, message: 'La reserva de la factura venció o fue reemplazada' })
      }
      return reservas.get(documentoId) ?? null
    },

    // Cancelación definitiva (o fin del circuito): libera en el servidor y olvida las credenciales. La edición se cierra ANTES de esperar al servidor.
    liberar: (documentoId) => {
      const enCurso = liberacionesEnCurso.get(documentoId)
      if (enCurso) return enCurso
      porLiberar.delete(documentoId)
      const actual = reservas.get(documentoId)
      if (actual?.token == null) { reservas.delete(documentoId); return Promise.resolve({ liberada: false }) }
      retiradas.set(documentoId, actual.token)
      cambiar(documentoId, { estado: ESTADOS_RESERVA.LIBERADA, token: null })
      const promesa = (async () => {
        try {
          return await cliente.liberar(documentoId, { token: actual.token, instanciaId })
        } finally {
          liberacionesEnCurso.delete(documentoId)
          if (reservas.get(documentoId)?.estado === ESTADOS_RESERVA.LIBERADA) { reservas.delete(documentoId); notificar(documentoId) }
        }
      })()
      liberacionesEnCurso.set(documentoId, promesa)
      return promesa
    },

    // El operador dejó de trabajar la factura: se libera ya, o apenas terminen la adquisición y las modificaciones en curso.
    abandonar: (documentoId) => {
      porLiberar.add(documentoId)
      liberarSiCorresponde(documentoId)
    },
    abandonada: (documentoId) => porLiberar.has(documentoId),

    // Marca una modificación en vuelo; devuelve la función que la da por terminada.
    iniciarOperacion: (documentoId) => {
      operacionesEnCurso.set(documentoId, (operacionesEnCurso.get(documentoId) ?? 0) + 1)
      let terminada = false
      return () => {
        if (terminada) return
        terminada = true
        const restantes = (operacionesEnCurso.get(documentoId) ?? 1) - 1
        if (restantes > 0) operacionesEnCurso.set(documentoId, restantes)
        else operacionesEnCurso.delete(documentoId)
        liberarSiCorresponde(documentoId)
      }
    },

    // Credenciales que esta pestaña tuvo y ya no son válidas (perdida, vencida, con error o liberada).
    credencialesPerdidas: (documentoId) => {
      const actual = verificarVencimiento(documentoId)
      if (actual?.estado === ESTADOS_RESERVA.ACTIVA) return null
      const token = actual?.token ?? retiradas.get(documentoId)
      return token == null ? null : { 'X-Reserva-Token': token, 'X-Reserva-Instancia': instanciaId }
    },

    // Al cerrar o recargar la pestaña: libera lo que esta pestaña tiene (mejor esfuerzo; si no llega, la reserva vence sola).
    liberarTodasAlSalir: () => Promise.allSettled([...reservas.values()].filter((r) => r.token != null).map((r) => cliente.liberar(r.documentoId, { token: r.token, instanciaId }))),

    // Cabeceras que apiClient debe agregar a una petición de esta factura (si la reserva está activa).
    cabeceras: (documentoId) => {
      const r = verificarVencimiento(documentoId)
      return r?.token != null && r.estado === ESTADOS_RESERVA.ACTIVA ? { 'X-Reserva-Token': r.token, 'X-Reserva-Instancia': instanciaId } : null
    },
  }
  return registro
}

// ── Integración con apiClient ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Documento al que pertenece una petición: por la ruta (/documentos-compras/:id, /laboratorio-ia/documentos/:id, /laboratorio-2/documentos/:id, /matching-operativo/documentos/:id) o,
// para registrar un comprobante, por el `documento_id` del cuerpo.
export const documentoIdDePeticion = (path, options = {}) => {
  const normalizada = String(path ?? '')
  const porRuta = SEGMENTO_DOCUMENTO.exec(normalizada)
  if (porRuta && UUID.test(porRuta[1])) return porRuta[1]
  if (/^\/?comprobantes\/registrar(?:[?#]|$)/.test(normalizada) && typeof options.body === 'string') {
    try {
      const id = JSON.parse(options.body)?.documento_id
      if (typeof id === 'string' && UUID.test(id)) return id
    } catch { /* cuerpo que no es JSON: no pertenece a una factura */ }
  }
  return null
}

// Integración de apiClient con el registro: agrega las credenciales a las peticiones de una factura con reserva activa y cierra la edición ante un 409
// de reserva vencida o reemplazada. NO renueva la reserva: el tráfico HTTP genérico (lecturas, reintentos, sondeos, respuestas tardías) no es actividad
// del operador. La renovación sólo la origina la actividad real (eventos de interacción en el hook) o una acción operativa explícita
// (`registro.registrarActividad(id, { accion: true })`).
// Una modificación de una factura cuya reserva esta pestaña PERDIÓ viaja con las credenciales viejas: el servidor la rechaza siempre, esté o no
// activada la exigencia global (que sólo gobierna a las peticiones sin token).
const METODOS_DE_LECTURA = new Set(['GET', 'HEAD', 'OPTIONS'])
const esModificacion = (options) => !METODOS_DE_LECTURA.has(String(options?.method ?? 'GET').toUpperCase())

export const crearIntegracionApiClient = (registro) => ({
  cabeceras: (path, options) => {
    const documentoId = documentoIdDePeticion(path, options)
    if (documentoId == null) return null
    return registro.cabeceras(documentoId) ?? (esModificacion(options) ? registro.credencialesPerdidas(documentoId) : null)
  },
  alIniciar: (path, options) => {
    const documentoId = documentoIdDePeticion(path, options)
    return documentoId == null || !esModificacion(options) ? null : registro.iniciarOperacion(documentoId)
  },
  alResponder: (path, options, response) => {
    if (response.status !== 409) return
    const documentoId = documentoIdDePeticion(path, options)
    if (documentoId == null) return
    response.clone().json().then((cuerpo) => registro.notificarRespuesta(documentoId, { status: 409, codigo: cuerpo?.code })).catch(() => {})
  },
})
