const ORIGENES_MAPPING_APRENDIDO = new Set([
  'CODIGO_PROVEEDOR',
  'DESCRIPCION_APRENDIDA',
])

export const MAESTRO_ARTICULO_PROVEEDOR_ESTADOS = Object.freeze({
  IDLE: 'IDLE',
  CARGANDO: 'CARGANDO',
  CARGADO: 'CARGADO',
  ERROR: 'ERROR',
})

export const COMPARACION_CODIGO_PROVEEDOR_ESTADOS = Object.freeze({
  SIN_CODIGO_DOCUMENTO: 'SIN_CODIGO_DOCUMENTO',
  COINCIDE: 'COINCIDE',
  DIFERENTE: 'DIFERENTE',
  RELACION_INEXISTENTE: 'RELACION_INEXISTENTE',
  MAESTRO_SIN_CODIGO: 'MAESTRO_SIN_CODIGO',
  MAESTRO_NO_DISPONIBLE: 'MAESTRO_NO_DISPONIBLE',
})

export const crearEstadoActualizacionArticuloProveedor = () => ({
  actualizarCodigoProveedor: false,
})

export const RESOLUCION_CANTIDAD_ORIGENES = Object.freeze({
  DOCUMENTO_PERSISTIDO: 'DOCUMENTO_PERSISTIDO',
  DEFAULT_PROVEEDOR: 'DEFAULT_PROVEEDOR',
  OPERADOR: 'OPERADOR',
})

export const cantidadSesValida = (valor) => {
  if (typeof valor !== 'string') return false
  const coincidencia = /^(\d+)(?:\.(\d{1,6}))?$/.exec(valor.trim())
  if (!coincidencia || !/[1-9]/.test(valor)) return false
  return (coincidencia[1].replace(/^0+/, '') || '0').length <= 8
}

export const packCompraMaestroValido = (linea) => (
  linea.maestroArticuloProveedor?.relacionExiste === true
  && cantidadSesValida(String(linea.maestroArticuloProveedor.packCompra ?? ''))
)

export const obtenerPackCompraEfectivo = (linea) => {
  const decision = linea.actualizacionArticuloProveedor
  if (decision?.usarPackCompra === true) {
    return cantidadSesValida(decision.packCompra) ? decision.packCompra : null
  }
  return packCompraMaestroValido(linea) ? linea.maestroArticuloProveedor.packCompra : null
}

export const entradaEvaluacionCantidad = (linea, estadoLinea, semanticaCantidad) => ({
  cantidadDocumental: linea.extraido.cantidad,
  semanticaCantidad,
  packVenta: estadoLinea.maestroArticuloProveedor.packCantidad,
  packCompra: obtenerPackCompraEfectivo(estadoLinea),
  // El operador aporta el dato operacional faltante, sin crear una relación maestra.
  relacionProveedorDisponible: estadoLinea.maestroArticuloProveedor.relacionExiste === true
    || (estadoLinea.actualizacionArticuloProveedor.usarPackCompra === true
      && obtenerPackCompraEfectivo(estadoLinea) != null),
})

export const editarPackCompra = (linea, packCompra) => {
  const mismaDecision = decimalComparable(packCompra)
    === decimalComparable(linea.actualizacionArticuloProveedor.packCompra)
  const decisionExplicita = mismaDecision && linea.packCompraDecisionExplicita === true
  return {
    ...linea,
    packCompraDecisionExplicita: decisionExplicita,
    actualizacionArticuloProveedor: {
      ...linea.actualizacionArticuloProveedor,
      packCompra,
      usarPackCompra: true,
      actualizarPackCompra: cantidadSesValida(packCompra)
        && (decisionExplicita
          ? linea.actualizacionArticuloProveedor.actualizarPackCompra === true
          : !packCompraMaestroValido(linea)
            || decimalComparable(packCompra) !== decimalComparable(linea.maestroArticuloProveedor.packCompra)),
    },
    resolucionCantidad: linea.resolucionCantidad?.origen === 'OPERADOR'
      ? linea.resolucionCantidad : null,
    evaluacionCantidadKey: null,
    evaluacionCantidadRequestId: null,
    evaluandoCantidad: false,
  }
}

