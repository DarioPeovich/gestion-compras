import assert from 'node:assert/strict'
import test from 'node:test'

import {
  aceptarReemplazoMapping,
  calcularProgresoRevision,
  cambiarArticuloLocal,
  cambiarProveedorLocal,
  cambiarTipoLocal,
  clasificarErrorConfirmacion,
  CONFIRMACION_REVISION_ESTADOS,
  confirmarAsociacion,
  construirPayloadConfirmacion,
  crearEstadoDuplicado,
  crearEstadoRevision,
  debeConfirmarSalida,
  DUPLICADO_ESTADOS,
  esMappingAprendido,
  etiquetaTributoObservado,
  incorporarCandidatos,
  iniciarCambioProveedorLocal,
  liberarConfirmacion,
  reservarConfirmacion,
  resolverEstadoDuplicado,
  seleccionarAsociacion,
  TOTALES_DOCUMENTALES,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const datos = {
  encabezado: {},
  lineas: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Repetido' } },
    { numeroLinea: 2, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Repetido' } },
    { numeroLinea: 3, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Flete' } },
  ],
}

const sugerencias = {
  tipo: { tipo: { id: 10, descripcion: 'Factura A', descripAbrev: 'FacCmp_A' } },
  proveedor: { proveedor: { id: 20, razonSocial: 'Proveedor' } },
  lineas: [
    { numeroLinea: 1, sugerencia: { articulo: { articuloId: 100, descripcion: 'Artículo' } } },
    { numeroLinea: 2, sugerencia: null },
    { numeroLinea: 3, sugerencia: null },
  ],
}

const datosResueltos = {
  ...datos,
  tipoDocumento: {
    estadoResolucion: 'RESUELTO',
    codigoSesResuelto: 'FacCmp_A',
  },
  proveedorResuelto: {
    estado: 'RESUELTO',
    proveedorId: 20,
  },
}

test('reconstruye tipo y proveedor persistidos sólo si coinciden con las fichas sugeridas', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })

  assert.equal(estado.tipo.confirmado, true)
  assert.equal(estado.tipo.seleccionado.descripAbrev, 'FacCmp_A')
  assert.equal(estado.proveedor.confirmado, true)
  assert.equal(estado.proveedor.seleccionado.id, 20)
  assert.equal(estado.tipo.resolucionPersistidaInconsistente, false)
  assert.equal(estado.proveedor.resolucionPersistidaInconsistente, false)
})

test('una sugerencia pendiente no confirma ni sobrescribe resoluciones persistidas inconsistentes', () => {
  const estado = crearEstadoRevision({
    datos: datosResueltos,
    sugerencias: {
      ...sugerencias,
      tipo: { ...sugerencias.tipo, tipo: { ...sugerencias.tipo.tipo, descripAbrev: 'FacCmp_B' } },
      proveedor: { ...sugerencias.proveedor, proveedor: { ...sugerencias.proveedor.proveedor, id: 99 } },
    },
  })

  assert.equal(estado.tipo.confirmado, false)
  assert.equal(estado.proveedor.confirmado, false)
  assert.equal(estado.tipo.resolucionPersistidaInconsistente, true)
  assert.equal(estado.proveedor.resolucionPersistidaInconsistente, true)
  assert.equal(estado.datosDraft.tipoDocumento.codigoSesResuelto, 'FacCmp_A')
  assert.equal(estado.datosDraft.proveedorResuelto.proveedorId, 20)
})

test('una revisión persistida completa reconstruye progreso sin modificar los datos originales', () => {
  const originales = structuredClone(datosResueltos)
  const estado = crearEstadoRevision({
    datos: datosResueltos,
    sugerencias: {
      ...sugerencias,
      lineas: sugerencias.lineas.map((linea) => linea.numeroLinea <= 2 ? {
        ...linea,
        sugerencia: {
          estado: 'SUGERIDO',
          origen: 'DESCRIPCION_APRENDIDA',
          articulo: { articuloId: 100 + linea.numeroLinea, descripcion: `Artículo ${linea.numeroLinea}` },
        },
      } : linea),
    },
  })
  const progreso = calcularProgresoRevision(
    estado,
    crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  )

  assert.deepEqual(progreso, { articulos: 2, confirmados: 2, completa: true })
  assert.deepEqual(datosResueltos, originales)
})

