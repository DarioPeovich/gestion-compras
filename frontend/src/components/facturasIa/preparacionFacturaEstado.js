// Preparación de factura (circuito operativo): derivados de PRESENTACIÓN a partir de lo que informa el servidor. No decide ningún gate ni recalcula
// economía: el servidor (reconciliación, confirmación por factura y gate previo a Terra) y `prepararLabo2` son las autoridades. Un renglón sólo se
// muestra GUARDADO cuando HFSQL (fuente de verdad) respalda la vinculación: la reconciliación la encuentra en SES, o el servidor la acaba de confirmar tras
// verificarla en HFSQL. Una confirmación histórica vigente NO alcanza por sí sola (puede ser un matching previo sin relación en SES); PostgreSQL es sólo un
// acelerador que propone candidatos. Todo lo demás es pendiente, en curso o con error.
// El PackCompra NO interviene en este circuito (decisión del 27/11/2026): no se pide al operador ni se muestra.
//
// Archivo nuevo, deliberadamente separado de las pantallas históricas (Labo2Page, Labo2ReviewPage), que se conservan íntegras.

export const ESTADOS_FILA = Object.freeze({
  NO_APLICA: 'NO_APLICA', // concepto no comercial: no exige artículo
  GUARDADO: 'GUARDADO', // la vinculación está respaldada por HFSQL (reconciliación o confirmación verificada del servidor)
  GUARDANDO: 'GUARDANDO', // hay una operación en curso (o un guardado automático por empezar)
  VERIFICANDO: 'VERIFICANDO', // se está contrastando PostgreSQL con HFSQL
  PENDIENTE: 'PENDIENTE', // requiere al operador
  ERROR: 'ERROR', // la última operación falló (se conserva lo ya guardado en el servidor)
  DESCONOCIDO: 'DESCONOCIDO', // no se pudo verificar el estado real: bloqueado hasta reintentar
})

export const FILTROS_RENGLONES = Object.freeze({ TODOS: 'TODOS', PENDIENTES: 'PENDIENTES' })

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

// Artículo confirmado por el operador para la factura (matching) con la evidencia del renglón vigente. Es una condición NECESARIA pero no suficiente para
// mostrar GUARDADO: además HFSQL debe respaldarlo (ver `construirFilas`). El `estado` del almacén se refiere a la presentación (UNIDAD / PACK), un dato que
// este circuito no usa.
export const registroConfirmado = (registro) => (
  registro?.matchingCorrecto === true && registro.vigencia?.vigente === true && enteroPositivo(registro.articuloSesId)
)

export const esConcepto = (renglon) => renglon?.tipoLinea === 'CONCEPTO'

const ESTADO_LINEA_VACIO = Object.freeze({ ocupado: false, desconocido: false, error: '' })
const lineaDe = (estado, numeroLinea) => {
  const linea = estado?.lineas?.[numeroLinea] ?? ESTADO_LINEA_VACIO
  const desconocido = linea.desconocido === true || estado?.cargaFallida === true
  return { ocupado: linea.ocupado === true, desconocido, error: linea.error || (estado?.cargaFallida ? estado.errorCarga : '') }
}

