import assert from 'node:assert/strict'
import test from 'node:test'

import {
  confirmarAsociacion,
  crearEstadoMaestroArticuloProveedor,
  reabrirSeleccionArticulo,
  seleccionarArticuloRevision,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const cantidadManual = () => ({
  estado: 'CONFIRMADA',
  cantidadSesPropuesta: '12.000000',
  cantidadSesConfirmada: '10.000000',
  origen: 'OPERADOR',
  motivo: null,
})

const crearLineaEstado = (articuloId) => ({
  tipoLinea: 'ARTICULO',
  sugerencia: {
    origen: 'CODIGO_PROVEEDOR',
    articulo: { articuloId, codigoSes: String(articuloId), descripcion: `Articulo ${articuloId}` },
  },
  candidatos: [
    { articuloId, codigoSes: String(articuloId), descripcion: `Articulo ${articuloId}` },
    { articuloId: 202, codigoSes: '202', descripcion: 'Articulo 202' },
  ],
  seleccionado: { articuloId, codigoSes: String(articuloId), descripcion: `Articulo ${articuloId}` },
  confirmado: true,
  mappingAprendido: true,
  origenSeleccion: 'MAPPING_EXISTENTE',
  reemplazoMappingAceptado: true,
  cargando: false,
  solicitado: true,
  requestKey: 'candidatos-1',
  error: '',
  buscandoManual: false,
  mostrarAlternativas: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: 'CARGADO',
    proveedorId: 20,
    articuloId,
    requestId: 1,
    codigoProveedor: 'COD-A',
    packCompra: 12,
    packCantidad: 6,
    relacionExiste: true,
    esCombustible: false,
  }),
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor: true,
    usarPackCompra: true,
    packCompra: '12',
    actualizarPackCompra: true,
  },
  codigoProveedorDecisionExplicita: true,
  packCompraDecisionExplicita: true,
  resolucionCantidad: cantidadManual(),
  evaluacionCantidadKey: 'cantidad-a',
  evaluacionCantidadRequestId: 1,
  evaluandoCantidad: false,
  errorCantidad: '',
  resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
})

const crearEstado = () => ({
  datosDraft: {
    lineas: [
      {
        numeroLinea: 1,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto documental A',
          codigoProveedor: 'PROV-A',
          cantidad: '2',
          valoresEconomicosObservados: [
            { ordenColumna: 1, valorObservado: '100', valorDecimal: '100.000000' },
          ],
        },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 2,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto documental independiente',
          codigoProveedor: 'PROV-X',
          cantidad: '4',
          valoresEconomicosObservados: [],
        },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 3,
        tipoLinea: 'CONCEPTO',
        extraido: { descripcion: 'Flete', cantidad: '1' },
      },
    ],
    totalesExtraidos: { total: '363.000000' },
    resolucionesPieFactura: [{
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE',
      tributoSesId: null,
    }],
  },
  proveedor: { seleccionado: { id: 20 }, confirmado: true },
  tipo: { seleccionado: { id: 1 }, confirmado: true },
  lineas: {
    1: crearLineaEstado(101),
    2: crearLineaEstado(303),
    3: { tipoLinea: 'CONCEPTO', confirmado: true },
  },
  reglasEconomicas: { PRECIO_COSTO: { tipo: 'EXPRESION', version: 1 } },
  reglasEconomicasTransitorias: { IDC: { tipo: 'COLUMNA', version: 1 } },
  propuestasEconomicas: [
    { numeroLinea: 1, estado: 'PROPUESTA' },
    { numeroLinea: 2, estado: 'PROPUESTA' },
  ],
  conciliacionEconomica: { estado: 'CONCILIADA' },
})

test('V2: reabrir mantiene A provisional y no invalida derivados antes de elegir otro artículo', () => {
  const inicial = crearEstado()
  const linea = inicial.lineas[1]

  const reabierta = reabrirSeleccionArticulo(linea)

  assert.equal(reabierta.confirmado, false)
  assert.equal(reabierta.mostrarAlternativas, true)
  assert.strictEqual(reabierta.seleccionado, linea.seleccionado)
  assert.equal(reabierta.origenSeleccion, 'MAPPING_EXISTENTE')
  assert.strictEqual(reabierta.maestroArticuloProveedor, linea.maestroArticuloProveedor)
  assert.strictEqual(reabierta.actualizacionArticuloProveedor, linea.actualizacionArticuloProveedor)
  assert.strictEqual(reabierta.resolucionCantidad, linea.resolucionCantidad)
  assert.strictEqual(reabierta.resolucionEconomica, linea.resolucionEconomica)
  assert.equal(reabierta.reemplazoMappingAceptado, false)
})