test('Cambiar reabre tipo y proveedor persistidos sin alterar datos_json', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const tipoCambiado = cambiarTipoLocal(estado)
  const proveedorCambiado = iniciarCambioProveedorLocal(estado)

  assert.equal(tipoCambiado.tipo.confirmado, false)
  assert.equal(tipoCambiado.tipo.seleccionado, null)
  assert.equal(proveedorCambiado.proveedor.confirmado, false)
  assert.equal(proveedorCambiado.proveedor.seleccionado.id, 20)
  assert.deepEqual(tipoCambiado.datosDraft, estado.datosDraft)
  assert.deepEqual(proveedorCambiado.datosDraft, estado.datosDraft)
})

test('tipo, proveedor y sugerencias no determinísticas requieren confirmación explícita', () => {
  const estado = crearEstadoRevision({ datos, sugerencias })
  assert.equal(estado.tipo.seleccionado.id, 10)
  assert.equal(estado.tipo.confirmado, false)
  assert.equal(estado.proveedor.seleccionado.id, 20)
  assert.equal(estado.proveedor.confirmado, false)
  assert.equal(estado.lineas[1].seleccionado.articuloId, 100)
  assert.equal(estado.lineas[1].confirmado, false)

  const seleccionado = seleccionarAsociacion(estado.lineas[2], { articuloId: 200 })
  assert.equal(seleccionado.confirmado, false)
  assert.equal(confirmarAsociacion(seleccionado).confirmado, true)
})

test('un mapping por código inicia confirmado y cuenta en el progreso', () => {
  const revision = crearEstadoRevision({
    datos,
    sugerencias: {
      ...sugerencias,
      lineas: sugerencias.lineas.map((linea) => linea.numeroLinea === 1 ? {
        ...linea,
        sugerencia: {
          origen: 'CODIGO_PROVEEDOR',
          articulo: { articuloId: 100, codigoSes: '3', descripcion: 'GAS-OIL PUMA' },
        },
      } : linea),
    },
  })

  assert.equal(revision.lineas[1].confirmado, true)
  assert.equal(revision.lineas[1].mappingAprendido, true)
  assert.equal(calcularProgresoRevision(revision).confirmados, 1)
})

test('un mapping por descripción inicia confirmado y cuenta en el progreso', () => {
  const revision = crearEstadoRevision({
    datos,
    sugerencias: {
      ...sugerencias,
      lineas: sugerencias.lineas.map((linea) => linea.numeroLinea === 2 ? {
        ...linea,
        sugerencia: {
          origen: 'DESCRIPCION_APRENDIDA',
          articulo: { articuloId: 200, codigoSes: '4', descripcion: 'Lubricante' },
        },
      } : { ...linea, sugerencia: null }),
    },
  })

  assert.equal(revision.lineas[2].confirmado, true)
  assert.equal(revision.lineas[2].mappingAprendido, true)
  assert.equal(calcularProgresoRevision(revision).confirmados, 1)
})

test('mapping huérfano, fuzzy y línea sin sugerencia no inician confirmados', () => {
  assert.equal(esMappingAprendido(null), false)
  const revision = crearEstadoRevision({
    datos,
    sugerencias: {
      ...sugerencias,
      lineas: sugerencias.lineas.map((linea) => ({ ...linea, sugerencia: null })),
    },
  })
  const fuzzy = incorporarCandidatos(revision.lineas[1], [{ articuloId: 100 }])

  assert.equal(revision.lineas[1].confirmado, false)
  assert.equal(revision.lineas[2].confirmado, false)
  assert.equal(fuzzy.confirmado, false)
  assert.equal(fuzzy.seleccionado, null)
})

