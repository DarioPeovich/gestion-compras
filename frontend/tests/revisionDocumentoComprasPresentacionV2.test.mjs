import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cambiarSemanticaCantidadDocumento,
  confirmarPresentacionDesdeMaestro,
  editarPresentacionOperador,
  entradaEvaluacionCantidad,
  obtenerResolucionPresentacionEfectiva,
  preguntasColumnasDetalle,
  reinterpretarColumnaDetalle,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const lineaDocumento = (uxb = '10', numeroLinea = 1) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: {
    cantidad: '1',
    valoresEconomicosObservados: [],
    valoresColumnasDetalleObservados: [
      { ordenColumna: 1, valorObservado: '1', valorDecimal: '1' },
      { ordenColumna: 2, valorObservado: uxb, valorDecimal: uxb },
    ],
  },
})

const estadoLinea = ({ packCompra = 12, packCantidad = 1 } = {}) => ({
  tipoLinea: 'ARTICULO',
  maestroArticuloProveedor: {
    estado: 'CARGADO', relacionExiste: true, packCompra, packCantidad,
  },
  actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
  resolucionPresentacion: null,
  resolucionCantidad: null,
})

const resolucionDocumento = {
  version: 2,
  semanticaCantidad: 'PRESENTACION',
  ordenColumnaUnidadesPorPresentacion: 2,
  origen: 'OPERADOR',
}

test('UxB documental resuelve la factura y no crea una actualización del maestro', () => {
  const linea = estadoLinea({ packCompra: 99, packCantidad: 1 })
  const resolucion = obtenerResolucionPresentacionEfectiva({
    lineaDocumento: lineaDocumento('10'),
    estadoLinea: linea,
    resolucionCantidadDocumento: resolucionDocumento,
  })
  assert.deepEqual(resolucion, {
    estado: 'CONFIRMADA',
    unidadesPorPresentacion: '10.000000',
    packVenta: '1.000000',
    origen: 'COLUMNA_DOCUMENTO',
  })
  assert.deepEqual(linea.actualizacionArticuloProveedor, { actualizarCodigoProveedor: false })
  assert.equal(entradaEvaluacionCantidad(
    lineaDocumento('10'), linea, 'PRESENTACION', resolucionDocumento,
  ).unidadesPorPresentacion, '10.000000')
})

test('sin UxB el maestro es sólo propuesta y requiere aceptación explícita', () => {
  const documento = lineaDocumento(null)
  documento.extraido.valoresColumnasDetalleObservados[1] = {
    ordenColumna: 2, valorObservado: null, valorDecimal: null,
  }
  const estado = {
    datosDraft: { lineas: [documento] },
    lineas: { 1: estadoLinea({ packCompra: 24, packCantidad: 1 }) },
    resolucionCantidadDocumento: resolucionDocumento,
  }
  assert.equal(obtenerResolucionPresentacionEfectiva({
    lineaDocumento: documento,
    estadoLinea: estado.lineas[1],
    resolucionCantidadDocumento: resolucionDocumento,
  }).estado, 'PROPUESTA')
  const aceptada = confirmarPresentacionDesdeMaestro(estado, 1)
  assert.deepEqual(aceptada.lineas[1].resolucionPresentacion, {
    estado: 'CONFIRMADA',
    unidadesPorPresentacion: '24.000000',
    packVenta: '1.000000',
    origen: 'MAESTRO_PROVEEDOR_ARTICULO',
  })
})

test('sin columna ni maestro el operador puede resolver Presentación por línea', () => {
  const documento = lineaDocumento(null)
  documento.extraido.valoresColumnasDetalleObservados[1].valorDecimal = null
  const estado = {
    datosDraft: { lineas: [documento] },
    lineas: { 1: estadoLinea({ packCompra: null, packCantidad: 2 }) },
    resolucionCantidadDocumento: resolucionDocumento,
  }
  const editada = editarPresentacionOperador(estado, 1, '10')
  assert.deepEqual(editada.lineas[1].resolucionPresentacion, {
    estado: 'CONFIRMADA',
    unidadesPorPresentacion: '10',
    packVenta: '2.000000',
    origen: 'OPERADOR',
  })
})

