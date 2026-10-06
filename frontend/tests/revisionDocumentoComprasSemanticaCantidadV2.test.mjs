import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cambiarSemanticaCantidadDocumento,
  crearEstadoMaestroArticuloProveedor,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const cantidad = ({ estado = 'CONFIRMADA', origen = 'EVALUADOR', valor = '12.000000' } = {}) => ({
  estado,
  cantidadSesPropuesta: '12.000000',
  cantidadSesConfirmada: estado === 'CONFIRMADA' ? valor : null,
  origen,
  motivo: null,
})

const lineaEstado = ({ articuloId, resolucionCantidad }) => ({
  tipoLinea: 'ARTICULO',
  sugerencia: { origen: 'CODIGO_PROVEEDOR', articulo: { articuloId } },
  candidatos: [{ articuloId: articuloId + 1 }],
  seleccionado: { articuloId, descripcion: `Articulo ${articuloId}` },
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
    packCantidad: 1,
    relacionExiste: true,
    esCombustible: false,
  }),
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor: false,
    usarPackCompra: true,
    packCompra: '12',
    actualizarPackCompra: false,
  },
  resolucionCantidad,
  evaluacionCantidadKey: `evaluacion-${articuloId}`,
  evaluacionCantidadRequestId: articuloId,
  evaluandoCantidad: true,
  errorCantidad: 'error anterior',
})

const crearEstado = (semanticaCantidad) => ({
  datosDraft: {
    schemaVersion: 'compras_documento_v2',
    estructuraColumnasEconomicas: [
      { ordenColumna: 1, encabezadoObservado: 'PRECIO', semantica: 'PRECIO_UNITARIO_LISTA' },
    ],
    lineas: [
      {
        numeroLinea: 1,
        tipoLinea: 'ARTICULO',
        extraido: {
          descripcion: 'Producto OCR automatico',
          codigoProveedor: 'AUTO-1',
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
          descripcion: 'Producto OCR manual',
          codigoProveedor: 'MANUAL-2',
          cantidad: '3',
          valoresEconomicosObservados: [
            { ordenColumna: 1, valorObservado: '200', valorDecimal: '200.000000' },
          ],
        },
        resolucionEconomica: { precioCosto: { estado: 'CONFIRMADA' } },
      },
      {
        numeroLinea: 3,
        tipoLinea: 'CONCEPTO',
        extraido: { descripcion: 'Flete OCR', codigoProveedor: null, cantidad: '1' },
        resolucionEconomica: { documental: true },
      },
    ],
    resolucionCantidadDocumento: { semanticaCantidad },
  },
  resolucionCantidadDocumento: {
    semanticaCantidad,
    guardarComoDefaultProveedor: true,
    origen: 'DOCUMENTO_PERSISTIDO',
  },
  lineas: {
    1: lineaEstado({ articuloId: 101, resolucionCantidad: cantidad() }),
    2: lineaEstado({
      articuloId: 202,
      resolucionCantidad: cantidad({ origen: 'OPERADOR', valor: '10.000000' }),
    }),
    3: { tipoLinea: 'CONCEPTO', confirmado: true },
  },
  reglasEconomicas: {
    PRECIO_COSTO: { tipo: 'EXPRESION', version: 1, tokens: [] },
  },
  reglasEconomicasTransitorias: {
    PRECIO_COSTO: { tipo: 'EXPRESION', version: 1, tokens: [] },
  },
  propuestasEconomicas: [
    { numeroLinea: 1, estado: 'PROPUESTA' },
    { numeroLinea: 2, estado: 'PROPUESTA' },
  ],
  conciliacionEconomica: { estado: 'CONCILIADA' },
})