export const establecerActualizacionPackCompra = (linea, guardar) => ({
  ...linea,
  packCompraDecisionExplicita: true,
  actualizacionArticuloProveedor: {
    ...linea.actualizacionArticuloProveedor,
    actualizarPackCompra: guardar === true
      && linea.actualizacionArticuloProveedor.usarPackCompra === true
      && cantidadSesValida(linea.actualizacionArticuloProveedor.packCompra),
  },
})

const decimalComparable = (valor) => {
  const [entera, fraccion = ''] = String(valor).trim().split('.')
  return `${entera.replace(/^0+/, '') || '0'}.${fraccion.replace(/0+$/, '')}`
}

const actualizacionProveedorParaPayload = (decision) => {
  const base = { actualizarCodigoProveedor: decision.actualizarCodigoProveedor === true }
  if (decision.usarPackCompra !== true || !cantidadSesValida(decision.packCompra)) return base
  const [entera, fraccion = ''] = decision.packCompra.trim().split('.')
  return {
    ...base,
    packCompra: `${entera.replace(/^0+/, '') || '0'}.${fraccion.padEnd(6, '0')}`,
    usarPackCompra: true,
    actualizarPackCompra: decision.actualizarPackCompra === true,
  }
}

export const puedeConfirmarCambiosRevision = ({
  revisionPersistida, semanticaCantidadModificada, cantidadSesModificada,
}) => !revisionPersistida || semanticaCantidadModificada || cantidadSesModificada

export const aplicarEvaluacionCantidad = (estadoLinea, resolucionCantidad, evaluacionKey) => {
  if (estadoLinea.resolucionCantidad?.estado === 'CONFIRMADA') return estadoLinea
  return {
    ...estadoLinea,
    resolucionCantidad,
    evaluacionCantidadKey: evaluacionKey,
    evaluandoCantidad: false,
    errorCantidad: '',
  }
}

export const editarCantidadSes = (estadoLinea, cantidadSesConfirmada) => ({
  ...estadoLinea,
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: estadoLinea.resolucionCantidad?.cantidadSesPropuesta ?? null,
    cantidadSesConfirmada,
    origen: 'OPERADOR',
    motivo: null,
  },
  evaluandoCantidad: false,
  errorCantidad: '',
})

const resolucionCantidadConfirmable = (resolucion) => {
  if (resolucion?.estado === 'PROPUESTA' && cantidadSesValida(resolucion.cantidadSesPropuesta)) {
    return {
      ...resolucion,
      estado: 'CONFIRMADA',
      cantidadSesConfirmada: resolucion.cantidadSesPropuesta,
    }
  }
  if (resolucion?.estado === 'CONFIRMADA' && cantidadSesValida(resolucion.cantidadSesConfirmada)) {
    return { ...resolucion }
  }
  return null
}

const semanticaCantidadValida = (valor) => ['UNIDADES', 'PACK'].includes(valor)

const crearResolucionCantidadInicial = (datos, proveedor) => {
  const persistida = datos.resolucionCantidadDocumento?.semanticaCantidad
  if (semanticaCantidadValida(persistida)) {
    return {
      semanticaCantidad: persistida,
      guardarComoDefaultProveedor: false,
      origen: RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    }
  }
  const proveedorDefault = proveedor?.semanticaCantidadDefault
  return semanticaCantidadValida(proveedorDefault)
    ? {
        semanticaCantidad: proveedorDefault,
        guardarComoDefaultProveedor: false,
        origen: RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR,
      }
    : null
}

export const seleccionarSemanticaCantidadLocal = (estado, semanticaCantidad) => ({
  ...estado,
  resolucionCantidadDocumento: {
    semanticaCantidad,
    guardarComoDefaultProveedor: false,
    origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  },
  lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
    numero,
    linea.resolucionCantidad?.estado === 'CONFIRMADA'
      ? linea
      : {
        ...linea,
        resolucionCantidad: null,
        evaluacionCantidadKey: null,
        evaluacionCantidadRequestId: null,
      },
  ])),
})

export const establecerRecordarSemanticaCantidadLocal = (estado, recordar) => ({
  ...estado,
  resolucionCantidadDocumento: estado.resolucionCantidadDocumento == null
    ? null
    : {
        ...estado.resolucionCantidadDocumento,
        guardarComoDefaultProveedor: recordar === true,
      },
})