test('los candidatos fuzzy alimentan el selector sin preseleccionar ni confirmar', () => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: { ...sugerencias, lineas: sugerencias.lineas.map((linea) => ({ ...linea, sugerencia: null })) },
  })
  const candidatos = Array.from({ length: 7 }, (_, indice) => ({ articuloId: indice + 1 }))
  const linea = incorporarCandidatos(estado.lineas[1], candidatos)
  assert.equal(linea.candidatos.length, 5)
  assert.equal(linea.seleccionado, null)
  assert.equal(linea.confirmado, false)
})

test('construye payload exacto con mapping, fuzzy, manual y excluye conceptos', () => {
  const datosPayload = structuredClone(datos)
  datosPayload.lineas.push({
    numeroLinea: 4,
    tipoLinea: 'ARTICULO',
    extraido: { descripcion: 'Manual', tributosExtraidos: [{ codigoObservado: 'ITC' }] },
  })
  const revision = crearEstadoRevision({
    datos: datosPayload,
    sugerencias: {
      ...sugerencias,
      lineas: [
        {
          numeroLinea: 1,
          sugerencia: {
            origen: 'CODIGO_PROVEEDOR',
            articulo: { articuloId: 100, codigoSes: '100', descripcion: 'Mapping' },
          },
        },
        { numeroLinea: 2, sugerencia: null },
        { numeroLinea: 3, sugerencia: null },
        { numeroLinea: 4, sugerencia: null },
      ],
    },
  })
  revision.tipo.confirmado = true
  revision.proveedor.confirmado = true
  revision.lineas[2] = confirmarAsociacion(seleccionarAsociacion(
    revision.lineas[2],
    { articuloId: 200 },
    'FUZZY',
  ))
  revision.lineas[4] = confirmarAsociacion(seleccionarAsociacion(
    revision.lineas[4],
    { articuloId: 400 },
    'BUSQUEDA_MANUAL',
  ))
  revision.lineas[4] = aceptarReemplazoMapping(revision.lineas[4])
  const documento = { updatedAt: '2026-08-24T10:00:00.000Z' }
  const payload = construirPayloadConfirmacion({
    documento,
    estado: revision,
    duplicado: resolverEstadoDuplicado({ duplicado: false, comprobanteId: null }),
  })

  assert.equal(payload.updatedAt, documento.updatedAt)
  assert.strictEqual(payload.datos, revision.datosDraft)
  assert.deepEqual(payload.tipoConfirmado, { tipoId: 10, codigoSes: 'FacCmp_A' })
  assert.deepEqual(payload.proveedorConfirmado, { proveedorId: 20 })
  assert.deepEqual(payload.articulosConfirmados, [
    {
      numeroLinea: 1,
      articuloId: 100,
      origenSeleccion: 'MAPPING_EXISTENTE',
      reemplazoMappingAceptado: false,
    },
    {
      numeroLinea: 2,
      articuloId: 200,
      origenSeleccion: 'FUZZY',
      reemplazoMappingAceptado: false,
    },
    {
      numeroLinea: 4,
      articuloId: 400,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: true,
    },
  ])
  assert.equal(payload.datos.lineas[3].extraido.tributosExtraidos[0].codigoObservado, 'ITC')
})

test('no construye payload con tipo, proveedor, artículo o revisión incompletos', () => {
  const completa = crearEstadoRevision({ datos, sugerencias })
  const documento = { updatedAt: '2026-08-24T10:00:00.000Z' }
  const sinDuplicado = resolverEstadoDuplicado({ duplicado: false, comprobanteId: null })
  assert.throws(() => construirPayloadConfirmacion({ documento, estado: completa, duplicado: sinDuplicado }))

  completa.tipo.confirmado = true
  assert.throws(() => construirPayloadConfirmacion({ documento, estado: completa, duplicado: sinDuplicado }))
  completa.proveedor.confirmado = true
  completa.lineas[1] = confirmarAsociacion(seleccionarAsociacion(
    completa.lineas[1],
    { articuloId: 100 },
    'FUZZY',
  ))
  assert.throws(() => construirPayloadConfirmacion({ documento, estado: completa, duplicado: sinDuplicado }))
})

