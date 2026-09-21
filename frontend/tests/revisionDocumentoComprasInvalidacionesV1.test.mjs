import assert from 'node:assert/strict'
import test from 'node:test'

import {
  actualizarCampoExtraidoLinea,
  cambiarProveedorLocal,
  cambiarResolucionConceptoPieFactura,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoMaestroArticuloProveedor,
  editarPackCompra,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

// Snapshot ejecutable del comportamiento histórico reemplazado en Etapa 1A.
// No se usa en producción ni expresa la regla funcional V2.
const seleccionarSemanticaCantidadV1Historica = (estado, semanticaCantidad) => ({
  ...estado,
  resolucionCantidadDocumento: {
    semanticaCantidad,
    guardarComoDefaultProveedor: false,
    origen: 'OPERADOR',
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

const cambiarArticuloV1Historico = (estadoLinea) => ({
  ...estadoLinea,
  codigoProveedorDecisionExplicita: false,
  packCompraDecisionExplicita: false,
  confirmado: false,
  mappingAprendido: false,
  origenSeleccion: estadoLinea.seleccionado ? estadoLinea.origenSeleccion : null,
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

const cantidadAutomatica = (estado = 'PROPUESTA') => ({
  estado,
  cantidadSesPropuesta: '12.000000',
  cantidadSesConfirmada: estado === 'CONFIRMADA' ? '12.000000' : null,
  origen: 'EVALUADOR',
  motivo: null,
})

const cantidadManual = () => ({
  estado: 'CONFIRMADA',
  cantidadSesPropuesta: '12.000000',
  cantidadSesConfirmada: '10.000000',
  origen: 'OPERADOR',
  motivo: null,
})

const maestroCargado = (articuloId) => crearEstadoMaestroArticuloProveedor({
  estado: 'CARGADO',
  proveedorId: 20,
  articuloId,
  requestId: articuloId,
  codigoProveedor: `PROV-${articuloId}`,
  packCompra: 12,
  packCantidad: 1,
  relacionExiste: true,
  esCombustible: false,
})

const lineaEstado = ({ articuloId, resolucionCantidad = cantidadAutomatica() }) => ({
  tipoLinea: 'ARTICULO',
  sugerencia: { origen: 'CODIGO_PROVEEDOR', articulo: { articuloId } },
  candidatos: [{ articuloId: articuloId + 1 }],
  seleccionado: { articuloId, descripcion: `Articulo ${articuloId}` },
  confirmado: true,
  mappingAprendido: true,
  origenSeleccion: 'MAPPING_EXISTENTE',
  reemplazoMappingAceptado: true,
  cargando: false,
  solicitado: true,
  requestKey: `request-${articuloId}`,
  error: '',
  mostrarAlternativas: false,
  maestroArticuloProveedor: maestroCargado(articuloId),
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor: true,
    usarPackCompra: true,
    packCompra: '12',
    actualizarPackCompra: true,
  },
  codigoProveedorDecisionExplicita: true,
  packCompraDecisionExplicita: true,
  resolucionCantidad,
  evaluacionCantidadKey: `cantidad-${articuloId}`,
  evaluacionCantidadRequestId: articuloId,
  evaluandoCantidad: false,
  errorCantidad: '',
  // Caracterización temporal V1: algunos helpers de línea no invalidan este derivado.
  resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
})

const estadoBase = () => ({
  datosDraft: {
    encabezado: { puntoVenta: 1, numero: 785 },
    lineas: [
      {
        numeroLinea: 1,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto OCR 1',
          codigoProveedor: 'COD-1',
          cantidad: '2',
          netoLinea: '100.000000',
        },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 2,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto OCR 2',
          codigoProveedor: 'COD-2',
          cantidad: '3',
          netoLinea: '200.000000',
        },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 3,
        tipoLinea: 'CONCEPTO',
        extraido: { descripcion: 'Flete OCR', cantidad: '1', netoLinea: '30.000000' },
      },
    ],
    totalesExtraidos: { netoGravado: '330.000000', total: '399.300000' },
    resolucionesPieFactura: [],
  },
  proveedor: {
    seleccionado: { id: 20, razonSocial: 'Proveedor original' },
    confirmado: true,
  },
  resolucionCantidadDocumento: {
    semanticaCantidad: 'UNIDADES',
    guardarComoDefaultProveedor: true,
    origen: 'DEFAULT_PROVEEDOR',
  },
  lineas: {
    1: lineaEstado({ articuloId: 101 }),
    2: lineaEstado({ articuloId: 202, resolucionCantidad: cantidadManual() }),
    3: {
      tipoLinea: 'CONCEPTO',
      sugerencia: null,
      candidatos: [],
      seleccionado: null,
      confirmado: true,
      maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
      actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    },
  },
  reglasEconomicas: { PRECIO_COSTO: { tipo: 'EXPRESION' } },
  propuestasEconomicas: [{ numeroLinea: 1, estado: 'PROPUESTA' }],
  conciliacionEconomica: { estado: 'CONCILIADA' },
})

test('V1: cambiar proveedor invalida matching y maestro, conserva evidencia y cantidad manual', () => {
  const inicial = estadoBase()
  const evidencia = structuredClone(inicial.datosDraft)
  const cambiado = cambiarProveedorLocal(inicial, {
    id: 21,
    razonSocial: 'Proveedor nuevo',
    semanticaCantidadDefault: 'PACK',
  })

  assert.deepEqual(cambiado.proveedor, {
    sugerencia: null,
    seleccionado: { id: 21, razonSocial: 'Proveedor nuevo', semanticaCantidadDefault: 'PACK' },
    confirmado: false,
  })
  assert.equal(cambiado.resolucionCantidadDocumento.semanticaCantidad, 'PACK')
  assert.equal(cambiado.resolucionCantidadDocumento.origen, 'DEFAULT_PROVEEDOR')
  assert.equal(cambiado.resolucionCantidadDocumento.guardarComoDefaultProveedor, false)

  for (const numeroLinea of [1, 2]) {
    const linea = cambiado.lineas[numeroLinea]
    assert.equal(linea.sugerencia, null)
    assert.deepEqual(linea.candidatos, [])
    assert.equal(linea.seleccionado, null)
    assert.equal(linea.confirmado, false)
    assert.equal(linea.origenSeleccion, null)
    assert.equal(linea.reemplazoMappingAceptado, false)
    assert.deepEqual(linea.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
    assert.deepEqual(linea.actualizacionArticuloProveedor, crearEstadoActualizacionArticuloProveedor())
  }
  assert.equal(cambiado.lineas[1].resolucionCantidad, null)
  assert.deepEqual(cambiado.lineas[2].resolucionCantidad, cantidadManual())
  assert.equal(cambiado.lineas[3].confirmado, true)
  assert.deepEqual(cambiado.datosDraft, evidencia)

  // Caracterización temporal V1: el helper no invalida la economía global ni la del JSON.
  assert.strictEqual(cambiado.reglasEconomicas, inicial.reglasEconomicas)
  assert.strictEqual(cambiado.propuestasEconomicas, inicial.propuestasEconomicas)
  assert.strictEqual(cambiado.conciliacionEconomica, inicial.conciliacionEconomica)
})

for (const origenSeleccion of ['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL']) {
  test(`V1: cambiar proveedor descarta la selección ${origenSeleccion} sin distinguir su origen`, () => {
    const inicial = estadoBase()
    inicial.lineas[1] = {
      ...inicial.lineas[1],
      origenSeleccion,
      mappingAprendido: origenSeleccion === 'MAPPING_EXISTENTE',
      sugerencia: origenSeleccion === 'BUSQUEDA_MANUAL'
        ? null
        : { origen: origenSeleccion, articulo: inicial.lineas[1].seleccionado },
    }
    const articuloSeleccionado = inicial.lineas[1].seleccionado
    const evidencia = structuredClone(inicial.datosDraft.lineas[0].extraido)

    const cambiado = cambiarProveedorLocal(inicial, {
      id: 21,
      razonSocial: 'Proveedor nuevo',
    })

    assert.equal(cambiado.lineas[1].seleccionado, null)
    assert.equal(cambiado.lineas[1].origenSeleccion, null)
    assert.equal(cambiado.lineas[1].confirmado, false)
    assert.equal(cambiado.lineas[1].mappingAprendido, false)
    assert.deepEqual(cambiado.datosDraft.lineas[0].extraido, evidencia)
    assert.ok(articuloSeleccionado)
  })
}

test('V1 histórico reemplazado: cambiar semántica invalidaba sólo cantidades no confirmadas', () => {
  const inicial = estadoBase()
  inicial.lineas[1].resolucionCantidad = cantidadAutomatica('PROPUESTA')
  inicial.lineas[2].resolucionCantidad = cantidadAutomatica('CONFIRMADA')
  const matchingUno = inicial.lineas[1].seleccionado
  const matchingDos = inicial.lineas[2].seleccionado
  const evidencia = structuredClone(inicial.datosDraft)

  const cambiado = seleccionarSemanticaCantidadV1Historica(inicial, 'PACK')

  assert.equal(cambiado.resolucionCantidadDocumento.semanticaCantidad, 'PACK')
  assert.equal(cambiado.resolucionCantidadDocumento.origen, 'OPERADOR')
  assert.equal(cambiado.resolucionCantidadDocumento.guardarComoDefaultProveedor, false)
  assert.equal(cambiado.lineas[1].resolucionCantidad, null)
  assert.deepEqual(cambiado.lineas[2].resolucionCantidad, cantidadAutomatica('CONFIRMADA'))
  assert.strictEqual(cambiado.lineas[1].seleccionado, matchingUno)
  assert.strictEqual(cambiado.lineas[2].seleccionado, matchingDos)
  assert.deepEqual(cambiado.datosDraft, evidencia)

  // Caracterización temporal V1: incluso una confirmación automática se conserva y la
  // economía no se marca obsoleta desde este helper.
  assert.strictEqual(cambiado.propuestasEconomicas, inicial.propuestasEconomicas)
  assert.strictEqual(cambiado.conciliacionEconomica, inicial.conciliacionEconomica)
})

test('V1 histórico reemplazado: cambiar artículo limpiaba derivados al reabrir y conservaba origen', () => {
  const inicial = estadoBase()
  const otraLinea = structuredClone(inicial.lineas[2])
  const evidencia = structuredClone(inicial.datosDraft)

  const lineaCambiada = cambiarArticuloV1Historico(inicial.lineas[2])
  const actualizado = {
    ...inicial,
    lineas: { ...inicial.lineas, 2: lineaCambiada },
  }

  assert.equal(lineaCambiada.confirmado, false)
  assert.equal(lineaCambiada.mappingAprendido, false)
  assert.equal(lineaCambiada.mostrarAlternativas, true)
  assert.equal(lineaCambiada.seleccionado.articuloId, 202)
  assert.equal(lineaCambiada.origenSeleccion, 'MAPPING_EXISTENTE')
  assert.equal(lineaCambiada.reemplazoMappingAceptado, false)
  assert.deepEqual(lineaCambiada.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
  assert.deepEqual(
    lineaCambiada.actualizacionArticuloProveedor,
    crearEstadoActualizacionArticuloProveedor(),
  )
  assert.deepEqual(lineaCambiada.resolucionCantidad, cantidadManual())
  assert.deepEqual(actualizado.lineas[1], inicial.lineas[1])
  assert.deepEqual(actualizado.datosDraft, evidencia)

  // Caracterización temporal V1: se conserva el origen histórico y un campo económico
  // adjunto al estado de línea, aunque el artículo dejó de estar confirmado.
  assert.deepEqual(lineaCambiada.resolucionEconomica, inicial.lineas[2].resolucionEconomica)
  assert.deepEqual(inicial.lineas[2], otraLinea)
})

test('V1: editar código o descripción sólo cambia la evidencia de esa línea en el helper puro', () => {
  const inicial = estadoBase()
  const lineaDos = structuredClone(inicial.datosDraft.lineas[1])
  const estadoMatching = structuredClone(inicial.lineas)

  const conCodigo = actualizarCampoExtraidoLinea({
    datos: inicial.datosDraft,
    numeroLinea: 1,
    campo: 'codigoProveedor',
    valor: 'COD-NUEVO',
  })
  const conDescripcion = actualizarCampoExtraidoLinea({
    datos: conCodigo,
    numeroLinea: 1,
    campo: 'descripcion',
    valor: 'Descripcion corregida',
  })

  assert.equal(conDescripcion.lineas[0].extraido.codigoProveedor, 'COD-NUEVO')
  assert.equal(conDescripcion.lineas[0].extraido.descripcion, 'Descripcion corregida')
  assert.deepEqual(conDescripcion.lineas[1], lineaDos)
  assert.deepEqual(inicial.lineas, estadoMatching)
  assert.deepEqual(conDescripcion.totalesExtraidos, inicial.datosDraft.totalesExtraidos)

  // La limpieza de matching/candidatos vive en actualizarLineaExtraida del componente,
  // por lo que no forma parte de este helper aislable de V1.
})

test('V1: editar Pack Compra conserva matching y evidencia, e invalida sólo cantidad automática', () => {
  const inicial = estadoBase()
  const lineaAutomatica = inicial.lineas[1]
  const matching = lineaAutomatica.seleccionado
  const maestro = lineaAutomatica.maestroArticuloProveedor
  const economia = lineaAutomatica.resolucionEconomica
  const evidencia = structuredClone(inicial.datosDraft)

  const cambiada = editarPackCompra(lineaAutomatica, '24')

  assert.strictEqual(cambiada.seleccionado, matching)
  assert.strictEqual(cambiada.maestroArticuloProveedor, maestro)
  assert.equal(cambiada.actualizacionArticuloProveedor.packCompra, '24')
  assert.equal(cambiada.actualizacionArticuloProveedor.usarPackCompra, true)
  assert.equal(cambiada.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  assert.equal(cambiada.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(cambiada.resolucionCantidad, null)
  assert.equal(cambiada.evaluacionCantidadKey, null)
  assert.equal(cambiada.evaluacionCantidadRequestId, null)
  assert.deepEqual(inicial.datosDraft, evidencia)

  // Caracterización temporal V1: la economía adjunta no se invalida aquí.
  assert.strictEqual(cambiada.resolucionEconomica, economia)

  const manual = editarPackCompra(inicial.lineas[2], '24')
  assert.deepEqual(manual.resolucionCantidad, cantidadManual())
})

test('V1: cambiar una resolución del pie sólo invalida conciliación y conserva líneas y evidencia', () => {
  const inicial = estadoBase()
  const lineasEstado = inicial.lineas
  const lineasDocumento = inicial.datosDraft.lineas
  const totales = structuredClone(inicial.datosDraft.totalesExtraidos)
  const resolucion = {
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE',
    tributoSesId: null,
  }

  const cambiado = cambiarResolucionConceptoPieFactura(
    inicial,
    resolucion.claveConcepto,
    resolucion,
  )

  assert.deepEqual(cambiado.datosDraft.resolucionesPieFactura, [resolucion])
  assert.equal(cambiado.conciliacionEconomica, null)
  assert.strictEqual(cambiado.lineas, lineasEstado)
  assert.strictEqual(cambiado.datosDraft.lineas, lineasDocumento)
  assert.deepEqual(cambiado.datosDraft.totalesExtraidos, totales)
  assert.strictEqual(cambiado.propuestasEconomicas, inicial.propuestasEconomicas)
})
