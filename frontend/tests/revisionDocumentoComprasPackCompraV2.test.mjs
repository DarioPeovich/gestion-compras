import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cambiarPackCompraRevision,
  crearEstadoMaestroArticuloProveedor,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const cantidadAutomatica = (estado = 'PROPUESTA') => ({
  estado,
  cantidadSesPropuesta: '24.000000',
  cantidadSesConfirmada: estado === 'CONFIRMADA' ? '24.000000' : null,
  origen: 'EVALUADOR',
  motivo: null,
})

const cantidadManual = () => ({
  estado: 'CONFIRMADA',
  cantidadSesPropuesta: '24.000000',
  cantidadSesConfirmada: '20.000000',
  origen: 'OPERADOR',
  motivo: null,
})

const crearLineaEstado = ({ articuloId, resolucionCantidad }) => ({
  tipoLinea: 'ARTICULO',
  sugerencia: { origen: 'CODIGO_PROVEEDOR', articulo: { articuloId } },
  candidatos: [{ articuloId: articuloId + 1 }],
  seleccionado: { articuloId, codigoSes: String(articuloId), descripcion: `Articulo ${articuloId}` },
  confirmado: true,
  mappingAprendido: true,
  origenSeleccion: 'MAPPING_EXISTENTE',
  reemplazoMappingAceptado: false,
  maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
    estado: 'CARGADO',
    proveedorId: 20,
    articuloId,
    requestId: articuloId,
    codigoProveedor: `COD-${articuloId}`,
    packCompra: 12,
    packCantidad: 6,
    relacionExiste: true,
    esCombustible: false,
  }),
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor: false,
    usarPackCompra: true,
    packCompra: '12',
    actualizarPackCompra: false,
  },
  codigoProveedorDecisionExplicita: true,
  packCompraDecisionExplicita: false,
  resolucionCantidad,
  evaluacionCantidadKey: `cantidad-${articuloId}`,
  evaluacionCantidadRequestId: articuloId,
  evaluandoCantidad: true,
  errorCantidad: 'evaluacion anterior',
})