export const continuarRevisionDocumentoCompras = async ({
  puedeContinuarIngreso,
  confirmarRevision,
  recargarRevision,
  navegarIngreso,
}) => {
  if (!puedeContinuarIngreso) {
    const resultado = await confirmarRevision()
    if (!resultado) return false
    if (resultado.listoParaRegistrar === false) {
      await recargarRevision()
      return false
    }
  }
  navegarIngreso()
  return true
}

export const reiniciarActualizacionArticuloProveedor = (estadoLinea) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  actualizacionArticuloProveedor: {
    ...estadoLinea.actualizacionArticuloProveedor,
    actualizarCodigoProveedor: false,
  },
})

const normalizarCodigoProveedorParaComparacion = (valor) => String(valor ?? '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toUpperCase()

export const compararCodigoProveedor = ({ codigoDocumento, maestroArticuloProveedor }) => {
  const documentoNormalizado = normalizarCodigoProveedorParaComparacion(codigoDocumento)
  if (!documentoNormalizado) return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.SIN_CODIGO_DOCUMENTO
  if (maestroArticuloProveedor?.estado !== MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE
  }
  if (typeof maestroArticuloProveedor.relacionExiste !== 'boolean') {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE
  }
  if (maestroArticuloProveedor.relacionExiste === false) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE
  }
  const maestroNormalizado = normalizarCodigoProveedorParaComparacion(
    maestroArticuloProveedor.codigoProveedor,
  )
  if (maestroArticuloProveedor.relacionExiste === true && !maestroNormalizado) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO
  }
  if (maestroArticuloProveedor.relacionExiste === true && documentoNormalizado === maestroNormalizado) {
    return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.COINCIDE
  }
  return COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE
}

export const permiteActualizarCodigoProveedor = (comparacion) => [
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO,
].includes(comparacion)

export const establecerActualizacionCodigoProveedor = (estadoLinea, actualizar) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: true,
  actualizacionArticuloProveedor: {
    ...estadoLinea.actualizacionArticuloProveedor,
    actualizarCodigoProveedor: actualizar === true,
  },
})

export const crearEstadoMaestroArticuloProveedor = (extras = {}) => ({
  estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.IDLE,
  proveedorId: null,
  articuloId: null,
  requestId: null,
  codigoProveedor: undefined,
  packCompra: undefined,
  packCantidad: undefined,
  relacionExiste: undefined,
  error: '',
  ...extras,
})

const claveMaestroArticuloProveedor = (proveedorId, articuloId) => (
  `${proveedorId}:${articuloId}`
)

export const normalizarFichaMaestraArticuloProveedor = (respuesta, articuloId) => {
  const contenido = respuesta?.data ?? respuesta
  const lista = Array.isArray(contenido) ? contenido : contenido ? [contenido] : []
  const coincidencias = lista.filter((articulo) => Number(articulo?.articulos_id) === Number(articuloId))
  if (coincidencias.length !== 1) throw new Error('La ficha SES del artículo no es única')
  return coincidencias[0]
}

export const crearLectorMaestroArticuloProveedor = (buscarPorId) => {
  const solicitudes = new Map()
  return {
    cargar: ({ proveedorId, articuloId }) => {
      const clave = claveMaestroArticuloProveedor(proveedorId, articuloId)
      if (!solicitudes.has(clave)) {
        solicitudes.set(clave, Promise.resolve(buscarPorId(articuloId, proveedorId))
          .then((respuesta) => normalizarFichaMaestraArticuloProveedor(respuesta, articuloId)))
      }
      return solicitudes.get(clave)
    },
    limpiar: () => solicitudes.clear(),
  }
}

export const iniciarCargaMaestroArticuloProveedor = (
  estadoLinea,
  proveedorId,
  articuloId,
  requestId,
  { conservarActualizacion = false } = {},
) => ({
  ...estadoLinea,
  actualizacionArticuloProveedor: conservarActualizacion
    || estadoLinea.codigoProveedorDecisionExplicita
    || estadoLinea.packCompraDecisionExplicita
    || estadoLinea.actualizacionArticuloProveedor?.usarPackCompra === true
    ? estadoLinea.actualizacionArticuloProveedor
    : crearEstadoActualizacionArticuloProveedor(),
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO,
    proveedorId,
    articuloId,
    requestId,
  }),
})

