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
) => ({
  ...estadoLinea,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: MAESTRO_ARTICULO_PROVEEDOR_ESTADOS.CARGANDO,
    proveedorId,
    articuloId,
    requestId,
  }),
})

export const completarCargaMaestroArticuloProveedor = (
  estadoLinea,
  { proveedorId, articuloId, requestId, ficha },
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
    const mappingAprendido = esMappingAprendido(sugerencia)
    return [linea.numeroLinea, {
      tipoLinea: linea.tipoLinea,
      sugerencia,
      candidatos: [],
      seleccionado: sugerencia?.articulo ?? null,
      confirmado: linea.tipoLinea === 'CONCEPTO' || mappingAprendido,
      mappingAprendido,
      origenSeleccion: mappingAprendido ? 'MAPPING_EXISTENTE' : null,
      reemplazoMappingAceptado: false,
      cargando: false,
      solicitado: false,
      requestKey: null,
      error: '',
      buscandoManual: false,
      mostrarAlternativas: false,
      maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
    }]
    })),
  }
}

export const seleccionarAsociacion = (estadoLinea, articulo, origenSeleccion = null) => ({
  ...estadoLinea,
  seleccionado: articulo,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: articulo ? origenSeleccion : null,
  reemplazoMappingAceptado: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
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

export const cambiarProveedorLocal = (estado, proveedor) => ({
  ...estado,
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
    },
  ])),
})

export const cambiarArticuloLocal = (estadoLinea) => ({
  ...estadoLinea,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: null,
  reemplazoMappingAceptado: false,
  mostrarAlternativas: true,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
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

  return {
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
        }
      }),
  }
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
  return {
    articulos: articulos.length,
    confirmados,
    completa: tipo.confirmado
      && proveedor.confirmado
      && confirmados === articulos.length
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