test('la inferencia OCR de columnas no aparece confirmada hasta aceptación del operador', () => {
  const datos = {
    estructuraColumnasDetalle: [
      { ordenColumna: 1, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
      { ordenColumna: 2, encabezadoObservado: 'UxB', semantica: 'UNIDADES_POR_PRESENTACION' },
    ],
    estructuraColumnasEconomicas: [],
    lineas: [lineaDocumento('10')],
  }
  const propuestas = preguntasColumnasDetalle(datos, {})
  assert.equal(propuestas[1].origen, 'OCR')
  assert.equal(propuestas[1].aceptada, false)
  assert.equal(propuestas[1].resuelta, false)

  const confirmado = reinterpretarColumnaDetalle(datos, 2, 'UNIDADES_POR_PRESENTACION')
  assert.deepEqual(confirmado.interpretacionColumnasDetalleConfirmada, {
    version: 1,
    columnas: [{ ordenColumna: 2, semantica: 'UNIDADES_POR_PRESENTACION' }],
  })
  assert.equal(preguntasColumnasDetalle(confirmado, {
    2: { semantica: 'UNIDADES_POR_PRESENTACION' },
  })[1].resuelta, true)
})

test('confirmar UxB conserva los valores y Presentación los consume por línea', () => {
  const valoresUxb = ['10', '24', '10']
  const datos = {
    estructuraColumnasDetalle: [
      { ordenColumna: 1, encabezadoObservado: 'Cantidad', semantica: 'CANTIDAD' },
      { ordenColumna: 2, encabezadoObservado: 'UxB', semantica: null },
    ],
    estructuraColumnasEconomicas: [],
    lineas: valoresUxb.map((valor, indice) => lineaDocumento(valor, indice + 1)),
  }
  const evidenciaAntes = structuredClone(datos.lineas.map(
    (linea) => linea.extraido.valoresColumnasDetalleObservados,
  ))

  const confirmado = reinterpretarColumnaDetalle(datos, 2, 'UNIDADES_POR_PRESENTACION')
  const pregunta = preguntasColumnasDetalle(confirmado)[1]

  assert.equal(pregunta.semantica, 'UNIDADES_POR_PRESENTACION')
  assert.equal(pregunta.origen, 'OPERADOR')
  assert.equal(pregunta.resuelta, true)
  assert.deepEqual(
    confirmado.lineas.map((linea) => linea.extraido.valoresColumnasDetalleObservados),
    evidenciaAntes,
  )

  const estado = cambiarSemanticaCantidadDocumento({
    datosDraft: confirmado,
    lineas: Object.fromEntries(confirmado.lineas.map((linea) => [
      linea.numeroLinea, estadoLinea(),
    ])),
    propuestasEconomicas: [],
    conciliacionEconomica: null,
  }, 'PRESENTACION')

  assert.deepEqual(
    confirmado.lineas.map((linea) => obtenerResolucionPresentacionEfectiva({
      lineaDocumento: linea,
      estadoLinea: estado.lineas[linea.numeroLinea],
      resolucionCantidadDocumento: estado.resolucionCantidadDocumento,
    })),
    valoresUxb.map((valor) => ({
      estado: 'CONFIRMADA',
      unidadesPorPresentacion: `${valor}.000000`,
      packVenta: '1.000000',
      origen: 'COLUMNA_DOCUMENTO',
    })),
  )
})

test('elegir PRESENTACION es decisión V2 y no toca PackCompra del maestro', () => {
  const estado = {
    datosDraft: {
      estructuraColumnasDetalle: [
        { ordenColumna: 2, encabezadoObservado: 'UxB', semantica: 'UNIDADES_POR_PRESENTACION' },
      ],
      lineas: [lineaDocumento('10')],
    },
    lineas: { 1: estadoLinea() },
    propuestasEconomicas: [],
    conciliacionEconomica: null,
  }
  const cambiado = cambiarSemanticaCantidadDocumento(estado, 'PRESENTACION')
  assert.deepEqual(cambiado.resolucionCantidadDocumento, {
    version: 2,
    semanticaCantidad: 'PRESENTACION',
    ordenColumnaUnidadesPorPresentacion: 2,
    origen: 'OPERADOR',
  })
  assert.deepEqual(
    cambiado.lineas[1].actualizacionArticuloProveedor,
    estado.lineas[1].actualizacionArticuloProveedor,
  )
})