export const completarCargaMaestroArticuloProveedor = (
  estadoLinea,
  { proveedorId, articuloId, requestId, ficha, codigoDocumento },
) => {
  const maestro = estadoLinea.maestroArticuloProveedor
  if (
    maestro?.proveedorId !== proveedorId
    || maestro?.articuloId !== articuloId
    || maestro?.requestId !== requestId
  ) return estadoLinea
  const actualizado = {
    ...estadoLinea,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGADO,
      proveedorId,
      articuloId,
      requestId,
      codigoProveedor: ficha.artic_proveed_id,
      packCompra: ficha.pack_compra,
      packCantidad: ficha.pack_cantidad,
      relacionExiste: ficha.relacion_existe,
    }),
  }
  if (!estadoLinea.codigoProveedorDecisionExplicita && codigoDocumento !== undefined) {
    actualizado.actualizacionArticuloProveedor = {
      ...actualizado.actualizacionArticuloProveedor,
      actualizarCodigoProveedor: permiteActualizarCodigoProveedor(compararCodigoProveedor({
        codigoDocumento, maestroArticuloProveedor: actualizado.maestroArticuloProveedor,
      })),
    }
  }
  if (!estadoLinea.packCompraDecisionExplicita
    && actualizado.actualizacionArticuloProveedor.usarPackCompra === true) {
    const pack = actualizado.actualizacionArticuloProveedor.packCompra
    actualizado.actualizacionArticuloProveedor = {
      ...actualizado.actualizacionArticuloProveedor,
      actualizarPackCompra: cantidadSesValida(pack) && (!packCompraMaestroValido(actualizado)
        || decimalComparable(pack) !== decimalComparable(actualizado.maestroArticuloProveedor.packCompra)),
    }
  }
  return actualizado
}

export const fallarCargaMaestroArticuloProveedor = (
  estadoLinea,
  { proveedorId, articuloId, requestId, error },
) => {
  const maestro = estadoLinea.maestroArticuloProveedor
  if (
    maestro?.proveedorId !== proveedorId
    || maestro?.articuloId !== articuloId
    || maestro?.requestId !== requestId
  ) return estadoLinea
  return {
    ...estadoLinea,
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.ERROR,
      proveedorId,
      articuloId,
      requestId,
      error,
    }),
  }
}

export const esMappingAprendido = (sugerencia) => (
  ORIGENES_MAPPING_APRENDIDO.has(sugerencia?.origen)
)

const origenSeleccionPersistido = (origenMatch) => ({
  CODIGO_PROVEEDOR: 'MAPPING_EXISTENTE',
  DESCRIPCION_APRENDIDA: 'MAPPING_EXISTENTE',
  BUSQUEDA_APROXIMADA: 'FUZZY',
  SELECCION_OPERADOR: 'BUSQUEDA_MANUAL',
}[origenMatch] ?? null)