// Una fila por renglón documental, en el orden y con la numeración del comprobante.
//  - `sincronizacion`: estado del sincronizador (registros por factura y operaciones por renglón).
//  - `reconciliaciones[n]`: { cargando } | { error } | { datos } (respuesta del servidor para ese renglón).
//  - `resultados[n]`: último resultado de confirmación que dejó el renglón PENDIENTE (motivo, conflicto…).
//  - `verificados[n]`: artículo que el servidor confirmó en esta sesión (HFSQL → aprendizaje → factura, todo verificado) para ese renglón.
export const construirFilas = ({ matching = [], sincronizacion, reconciliaciones = {}, resultados = {}, verificados = {} }) => matching.map((renglon) => {
  const base = {
    numeroLinea: renglon.numeroLinea,
    codigo: renglon.codigoProveedor ?? null,
    descripcion: renglon.descripcion ?? null,
    cantidad: renglon.cantidad ?? null,
    esConcepto: esConcepto(renglon),
    articuloId: null,
    sugerencia: null,
    candidatos: [],
    motivo: null,
    error: '',
    conflicto: null,
  }
  if (base.esConcepto) return { ...base, estado: ESTADOS_FILA.NO_APLICA }
  const linea = lineaDe(sincronizacion, renglon.numeroLinea)
  const registro = sincronizacion?.registros?.[renglon.numeroLinea] ?? null
  const resultado = resultados[renglon.numeroLinea] ?? null
  const reconciliacion = reconciliaciones[renglon.numeroLinea] ?? null
  if (linea.desconocido) return { ...base, estado: ESTADOS_FILA.DESCONOCIDO, error: linea.error }
  // GUARDADO exige confirmación vigente Y respaldo de HFSQL: la reconciliación la encuentra RESUELTA con el mismo artículo, o el servidor la confirmó ahora.
  // Un error o una lectura en curso nunca cuentan como verificadas.
  const respaldada = reconciliacion?.datos?.estado === 'RESUELTO' && reconciliacion.datos.articuloId === registro?.articuloSesId
  const guardado = registroConfirmado(registro) && (respaldada || verificados[renglon.numeroLinea] === registro.articuloSesId)
  const conRegistro = guardado ? { articuloId: registro.articuloSesId } : {}
  if (linea.ocupado) return { ...base, ...conRegistro, estado: ESTADOS_FILA.GUARDANDO }
  if (guardado && resultado == null) return { ...base, ...conRegistro, estado: ESTADOS_FILA.GUARDADO }
  if (resultado != null) {
    return {
      ...base, ...conRegistro, estado: resultado.estado === 'ERROR' ? ESTADOS_FILA.ERROR : ESTADOS_FILA.PENDIENTE, motivo: resultado.motivo ?? null, error: resultado.error ?? linea.error, conflicto: resultado.conflicto ?? null,
      requiereAutorizacion: resultado.requiereAutorizacion === true, articuloIntento: resultado.articuloId ?? null,
    }
  }
  if (linea.error) return { ...base, estado: ESTADOS_FILA.ERROR, error: linea.error }
  if (reconciliacion == null || reconciliacion.cargando) return { ...base, estado: ESTADOS_FILA.VERIFICANDO }
  if (reconciliacion.error) return { ...base, estado: ESTADOS_FILA.ERROR, error: reconciliacion.error, reintentable: true }
  const datos = reconciliacion.datos
  const confirmadoPrevio = registroConfirmado(registro) ? registro.articuloSesId : null
  // RESUELTO: HFSQL ya respalda el artículo; el guardado es automático (el servidor completa sólo lo que falta).
  if (datos.estado === 'RESUELTO') return { ...base, estado: ESTADOS_FILA.GUARDANDO, articuloId: datos.articuloId, autoGuardar: true }
  return {
    ...base,
    estado: ESTADOS_FILA.PENDIENTE,
    // Candidato pendiente de confirmación: el artículo que propone la reconciliación (aprendizaje o HFSQL) o, si no hay, el confirmado antes en esta factura.
    sugerencia: datos.articuloId != null
      ? { articuloId: datos.articuloId, origen: datos.origen, estado: datos.estado, relacionExiste: datos.relacion?.existe === true }
      : confirmadoPrevio == null ? null : { articuloId: confirmadoPrevio, origen: 'CONFIRMACION_PREVIA', estado: 'CANDIDATO', relacionExiste: false },
    candidatos: Array.isArray(datos.candidatos) ? datos.candidatos : [],
    motivo: datos.motivo ?? datos.origen ?? null,
    error: datos.error ?? '',
  }
})

