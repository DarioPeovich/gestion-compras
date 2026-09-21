import assert from 'node:assert/strict'
import test from 'node:test'

import {
  aplicarEvaluacionCantidad,
  cambiarProveedorRevision,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoMaestroArticuloProveedor,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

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

const estadoArticulo = (numeroLinea, origenSeleccion, resolucionCantidad = cantidadAutomatica()) => ({
  tipoLinea: 'ARTICULO',
  sugerencia: { origen: origenSeleccion, articulo: { articuloId: numeroLinea * 100 } },
  candidatos: [{ articuloId: (numeroLinea * 100) + 1 }],
  seleccionado: { articuloId: numeroLinea * 100, descripcion: `Artículo ${numeroLinea}` },
  confirmado: true,
  mappingAprendido: origenSeleccion === 'MAPPING_EXISTENTE',
  origenSeleccion,
  reemplazoMappingAceptado: true,
  cargando: true,
  solicitado: true,
  requestKey: `proveedor-20:${numeroLinea}`,
  error: 'anterior',
  mostrarAlternativas: true,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: 'CARGADO', proveedorId: 20, articuloId: numeroLinea * 100,
    requestId: numeroLinea, codigoProveedor: `COD-${numeroLinea}`,
    packCompra: 12, packCantidad: 1, relacionExiste: true,
  }),
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor: true,
    usarPackCompra: true,
    packCompra: '24',
    actualizarPackCompra: true,
  },
  codigoProveedorDecisionExplicita: true,
  packCompraDecisionExplicita: true,
  resolucionCantidad,
  evaluacionCantidadKey: `cantidad-${numeroLinea}`,
  evaluacionCantidadRequestId: numeroLinea,
  evaluandoCantidad: true,
  errorCantidad: 'anterior',
  resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
})

const lineaDocumento = (numeroLinea, tipoLinea = 'ARTICULO') => ({
  numeroLinea,
  tipoLinea,
  extraido: {
    descripcion: tipoLinea === 'CONCEPTO' ? 'Flete OCR' : `Producto OCR ${numeroLinea}`,
    codigoProveedor: tipoLinea === 'CONCEPTO' ? null : `OCR-${numeroLinea}`,
    cantidad: String(numeroLinea),
    netoLinea: `${numeroLinea}00.000000`,
  },
  ...(tipoLinea === 'ARTICULO'
    ? { resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } } }
    : {}),
})