export const crearEstadoRevision = ({ datos, sugerencias }) => {
  const tipoSugerido = sugerencias.tipo?.tipo ?? null
  const proveedorSugerido = sugerencias.proveedor?.proveedor ?? null
  const tipoPersistido = datos.tipoDocumento?.estadoResolucion === 'RESUELTO'
    && datos.tipoDocumento.codigoSesResuelto != null
  const proveedorPersistido = datos.proveedorResuelto?.estado === 'RESUELTO'
    && datos.proveedorResuelto.proveedorId != null
  const tipoPersistidoCoincide = tipoPersistido
    && tipoSugerido?.descripAbrev === datos.tipoDocumento.codigoSesResuelto
  const proveedorPersistidoCoincide = proveedorPersistido
    && proveedorSugerido?.id === datos.proveedorResuelto.proveedorId

  return {
    datosDraft: structuredClone(datos),
    resolucionCantidadDocumento: crearResolucionCantidadInicial(datos, proveedorSugerido),
    tipo: {
      sugerencia: sugerencias.tipo ?? null,
      seleccionado: tipoSugerido,
      confirmado: tipoPersistidoCoincide,
      resolucionPersistidaInconsistente: tipoPersistido && !tipoPersistidoCoincide,
    },
    proveedor: {
      sugerencia: sugerencias.proveedor ?? null,
      seleccionado: proveedorSugerido,
      confirmado: proveedorPersistidoCoincide,
      resolucionPersistidaInconsistente: proveedorPersistido && !proveedorPersistidoCoincide,
    },
  lineas: Object.fromEntries(datos.lineas.map((linea) => {
    const sugerencia = sugerencias.lineas?.find(
      (item) => item.numeroLinea === linea.numeroLinea,
    )?.sugerencia ?? null
    const resolucionPersistida = linea.tipoLinea === 'ARTICULO'
      && linea.resolucionArticulo?.estado === 'RESUELTO'
      && Number.isSafeInteger(linea.resolucionArticulo.articuloId)
      && linea.resolucionArticulo.articuloId > 0
    const seleccionPersistida = resolucionPersistida
      ? {
          articuloId: linea.resolucionArticulo.articuloId,
          codigoSes: linea.resolucionArticulo.codigoSes,
          descripcion: linea.resolucionArticulo.descripcionSes,
        }
      : null
    const origenPersistido = resolucionPersistida
      ? origenSeleccionPersistido(linea.resolucionArticulo.origenMatch)
      : null
    const mappingAprendido = esMappingAprendido(sugerencia)
    return [linea.numeroLinea, {
      tipoLinea: linea.tipoLinea,
      sugerencia,
      candidatos: [],
      seleccionado: seleccionPersistida ?? sugerencia?.articulo ?? null,
      confirmado: linea.tipoLinea === 'CONCEPTO' || (resolucionPersistida && origenPersistido != null)
        || mappingAprendido,
      mappingAprendido: resolucionPersistida
        ? origenPersistido === 'MAPPING_EXISTENTE'
        : mappingAprendido,
      origenSeleccion: origenPersistido ?? (mappingAprendido ? 'MAPPING_EXISTENTE' : null),
      reemplazoMappingAceptado: false,
      cargando: false,
      solicitado: false,
      requestKey: null,
      error: '',
      buscandoManual: false,
      mostrarAlternativas: false,
      maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
      actualizacionArticuloProveedor: {
        ...linea.actualizacionArticuloProveedor,
        actualizarCodigoProveedor:
          linea.actualizacionArticuloProveedor?.actualizarCodigoProveedor === true,
      },
      codigoProveedorDecisionExplicita: Object.hasOwn(linea.actualizacionArticuloProveedor ?? {}, 'actualizarCodigoProveedor'),
      packCompraDecisionExplicita: Object.hasOwn(linea.actualizacionArticuloProveedor ?? {}, 'actualizarPackCompra'),
      resolucionCantidad: linea.resolucionCantidad ?? null,
      evaluacionCantidadKey: null,
      evaluacionCantidadRequestId: null,
      evaluandoCantidad: false,
      errorCantidad: '',
    }]
    })),
  }
}

export const seleccionarAsociacion = (estadoLinea, articulo, origenSeleccion = null) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  packCompraDecisionExplicita: false,
  seleccionado: articulo,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: articulo ? origenSeleccion : null,
  reemplazoMappingAceptado: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
  resolucionCantidad: estadoLinea.resolucionCantidad?.origen === 'OPERADOR'
    ? estadoLinea.resolucionCantidad
    : null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
})

export const confirmarAsociacion = (estadoLinea) => ({
  ...estadoLinea,
  confirmado: Boolean(estadoLinea.seleccionado),
})

export const cambiarTipoLocal = (estado) => ({
  ...estado,
  tipo: {
    ...estado.tipo,
    seleccionado: null,
    confirmado: false,
    resolucionPersistidaInconsistente: false,
  },
})

export const iniciarCambioProveedorLocal = (estado) => ({
  ...estado,
  proveedor: {
    ...estado.proveedor,
    confirmado: false,
    resolucionPersistidaInconsistente: false,
  },
})

export const incorporarCandidatos = (estadoLinea, candidatos) => ({
  ...estadoLinea,
  candidatos: candidatos.slice(0, 5),
})