const crearEstado = ({ semantica = 'PACK', cantidadLineaUno = cantidadAutomatica() } = {}) => ({
  datosDraft: {
    lineas: [
      {
        numeroLinea: 1,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto OCR',
          codigoProveedor: 'PROV-1',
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
        extraido: { descripcion: 'Otra linea', codigoProveedor: 'PROV-2', cantidad: '4' },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 3,
        tipoLinea: 'CONCEPTO',
        extraido: { descripcion: 'Flete', cantidad: '1' },
      },
    ],
    totalesExtraidos: { total: '500.000000' },
    resolucionesPieFactura: [{
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE',
      tributoSesId: null,
    }],
  },
  resolucionCantidadDocumento: {
    semanticaCantidad: semantica,
    guardarComoDefaultProveedor: false,
    origen: 'OPERADOR',
  },
  lineas: {
    1: crearLineaEstado({ articuloId: 101, resolucionCantidad: cantidadLineaUno }),
    2: crearLineaEstado({ articuloId: 202, resolucionCantidad: cantidadAutomatica('CONFIRMADA') }),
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

for (const estadoCantidad of ['PROPUESTA', 'CONFIRMADA']) {
  test(`V2: Pack Compra con semántica PACK invalida cantidad automática ${estadoCantidad}`, () => {
    const inicial = crearEstado({ cantidadLineaUno: cantidadAutomatica(estadoCantidad) })
    const evidencia = structuredClone(inicial.datosDraft.lineas.map((linea) => linea.extraido))
    const identidad = inicial.lineas[1].seleccionado
    const maestro = inicial.lineas[1].maestroArticuloProveedor
    const candidatos = inicial.lineas[1].candidatos
    const otraLinea = inicial.lineas[2]
    const concepto = inicial.lineas[3]

    const cambiado = cambiarPackCompraRevision(inicial, 1, '24')
    const linea = cambiado.lineas[1]

    assert.strictEqual(linea.seleccionado, identidad)
    assert.equal(linea.confirmado, true)
    assert.equal(linea.origenSeleccion, 'MAPPING_EXISTENTE')
    assert.strictEqual(linea.candidatos, candidatos)
    assert.strictEqual(linea.maestroArticuloProveedor, maestro)
    assert.equal(linea.actualizacionArticuloProveedor.packCompra, '24')
    assert.equal(linea.actualizacionArticuloProveedor.usarPackCompra, true)
    assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
    assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
    assert.equal(linea.resolucionCantidad, null)
    assert.equal(linea.evaluacionCantidadKey, null)
    assert.equal(linea.evaluacionCantidadRequestId, null)
    assert.equal(linea.evaluandoCantidad, false)
    assert.equal(linea.errorCantidad, '')
    assert.equal('resolucionEconomica' in cambiado.datosDraft.lineas[0], false)
    assert.deepEqual(cambiado.propuestasEconomicas, [{ numeroLinea: 2, estado: 'PROPUESTA' }])
    assert.equal(cambiado.conciliacionEconomica, null)
    assert.strictEqual(cambiado.lineas[2], otraLinea)
    assert.strictEqual(cambiado.lineas[3], concepto)
    assert.deepEqual(cambiado.datosDraft.lineas.map((actual) => actual.extraido), evidencia)
    assert.deepEqual(cambiado.datosDraft.lineas[1], inicial.datosDraft.lineas[1])
    assert.deepEqual(cambiado.datosDraft.totalesExtraidos, inicial.datosDraft.totalesExtraidos)
    assert.deepEqual(
      cambiado.datosDraft.resolucionesPieFactura,
      inicial.datosDraft.resolucionesPieFactura,
    )
    assert.strictEqual(cambiado.reglasEconomicas, inicial.reglasEconomicas)
    assert.strictEqual(
      cambiado.reglasEconomicasTransitorias,
      inicial.reglasEconomicasTransitorias,
    )
  })
}

test('V2: Pack Compra con semántica UNIDADES conserva cantidad y economía no dependientes', () => {
  const inicial = crearEstado({ semantica: 'UNIDADES' })
  const cantidad = inicial.lineas[1].resolucionCantidad
  const economia = inicial.datosDraft.lineas[0].resolucionEconomica
  const propuestas = inicial.propuestasEconomicas
  const conciliacion = inicial.conciliacionEconomica

  const cambiado = cambiarPackCompraRevision(inicial, 1, '24')

  assert.equal(cambiado.lineas[1].actualizacionArticuloProveedor.packCompra, '24')
  assert.equal(cambiado.lineas[1].actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.strictEqual(cambiado.lineas[1].resolucionCantidad, cantidad)
  assert.strictEqual(cambiado.datosDraft.lineas[0].resolucionEconomica, economia)
  assert.strictEqual(cambiado.propuestasEconomicas, propuestas)
  assert.strictEqual(cambiado.conciliacionEconomica, conciliacion)
})

test('V2: Pack Compra con PACK conserva Cantidad SES manual absoluta e invalida economía', () => {
  const inicial = crearEstado({ cantidadLineaUno: cantidadManual() })
  const manual = inicial.lineas[1].resolucionCantidad

  const cambiado = cambiarPackCompraRevision(inicial, 1, '24')

  assert.strictEqual(cambiado.lineas[1].resolucionCantidad, manual)
  assert.equal(cambiado.lineas[1].evaluacionCantidadKey, null)
  assert.equal('resolucionEconomica' in cambiado.datosDraft.lineas[0], false)
  assert.deepEqual(cambiado.propuestasEconomicas, [{ numeroLinea: 2, estado: 'PROPUESTA' }])
  assert.equal(cambiado.conciliacionEconomica, null)
})

test('V2: cambiar Pack Compra ignora conceptos', () => {
  const inicial = crearEstado()

  const cambiado = cambiarPackCompraRevision(inicial, 3, '24')

  assert.strictEqual(cambiado, inicial)
})

test('V2: cambiar Pack Compra es local y no ejecuta aprendizaje empresarial', () => {
  const fuente = cambiarPackCompraRevision.toString()

  assert.doesNotMatch(fuente, /fetch|apiClient|confirmarRevision|create|update|upsert/i)
})