test('clasifica conflictos de versión, mapping, duplicado y error seguro', () => {
  assert.equal(clasificarErrorConfirmacion({
    status: 409,
    message: 'El documento fue modificado. Volvé a cargar la revisión.',
  }).estado, CONFIRMACION_REVISION_ESTADOS.CONFLICTO_VERSION)
  assert.equal(clasificarErrorConfirmacion({
    status: 409,
    message: 'Existe una asociación aprendida diferente para esta línea.',
  }).estado, CONFIRMACION_REVISION_ESTADOS.CONFLICTO_MAPPING)
  assert.deepEqual(clasificarErrorConfirmacion({
    status: 409,
    message: 'El comprobante ya está registrado',
  }), {
    estado: CONFIRMACION_REVISION_ESTADOS.DUPLICADO,
    mensaje: 'Este comprobante ya está registrado.',
  })
  assert.equal(clasificarErrorConfirmacion({ status: 500, message: 'detalle' }).mensaje,
    'No se pudo confirmar la revisión.')
})

test('la reserva de confirmación impide doble submit hasta liberar el request', () => {
  const control = { current: false }

  assert.equal(reservarConfirmacion(control), true)
  assert.equal(reservarConfirmacion(control), false)
  liberarConfirmacion(control)
  assert.equal(reservarConfirmacion(control), true)
})

test('cambiar un artículo confirmado reabre alternativas sin perder estado independiente', () => {
  const estado = crearEstadoRevision({
    datos,
    sugerencias: {
      ...sugerencias,
      lineas: sugerencias.lineas.map((linea) => linea.numeroLinea === 1 ? {
        ...linea,
        sugerencia: { origen: 'CODIGO_PROVEEDOR', articulo: { articuloId: 100 } },
      } : linea),
    },
  })
  const cambiado = cambiarArticuloLocal(estado.lineas[1])
  assert.equal(cambiado.confirmado, false)
  assert.equal(cambiado.mappingAprendido, false)
  assert.equal(cambiado.mostrarAlternativas, true)
  assert.equal(cambiado.seleccionado.articuloId, 100)
  assert.equal(estado.lineas[2].mostrarAlternativas, false)

  const nuevaSeleccion = seleccionarAsociacion(cambiado, { articuloId: 300 })
  assert.equal(confirmarAsociacion(nuevaSeleccion).confirmado, true)
  assert.equal(nuevaSeleccion.mappingAprendido, false)
})

test('cada línea repetida mantiene estado independiente y los conceptos no exigen matching', () => {
  const estado = crearEstadoRevision({ datos, sugerencias })
  const lineaUno = confirmarAsociacion(estado.lineas[1])
  assert.equal(lineaUno.confirmado, true)
  assert.equal(estado.lineas[2].confirmado, false)
  assert.equal(estado.lineas[3].confirmado, true)
  assert.equal(calcularProgresoRevision(estado).articulos, 2)
})

test('cambiar proveedor invalida todas las asociaciones de artículos locales', () => {
  const estado = crearEstadoRevision({ datos, sugerencias })
  estado.lineas[1] = confirmarAsociacion(estado.lineas[1])
  estado.lineas[2].candidatos = [{ articuloId: 200 }]

  const cambiado = cambiarProveedorLocal(estado, { id: 21, razonSocial: 'Otro' })
  assert.equal(cambiado.proveedor.seleccionado.id, 21)
  assert.equal(cambiado.proveedor.confirmado, false)
  for (const linea of Object.values(cambiado.lineas)) {
    assert.equal(linea.sugerencia, null)
    assert.equal(linea.seleccionado, null)
    assert.equal(linea.confirmado, linea.tipoLinea === 'CONCEPTO')
    assert.deepEqual(linea.candidatos, [])
  }
})