export const resumirFilas = (filas) => {
  const requeridas = filas.filter((fila) => !fila.esConcepto)
  const resueltas = requeridas.filter((fila) => fila.estado === ESTADOS_FILA.GUARDADO)
  return { requeridos: requeridas.length, resueltos: resueltas.length, pendientes: requeridas.length - resueltas.length }
}

export const filtrarFilas = (filas, filtro) => (
  filtro === FILTROS_RENGLONES.PENDIENTES ? filas.filter((fila) => !fila.esConcepto && fila.estado !== ESTADOS_FILA.GUARDADO) : filas
)

// Siguiente renglón que necesita al operador, respetando el orden documental; null si no hay.
export const siguientePendiente = (filas, despuesDe = 0) => {
  const requierenOperador = (fila) => fila.estado === ESTADOS_FILA.PENDIENTE || fila.estado === ESTADOS_FILA.ERROR
  return filas.find((fila) => fila.numeroLinea > despuesDe && requierenOperador(fila)) ?? filas.find(requierenOperador) ?? null
}

// Renglones que el guardado automático debe confirmar: RESUELTOS por HFSQL, sin confirmación vigente y sin operación en curso.
export const filasParaGuardadoAutomatico = (filas, intentados = new Set()) => filas
  .filter((fila) => fila.autoGuardar === true && !intentados.has(fila.numeroLinea))
  .map((fila) => ({ numeroLinea: fila.numeroLinea, articuloId: fila.articuloId }))

// «Procesar factura» sólo se habilita con la reserva vigente, el estado verificado, ninguna operación pendiente, todos los renglones obligatorios
// guardados y `prepararLabo2` (autoridad) informando preparada. El gate real lo vuelve a aplicar el servidor.
export const motivoProcesarDeshabilitado = ({ editable, cargado, filas, preparacion, procesando, procesada = false }) => {
  if (procesando) return 'La factura se está procesando.'
  if (procesada) return 'La factura ya fue procesada.'
  if (!editable) return 'No tenés la reserva de esta factura.'
  if (!cargado) return 'Se están cargando los renglones.'
  if (filas.some((fila) => fila.estado === ESTADOS_FILA.GUARDANDO || fila.estado === ESTADOS_FILA.VERIFICANDO)) return 'Hay renglones en proceso.'
  if (filas.some((fila) => fila.estado === ESTADOS_FILA.DESCONOCIDO)) return 'Hay renglones sin verificar.'
  const { requeridos, pendientes } = resumirFilas(filas)
  if (requeridos === 0) return 'La factura no tiene renglones para vincular.'
  if (pendientes > 0) return `Faltan ${pendientes} renglón(es) por resolver.`
  if (preparacion?.cargando) return 'Verificando la entrada…'
  if (preparacion?.datos?.preparada !== true) return preparacion?.error || 'La entrada de la factura todavía no está lista.'
  return null
}

// ── Código de barras del artículo (maestro SES) ─────────────────────────────────────────────────────────────────────────────────────────
// Es un dato del artículo, independiente del renglón: no cambia su estado, no cuenta para «Procesar factura» ni viaja a la IA.
export const LONGITUD_MAXIMA_CODIGO_BARRAS = 15

// `cod_barras` de la ficha viva: '' = el artículo no tiene; undefined = no se sabe (no se ofrece cargarlo).
export const codigoBarrasDeFicha = (ficha) => (typeof ficha?.cod_barras === 'string' ? ficha.cod_barras.trim() : undefined)

export const errorCodigoBarras = (codigo) => {
  if (codigo === '') return 'Ingresá el código de barras.'
  if (codigo.length > LONGITUD_MAXIMA_CODIGO_BARRAS) return `Código de barras inválido: admite hasta ${LONGITUD_MAXIMA_CODIGO_BARRAS} caracteres.`
  return ''
}

// Qué se muestra debajo del artículo: el código existente; el campo, sólo con el renglón GUARDADO y sin código; o nada.
export const vistaCodigoBarras = (fila, articulo) => {
  if (fila.esConcepto || fila.articuloId == null || articulo?.codBarras === undefined) return null
  if (articulo.codBarras !== '') return { tipo: 'CODIGO', codigo: articulo.codBarras }
  return fila.estado === ESTADOS_FILA.GUARDADO ? { tipo: 'CAMPO' } : null
}