export const cambiarProveedorLocal = (estado, proveedor) => {
  const origenCantidad = estado.resolucionCantidadDocumento?.origen
  const conservarCantidad = [
    RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  ].includes(origenCantidad)
  return {
    ...estado,
    resolucionCantidadDocumento: conservarCantidad
      ? {
          ...estado.resolucionCantidadDocumento,
          guardarComoDefaultProveedor: false,
        }
      : crearResolucionCantidadInicial({}, proveedor),
    proveedor: {
      sugerencia: null,
      seleccionado: proveedor,
      confirmado: false,
    },
    lineas: Object.fromEntries(Object.entries(estado.lineas).map(([numero, linea]) => [
      numero,
      {
        ...linea,
        sugerencia: null,
        candidatos: [],
        seleccionado: null,
        confirmado: linea.tipoLinea === 'CONCEPTO',
        mappingAprendido: false,
        origenSeleccion: null,
        reemplazoMappingAceptado: false,
        cargando: false,
        solicitado: false,
        requestKey: null,
        error: '',
        mostrarAlternativas: false,
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
        actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
        codigoProveedorDecisionExplicita: false,
        packCompraDecisionExplicita: false,
        resolucionCantidad: linea.resolucionCantidad?.origen === 'OPERADOR'
          ? linea.resolucionCantidad
          : null,
        evaluacionCantidadKey: null,
        evaluacionCantidadRequestId: null,
      },
    ])),
  }
}

export const cambiarArticuloLocal = (estadoLinea) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  packCompraDecisionExplicita: false,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: null,
  reemplazoMappingAceptado: false,
  mostrarAlternativas: true,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
  resolucionCantidad: estadoLinea.resolucionCantidad?.origen === 'OPERADOR'
    ? estadoLinea.resolucionCantidad
    : null,
  evaluacionCantidadKey: null,
  evaluacionCantidadRequestId: null,
})

export const aceptarReemplazoMapping = (estadoLinea) => ({
  ...estadoLinea,
  reemplazoMappingAceptado: true,
})

export const reservarConfirmacion = (control) => {
  if (control.current) return false
  control.current = true
  return true
}

export const liberarConfirmacion = (control) => {
  control.current = false
}

export class RevisionDocumentoComprasStateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'RevisionDocumentoComprasStateError'
  }
}

export const construirPayloadConfirmacion = ({ documento, estado, duplicado }) => {
  const progreso = calcularProgresoRevision(estado, duplicado)
  if (!progreso.completa) {
    throw new RevisionDocumentoComprasStateError('La revisión todavía no está completa')
  }
  const tipo = estado.tipo.seleccionado
  const proveedor = estado.proveedor.seleccionado
  if (!tipo?.id || !tipo?.descripAbrev || !proveedor?.id || !documento?.updatedAt) {
    throw new RevisionDocumentoComprasStateError('La revisión no conserva identidades SES válidas')
  }

  const payload = {
    updatedAt: documento.updatedAt,
    datos: estado.datosDraft,
    tipoConfirmado: {
      tipoId: tipo.id,
      codigoSes: tipo.descripAbrev,
    },
    proveedorConfirmado: {
      proveedorId: proveedor.id,
    },
    articulosConfirmados: estado.datosDraft.lineas
      .filter((linea) => linea.tipoLinea === 'ARTICULO')
      .map((linea) => {
        const confirmacion = estado.lineas[linea.numeroLinea]
        if (
          !confirmacion?.confirmado
          || !confirmacion.seleccionado?.articuloId
          || !['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL'].includes(confirmacion.origenSeleccion)
        ) {
          throw new RevisionDocumentoComprasStateError('Todos los artículos deben estar confirmados')
        }
        return {
          numeroLinea: linea.numeroLinea,
          articuloId: confirmacion.seleccionado.articuloId,
          origenSeleccion: confirmacion.origenSeleccion,
          reemplazoMappingAceptado: confirmacion.reemplazoMappingAceptado === true,
          actualizacionArticuloProveedor: actualizacionProveedorParaPayload(
            confirmacion.actualizacionArticuloProveedor,
          ),
          resolucionCantidad: resolucionCantidadConfirmable(confirmacion.resolucionCantidad),
        }
      }),
  }
  if (estado.resolucionCantidadDocumento != null) {
    payload.resolucionCantidadDocumento = {
      semanticaCantidad: estado.resolucionCantidadDocumento.semanticaCantidad,
      guardarComoDefaultProveedor:
        estado.resolucionCantidadDocumento.guardarComoDefaultProveedor === true,
    }
  }
  return payload
}