test('el progreso mixto cuenta mappings y deja fuzzy pendiente por cada línea repetida', () => {
  const revision = crearEstadoRevision({
    datos,
    sugerencias: {
      ...sugerencias,
      lineas: [
        {
          numeroLinea: 1,
          sugerencia: {
            origen: 'CODIGO_PROVEEDOR',
            articulo: { articuloId: 100, codigoSes: '3', descripcion: 'Aprendido' },
          },
        },
        { numeroLinea: 2, sugerencia: null },
        { numeroLinea: 3, sugerencia: null },
      ],
    },
  })
  revision.lineas[2] = incorporarCandidatos(revision.lineas[2], [{ articuloId: 100 }])

  assert.deepEqual(calcularProgresoRevision(revision), {
    articulos: 2,
    confirmados: 1,
    completa: false,
  })
  assert.equal(revision.lineas[1].confirmado, true)
  assert.equal(revision.lineas[2].confirmado, false)
  assert.equal(revision.lineas[3].confirmado, true)
})

test('el progreso sólo se completa con tipo, proveedor y todos los artículos confirmados', () => {
  const estado = crearEstadoRevision({ datos, sugerencias })
  assert.equal(calcularProgresoRevision(estado).completa, false)

  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  estado.lineas[1] = confirmarAsociacion(estado.lineas[1])
  estado.lineas[2] = confirmarAsociacion(
    seleccionarAsociacion(estado.lineas[2], { articuloId: 200 }),
  )
  assert.deepEqual(calcularProgresoRevision(estado, resolverEstadoDuplicado({
    duplicado: false,
    comprobanteId: null,
  })), {
    articulos: 2,
    confirmados: 2,
    completa: true,
  })
})

test('duplicado recorre todos sus estados y condiciona la revisión completa', () => {
  const estados = [
    DUPLICADO_ESTADOS.SIN_DATOS,
    DUPLICADO_ESTADOS.VERIFICANDO,
    DUPLICADO_ESTADOS.SIN_DUPLICADO,
    DUPLICADO_ESTADOS.DUPLICADO,
    DUPLICADO_ESTADOS.ERROR,
  ]
  assert.deepEqual(Object.values(DUPLICADO_ESTADOS), estados)
  assert.deepEqual(resolverEstadoDuplicado({ duplicado: false, comprobanteId: null }), {
    estado: DUPLICADO_ESTADOS.SIN_DUPLICADO,
    comprobanteId: null,
    error: '',
  })
  assert.deepEqual(resolverEstadoDuplicado({ duplicado: true, comprobanteId: 77 }), {
    estado: DUPLICADO_ESTADOS.DUPLICADO,
    comprobanteId: 77,
    error: '',
  })

  const revision = crearEstadoRevision({ datos, sugerencias })
  revision.tipo.confirmado = true
  revision.proveedor.confirmado = true
  revision.lineas[1] = confirmarAsociacion(revision.lineas[1])
  revision.lineas[2] = confirmarAsociacion(
    seleccionarAsociacion(revision.lineas[2], { articuloId: 200 }),
  )
  for (const estadoDuplicado of estados) {
    assert.equal(
      calcularProgresoRevision(revision, { estado: estadoDuplicado }).completa,
      estadoDuplicado === DUPLICADO_ESTADOS.SIN_DUPLICADO,
    )
  }
})

test('cancelar sólo requiere confirmación cuando existen cambios locales', () => {
  assert.equal(debeConfirmarSalida(false), false)
  assert.equal(debeConfirmarSalida(true), true)
})

test('presenta la denominación documental sin traducir ITC a ICL', () => {
  assert.equal(etiquetaTributoObservado({
    codigoObservado: 'ITC',
    descripcionObservada: 'REG ITC',
  }), 'ITC — REG ITC')
  assert.equal(etiquetaTributoObservado({
    codigoObservado: 'IDC',
    descripcionObservada: null,
  }), 'IDC')
  assert.equal(etiquetaTributoObservado({
    codigoObservado: null,
    descripcionObservada: 'Impuesto Interno',
  }), 'Impuesto Interno')
})

test('los totales visibles excluyen clasificaciones tributarias SES', () => {
  assert.deepEqual(TOTALES_DOCUMENTALES, [
    ['netoGravado', 'Neto gravado'],
    ['netoNoGravado', 'Neto no gravado'],
    ['exento', 'Exento'],
    ['iva', 'IVA'],
    ['total', 'Total'],
  ])
})