const verificarCambio = (desde, hasta) => {
  const inicial = crearEstado(desde)
  const evidencia = structuredClone(inicial.datosDraft.lineas.map((linea) => linea.extraido))
  const identidades = Object.fromEntries([1, 2].map((numero) => [numero, {
    seleccionado: inicial.lineas[numero].seleccionado,
    origenSeleccion: inicial.lineas[numero].origenSeleccion,
    sugerencia: inicial.lineas[numero].sugerencia,
    candidatos: inicial.lineas[numero].candidatos,
    maestro: inicial.lineas[numero].maestroArticuloProveedor,
  }]))

  const cambiado = cambiarSemanticaCantidadDocumento(inicial, hasta)

  assert.deepEqual(cambiado.resolucionCantidadDocumento, hasta === 'PACK'
    ? {
        semanticaCantidad: hasta,
        guardarComoDefaultProveedor: false,
        origen: 'OPERADOR',
      }
    : {
        version: 2,
        semanticaCantidad: hasta,
        ordenColumnaUnidadesPorPresentacion: null,
        origen: 'OPERADOR',
      })
  assert.equal(cambiado.lineas[1].resolucionCantidad, null)
  assert.equal(cambiado.lineas[1].evaluacionCantidadKey, null)
  assert.equal(cambiado.lineas[1].evaluacionCantidadRequestId, null)
  assert.equal(cambiado.lineas[1].evaluandoCantidad, false)
  assert.equal(cambiado.lineas[1].errorCantidad, '')
  assert.deepEqual(cambiado.lineas[2].resolucionCantidad,
    hasta === 'PACK' ? inicial.lineas[2].resolucionCantidad : null)

  for (const numero of [1, 2]) {
    assert.strictEqual(cambiado.lineas[numero].seleccionado, identidades[numero].seleccionado)
    assert.strictEqual(cambiado.lineas[numero].origenSeleccion, identidades[numero].origenSeleccion)
    assert.strictEqual(cambiado.lineas[numero].sugerencia, identidades[numero].sugerencia)
    assert.strictEqual(cambiado.lineas[numero].candidatos, identidades[numero].candidatos)
    assert.strictEqual(cambiado.lineas[numero].maestroArticuloProveedor, identidades[numero].maestro)
    assert.equal('resolucionEconomica' in cambiado.datosDraft.lineas[numero - 1], false)
  }
  assert.deepEqual(
    cambiado.datosDraft.lineas.map((linea) => linea.extraido),
    evidencia,
  )
  assert.deepEqual(cambiado.datosDraft.lineas[2].resolucionEconomica, { documental: true })
  assert.deepEqual(cambiado.reglasEconomicas, inicial.reglasEconomicas)
  assert.deepEqual(
    cambiado.reglasEconomicasTransitorias,
    inicial.reglasEconomicasTransitorias,
  )
  assert.deepEqual(cambiado.propuestasEconomicas, [])
  assert.equal(cambiado.conciliacionEconomica, null)
  assert.strictEqual(cambiado.lineas[3], inicial.lineas[3])
}

test('V2: UNIDADES a PACK invalida cantidad y economía derivadas sin borrar evidencia o matching', () => {
  verificarCambio('UNIDADES', 'PACK')
})

test('V2: PACK a UNIDADES aplica la misma invalidación dirigida', () => {
  verificarCambio('PACK', 'UNIDADES')
})

test('V2: sólo el override humano inequívoco sobrevive al cambio de semántica', () => {
  const inicial = crearEstado('UNIDADES')
  inicial.lineas[1].resolucionCantidad = cantidad({ estado: 'PROPUESTA', origen: 'EVALUADOR' })
  inicial.lineas[2].resolucionCantidad = cantidad({ origen: 'OPERADOR', valor: '7.000000' })

  const cambiado = cambiarSemanticaCantidadDocumento(inicial, 'PACK')

  assert.equal(cambiado.lineas[1].resolucionCantidad, null)
  assert.deepEqual(cambiado.lineas[2].resolucionCantidad, {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: '12.000000',
    cantidadSesConfirmada: '7.000000',
    origen: 'OPERADOR',
    motivo: null,
  })
})