export const CONFIRMACION_REVISION_ESTADOS = Object.freeze({
  INACTIVA: 'INACTIVA',
  GUARDANDO: 'GUARDANDO',
  PERSISTIDA: 'PERSISTIDA',
  CONFLICTO_VERSION: 'CONFLICTO_VERSION',
  CONFLICTO_MAPPING: 'CONFLICTO_MAPPING',
  DUPLICADO: 'DUPLICADO',
  ERROR: 'ERROR',
})

export const clasificarErrorConfirmacion = (error) => {
  const mensaje = typeof error?.message === 'string' ? error.message : ''
  if (error?.status === 409 && mensaje.includes('fue modificado')) {
    return { estado: CONFIRMACION_REVISION_ESTADOS.CONFLICTO_VERSION, mensaje }
  }
  if (error?.status === 409 && mensaje.includes('asociación aprendida')) {
    return { estado: CONFIRMACION_REVISION_ESTADOS.CONFLICTO_MAPPING, mensaje }
  }
  if (error?.status === 409 && (mensaje.includes('ya está registrado') || mensaje.includes('Ya existe un remito'))) {
    return {
      estado: CONFIRMACION_REVISION_ESTADOS.DUPLICADO,
      mensaje: 'Este comprobante ya está registrado.',
    }
  }
  return {
    estado: CONFIRMACION_REVISION_ESTADOS.ERROR,
    mensaje: error?.status === 409 && mensaje
      ? mensaje
      : 'No se pudo confirmar la revisión.',
  }
}

export const DUPLICADO_ESTADOS = Object.freeze({
  SIN_DATOS: 'SIN_DATOS',
  VERIFICANDO: 'VERIFICANDO',
  SIN_DUPLICADO: 'SIN_DUPLICADO',
  DUPLICADO: 'DUPLICADO',
  ERROR: 'ERROR',
})

export const crearEstadoDuplicado = (estado = DUPLICADO_ESTADOS.SIN_DATOS, extras = {}) => ({
  estado,
  comprobanteId: null,
  error: '',
  ...extras,
})

export const resolverEstadoDuplicado = ({ duplicado, comprobanteId }) => crearEstadoDuplicado(
  duplicado ? DUPLICADO_ESTADOS.DUPLICADO : DUPLICADO_ESTADOS.SIN_DUPLICADO,
  { comprobanteId },
)

export const calcularProgresoRevision = (
  { datosDraft, tipo, proveedor, lineas },
  duplicado = crearEstadoDuplicado(),
) => {
  const articulos = datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  const confirmados = articulos.filter((linea) => lineas[linea.numeroLinea]?.confirmado).length
  const cantidadesConfirmables = articulos.filter((linea) => (
    resolucionCantidadConfirmable(lineas[linea.numeroLinea]?.resolucionCantidad) != null
  )).length
  return {
    articulos: articulos.length,
    confirmados,
    cantidadesConfirmables,
    completa: tipo.confirmado
      && proveedor.confirmado
      && confirmados === articulos.length
      && cantidadesConfirmables === articulos.length
      && duplicado.estado === DUPLICADO_ESTADOS.SIN_DUPLICADO,
  }
}

export const debeConfirmarSalida = (dirty) => Boolean(dirty)

export const etiquetaTributoObservado = ({ codigoObservado, descripcionObservada }) => {
  const partes = [codigoObservado, descripcionObservada]
    .map((valor) => typeof valor === 'string' ? valor.trim() : '')
    .filter(Boolean)
  return partes.length > 0 ? partes.join(' — ') : 'Tributo observado'
}

export const TOTALES_DOCUMENTALES = Object.freeze([
  ['netoGravado', 'Neto gravado'],
  ['netoNoGravado', 'Neto no gravado'],
  ['exento', 'Exento'],
  ['iva', 'IVA'],
  ['total', 'Total'],
])