// Una incorporación: un solo POST por artículo a la vez (el mismo artículo puede estar en varios renglones). Si el servidor no confirma el alta
// se relee la ficha: puede haberse aplicado igual, o el artículo puede tener ya otro código. Nunca reenvía por su cuenta.
export const crearIncorporadorCodigoBarras = ({ incorporar, releerCodigo, alCambiar }) => {
  const enCurso = new Set()
  return async (articuloId, ingresado) => {
    const codigoBarras = String(ingresado ?? '').trim()
    const invalido = errorCodigoBarras(codigoBarras)
    if (invalido) { alCambiar(articuloId, { guardando: false, error: invalido }); return false }
    if (enCurso.has(articuloId)) return false
    enCurso.add(articuloId)
    alCambiar(articuloId, { guardando: true, error: '' })
    try {
      let resultado
      try {
        resultado = await incorporar({ articuloId, codigoBarras })
      } catch (causa) {
        resultado = { estado: 'ERROR', error: causa?.message || 'No se pudo guardar el código de barras.' }
      }
      if (resultado?.estado === 'INCORPORADO') {
        alCambiar(articuloId, { guardando: false, error: '' }, codigoBarras)
        return true
      }
      let actual
      try { actual = await releerCodigo(articuloId) } catch { actual = undefined }
      if (actual === codigoBarras) {
        alCambiar(articuloId, { guardando: false, error: '' }, actual)
        return true
      }
      const propietario = resultado?.estado === 'CONFLICTO' ? resultado.propietario : null
      const error = propietario?.articuloId != null
        ? `${resultado.error}: ${propietario.descripcion ?? 'Sin descripción'} · SES ${propietario.articuloId}`
        : resultado?.error || 'No se pudo guardar el código de barras.'
      alCambiar(articuloId, { guardando: false, error }, actual || undefined)
      return false
    } finally {
      enCurso.delete(articuloId)
    }
  }
}

// Guarda contra el reprocesamiento accidental: una sola invocación en curso y ninguna después de un procesamiento exitoso (la interpretación ya quedó
// guardada). Tras un fallo se libera, así que el operador puede reintentar. La guarda es independiente del botón: protege también ante dobles clics,
// Enter repetido o cualquier otra invocación programática.
export const crearGuardaProcesar = (ejecutar) => {
  let enCurso = false
  let exitoso = false
  const guarda = async (...argumentos) => {
    if (enCurso || exitoso) return null
    enCurso = true
    try {
      const resultado = await ejecutar(...argumentos)
      exitoso = true
      return resultado
    } finally {
      enCurso = false
    }
  }
  guarda.procesada = () => exitoso
  return guarda
}

// Sólo una ejecución terminada, guardada y estructuralmente válida habilita la Revisión.
export const exigirEjecucionUtilizable = (resultado) => {
  const utilizable = resultado?.estado === 'COMPLETADA' && resultado.guardada === true
    && resultado.estructura?.valida === true && resultado.estructura?.cobertura?.completa === true
  if (!utilizable) throw new Error('La interpretación no quedó completa, guardada y válida: no se puede revisar. Volvé a procesar la factura.')
  return resultado
}

// Vigencia de la interpretación ya guardada frente a las asociaciones actuales (la decide el servidor).
export const VIGENCIA = Object.freeze({ VERIFICANDO: 'VERIFICANDO', VIGENTE: 'VIGENTE', SIN_EJECUCION: 'SIN_EJECUCION', DESCONOCIDA: 'DESCONOCIDA' })
// Un rechazo del servidor (4xx con código) significa que no hay una interpretación utilizable; una falla de red o del servidor no permite saberlo.
export const vigenciaDeError = (error) => (error?.status >= 400 && error.status < 500 && error.code != null ? VIGENCIA.SIN_EJECUCION : VIGENCIA.DESCONOCIDA)
// Cambia sólo cuando cambia una asociación guardada (incorporar un código de barras no la altera).
export const huellaAsociaciones = (registros) => JSON.stringify(Object.values(registros ?? {})
  .map((registro) => [registro.numeroLinea, registro.articuloSesId ?? null]).sort((a, b) => a[0] - b[0]))