test('V2: seleccionar manualmente B invalida dependencias de A y conserva evidencia e independencia', () => {
  const inicial = crearEstado()
  const evidencia = structuredClone(inicial.datosDraft.lineas.map((linea) => linea.extraido))
  const lineaDos = inicial.lineas[2]
  const concepto = inicial.lineas[3]
  const reglas = inicial.reglasEconomicas
  const reglasTransitorias = inicial.reglasEconomicasTransitorias
  const articuloB = { articuloId: 202, codigoSes: '202', descripcion: 'Articulo 202' }

  const cambiado = seleccionarArticuloRevision(
    inicial,
    1,
    articuloB,
    'BUSQUEDA_MANUAL',
  )

  const linea = cambiado.lineas[1]
  assert.strictEqual(linea.seleccionado, articuloB)
  assert.equal(linea.confirmado, false)
  assert.equal(linea.origenSeleccion, 'BUSQUEDA_MANUAL')
  assert.equal(linea.mappingAprendido, false)
  assert.equal(linea.reemplazoMappingAceptado, false)
  assert.deepEqual(linea.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
  assert.deepEqual(linea.actualizacionArticuloProveedor, { actualizarCodigoProveedor: false })
  assert.equal(linea.codigoProveedorDecisionExplicita, false)
  assert.equal(linea.packCompraDecisionExplicita, false)
  assert.equal(linea.resolucionCantidad, null)
  assert.equal(linea.evaluacionCantidadKey, null)
  assert.equal(linea.evaluacionCantidadRequestId, null)
  assert.equal('resolucionEconomica' in linea, false)
  assert.equal('resolucionEconomica' in cambiado.datosDraft.lineas[0], false)
  assert.deepEqual(cambiado.datosDraft.lineas.map((actual) => actual.extraido), evidencia)
  assert.strictEqual(cambiado.lineas[2], lineaDos)
  assert.strictEqual(cambiado.lineas[3], concepto)
  assert.deepEqual(cambiado.datosDraft.lineas[1], inicial.datosDraft.lineas[1])
  assert.deepEqual(cambiado.datosDraft.totalesExtraidos, inicial.datosDraft.totalesExtraidos)
  assert.deepEqual(
    cambiado.datosDraft.resolucionesPieFactura,
    inicial.datosDraft.resolucionesPieFactura,
  )
  assert.strictEqual(cambiado.reglasEconomicas, reglas)
  assert.strictEqual(cambiado.reglasEconomicasTransitorias, reglasTransitorias)
  assert.deepEqual(cambiado.propuestasEconomicas, [{ numeroLinea: 2, estado: 'PROPUESTA' }])
  assert.equal(cambiado.conciliacionEconomica, null)

  const confirmado = confirmarAsociacion(linea)
  assert.equal(confirmado.confirmado, true)
  assert.equal(confirmado.origenSeleccion, 'BUSQUEDA_MANUAL')
})

test('V2: un candidato fuzzy reemplaza el origen histórico del mapping anterior', () => {
  const inicial = crearEstado()
  const articuloB = { articuloId: 202, codigoSes: '202', descripcion: 'Articulo 202' }

  const cambiado = seleccionarArticuloRevision(inicial, 1, articuloB, 'FUZZY')

  assert.equal(cambiado.lineas[1].origenSeleccion, 'FUZZY')
  assert.notEqual(cambiado.lineas[1].origenSeleccion, 'MAPPING_EXISTENTE')
  assert.equal(cambiado.lineas[1].reemplazoMappingAceptado, false)
})

test('V2: la Cantidad SES manual se invalida porque dependía de la presentación de A', () => {
  const inicial = crearEstado()
  assert.equal(inicial.lineas[1].resolucionCantidad.origen, 'OPERADOR')

  const cambiado = seleccionarArticuloRevision(
    inicial,
    1,
    { articuloId: 202, codigoSes: '202', descripcion: 'Articulo 202' },
    'BUSQUEDA_MANUAL',
  )

  assert.equal(cambiado.lineas[1].resolucionCantidad, null)
})

test('V2: seleccionar artículo sólo transforma estado local y no ejecuta aprendizaje', () => {
  const fuente = seleccionarArticuloRevision.toString()

  assert.doesNotMatch(fuente, /fetch|apiClient|confirmarRevision|mapping|mapeo|create|update|upsert/i)
})