const crearEstado = () => ({
  datosDraft: {
    schemaVersion: 'compras_documento_v2',
    proveedorExtraido: { razonSocial: 'Proveedor impreso', cuit: '30-12345678-9' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
    encabezado: { puntoVenta: 1, numero: 785 },
    estructuraColumnasEconomicas: [{ encabezado: 'P.UNIT', ordenColumna: 4 }],
    lineas: [
      lineaDocumento(1), lineaDocumento(2), lineaDocumento(3), lineaDocumento(4, 'CONCEPTO'),
    ],
    resolucionesPieFactura: [{ claveConcepto: 'TOTAL', tipoResolucion: 'ESTRUCTURAL' }],
    totalesExtraidos: { netoGravado: '600.000000', total: '726.000000' },
    interpretacionEconomicaConfirmada: { reglas: { PRECIO_COSTO: { version: 1 } } },
  },
  proveedor: {
    sugerencia: { origen: 'RESOLUCION_PERSISTIDA' },
    seleccionado: { id: 20, razonSocial: 'Proveedor A' },
    confirmado: true,
    resolucionPersistidaInconsistente: true,
  },
  resolucionCantidadDocumento: {
    semanticaCantidad: 'PACK',
    guardarComoDefaultProveedor: true,
    origen: 'OPERADOR',
  },
  lineas: {
    1: estadoArticulo(1, 'MAPPING_EXISTENTE'),
    2: estadoArticulo(2, 'FUZZY', cantidadAutomatica('CONFIRMADA')),
    3: estadoArticulo(3, 'BUSQUEDA_MANUAL', cantidadManual()),
    4: { tipoLinea: 'CONCEPTO', confirmado: true, etiquetaLocal: 'intacta' },
  },
  reglasEconomicas: { PRECIO_COSTO: { version: 1, origen: 'MIXTO' } },
  reglasEconomicasProveedor: { DEFAULT_A: { version: 1, origen: 'PROVEEDOR' } },
  reglasEconomicasDocumentales: { PRECIO_COSTO: { version: 1 } },
  reglasEconomicasHistoricas: {},
  reglasEconomicasTransitorias: { IVA: { version: 1, origen: 'OPERADOR' } },
  propuestasEconomicas: [
    { numeroLinea: 1, estado: 'PROPUESTA' },
    { numeroLinea: 2, estado: 'PROPUESTA' },
  ],
  conciliacionEconomica: { estado: 'CONCILIADA' },
})

const proveedorB = { id: 21, razonSocial: 'Proveedor B', semanticaCantidadDefault: 'UNIDADES' }

test('V2 proveedor: cambia resolución operativa y preserva evidencia, pie y Total Final Documental', () => {
  const inicial = crearEstado()
  const evidencia = structuredClone(inicial.datosDraft)
  const actualizado = cambiarProveedorRevision(inicial, proveedorB)

  assert.deepEqual(actualizado.proveedor, {
    sugerencia: null,
    seleccionado: proveedorB,
    confirmado: false,
    resolucionPersistidaInconsistente: false,
  })
  assert.deepEqual(actualizado.datosDraft.proveedorExtraido, evidencia.proveedorExtraido)
  assert.deepEqual(actualizado.datosDraft.encabezado, evidencia.encabezado)
  assert.deepEqual(actualizado.datosDraft.estructuraColumnasEconomicas, evidencia.estructuraColumnasEconomicas)
  assert.deepEqual(actualizado.datosDraft.resolucionesPieFactura, evidencia.resolucionesPieFactura)
  assert.deepEqual(actualizado.datosDraft.totalesExtraidos, evidencia.totalesExtraidos)
  assert.deepEqual(actualizado.datosDraft.lineas.map((linea) => linea.extraido),
    evidencia.lineas.map((linea) => linea.extraido))
  assert.deepEqual(actualizado.datosDraft.proveedorResuelto, evidencia.proveedorResuelto)
})

test('V2 proveedor: invalida mapping y conserva fuzzy/manual sólo como identidades provisionales', () => {
  const inicial = crearEstado()
  const actualizado = cambiarProveedorRevision(inicial, proveedorB)
  const mapping = actualizado.lineas[1]
  const fuzzy = actualizado.lineas[2]
  const manual = actualizado.lineas[3]

  assert.equal(mapping.seleccionado, null)
  assert.equal(mapping.origenSeleccion, null)
  assert.equal(mapping.confirmado, false)

  assert.strictEqual(fuzzy.seleccionado, inicial.lineas[2].seleccionado)
  assert.equal(fuzzy.origenSeleccion, 'FUZZY')
  assert.equal(fuzzy.confirmado, false)
  assert.equal(fuzzy.mappingAprendido, false)

  assert.strictEqual(manual.seleccionado, inicial.lineas[3].seleccionado)
  assert.equal(manual.origenSeleccion, 'BUSQUEDA_MANUAL')
  assert.equal(manual.confirmado, false)

  for (const linea of [mapping, fuzzy, manual]) {
    assert.deepEqual(linea.candidatos, [])
    assert.deepEqual(linea.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
    assert.deepEqual(linea.actualizacionArticuloProveedor, crearEstadoActualizacionArticuloProveedor())
    assert.equal(linea.codigoProveedorDecisionExplicita, false)
    assert.equal(linea.packCompraDecisionExplicita, false)
    assert.equal(linea.requestKey, null)
  }
})

for (const estadoCantidad of ['PROPUESTA', 'CONFIRMADA']) {
  test(`V2 proveedor: invalida cantidad automática ${estadoCantidad}`, () => {
    const inicial = crearEstado()
    inicial.lineas[1].resolucionCantidad = cantidadAutomatica(estadoCantidad)
    const linea = cambiarProveedorRevision(inicial, proveedorB).lineas[1]
    assert.equal(linea.resolucionCantidad, null)
    assert.equal(linea.evaluacionCantidadKey, null)
    assert.equal(linea.evaluacionCantidadRequestId, null)
    assert.equal(linea.evaluandoCantidad, false)
  })
}

test('V2 proveedor: conserva el valor manual como ambiguo provisional y exige reconfirmación', () => {
  const actualizado = cambiarProveedorRevision(crearEstado(), proveedorB)
  const provisional = actualizado.lineas[3].resolucionCantidad
  assert.deepEqual(provisional, {
    estado: 'AMBIGUA',
    cantidadSesPropuesta: '10.000000',
    cantidadSesConfirmada: null,
    origen: 'OPERADOR',
    motivo: 'CAMBIO_PROVEEDOR_REQUIERE_CONFIRMACION',
  })
  assert.strictEqual(aplicarEvaluacionCantidad(
    actualizado.lineas[3],
    cantidadAutomatica(),
    'evaluacion-nueva',
  ), actualizado.lineas[3])
})

test('V2 proveedor: preserva semántica explícita y reaplica solamente el default implícito', () => {
  const explicita = crearEstado()
  const preservada = cambiarProveedorRevision(explicita, proveedorB)
  assert.equal(preservada.resolucionCantidadDocumento.semanticaCantidad, 'PACK')
  assert.equal(preservada.resolucionCantidadDocumento.origen, 'OPERADOR')
  assert.equal(preservada.resolucionCantidadDocumento.guardarComoDefaultProveedor, false)

  const implicita = crearEstado()
  implicita.resolucionCantidadDocumento.origen = 'DEFAULT_PROVEEDOR'
  const reaplicada = cambiarProveedorRevision(implicita, proveedorB)
  assert.equal(reaplicada.resolucionCantidadDocumento.semanticaCantidad, 'UNIDADES')
  assert.equal(reaplicada.resolucionCantidadDocumento.origen, 'DEFAULT_PROVEEDOR')
})

test('V2 proveedor: invalida economía derivada y conserva reglas documentales y transitorias', () => {
  const inicial = crearEstado()
  const transitorias = inicial.reglasEconomicasTransitorias
  const interpretacionDocumental = inicial.datosDraft.interpretacionEconomicaConfirmada
  const actualizado = cambiarProveedorRevision(inicial, proveedorB)

  assert.deepEqual(actualizado.propuestasEconomicas, [])
  assert.equal(actualizado.conciliacionEconomica, null)
  assert.deepEqual(actualizado.reglasEconomicas, {
    PRECIO_COSTO: { version: 1 },
    IVA: { version: 1, origen: 'OPERADOR' },
  })
  assert.deepEqual(actualizado.reglasEconomicasProveedor, {})
  assert.strictEqual(actualizado.reglasEconomicasTransitorias, transitorias)
  assert.strictEqual(actualizado.datosDraft.interpretacionEconomicaConfirmada,
    interpretacionDocumental)
  for (const linea of actualizado.datosDraft.lineas.filter((item) => item.tipoLinea === 'ARTICULO')) {
    assert.equal('resolucionEconomica' in linea, false)
  }
})

test('V2 proveedor: conserva conceptos y no muta el estado de entrada', () => {
  const inicial = crearEstado()
  const snapshot = structuredClone(inicial)
  const conceptoEstado = inicial.lineas[4]
  const conceptoDocumento = inicial.datosDraft.lineas[3]
  const actualizado = cambiarProveedorRevision(inicial, proveedorB)

  assert.strictEqual(actualizado.lineas[4], conceptoEstado)
  assert.strictEqual(actualizado.datosDraft.lineas[3], conceptoDocumento)
  assert.deepEqual(inicial, snapshot)
})

test('V2 proveedor: la transición es local y no ejecuta aprendizaje ni persistencia', () => {
  const fuente = cambiarProveedorRevision.toString()
  assert.doesNotMatch(fuente, /fetch|apiClient|confirmarRevision|aprenderMapping/)
  assert.doesNotThrow(() => cambiarProveedorRevision(crearEstado(), proveedorB))
})