// Tiempo transcurrido real, mm:ss (sin porcentajes ni estimaciones).
export const formatearTranscurrido = (ms) => {
  const segundos = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  return `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`
}

export const ETIQUETAS_ORIGEN = Object.freeze({
  HFSQL: 'Relación vigente en SES',
  HFSQL_Y_APRENDIZAJE: 'Relación vigente en SES',
  HFSQL_PREVALECE_SOBRE_APRENDIZAJE: 'Relación vigente en SES',
  APRENDIZAJE_DESCRIPCION: 'Usado antes con esta descripción',
  APRENDIZAJE_NO_RESPALDADO_POR_HFSQL: 'Usado antes con este código (sin relación vigente en SES)',
  CONFIRMACION_PREVIA: 'Confirmado antes en esta factura (sin relación vigente en SES)',
})

export const MENSAJES_MOTIVO = Object.freeze({
  HFSQL_MULTIPLE: 'ARTÍCULOS POSIBLES A ASOCIAR',
  HFSQL_LECTURAS_INCOMPATIBLES: 'Los datos de SES no son consistentes para este código: verificá o elegí el artículo.',
  HFSQL_NO_VERIFICABLE: 'No se pudo verificar contra SES. Reintentá.',
  CONFLICTO_CODIGO: 'El código de proveedor pertenece a otro artículo.',
  DUPLICADOS_HISTORICOS: 'El código está asignado a varios artículos en SES. Debe resolverse en SES; acá no se puede reasignar.',
  RECHAZADA_POR_WEBDEV: 'SES rechazó la actualización.',
  RESULTADO_INCIERTO: 'No se pudo confirmar el resultado en SES. Reintentá.',
  NO_APLICADA: 'SES no aplicó el cambio. Reintentá.',
  ERROR_APRENDIZAJE: 'Se guardó en SES, pero falló el aprendizaje local. Reintentá.',
  ERROR_FACTURA: 'Se guardó en SES, pero falló el registro de la factura. Reintentá.',
})

// API que el sincronizador por renglón usa en este circuito. `guardar` confirma el renglón en el servidor (HFSQL → aprendizaje → factura). Un resultado
// que NO es GUARDADO (conflicto de código, fallo parcial…) se conserva con su motivo y se informa como error: el sincronizador reconcilia
// por lectura y el renglón queda pendiente. Nada se da por guardado sin que el servidor lo confirme.
export const crearApiSincronizacion = ({ obtener, confirmar, registrarResultado, limpiarResultado, registrarVerificado = () => {} }) => ({
  obtener,
  guardar: async (documentoId, numeroLinea, decision) => {
    let resultado
    try {
      resultado = await confirmar(documentoId, numeroLinea, decision)
    } catch (error) {
      // Error de red o del servidor: se conserva el intento (el artículo) para que el operador reintente sin volver a elegir.
      registrarResultado(numeroLinea, { estado: 'ERROR', error: error?.message || 'No se pudo guardar el renglón.', articuloId: decision.articuloId })
      throw error
    }
    if (resultado?.estado === 'GUARDADO') {
      registrarVerificado(numeroLinea, decision.articuloId) // el servidor verificó HFSQL: el estado Guardado se conserva sin volver a reconciliar
      limpiarResultado(numeroLinea)
      return resultado
    }
    registrarResultado(numeroLinea, { ...resultado, articuloId: decision.articuloId })
    throw new Error(resultado?.error || 'El renglón quedó pendiente.')
  },
  cambiarArticulo: async () => ({}),
})
