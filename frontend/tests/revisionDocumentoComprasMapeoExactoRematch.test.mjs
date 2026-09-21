import assert from 'node:assert/strict'
import test from 'node:test'

import {
  aplicarMapeoExactoRevision,
  cambiarProveedorRevision,
  crearEstadoRevision,
  iniciarCargaMaestroArticuloProveedor,
  incorporarMapeosExactosProveedor,
  seleccionarArticuloRevision,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const datosBase = {
  schemaVersion: 'compras_documento_v1',
  proveedorResuelto: { estado: 'PENDIENTE', proveedorId: null },
  lineas: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Uno', codigoProveedor: 'COD-1' } },
    { numeroLinea: 2, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Dos', codigoProveedor: 'COD-2' } },
  ],
}
const sugerenciasBase = {
  tipo: null,
  proveedor: null,
  lineas: [
    { numeroLinea: 1, sugerencia: null },
    { numeroLinea: 2, sugerencia: null },
  ],
}
const PROVEEDOR_B = { id: 30, razonSocial: 'Proveedor B' }
const MAPEO_LINEA_1 = {
  numeroLinea: 1, articuloId: 501, codigoSes: '501', descripcion: 'Artículo mapeado', origenMatch: 'CODIGO_PROVEEDOR',
}

const estadoTrasCambiarAProveedorB = (datos = datosBase) => cambiarProveedorRevision(
  crearEstadoRevision({ datos, sugerencias: sugerenciasBase }),
  PROVEEDOR_B,
)

test('cambiar a un proveedor con mapping exacto resuelve la línea como MAPPING_EXISTENTE', () => {
  const trasCambio = estadoTrasCambiarAProveedorB()
  const resultado = incorporarMapeosExactosProveedor(trasCambio, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  assert.equal(resultado.lineas[1].origenSeleccion, 'MAPPING_EXISTENTE')
  assert.equal(resultado.lineas[1].confirmado, true)
  assert.equal(resultado.lineas[1].mappingAprendido, true)
  assert.deepEqual(resultado.lineas[1].seleccionado, {
    articuloId: 501, codigoSes: '501', descripcion: 'Artículo mapeado',
  })
})

test('la línea resuelta por mapping exacto queda con sugerencia asignada y no vuelve a caer en fuzzy', () => {
  const trasCambio = estadoTrasCambiarAProveedorB()
  const resultado = incorporarMapeosExactosProveedor(trasCambio, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  // La página sólo dispara la búsqueda fuzzy para líneas con `!estadoLinea.sugerencia`
  // (RevisionDocumentoComprasPage.jsx, efecto de candidatos). Que quede asignada evita una
  // segunda ruta de invalidación: reutiliza la misma guarda que ya usan las líneas resueltas
  // al extraer el documento.
  assert.deepEqual(resultado.lineas[1].sugerencia, {
    estado: 'SUGERIDO',
    origen: 'CODIGO_PROVEEDOR',
    articulo: { articuloId: 501, codigoSes: '501', descripcion: 'Artículo mapeado' },
  })
})

test('una línea sin mapping exacto permanece sin sugerencia y sigue disponible para fuzzy como hoy', () => {
  const trasCambio = estadoTrasCambiarAProveedorB()
  const resultado = incorporarMapeosExactosProveedor(trasCambio, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  assert.equal(resultado.lineas[2].sugerencia, null)
  assert.equal(resultado.lineas[2].seleccionado, null)
  assert.equal(resultado.lineas[2].confirmado, false)
  assert.equal(resultado.lineas[2].origenSeleccion, null)
})

test('una respuesta tardía de mapeos de un proveedor ya abandonado se ignora', () => {
  const trasCambioB = estadoTrasCambiarAProveedorB()
  const proveedorC = { id: 40, razonSocial: 'Proveedor C' }
  const trasCambioC = cambiarProveedorRevision(trasCambioB, proveedorC)
  const resultadoTardio = incorporarMapeosExactosProveedor(trasCambioC, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  assert.deepEqual(resultadoTardio, trasCambioC)
})

test('el mapeo exacto invalida maestro, Pack Compra y decisiones explícitas igual que cualquier reselección de artículo', () => {
  const trasCambio = estadoTrasCambiarAProveedorB()
  const conEstadoPrevio = {
    ...trasCambio,
    lineas: {
      ...trasCambio.lineas,
      1: {
        ...trasCambio.lineas[1],
        maestroArticuloProveedor: iniciarCargaMaestroArticuloProveedor(trasCambio.lineas[1], 30, 999, 1),
        actualizacionArticuloProveedor: {
          actualizarCodigoProveedor: true, actualizarPackCompra: true,
          packCompra: '10.000000', usarPackCompra: true,
        },
        codigoProveedorDecisionExplicita: true,
        packCompraDecisionExplicita: true,
      },
    },
  }
  const viaMapeoExacto = incorporarMapeosExactosProveedor(conEstadoPrevio, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  const viaSeleccionDirecta = seleccionarArticuloRevision(
    conEstadoPrevio, 1,
    { articuloId: 501, codigoSes: '501', descripcion: 'Artículo mapeado' },
    'MAPPING_EXISTENTE',
  )
  assert.deepEqual(
    viaMapeoExacto.lineas[1].maestroArticuloProveedor,
    viaSeleccionDirecta.lineas[1].maestroArticuloProveedor,
  )
  assert.deepEqual(
    viaMapeoExacto.lineas[1].actualizacionArticuloProveedor,
    viaSeleccionDirecta.lineas[1].actualizacionArticuloProveedor,
  )
  assert.equal(viaMapeoExacto.lineas[1].codigoProveedorDecisionExplicita, false)
  assert.equal(viaMapeoExacto.lineas[1].packCompraDecisionExplicita, false)
})

test('una Cantidad SES manual ya confirmada se invalida igual que ante cualquier reselección, sin preservación nueva', () => {
  const datosConCantidadManual = {
    ...datosBase,
    lineas: datosBase.lineas.map((linea) => linea.numeroLinea === 1 ? {
      ...linea,
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: '5.000000',
        origen: 'OPERADOR', motivo: null,
      },
    } : linea),
  }
  const trasCambio = estadoTrasCambiarAProveedorB(datosConCantidadManual)
  // El cambio de proveedor ya deja la Cantidad SES manual en estado provisional (AMBIGUA),
  // no en null — es `seleccionarArticuloRevision` quien la anula al reasignar artículo.
  assert.equal(trasCambio.lineas[1].resolucionCantidad?.estado, 'AMBIGUA')
  const resultado = incorporarMapeosExactosProveedor(trasCambio, PROVEEDOR_B.id, [MAPEO_LINEA_1])
  assert.equal(resultado.lineas[1].resolucionCantidad, null)
})
