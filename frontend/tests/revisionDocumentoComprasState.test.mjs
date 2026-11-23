import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { evaluarCantidadDocumentoCompras } from '../../backend/src/services/evaluadorCantidadDocumentoComprasService.js'
import { evaluarEconomiaDocumentoCompras } from '../../backend/src/services/evaluadorEconomicoDocumentoComprasService.js'

import {
  aceptarReemplazoMapping,
  actualizacionProveedorParaPayload,
  claveEvaluacionCantidad,
  cambiarPackCompraRevision,
  lineasPackCompraPendiente,
  mensajePendientePasoWizard,
  modoPackCompraRevision,
  packsCompraPuedenAvanzar,
  aplicarEvaluacionCantidad,
  aplicarEvaluacionEconomicaRevision,
  actualizarCampoExtraidoLinea,
  calcularProgresoRevision,
  cargasMaestrasSeleccionadasPendientes,
  datosMaestrosArticulosSeleccionadosListos,
  cambiarArticuloLocal,
  cambiarResolucionConceptoPieFactura,
  cambiarProveedorLocal,
  cambiarTipoLocal,
  clasificarErrorConfirmacion,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS,
  compararCodigoProveedor,
  CONFIRMACION_REVISION_ESTADOS,
  confirmarAsociacion,
  completarCargaMaestroArticuloProveedor,
  continuarRevisionDocumentoCompras,
  construirReglaPrecioFuncional,
  construirReglasEconomicasTransitorias,
  construirPacksCompraOperacionales,
  construirContextoOperacionalEconomia,
  construirConceptosPieFactura,
  construirPayloadConfirmacion,
  confirmarResolucionEconomicaPropuesta,
  columnasEconomicasRevision,
  crearBorradorReglasEconomicas,
  crearConfiguracionPrecioFuncional,
  crearEstadoDuplicado,
  crearEstadoActualizacionArticuloProveedor,
  crearEstadoMaestroArticuloProveedor,
  crearEstadoRevision,
  crearLectorMaestroArticuloProveedor,
  debeConfirmarSalida,
  DUPLICADO_ESTADOS,
  esMappingAprendido,
  etiquetaTributoObservado,
  establecerActualizacionCodigoProveedor,
  establecerTipoFiscalArticuloRevision,
  editarCantidadSes,
  editarPackCompra,
  economiaPendienteDePersistir,
  establecerActualizacionPackCompra,
  obtenerPackCompraEfectivo,
  packCompraMaestroValido,
  entradaEvaluacionCantidad,
  puedeConfirmarCambiosRevision,
  establecerRecordarSemanticaCantidadLocal,
  descripcionReglaPrecio,
  descripcionReglaTributo,
  destinosTributariosRevision,
  importeEconomicoVisible,
  incorporarCandidatos,
  iniciarCargaMaestroArticuloProveedor,
  iniciarCambioProveedorLocal,
  interpretacionEconomicaResuelta,
  liberarConfirmacion,
  mensajeAmbiguedadEconomica,
  permiteActualizarCodigoProveedor,
  reservarConfirmacion,
  RESOLUCION_CANTIDAD_ORIGENES,
  reiniciarActualizacionArticuloProveedor,
  resolverEstadoDuplicado,
  seleccionarSemanticaCantidadLocal,
  seleccionarAsociacion,
  TOTALES_DOCUMENTALES,
  TIPOS_DESCUENTO_PRECIO,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

test('Review conserva visible el CUIT OCR aunque sea inválido para matching', async () => {
  // El bloque de Identificación (tipo/proveedor/duplicado) vive en SESIdentificacionDocumento.jsx
  // desde la extracción de Fase 1 / Bloque 1; RevisionDocumentoComprasPage lo compone por props.
  const fuente = await readFile(
    new URL('../src/components/documentos/SESIdentificacionDocumento.jsx', import.meta.url),
    'utf8',
  )
  assert.match(
    fuente,
    /PDF: \{valorVisible\(proveedorExtraido\.razonSocial\)\} — CUIT \{valorVisible\(proveedorExtraido\.cuit\)\}/,
  )
})

const datos = {
  encabezado: {},
  lineas: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Repetido' }, resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000', cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null } },
    { numeroLinea: 2, tipoLinea: 'ARTICULO', extraido: { descripcion: 'Repetido' }, resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesPropuesta: null, cantidadSesConfirmada: '1.000000', origen: 'OPERADOR', motivo: null } },
    { numeroLinea: 3, tipoLinea: 'CONCEPTO', extraido: { descripcion: 'Flete' } },
  ],
}

const cargarMaestroParaDefaults = (linea, ficha, codigoDocumento = 'ABC', requestId = 1) => (
  completarCargaMaestroArticuloProveedor(
    iniciarCargaMaestroArticuloProveedor(linea, 20, 100, requestId),
    { proveedorId: 20, articuloId: 100, requestId, ficha, codigoDocumento },
  )
)

test('default de código sólo propone aprender novedades válidas y respeta destildado durante recargas', () => {
  for (const [relacion_existe, artic_proveed_id, codigoDocumento, esperado] of [
    [false, null, 'ABC', true], [true, null, 'ABC', true],
    [true, 'XYZ', 'ABC', true], [true, 'ABC', 'ABC', false],
    [true, ' abc ', 'ABC', false], [false, null, '', false],
  ]) {
    const ficha = { relacion_existe, artic_proveed_id, pack_compra: 24 }
    let linea = cargarMaestroParaDefaults({}, ficha, codigoDocumento)
    assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, esperado)
    linea = establecerActualizacionCodigoProveedor(linea, false)
    linea = cargarMaestroParaDefaults(linea, ficha, codigoDocumento, 2)
    assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
    assert.equal(linea.codigoProveedorDecisionExplicita, true)
  }
})

test('Pack Compra deriva la escritura sólo para diferencias con el maestro', () => {
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 24 }
  const original = cargarMaestroParaDefaults({}, ficha)
  assert.equal(editarPackCompra(original, '24.000000').actualizacionArticuloProveedor.actualizarPackCompra, false)
  assert.equal(editarPackCompra(original, '00024').actualizacionArticuloProveedor.actualizarPackCompra, false)
  assert.equal(editarPackCompra(original, 'inválido').actualizacionArticuloProveedor.actualizarPackCompra, false)
  let linea = editarPackCompra(original, '30')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  // La necesidad de escritura se deriva siempre: recargar la ficha no la pierde mientras el valor difiera del maestro.
  linea = cargarMaestroParaDefaults(linea, ficha, 'ABC', 2)
  assert.equal(obtenerPackCompraEfectivo(linea), '30')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  linea = editarPackCompra(linea, '24.000000')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  linea = establecerActualizacionCodigoProveedor(linea, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  for (const maestro of [
    { relacion_existe: false, pack_compra: null },
    { relacion_existe: true, pack_compra: 0 },
  ]) {
    const nueva = editarPackCompra(cargarMaestroParaDefaults({}, maestro), '24')
    assert.equal(nueva.actualizacionArticuloProveedor.actualizarPackCompra, true)
  }
})

test('Pack Compra persistido igual al maestro no escribe; una decisión distinta con flag histórico false sí', () => {
  const decision = { actualizarCodigoProveedor: false, actualizarPackCompra: false,
    packCompra: '24.000000', usarPackCompra: true }
  const persistidos = { ...datos, lineas: [{ ...datos.lineas[0], actualizacionArticuloProveedor: decision }] }
  const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 24 }
  let linea = cargarMaestroParaDefaults(estado.lineas[1], ficha)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  linea = editarPackCompra(linea, '024.000')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  linea = editarPackCompra(linea, '25')
  assert.equal(linea.actualizacionArticuloProveedor.packCompra, '25')
  assert.equal(linea.actualizacionArticuloProveedor.usarPackCompra, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.packCompraDecisionExplicita, false)
  linea = aplicarEvaluacionCantidad(linea, { estado: 'PROPUESTA', cantidadSesPropuesta: '25.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null })
  linea = cargarMaestroParaDefaults(linea, ficha, 'ABC', 2)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  linea = editarPackCompra(linea, '25.000000')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  linea = editarPackCompra(linea, '26')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  linea = editarPackCompra(linea, '24')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
})

test('código persistido destildado admite aprendizaje tras cambiar efectivamente de ABC a XYZ', () => {
  const persistidos = { ...datos, lineas: [{ ...datos.lineas[0],
    actualizacionArticuloProveedor: { actualizarCodigoProveedor: false } }] }
  const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC' }
  let linea = cargarMaestroParaDefaults(estado.lineas[1], ficha, 'ABC')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  linea = reiniciarActualizacionArticuloProveedor(linea)
  linea = cargarMaestroParaDefaults(linea, ficha, 'XYZ', 2)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  linea = establecerActualizacionCodigoProveedor(linea, false)
  linea = cargarMaestroParaDefaults(linea, ficha, 'XYZ', 3)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
})

test('reapertura preserva el código persistido y deriva la escritura de Pack Compra desde el valor confirmado', () => {
  for (const actualizarCodigoProveedor of [false, true]) {
    for (const actualizarPackCompra of [false, true]) {
      const decision = { actualizarCodigoProveedor, actualizarPackCompra,
        packCompra: '30.000000', usarPackCompra: true }
      const persistidos = { ...datos, lineas: [{ ...datos.lineas[0], actualizacionArticuloProveedor: decision }] }
      const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
      let linea = cargarMaestroParaDefaults(estado.lineas[1], {
        relacion_existe: true, artic_proveed_id: 'OTRO', pack_compra: 24,
      })
      linea = aplicarEvaluacionCantidad(linea, {
        estado: 'PROPUESTA', cantidadSesPropuesta: '30.000000', cantidadSesConfirmada: null,
        origen: 'EVALUADOR', motivo: null,
      })
      // Pack 30 confirmado vs maestro 24: escribe aunque el flag histórico sea false.
      assert.deepEqual(linea.actualizacionArticuloProveedor, { ...decision, actualizarPackCompra: true })
      assert.deepEqual(persistidos.lineas[0].actualizacionArticuloProveedor, decision)
    }
  }
})

test('Pack Compra operacional resuelve sin relación, reevalúa y respeta override manual', () => {
  const evidencia = { extraido: { cantidad: '2' } }
  let linea = {
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: 'CARGADO', relacionExiste: false, packCompra: null, packCantidad: 0,
    }),
    actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
  }
  const evaluarLinea = (actual, semantica = 'PACK') => evaluarCantidadDocumentoCompras(
    entradaEvaluacionCantidad(evidencia, actual, semantica),
  )
  assert.equal(evaluarLinea(linea).estado, 'AMBIGUA')
  assert.equal(evaluarLinea(linea, 'UNIDADES').cantidadSesPropuesta, '2.000000')
  assert.equal(packCompraMaestroValido(linea), false)
  linea = editarPackCompra(linea, '24')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.maestroArticuloProveedor.relacionExiste, false)
  assert.equal(linea.maestroArticuloProveedor.packCompra, null)
  assert.equal(evaluarLinea(linea).cantidadSesPropuesta, '48.000000')
  assert.equal(evaluarCantidadDocumentoCompras(entradaEvaluacionCantidad(
    { extraido: { cantidad: '1' } }, linea, 'PACK',
  )).cantidadSesPropuesta, '24.000000')
  linea = aplicarEvaluacionCantidad(linea, evaluarLinea(linea), 'anterior')
  linea = editarPackCompra(linea, '12')
  assert.equal(linea.resolucionCantidad, null)
  assert.equal(linea.evaluacionCantidadKey, null)
  assert.equal(evaluarLinea(linea).cantidadSesPropuesta, '24.000000')
  linea = editarCantidadSes(linea, '6')
  linea = editarPackCompra(linea, '24')
  assert.strictEqual(aplicarEvaluacionCantidad(linea, evaluarLinea(linea)), linea)
  assert.equal(linea.resolucionCantidad.cantidadSesConfirmada, '6')
  linea = establecerActualizacionPackCompra(linea, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  linea = establecerActualizacionCodigoProveedor(linea, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  linea = reiniciarActualizacionArticuloProveedor(linea)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  assert.equal(linea.actualizacionArticuloProveedor.packCompra, '24')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.deepEqual(evidencia, { extraido: { cantidad: '2' } })
})

test('ficha maestra conserva sólo es_combustible booleano sin perder false', () => {
  for (const [es_combustible, esperado] of [[false, false], [true, true], [0, null], ['false', null], [undefined, null]]) {
    const linea = cargarMaestroParaDefaults({}, {
      relacion_existe: true,
      artic_proveed_id: '526',
      pack_compra: 1,
      pack_cantidad: 1,
      ...(es_combustible === undefined ? {} : { es_combustible }),
    })
    assert.equal(linea.maestroArticuloProveedor.esCombustible, esperado)
  }
})

test('maestro válido no pide Pack Compra; decisión persistida tiene precedencia y PACK < 1 sigue ambiguo', () => {
  const linea = {
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
      estado: 'CARGADO', relacionExiste: true, packCompra: 24, packCantidad: 0,
    }),
    actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
  }
  assert.equal(packCompraMaestroValido(linea), true)
  assert.equal(obtenerPackCompraEfectivo(linea), 24)
  assert.equal(obtenerPackCompraEfectivo(editarPackCompra(linea, '12')), '12')
  const resultado = evaluarCantidadDocumentoCompras(entradaEvaluacionCantidad(
    { extraido: { cantidad: '0.006' } }, linea, 'PACK',
  ))
  assert.equal(resultado.cantidadSesPropuesta, '0.144000')
  assert.equal(resultado.estado, 'AMBIGUA')
  assert.equal(resultado.motivo, 'REQUIERE_REVISION_OPERADOR')
})

test('Pack Compra se reconstruye al reabrir y no se pierde al cargar ficha maestra', () => {
  const decision = {
    actualizarCodigoProveedor: false, packCompra: '24.000000',
    usarPackCompra: true, actualizarPackCompra: false,
  }
  const persistidos = { ...datos, lineas: datos.lineas.map((linea) => ({
    ...linea, ...(linea.tipoLinea === 'ARTICULO' ? { actualizacionArticuloProveedor: decision } : {}),
  })) }
  const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
  assert.deepEqual(estado.lineas[1].actualizacionArticuloProveedor, decision)
  const cargando = iniciarCargaMaestroArticuloProveedor(estado.lineas[1], 20, 100, 1,
    { conservarActualizacion: true })
  const cargada = completarCargaMaestroArticuloProveedor(cargando, {
    proveedorId: 20, articuloId: 100, requestId: 1,
    ficha: { relacion_existe: true, pack_compra: 12, pack_cantidad: 0 },
  })
  assert.equal(obtenerPackCompraEfectivo(cargada), '24.000000')
  // Confirmado 24 vs maestro 12: la escritura se deriva (el flag histórico false no la descarta).
  assert.deepEqual(cargada.actualizacionArticuloProveedor, { ...decision, actualizarPackCompra: true })
})

test('PackCompra maestro queda disponible para evaluación sin solicitar aprendizaje', () => {
  const base = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const cargando = iniciarCargaMaestroArticuloProveedor(base.lineas[1], 20, 100, 1)
  const cargada = completarCargaMaestroArticuloProveedor(cargando, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 1,
    ficha: {
      relacion_existe: true,
      pack_compra: 24,
      pack_cantidad: 1,
      artic_proveed_id: 'ABC',
      es_combustible: false,
    },
    codigoDocumento: 'ABC',
  })
  const estado = {
    ...base,
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
    lineas: { ...base.lineas, 1: cargada },
  }
  estado.lineas[1].resolucionCantidad = {
    ...estado.lineas[1].resolucionCantidad,
    estado: 'CONFIRMADA',
    cantidadSesConfirmada: '6',
  }
  estado.lineas[1].seleccionado = {
    ...estado.lineas[1].seleccionado,
    articuloId: '100',
  }
  assert.deepEqual(cargada.actualizacionArticuloProveedor, {
    actualizarCodigoProveedor: false,
    packCompra: '24',
    usarPackCompra: true,
    actualizarPackCompra: false,
  })
  assert.deepEqual(construirPacksCompraOperacionales(estado), [{
    numeroLinea: 1,
    packCompra: '24.000000',
  }])
  assert.deepEqual(construirContextoOperacionalEconomia(estado), {
    semanticaCantidad: 'PACK',
    articulos: [{
      numeroLinea: 1,
      articuloId: 100,
      esCombustible: false,
      cantidadSesConfirmada: '6.000000',
    }],
  })
})

test('la carga maestra invalida una evaluación iniciada antes de conocer el Pack Compra', () => {
  const base = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const lineaAnterior = {
    ...base.lineas[1],
    evaluacionCantidadKey: 'PACK:1:0::true',
    evaluacionCantidadRequestId: 7,
    evaluandoCantidad: true,
    resolucionCantidad: {
      estado: 'AMBIGUA',
      cantidadSesPropuesta: null,
      cantidadSesConfirmada: null,
      origen: 'EVALUADOR',
      motivo: 'PACK_COMPRA_INVALIDO',
    },
  }
  const cargada = completarCargaMaestroArticuloProveedor(
    iniciarCargaMaestroArticuloProveedor(lineaAnterior, 20, 100, 8),
    {
      proveedorId: 20,
      articuloId: 100,
      requestId: 8,
      ficha: { relacion_existe: true, pack_compra: 12, pack_cantidad: 0 },
    },
  )

  assert.equal(obtenerPackCompraEfectivo(cargada), '12')
  assert.equal(cargada.resolucionCantidad, null)
  assert.equal(cargada.evaluacionCantidadKey, null)
  assert.equal(cargada.evaluacionCantidadRequestId, null)
  assert.equal(cargada.evaluandoCantidad, false)
})

test('resolver el tipo fiscal conserva la decisión operativa e invalida la conciliación', () => {
  const estado = {
    lineas: {
      10: {
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
          estado: 'CARGADO',
          esCombustible: null,
        }),
      },
    },
    propuestasEconomicas: [{
      numeroLinea: 10,
      estado: 'AMBIGUA',
      motivo: 'TIPO_ARTICULO_NO_RESUELTO',
    }],
    conciliacionEconomica: { estado: 'NO_CONCILIADA' },
  }

  const resuelto = establecerTipoFiscalArticuloRevision(estado, 10, false)

  assert.equal(resuelto.lineas[10].maestroArticuloProveedor.esCombustible, false)
  assert.equal(resuelto.propuestasEconomicas, estado.propuestasEconomicas)
  assert.equal(resuelto.conciliacionEconomica, null)
  assert.equal(estado.lineas[10].maestroArticuloProveedor.esCombustible, null)
})

test('confirmación de Review transporta Pack Compra canónico sin exigir guardar maestro', () => {
  const documentoDatos = {
    ...datosResueltos,
    resolucionCantidadDocumento: { semanticaCantidad: 'PACK' },
    lineas: [{
      ...datos.lineas[0],
      extraido: { cantidad: '1' },
      resolucionArticulo: { estado: 'RESUELTO', articuloId: 100,
        codigoSes: '100', descripcionSes: 'Artículo', origenMatch: 'SELECCION_OPERADOR' },
    }],
  }
  const estado = crearEstadoRevision({ datos: documentoDatos, sugerencias })
  estado.lineas[1].maestroArticuloProveedor = crearEstadoMaestroArticuloProveedor({
    estado: 'CARGADO', relacionExiste: false, packCompra: null, packCantidad: 0,
  })
  estado.lineas[1] = editarPackCompra(estado.lineas[1], '24')
  estado.lineas[1] = establecerActualizacionPackCompra(estado.lineas[1], false)
  estado.lineas[1] = aplicarEvaluacionCantidad(estado.lineas[1], evaluarCantidadDocumentoCompras(
    entradaEvaluacionCantidad(documentoDatos.lineas[0], estado.lineas[1], 'PACK'),
  ))
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-08-24T10:00:00.000Z' }, estado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.deepEqual(payload.articulosConfirmados[0].actualizacionArticuloProveedor, {
    actualizarCodigoProveedor: false, packCompra: '24.000000',
    usarPackCompra: true, actualizarPackCompra: false,
  })
  assert.equal(payload.articulosConfirmados[0].resolucionCantidad.cantidadSesConfirmada, '24.000000')
  assert.equal(payload.articulosConfirmados[0].resolucionCantidad.origen, 'EVALUADOR')
  assert.deepEqual(documentoDatos.lineas[0].extraido, { cantidad: '1' })
})

const sugerencias = {
  tipo: { tipo: { id: 10, descripcion: 'Factura A', descripAbrev: 'FacCmp_A' } },
  proveedor: { proveedor: { id: 20, razonSocial: 'Proveedor' } },
  lineas: [
    { numeroLinea: 1, sugerencia: { articulo: { articuloId: 100, descripcion: 'Artículo' } } },
    { numeroLinea: 2, sugerencia: null },
    { numeroLinea: 3, sugerencia: null },
  ],
}

test('Review muestra una sola decisión accesible de cantidad junto al proveedor', async () => {
  // Fase 2 / Paso 1: el sector de cantidad vive en SESInterpretacionDocumento.jsx (bloque
  // Interpretación), compuesto desde RevisionDocumentoComprasPage sin ningún gate de
  // revisionPersistida — sigue pudiendo resolverse antes de la primera confirmación.
  // Fase 2 / Paso 3: la pregunta y las opciones usan terminología humana, no enums técnicos.
  const fuente = await readFile(
    new URL('../src/components/documentos/SESInterpretacionDocumento.jsx', import.meta.url),
    'utf8',
  )
  assert.equal(
    fuente.match(/¿Qué representa el valor de la columna Cantidad\?/g)?.length,
    1,
  )
  assert.match(fuente, /type="radio"/)
  assert.match(fuente, /UNIDADES: 'Unidades'/)
  assert.match(fuente, /PACK: 'Packs o presentaciones de compra'/)
  assert.match(fuente, /label="Recordar esta interpretación para las próximas facturas de este proveedor"/)
  assert.doesNotMatch(fuente, /revisionPersistida/)
})

test('Review sigue habilitando Continuar/Guardar cambios según cantidad SES modificada', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(fuente, /!puedeContinuarIngreso && !puedeConfirmarCambios/)
  assert.match(fuente, /setCantidadSesModificada\(true\)/)
  assert.doesNotMatch(fuente, /Guardar decisión/)
  assert.match(
    fuente,
    /const guardandoCambiosRevision = revisionPersistida\s*&& puedeConfirmarCambios\s*&& !puedeContinuarIngreso/,
  )
  assert.match(
    fuente,
    /guardandoCambiosRevision\s*\? 'Guardar cambios'\s*:\s*revisionPersistida\s*\? 'Continuar al ingreso'\s*:\s*'Continuar'/,
  )
  assert.match(fuente, /onClick=\{continuar\}/)
})

test('reapertura permite confirmar sólo Cantidad SES sin cambiar semántica', async () => {
  const persistidos = {
    ...datosResueltos,
    resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
    lineas: datosResueltos.lineas.map((linea) => linea.tipoLinea === 'ARTICULO' ? {
      ...linea,
      resolucionArticulo: {
        estado: 'RESUELTO', articuloId: 100 + linea.numeroLinea,
        codigoSes: String(100 + linea.numeroLinea), descripcionSes: 'Artículo',
        origenMatch: 'SELECCION_OPERADOR',
      },
    } : linea),
  }
  const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
  const semanticaAnterior = estado.resolucionCantidadDocumento
  estado.lineas[1] = editarCantidadSes(estado.lineas[1], '6')
  const puedeConfirmar = puedeConfirmarCambiosRevision({
    revisionPersistida: true, semanticaCantidadModificada: false, cantidadSesModificada: true,
  })
  assert.equal(puedeConfirmar, true)
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true, semanticaCantidadModificada: false, cantidadSesModificada: false,
  }), false)
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true, semanticaCantidadModificada: true, cantidadSesModificada: false,
  }), true)
  const eventos = []
  await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: false,
    confirmarRevision: async () => {
      assert.equal(puedeConfirmar, true)
      conPackResuelto(estado)
      const payload = construirPayloadConfirmacion({
        documento: { updatedAt: '2026-08-24T10:00:00.000Z' }, estado,
        duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
      })
      assert.equal(payload.articulosConfirmados[0].resolucionCantidad.cantidadSesConfirmada, '6')
      assert.equal(payload.articulosConfirmados[0].resolucionCantidad.origen, 'OPERADOR')
      eventos.push('confirmar')
      return true
    },
    navegarIngreso: () => eventos.push('navegar'),
  })
  assert.deepEqual(eventos, ['confirmar', 'navegar'])
  assert.deepEqual(estado.resolucionCantidadDocumento, semanticaAnterior)
  const reabierto = crearEstadoRevision({ datos: {
    ...persistidos,
    lineas: persistidos.lineas.map((linea) => linea.numeroLinea === 1
      ? { ...linea, resolucionCantidad: estado.lineas[1].resolucionCantidad }
      : linea),
  }, sugerencias })
  assert.strictEqual(aplicarEvaluacionCantidad(reabierto.lineas[1], {
    estado: 'PROPUESTA', cantidadSesPropuesta: '99.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }), reabierto.lineas[1])
})

test('Continuar al ingreso confirma cambios pendientes y navega sólo después del éxito', async () => {
  const eventos = []
  const resultado = await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: false,
    confirmarRevision: async () => {
      eventos.push('confirmar-revision')
      return { listoParaRegistrar: true }
    },
    recargarRevision: async () => eventos.push('recargar-revision'),
    navegarIngreso: () => eventos.push('navegar-ingreso'),
  })

  assert.equal(resultado, true)
  assert.deepEqual(eventos, ['confirmar-revision', 'navegar-ingreso'])
})

test('Continuar permanece en Review y recarga una vez tras una confirmación intermedia', async () => {
  const eventos = []
  let confirmaciones = 0
  let recargas = 0
  let navegaciones = 0
  const resultado = await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: false,
    confirmarRevision: async () => {
      confirmaciones += 1
      eventos.push('confirmar-revision')
      return { listoParaRegistrar: false }
    },
    recargarRevision: async () => {
      recargas += 1
      eventos.push('recargar-revision')
    },
    navegarIngreso: () => { navegaciones += 1 },
  })

  assert.equal(resultado, false)
  assert.equal(confirmaciones, 1)
  assert.equal(recargas, 1)
  assert.equal(navegaciones, 0)
  assert.deepEqual(eventos, ['confirmar-revision', 'recargar-revision'])
})

test('Continuar al ingreso navega directamente cuando no hay cambios pendientes', async () => {
  let confirmaciones = 0
  let navegaciones = 0
  const resultado = await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: true,
    confirmarRevision: async () => {
      confirmaciones += 1
      return true
    },
    navegarIngreso: () => { navegaciones += 1 },
  })

  assert.equal(resultado, true)
  assert.equal(confirmaciones, 0)
  assert.equal(navegaciones, 1)
})

test('Continuar al ingreso no navega cuando confirmar-revision falla', async () => {
  let navegaciones = 0
  let recargas = 0
  const resultado = await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: false,
    confirmarRevision: async () => false,
    recargarRevision: async () => { recargas += 1 },
    navegarIngreso: () => { navegaciones += 1 },
  })

  assert.equal(resultado, false)
  assert.equal(navegaciones, 0)
  assert.equal(recargas, 0)
})

test('Review conecta la recarga real al resultado intermedio de confirmar-revision', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(fuente, /return \{ listoParaRegistrar: resultado\.documento\.listoParaRegistrar \}/)
  assert.match(fuente, /recargarRevision: cargarRevision,/)
  assert.match(fuente, /const resultado = await obtenerRevision\(documentoId\)/)
  // El estado se reconstruye desde la respuesta de GET /revision (con su interpretación aprendida, si la hay).
  assert.match(fuente, /const estadoInicial = crearEstadoRevision\(resultado\)[\s\S]*?const estadoRevision = conPerfil\.estado\s+setEstado\(estadoRevision\)/)
  assert.match(fuente, /Revisión guardada\. Continúe con los datos pendientes\./)
})

test('un click de continuación ejecuta una única confirmar-revision aunque no quede listo', async () => {
  const eventos = []
  const resultado = await continuarRevisionDocumentoCompras({
    puedeContinuarIngreso: false,
    confirmarRevision: async () => {
      eventos.push('confirmar-revision')
      return { listoParaRegistrar: false }
    },
    recargarRevision: async () => eventos.push('recargar-revision'),
    navegarIngreso: () => eventos.push('navegar-ingreso'),
  })

  assert.equal(resultado, false)
  assert.deepEqual(eventos, ['confirmar-revision', 'recargar-revision'])
})

test('Review no reconfirma automáticamente después de recargar una confirmación no lista', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(fuente, /recargarRevision: cargarRevision,/)
  assert.equal(fuente.match(/continuarRevisionDocumentoCompras\(\{/g).length, 1)
  assert.doesNotMatch(fuente, /continuacionSolicitada|intentosContinuacionRef|decidirContinuacionTrasRecarga/)
})

test('Review vuelve a verificar duplicado después de recargar los mismos identificadores', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )

  assert.match(fuente, /const \[revisionDuplicado, setRevisionDuplicado\] = useState\(0\)/)
  assert.match(
    fuente,
    /const resultado = await obtenerRevision\(documentoId\)[\s\S]*?setDuplicado\(crearEstadoDuplicado\(\)\)\s*setRevisionDuplicado\(\(revision\) => revision \+ 1\)/,
  )
  assert.match(
    fuente,
    /useEffect\(\(\) => \{[\s\S]*?verificarDuplicadoDocumento\(\{[\s\S]*?\}\)[\s\S]*?\}, \[[\s\S]*?reintentoDuplicado,\s*revisionDuplicado,\s*tipoIdDuplicado,\s*\]\)/,
  )
  assert.equal(fuente.match(/setRevisionDuplicado\(\(revision\) => revision \+ 1\)/g)?.length, 1)
})

test('Review persistido separa la evidencia de los controles operacionales', async () => {
  // Bloque 3A: el JSX de una línea de artículo/concepto vive ahora en
  // SESLineaArticuloRevision.jsx; el orden relativo de sus fieldsets/controles
  // se verifica ahí, y el wiring de estado de página se sigue verificando en
  // RevisionDocumentoComprasPage.jsx.
  const [fuente, componente] = await Promise.all([
    readFile(
      new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
      'utf8',
    ),
    readFile(
      new URL('../src/components/documentos/SESLineaArticuloRevision.jsx', import.meta.url),
      'utf8',
    ),
  ])
  const inicioArticulo = componente.indexOf('export default function SESLineaArticuloRevision')
  const primerBloqueo = componente.indexOf(
    'disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}',
    inicioArticulo,
  )
  const cierrePrimerBloqueo = componente.indexOf('</fieldset>', primerBloqueo)
  const detalle = componente.indexOf("'Ver / editar datos extraídos'", cierrePrimerBloqueo)
  const segundoBloqueo = componente.indexOf(
    'disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}',
    detalle,
  )
  const cantidadSes = componente.indexOf('<SESField label="Cantidad SES">', segundoBloqueo)

  assert.ok(primerBloqueo > inicioArticulo)
  assert.ok(cierrePrimerBloqueo < detalle)
  assert.ok(detalle < segundoBloqueo)
  assert.ok(segundoBloqueo < cantidadSes)
  assert.match(fuente, /setDatosExtraidosModificados\(true\)/)
  assert.match(fuente, /datosExtraidosModificados,/)
  assert.equal(
    puedeConfirmarCambiosRevision({
      revisionPersistida: true,
      semanticaCantidadModificada: false,
      cantidadSesModificada: false,
      articuloModificado: false,
      datosExtraidosModificados: true,
    }),
    true,
  )
  assert.match(
    fuente,
    /setRevisionPersistida\(revisionDocumentalPersistida\(resultado\)\)[\s\S]*?setDatosExtraidosModificados\(false\)/,
  )
  assert.match(
    fuente,
    /setRevisionPersistida\(true\)[\s\S]*?setDatosExtraidosModificados\(false\)/,
  )
  assert.doesNotMatch(
    componente.slice(cierrePrimerBloqueo, segundoBloqueo),
    /reabrirArticulo|cambiarArticuloLocal/,
  )
})

test('footer distingue guardar cambios, continuar y confirmación en curso', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  const inicioFooter = fuente.indexOf('className="sticky bottom-0')
  const footer = fuente.slice(inicioFooter)

  assert.ok(inicioFooter >= 0)
  assert.match(footer, /CONFIRMACION_REVISION_ESTADOS\.GUARDANDO\s*\? 'Guardando revisión\.\.\.'/)
  assert.match(footer, /guardandoCambiosRevision\s*\? 'Guardar cambios'/)
  assert.match(footer, /revisionPersistida\s*\? 'Continuar al ingreso'\s*:\s*'Continuar'/)
  assert.equal(footer.match(/onClick=\{continuar\}/g)?.length, 2)
  assert.doesNotMatch(footer, /onClick=\{confirmarRevisionActual\}/)
})

test('edición económica sincroniza el campo semántico y sólo su valor observado', () => {
  const datosEconomicos = {
    schemaVersion: 'compras_documento_v2',
    estructuraColumnasEconomicas: [
      { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
      { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
      { ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
    ],
    lineas: [{
      numeroLinea: 4,
      tipoLinea: 'ARTICULO',
      resolucionArticulo: { articuloId: 5072, esCombustible: false },
      extraido: {
        cantidad: '1.000',
        precioUnitarioLista: '12407.21',
        descuentoImporte: null,
        valoresEconomicosObservados: [
          { ordenColumna: 4, valorObservado: '12407.21', valorDecimal: '12407.21' },
          { ordenColumna: 5, valorObservado: null, valorDecimal: null },
          { ordenColumna: 6, valorObservado: '426.32', valorDecimal: '426.32' },
        ],
      },
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesConfirmada: '12.000000',
      },
    }],
  }

  const conCero = actualizarCampoExtraidoLinea({
    datos: datosEconomicos, numeroLinea: 4, campo: 'descuentoImporte', valor: 0,
  })
  assert.equal(conCero.lineas[0].extraido.descuentoImporte, '0')
  assert.deepEqual(conCero.lineas[0].extraido.valoresEconomicosObservados, [
    { ordenColumna: 4, valorObservado: '12407.21', valorDecimal: '12407.21' },
    { ordenColumna: 5, valorObservado: '0', valorDecimal: '0' },
    { ordenColumna: 6, valorObservado: '426.32', valorDecimal: '426.32' },
  ])
  assert.deepEqual(conCero.lineas[0].resolucionArticulo, {
    articuloId: 5072, esCombustible: false,
  })
  assert.deepEqual(conCero.lineas[0].resolucionCantidad, {
    estado: 'CONFIRMADA', cantidadSesConfirmada: '12.000000',
  })
  assert.equal(datosEconomicos.lineas[0].extraido.descuentoImporte, null)

  const estadoLinea = {
    confirmado: true,
    seleccionado: { articuloId: 5072 },
    origenSeleccion: 'BUSQUEDA_MANUAL',
    reemplazoMappingAceptado: false,
    maestroArticuloProveedor: {
      esCombustible: false,
      packCompra: 12,
      packCantidad: 1,
      relacionExiste: true,
    },
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    resolucionCantidad: conCero.lineas[0].resolucionCantidad,
  }
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-09-10T10:00:00.000Z' },
    estado: {
      datosDraft: conCero,
      tipo: { confirmado: true, seleccionado: { id: 10, descripAbrev: 'FacCmp_A' } },
      proveedor: { confirmado: true, seleccionado: { id: 149 } },
      lineas: { 4: estadoLinea },
      resolucionCantidadDocumento: null,
    },
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.equal(payload.datos.lineas[0].extraido.descuentoImporte, '0')
  assert.deepEqual(payload.datos.lineas[0].extraido.valoresEconomicosObservados[1], {
    ordenColumna: 5, valorObservado: '0', valorDecimal: '0',
  })
  assert.deepEqual(payload.articulosConfirmados[0], {
    numeroLinea: 4,
    articuloId: 5072,
    esCombustible: false,
    origenSeleccion: 'BUSQUEDA_MANUAL',
    reemplazoMappingAceptado: false,
    actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
    resolucionCantidad: conCero.lineas[0].resolucionCantidad,
  })
  assert.equal(estadoLinea.maestroArticuloProveedor.packCompra, 12)

  const otraLinea = {
    numeroLinea: 5,
    tipoLinea: 'ARTICULO',
    extraido: { descuentoImporte: null, valoresEconomicosObservados: [] },
  }
  const conOtraLinea = actualizarCampoExtraidoLinea({
    datos: { ...datosEconomicos, lineas: [...datosEconomicos.lineas, otraLinea] },
    numeroLinea: 4,
    campo: 'descuentoImporte',
    valor: '0',
  })
  assert.strictEqual(conOtraLinea.lineas[1], otraLinea)

  const positivo = actualizarCampoExtraidoLinea({
    datos: datosEconomicos, numeroLinea: 4, campo: 'descuentoImporte', valor: '15.50',
  })
  assert.equal(positivo.lineas[0].extraido.descuentoImporte, '15.50')
  assert.deepEqual(positivo.lineas[0].extraido.valoresEconomicosObservados[1], {
    ordenColumna: 5, valorObservado: '15.50', valorDecimal: '15.50',
  })
})

test('BONIF manual cero sobrevive hidratación y permite evaluar Lincoln 5072 y 7035', () => {
  const estructuraColumnasEconomicas = [
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
    { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
  ]
  const crearLinea = (numeroLinea, precio, cantidad, cantidadSes, packCompra) => ({
    numeroLinea,
    tipoLinea: 'ARTICULO',
    extraido: {
      cantidad,
      netoLinea: null,
      precioUnitarioLista: precio,
      descuentoImporte: null,
      valoresEconomicosObservados: [
        { ordenColumna: 4, valorObservado: precio, valorDecimal: precio },
        { ordenColumna: 5, valorObservado: null, valorDecimal: null },
      ],
    },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: cantidadSes },
    actualizacionArticuloProveedor: {
      actualizarCodigoProveedor: false,
      packCompra,
      usarPackCompra: true,
      actualizarPackCompra: false,
    },
  })
  let persistibles = {
    schemaVersion: 'compras_documento_v2',
    estructuraColumnasEconomicas,
    lineas: [
      crearLinea(4, '12407.21', '1.000', '12.000000', '12.000000'),
      crearLinea(5, '19689.48', '0.006', '6.000000', '24.000000'),
    ],
  }
  for (const numeroLinea of [4, 5]) {
    persistibles = actualizarCampoExtraidoLinea({
      datos: persistibles, numeroLinea, campo: 'descuentoImporte', valor: '0',
    })
  }

  const recargados = structuredClone(persistibles)
  const regla = {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
        { tipo: 'OPERADOR', valor: '-' },
        { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
      ],
    },
  }
  const resultados = recargados.lineas.map((linea) => evaluarEconomiaDocumentoCompras({
    linea,
    estructuraColumnasEconomicas,
    reglasEconomicas: regla,
    maestroArticulo: { es_combustible: false, imp_interno_monto: '0' },
    semanticaCantidad: 'PACK',
  }))

  assert.equal(recargados.lineas[0].extraido.descuentoImporte, '0')
  assert.equal(recargados.lineas[1].extraido.valoresEconomicosObservados[1].valorDecimal, '0')
  assert.equal(resultados[0].resolucionEconomica.precioCosto.valorUnitarioDocumental, '12407.210000')
  assert.equal(resultados[1].resolucionEconomica.precioCosto.valorUnitarioDocumental, '19689.480000')
  assert.equal(resultados[0].resolucionEconomica.precioCosto.motivo, null)
  assert.equal(resultados[1].resolucionEconomica.precioCosto.motivo, null)
})

const reglaPrecioLincoln = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [
    { tipo: 'COLUMNA', encabezado: 'P.Unit', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'Bonif.', magnitudValor: 'TOTAL_LINEA' },
  ],
}

test('Interpretación económica usa encabezadoObservado literal y construye Lincoln exacto', () => {
  const datosEconomicos = {
    estructuraColumnasEconomicas: [
      { ordenColumna: 4, encabezadoObservado: 'P.Unit', semantica: 'PRECIO_UNITARIO_LISTA' },
      { ordenColumna: 5, encabezadoObservado: 'Bonif.', semantica: 'DESCUENTO_IMPORTE' },
      { ordenColumna: 6, encabezadoObservado: 'Imp.Int.', semantica: 'TRIBUTO_LINEA' },
    ],
    lineas: [],
  }
  assert.deepEqual(columnasEconomicasRevision(datosEconomicos), [
    {
      ordenColumna: 4, encabezado: 'P.Unit',
      semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: null, fundamento: null,
    },
    {
      ordenColumna: 5, encabezado: 'Bonif.',
      semantica: 'DESCUENTO_IMPORTE', clasificacionSemantica: null, fundamento: null,
    },
    {
      ordenColumna: 6, encabezado: 'Imp.Int.',
      semantica: 'TRIBUTO_LINEA', clasificacionSemantica: null, fundamento: null,
    },
  ])

  const borrador = crearBorradorReglasEconomicas({
    PRECIO_COSTO: reglaPrecioLincoln,
    IMP_INTERNO: {
      version: 1, tipo: 'COLUMNA', encabezado: 'Imp.Int.', magnitud: 'TOTAL_LINEA',
    },
  })
  assert.deepEqual(construirReglasEconomicasTransitorias({
    borrador,
    destinosTributarios: ['IMP_INTERNO'],
  }), {
    PRECIO_COSTO: reglaPrecioLincoln,
    IMP_INTERNO: {
      version: 1, tipo: 'COLUMNA', encabezado: 'Imp.Int.', magnitud: 'TOTAL_LINEA',
    },
  })
})

test('UI funcional genera precio sin descuento, con importe y con porcentaje', () => {
  const precio = { encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' }
  const base = {
    reconocida: true,
    precio,
    descuento: { encabezado: '', magnitudValor: '' },
  }
  assert.deepEqual(construirReglaPrecioFuncional({
    configuracion: { ...base, tipoDescuento: TIPOS_DESCUENTO_PRECIO.NO },
  }), {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' }],
  })

  assert.deepEqual(construirReglaPrecioFuncional({
    configuracion: {
      ...base,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: { encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    },
  }), {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    ],
  })

  assert.deepEqual(construirReglaPrecioFuncional({
    configuracion: {
      ...base,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
      descuento: { encabezado: 'DTO', magnitudValor: '' },
    },
  }), {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      { tipo: 'OPERADOR', valor: '*' },
      { tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO' },
      { tipo: 'OPERADOR', valor: '/' },
      { tipo: 'CONSTANTE', valor: '100' },
    ],
  })
})

test('UI funcional reconstruye únicamente sus tres patrones inequívocos', () => {
  const sinDescuento = construirReglaPrecioFuncional({
    configuracion: {
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.NO,
      precio: { encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      descuento: { encabezado: '', magnitudValor: '' },
    },
  })
  const importe = reglaPrecioLincoln
  const porcentaje = construirReglaPrecioFuncional({
    configuracion: {
      reconocida: true,
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
      precio: { encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
      descuento: { encabezado: 'DTO', magnitudValor: '' },
    },
  })

  assert.equal(crearConfiguracionPrecioFuncional(sinDescuento).tipoDescuento, 'NO')
  assert.deepEqual(crearConfiguracionPrecioFuncional(importe), {
    reconocida: true,
    tipoDescuento: 'IMPORTE',
    precio: { tipo: 'COLUMNA', encabezado: 'P.Unit', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    descuento: { tipo: 'COLUMNA', encabezado: 'Bonif.', magnitudValor: 'TOTAL_LINEA' },
  })
  assert.deepEqual(crearConfiguracionPrecioFuncional(porcentaje).descuento, {
    encabezado: 'DTO', magnitudValor: '',
  })
  assert.equal(crearConfiguracionPrecioFuncional(porcentaje).tipoDescuento, 'PORCENTAJE')
})

test('regla histórica no reconocida se conserva hasta una elección funcional explícita', () => {
  const historica = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'A', magnitudValor: 'TOTAL_LINEA' },
      { tipo: 'OPERADOR', valor: '+' },
      { tipo: 'COLUMNA', encabezado: 'B', magnitudValor: 'TOTAL_LINEA' },
    ],
  }
  const configuracion = crearConfiguracionPrecioFuncional(historica)
  assert.equal(configuracion.reconocida, false)
  assert.deepEqual(construirReglaPrecioFuncional({
    configuracion, reglaOriginal: historica,
  }), historica)
})

test('Interpretación económica omite tributos incompletos y determina destinos de una mezcla', () => {
  const borrador = crearBorradorReglasEconomicas({ PRECIO_COSTO: reglaPrecioLincoln })
  borrador.IMP_INTERNO.encabezado = 'Imp.Int.'
  assert.deepEqual(construirReglasEconomicasTransitorias({
    borrador,
    destinosTributarios: ['IMP_INTERNO', 'ICL', 'IDC'],
  }), { PRECIO_COSTO: reglaPrecioLincoln })

  const destinos = destinosTributariosRevision({
    datos: {
      lineas: [
        { tipoLinea: 'ARTICULO', resolucionArticulo: { esCombustible: false } },
        { tipoLinea: 'ARTICULO', resolucionArticulo: { esCombustible: true } },
      ],
    },
    propuestasEconomicas: [],
  })
  assert.deepEqual(destinos, ['IMP_INTERNO', 'ICL', 'IDC'])
})

test('Interpretación económica abre casos sin precio o ambiguos y compacta reglas resueltas', () => {
  const propuesta = { numeroLinea: 1, estado: 'PROPUESTA' }
  assert.equal(interpretacionEconomicaResuelta({
    reglasEconomicas: {}, propuestasEconomicas: [propuesta],
  }), false)
  assert.equal(interpretacionEconomicaResuelta({
    reglasEconomicas: { PRECIO_COSTO: reglaPrecioLincoln },
    propuestasEconomicas: [{ numeroLinea: 1, estado: 'AMBIGUA' }],
  }), false)
  assert.equal(interpretacionEconomicaResuelta({
    reglasEconomicas: { PRECIO_COSTO: reglaPrecioLincoln },
    propuestasEconomicas: [propuesta],
  }), true)
  assert.equal(
    descripcionReglaPrecio(reglaPrecioLincoln),
    'P.Unit (Por unidad impresa) − Bonif. (Total de línea)',
  )
  assert.equal(descripcionReglaTributo('IMP_INTERNO', {
    version: 1, tipo: 'COLUMNA', encabezado: 'Imp.Int.', magnitud: 'TOTAL_LINEA',
  }), 'Impuesto interno: Imp.Int. · Total de línea')
})

test('economía pendiente detecta propuestas confirmables todavía no persistidas', () => {
  const propuesta = (numeroLinea) => ({
    numeroLinea,
    estado: 'PROPUESTA',
    resolucionEconomica: {
      precioCosto: {
        estado: 'PROPUESTA', valorUnitarioDocumental: '100.000000',
        valorUnitarioSesPropuesto: '100.000000', valorUnitarioSesConfirmado: null,
        origen: 'REGLA_PROVEEDOR', motivo: null,
      },
      ajustePrecisionNeto: {
        estado: 'PROPUESTA', netoDocumental: '100.000000',
        valorPropuesto: '0.000000', valorConfirmado: null,
        origen: 'EVALUADOR', motivo: null,
      },
    },
  })
  const resolucionPersistida = confirmarResolucionEconomicaPropuesta(propuesta(1))
  const dosPersistidasUnaPendiente = {
    lineas: [
      { numeroLinea: 1, tipoLinea: 'ARTICULO', resolucionEconomica: resolucionPersistida },
      { numeroLinea: 2, tipoLinea: 'ARTICULO', resolucionEconomica: resolucionPersistida },
      { numeroLinea: 3, tipoLinea: 'ARTICULO' },
      { numeroLinea: 4, tipoLinea: 'CONCEPTO' },
    ],
  }
  const propuestas = [propuesta(1), propuesta(2), propuesta(3)]

  assert.equal(economiaPendienteDePersistir({
    datos: { lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO' }] },
    propuestasEconomicas: [propuesta(1)],
  }), true)
  assert.equal(economiaPendienteDePersistir({
    datos: dosPersistidasUnaPendiente,
    propuestasEconomicas: propuestas,
  }), true)
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true,
    economiaPendienteDePersistir: true,
  }), true)

  const todasPersistidas = structuredClone(dosPersistidasUnaPendiente)
  todasPersistidas.lineas[2].resolucionEconomica = resolucionPersistida
  assert.equal(economiaPendienteDePersistir({
    datos: todasPersistidas,
    propuestasEconomicas: propuestas,
  }), false)
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true,
    economiaPendienteDePersistir: false,
  }), false)
  assert.equal(economiaPendienteDePersistir({
    datos: { lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO' }] },
    propuestasEconomicas: [],
  }), false)
})

test('UI económica ofrece exactamente las tres magnitudes con etiquetas fijas', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url),
    'utf8',
  )
  const opciones = [...fuente.matchAll(
    /<option value="(UNITARIO_DOCUMENTAL|UNITARIO_SES|TOTAL_LINEA)">([^<]+)<\/option>/g,
  )]
  assert.equal(opciones.length, 9)
  for (let indice = 0; indice < opciones.length; indice += 3) {
    assert.deepEqual(opciones.slice(indice, indice + 3).map((opcion) => opcion.slice(1)), [
      ['UNITARIO_DOCUMENTAL', 'Por unidad impresa'],
      ['UNITARIO_SES', 'Por artículo'],
      ['TOTAL_LINEA', 'Total de línea'],
    ])
  }
  assert.doesNotMatch(fuente, />Unitario documental<\/option>/)
  assert.match(fuente, /¿El artículo tiene descuento o bonificación\?/)
  assert.match(fuente, /Sí, como importe/)
  assert.match(fuente, /Sí, como porcentaje/)
  assert.doesNotMatch(fuente, />Operador</)
  assert.doesNotMatch(fuente, /Agregar operación/)
})

test('reload crea estado 6/6 resuelto con la regla documental recibida del backend', () => {
  const propuestasEconomicas = Array.from({ length: 6 }, (_, indice) => ({
    numeroLinea: indice + 1,
    estado: 'PROPUESTA',
  }))
  const reglasEconomicas = { PRECIO_COSTO: reglaPrecioLincoln }
  const estado = crearEstadoRevision({
    datos,
    sugerencias,
    propuestasEconomicas,
    reglasEconomicas,
  })
  assert.deepEqual(estado.propuestasEconomicas, propuestasEconomicas)
  assert.deepEqual(estado.reglasEconomicas, reglasEconomicas)
  assert.notStrictEqual(estado.propuestasEconomicas, propuestasEconomicas)
  assert.notStrictEqual(estado.reglasEconomicas, reglasEconomicas)
  assert.equal(interpretacionEconomicaResuelta({
    reglasEconomicas: estado.reglasEconomicas,
    propuestasEconomicas: estado.propuestasEconomicas,
  }), true)
  assert.deepEqual(
    crearBorradorReglasEconomicas(estado.reglasEconomicas).PRECIO_COSTO,
    reglaPrecioLincoln,
  )
})

test('evaluación económica elevada genera confirmaciones exactas y reglas transitorias en payload', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const destinoPrecio = {
    estado: 'PROPUESTA', valorUnitarioDocumental: '100.000000',
    valorUnitarioSesPropuesto: '50.000000', valorUnitarioSesConfirmado: null,
    origen: 'REGLA_PROVEEDOR', motivo: null,
  }
  const destinoTributo = {
    estado: 'PROPUESTA', valorDocumental: null, magnitudDocumental: null,
    valorUnitarioSesPropuesto: '2.000000', valorUnitarioSesConfirmado: null,
    origen: 'MAESTRO_ARTICULO', motivo: null,
  }
  const destinoAjuste = {
    estado: 'PROPUESTA', netoDocumental: null, valorPropuesto: '0.000000',
    valorConfirmado: null, origen: 'EVALUADOR', motivo: null,
  }
  const propuestasEconomicas = [1, 2].map((numeroLinea) => ({
    numeroLinea,
    estado: 'PROPUESTA',
    motivo: null,
    resolucionEconomica: {
      precioCosto: structuredClone(destinoPrecio),
      impInterno: structuredClone(destinoTributo),
      ajustePrecisionNeto: structuredClone(destinoAjuste),
    },
  }))
  const elevado = aplicarEvaluacionEconomicaRevision(estado, {
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioLincoln },
    propuestasEconomicas,
  })
  elevado.tipo.confirmado = true
  elevado.proveedor.confirmado = true
  for (const numeroLinea of [1, 2]) {
    elevado.lineas[numeroLinea].seleccionado = {
      articuloId: 100 + numeroLinea,
      descripcion: `Artículo ${numeroLinea}`,
    }
    elevado.lineas[numeroLinea].confirmado = true
    elevado.lineas[numeroLinea].origenSeleccion = 'BUSQUEDA_MANUAL'
    elevado.lineas[numeroLinea].maestroArticuloProveedor.esCombustible = false
  }
  conPackResuelto(elevado)
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-08-24T10:00:00.000Z' },
    estado: elevado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })

  assert.deepEqual(payload.reglasEconomicasTransitorias, { PRECIO_COSTO: reglaPrecioLincoln })
  assert.equal(payload.articulosConfirmados.every(
    (item) => item.resolucionEconomica.precioCosto.estado === 'CONFIRMADA'), true)
  assert.equal(payload.articulosConfirmados[0]
    .resolucionEconomica.precioCosto.valorUnitarioSesConfirmado, '50.000000')
  assert.equal(payload.articulosConfirmados[0]
    .resolucionEconomica.ajustePrecisionNeto.valorConfirmado, '0.000000')
  assert.equal(propuestasEconomicas[0].resolucionEconomica.precioCosto.estado, 'PROPUESTA')
  assert.equal(confirmarResolucionEconomicaPropuesta({ estado: 'AMBIGUA' }), null)
})

test('cambio exclusivo del pie no reemplaza resoluciones económicas ya confirmadas', () => {
  const estado = crearEstadoRevision({
    datos: structuredClone(datosResueltos),
    sugerencias,
    reglasEconomicas: { PRECIO_COSTO: reglaPrecioLincoln },
    propuestasEconomicas: [1, 2].map((numeroLinea) => ({
      numeroLinea,
      estado: 'PROPUESTA',
      resolucionEconomica: {
        precioCosto: {
          estado: 'PROPUESTA', motivo: null, origen: 'REGLA_PROVEEDOR',
          valorUnitarioDocumental: '100.000000',
          valorUnitarioSesPropuesto: '50.000000', valorUnitarioSesConfirmado: null,
        },
      },
    })),
  })
  estado.tipo.confirmado = true
  estado.proveedor.confirmado = true
  for (const numeroLinea of [1, 2]) {
    estado.datosDraft.lineas[numeroLinea - 1].resolucionEconomica = {
      precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '49.000000' },
    }
    estado.lineas[numeroLinea].seleccionado = {
      articuloId: 100 + numeroLinea,
      descripcion: `Artículo ${numeroLinea}`,
    }
    estado.lineas[numeroLinea].confirmado = true
    estado.lineas[numeroLinea].origenSeleccion = 'BUSQUEDA_MANUAL'
  }
  conPackResuelto(estado)
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-08-24T10:00:00.000Z' },
    estado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })

  assert.equal(payload.articulosConfirmados.every(
    (confirmacion) => !Object.hasOwn(confirmacion, 'resolucionEconomica'),
  ), true)
  assert.equal(Object.hasOwn(payload, 'reglasEconomicasTransitorias'), false)
})

test('preview económico formatea Lincoln y traduce motivos ambiguos', () => {
  assert.equal(importeEconomicoVisible('11311.030000'), '11.311,03')
  assert.equal(importeEconomicoVisible('946.830000'), '946,83')
  assert.equal(
    mensajeAmbiguedadEconomica('DIVISION_POR_CERO'),
    'La fórmula produce una división por cero.',
  )
  assert.equal(
    mensajeAmbiguedadEconomica('VALOR_MAESTRO_NO_DISPONIBLE'),
    'Falta información fiscal del artículo en SES.',
  )
})

test('Review económico eleva reglas y propuestas sin aprenderlas ni calcular en React', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/SESInterpretacionEconomica.jsx', import.meta.url),
    'utf8',
  )
  assert.match(fuente, /Interpretación económica/)
  assert.match(fuente, /Modificar interpretación/)
  assert.match(fuente, /const propuestas = await onEvaluar\(reglas\)/)
  assert.match(fuente, /onEvaluacionCompleta\?\.\(\{/)
  assert.doesNotMatch(fuente, /Recordar/)
  assert.doesNotMatch(fuente, /confirmarRevision/)
  assert.doesNotMatch(fuente, /Decimal|parseFloat|\beval\s*\(/)
  assert.doesNotMatch(fuente, /P\.Unit|Bonif\.|Imp\.Int\./)
})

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

  assert.deepEqual(progreso, { articulos: 2, confirmados: 2, cantidadesConfirmables: 2, completa: true })
  assert.deepEqual(datosResueltos, originales)
})

test('reapertura permite aceptar PACK con o sin default y continuar al ingreso', async () => {
  const cantidades = ['1', '2', '3', '4', '0.006', '6']
  const origenes = [
    'SELECCION_OPERADOR',
    'BUSQUEDA_APROXIMADA',
    'CODIGO_PROVEEDOR',
    'DESCRIPCION_APRENDIDA',
    'SELECCION_OPERADOR',
    'BUSQUEDA_APROXIMADA',
  ]
  const datosLincoln = {
    ...structuredClone(datosResueltos),
    proveedorExtraido: { razonSocial: 'Lincoln Refrescos', cuit: '30523837538' },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 149 },
    lineas: cantidades.map((cantidad, indice) => ({
      numeroLinea: indice + 1,
      tipoLinea: 'ARTICULO',
      extraido: { descripcion: `Línea ${indice + 1}`, cantidad },
      resolucionArticulo: {
        estado: 'RESUELTO',
        articuloId: 500 + indice,
        codigoSes: String(500 + indice),
        descripcionSes: `Artículo ${indice + 1}`,
        esCombustible: null,
        origenMatch: origenes[indice],
      },
      ...(indice === 4 ? {
        actualizacionArticuloProveedor: { actualizarCodigoProveedor: true },
      } : {}),
    })),
  }
  const cantidadesOriginales = datosLincoln.lineas.map((linea) => linea.extraido.cantidad)
  const sugerenciasLincoln = {
    ...structuredClone(sugerencias),
    proveedor: {
      estado: 'SUGERIDO',
      origen: 'RESOLUCION_PERSISTIDA',
      proveedor: {
        id: 149,
        razonSocial: 'Lincoln refrescos s.c.c.',
        cuit: '30538375388',
        semanticaCantidadDefault: null,
      },
    },
    lineas: datosLincoln.lineas.map((linea) => ({
      numeroLinea: linea.numeroLinea,
      sugerencia: {
        origen: linea.resolucionArticulo.origenMatch,
        articulo: {
          articuloId: linea.resolucionArticulo.articuloId,
          codigoSes: linea.resolucionArticulo.codigoSes,
          descripcion: linea.resolucionArticulo.descripcionSes,
        },
      },
    })),
  }
  const estado = crearEstadoRevision({ datos: datosLincoln, sugerencias: sugerenciasLincoln })

  assert.equal(estado.proveedor.seleccionado.id, 149)
  assert.equal(estado.proveedor.confirmado, true)
  assert.equal(estado.proveedor.resolucionPersistidaInconsistente, false)
  assert.deepEqual(
    Object.values(estado.lineas).map((linea) => linea.origenSeleccion),
    ['BUSQUEDA_MANUAL', 'FUZZY', 'MAPPING_EXISTENTE', 'MAPPING_EXISTENTE', 'BUSQUEDA_MANUAL', 'FUZZY'],
  )
  assert.equal(Object.values(estado.lineas).every((linea) => linea.confirmado), true)
  assert.deepEqual(
    calcularProgresoRevision(estado, crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO)),
    { articulos: 6, confirmados: 6, cantidadesConfirmables: 0, completa: false },
  )
  assert.equal(estado.resolucionCantidadDocumento, null)
  assert.equal(estado.lineas[5].actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  assert.deepEqual(
    estado.datosDraft.lineas.map((linea) => linea.extraido.cantidad),
    cantidadesOriginales,
  )

  const conPack = seleccionarSemanticaCantidadLocal(estado, 'PACK')
  for (const linea of datosLincoln.lineas) {
    conPack.lineas[linea.numeroLinea] = linea.numeroLinea === 5
      ? editarCantidadSes({ ...conPack.lineas[linea.numeroLinea], resolucionCantidad: {
          estado: 'AMBIGUA', cantidadSesPropuesta: '0.144000', cantidadSesConfirmada: null,
          origen: 'EVALUADOR', motivo: 'REQUIERE_REVISION_OPERADOR',
        } }, '6')
      : aplicarEvaluacionCantidad(conPack.lineas[linea.numeroLinea], {
          estado: 'PROPUESTA', cantidadSesPropuesta: `${linea.numeroLinea}.000000`,
          cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
        }, `pack-${linea.numeroLinea}`)
  }
  conPackResuelto(conPack)
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-09-05T03:32:54.570Z' },
    estado: conPack,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.deepEqual(payload.resolucionCantidadDocumento, {
    semanticaCantidad: 'PACK',
    guardarComoDefaultProveedor: false,
  })
  assert.equal(payload.proveedorConfirmado.proveedorId, 149)
  assert.equal(payload.articulosConfirmados.length, 6)
  assert.equal(
    payload.articulosConfirmados[4].actualizacionArticuloProveedor.actualizarCodigoProveedor,
    true,
  )
  assert.deepEqual(
    payload.datos.lineas.map((linea) => linea.extraido.cantidad),
    cantidadesOriginales,
  )

  for (const recordar of [false, true]) {
    const estadoAceptado = establecerRecordarSemanticaCantidadLocal(conPack, recordar)
    let payloadEnviado = null
    let navego = false
    await continuarRevisionDocumentoCompras({
      puedeContinuarIngreso: false,
      confirmarRevision: async () => {
        payloadEnviado = construirPayloadConfirmacion({
          documento: { updatedAt: '2026-09-05T03:32:54.570Z' },
          estado: estadoAceptado,
          duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
        })
        return true
      },
      navegarIngreso: () => { navego = true },
    })
    assert.deepEqual(payloadEnviado.resolucionCantidadDocumento, {
      semanticaCantidad: 'PACK',
      guardarComoDefaultProveedor: recordar,
    })
    assert.equal(navego, true)
  }
})

test('reconstruye la decisión persistida y usa false para documentos anteriores', () => {
  const persistidos = structuredClone(datosResueltos)
  persistidos.lineas[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
  }
  const reabierta = crearEstadoRevision({ datos: persistidos, sugerencias })
  const anterior = crearEstadoRevision({ datos: datosResueltos, sugerencias })

  assert.equal(
    reabierta.lineas[1].actualizacionArticuloProveedor.actualizarCodigoProveedor,
    true,
  )
  assert.equal(
    anterior.lineas[1].actualizacionArticuloProveedor.actualizarCodigoProveedor,
    false,
  )
})

test('reconstruye la semántica de cantidad persistida sin aplicar el default del proveedor', () => {
  const persistidos = structuredClone(datosResueltos)
  persistidos.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  persistidos.lineas[0].actualizacionArticuloProveedor = {
    actualizarCodigoProveedor: true,
  }
  const sugerenciasConDefault = structuredClone(sugerencias)
  sugerenciasConDefault.proveedor.proveedor.semanticaCantidadDefault = 'UNIDADES'

  const reabierta = crearEstadoRevision({ datos: persistidos, sugerencias: sugerenciasConDefault })
  const anterior = crearEstadoRevision({ datos: datosResueltos, sugerencias: sugerenciasConDefault })

  assert.deepEqual(reabierta.resolucionCantidadDocumento, {
    semanticaCantidad: 'PACK',
    guardarComoDefaultProveedor: false,
    origen: RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
  })
  assert.deepEqual(anterior.resolucionCantidadDocumento, {
    semanticaCantidad: 'UNIDADES',
    guardarComoDefaultProveedor: false,
    origen: RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR,
  })
  assert.equal(reabierta.proveedor.seleccionado.semanticaCantidadDefault, 'UNIDADES')
  assert.equal(
    reabierta.lineas[1].actualizacionArticuloProveedor.actualizarCodigoProveedor,
    true,
  )
})

test('inicializa cantidad sin decisión, desde default PACK o desde default UNIDADES', () => {
  const sinDefault = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  assert.equal(sinDefault.resolucionCantidadDocumento, null)

  for (const semanticaCantidad of ['PACK', 'UNIDADES']) {
    const sugerenciasConDefault = structuredClone(sugerencias)
    sugerenciasConDefault.proveedor.proveedor.semanticaCantidadDefault = semanticaCantidad
    const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias: sugerenciasConDefault })
    assert.deepEqual(estado.resolucionCantidadDocumento, {
      semanticaCantidad,
      guardarComoDefaultProveedor: false,
      origen: RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR,
    })
  }
})

test('la decisión histórica prevalece sobre un default contrario y recordar inicia false', () => {
  for (const [documentoSemantica, proveedorDefault] of [
    ['PACK', 'UNIDADES'],
    ['UNIDADES', 'PACK'],
  ]) {
    const documento = structuredClone(datosResueltos)
    documento.resolucionCantidadDocumento = { semanticaCantidad: documentoSemantica }
    const sugerenciasConDefault = structuredClone(sugerencias)
    sugerenciasConDefault.proveedor.proveedor.semanticaCantidadDefault = proveedorDefault
    const estado = crearEstadoRevision({ datos: documento, sugerencias: sugerenciasConDefault })

    assert.equal(estado.resolucionCantidadDocumento.semanticaCantidad, documentoSemantica)
    assert.equal(estado.resolucionCantidadDocumento.guardarComoDefaultProveedor, false)
    assert.equal(
      estado.resolucionCantidadDocumento.origen,
      RESOLUCION_CANTIDAD_ORIGENES.DOCUMENTO_PERSISTIDO,
    )
  }
})

test('seleccionar semántica sólo cambia la decisión documental y recordar requiere acción explícita', () => {
  const original = structuredClone(datosResueltos)
  const base = crearEstadoRevision({
    datos: datosResueltos,
    sugerencias: {
      ...sugerencias,
      proveedor: {
        ...sugerencias.proveedor,
        proveedor: { ...sugerencias.proveedor.proveedor, semanticaCantidadDefault: 'PACK' },
      },
    },
  })
  const unidades = seleccionarSemanticaCantidadLocal(base, 'UNIDADES')
  const recordar = establecerRecordarSemanticaCantidadLocal(unidades, true)

  assert.deepEqual(unidades.resolucionCantidadDocumento, {
    version: 2,
    semanticaCantidad: 'UNIDADES',
    ordenColumnaUnidadesPorPresentacion: null,
    origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  })
  assert.equal(recordar.resolucionCantidadDocumento.guardarComoDefaultProveedor, undefined)
  assert.equal(base.proveedor.seleccionado.semanticaCantidadDefault, 'PACK')
  assert.deepEqual(datosResueltos, original)
})

test('una nueva evaluación reemplaza propuestas pero nunca un override manual', () => {
  const propuestaAnterior = {
    resolucionCantidad: {
      estado: 'PROPUESTA', cantidadSesPropuesta: '5.000000',
      cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
    },
  }
  const evaluacionPack = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '18.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }
  const manual = editarCantidadSes(propuestaAnterior, '6')

  assert.deepEqual(aplicarEvaluacionCantidad(propuestaAnterior, evaluacionPack).resolucionCantidad,
    evaluacionPack)
  assert.strictEqual(aplicarEvaluacionCantidad(manual, evaluacionPack), manual)
  assert.equal(manual.resolucionCantidad.cantidadSesPropuesta, '5.000000')
  assert.equal(manual.resolucionCantidad.cantidadSesConfirmada, '6')
  assert.equal(manual.resolucionCantidad.origen, 'OPERADOR')
})

test('cambiar magnitudes invalida la resolución económica persistida', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  estado.datosDraft.lineas[0].resolucionEconomica = { precioCosto: { estado: 'CONFIRMADA' } }
  const actualizado = aplicarEvaluacionEconomicaRevision(estado, {
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioLincoln },
    propuestasEconomicas: [{ numeroLinea: 1, estado: 'AMBIGUA', motivo: 'DIFERENCIA_DOCUMENTAL' }],
  })
  assert.equal('resolucionEconomica' in actualizado.datosDraft.lineas[0], false)
  assert.deepEqual(actualizado.reglasEconomicasTransitorias.PRECIO_COSTO, reglaPrecioLincoln)
})

test('cambiar semántica invalida propuestas automáticas y conserva cantidades manuales', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  estado.lineas[1].resolucionCantidad = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '5.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }
  estado.lineas[2] = editarCantidadSes(estado.lineas[2], '6')
  const actualizado = seleccionarSemanticaCantidadLocal(estado, 'PACK')

  assert.equal(actualizado.lineas[1].resolucionCantidad, null)
  assert.deepEqual(actualizado.lineas[2].resolucionCantidad, estado.lineas[2].resolucionCantidad)
  assert.deepEqual(actualizado.datosDraft.lineas, estado.datosDraft.lineas)
})

test('cambiar proveedor actualiza sólo defaults implícitos y conserva decisiones explícitas', () => {
  const conDefault = crearEstadoRevision({
    datos: datosResueltos,
    sugerencias: {
      ...sugerencias,
      proveedor: {
        ...sugerencias.proveedor,
        proveedor: { ...sugerencias.proveedor.proveedor, semanticaCantidadDefault: 'PACK' },
      },
    },
  })
  const nuevoProveedor = { id: 21, razonSocial: 'Otro', semanticaCantidadDefault: 'UNIDADES' }
  const actualizado = cambiarProveedorLocal(conDefault, nuevoProveedor)
  assert.equal(actualizado.resolucionCantidadDocumento.semanticaCantidad, 'UNIDADES')
  assert.equal(
    actualizado.resolucionCantidadDocumento.origen,
    RESOLUCION_CANTIDAD_ORIGENES.DEFAULT_PROVEEDOR,
  )

  const explicita = establecerRecordarSemanticaCantidadLocal(
    seleccionarSemanticaCantidadLocal(conDefault, 'PACK'),
    true,
  )
  const preservada = cambiarProveedorLocal(explicita, nuevoProveedor)
  assert.equal(preservada.resolucionCantidadDocumento.semanticaCantidad, 'PACK')
  assert.equal(preservada.resolucionCantidadDocumento.origen, RESOLUCION_CANTIDAD_ORIGENES.OPERADOR)
  assert.equal(preservada.resolucionCantidadDocumento.guardarComoDefaultProveedor, false)
})

test('Cambiar reabre tipo y proveedor persistidos sin alterar datos_json', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const tipoCambiado = cambiarTipoLocal(estado)
  const proveedorCambiado = iniciarCambioProveedorLocal(estado)

  assert.equal(tipoCambiado.tipo.confirmado, false)
  assert.deepEqual(tipoCambiado.tipo.seleccionado, estado.tipo.seleccionado)
  assert.equal(proveedorCambiado.proveedor.confirmado, false)
  assert.equal(proveedorCambiado.proveedor.seleccionado.id, 20)
  assert.deepEqual(tipoCambiado.datosDraft, estado.datosDraft)
  assert.deepEqual(proveedorCambiado.datosDraft, estado.datosDraft)
})

test('tipo confirmado → Cambiar → misma selección pendiente → Confirmar → confirmado', () => {
  const estado = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  assert.equal(estado.tipo.confirmado, true)

  const pendiente = cambiarTipoLocal(estado)
  assert.equal(pendiente.tipo.confirmado, false)
  assert.deepEqual(pendiente.tipo.seleccionado, estado.tipo.seleccionado)

  // Misma transición que confirmarTipo en RevisionDocumentoComprasPage.
  const reconfirmado = { ...pendiente, tipo: { ...pendiente.tipo, confirmado: true } }
  assert.deepEqual(reconfirmado.tipo, estado.tipo)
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

test('conserva literalmente la relación maestra existente y la inexistente', () => {
  const base = crearEstadoMaestroArticuloProveedor()
  const cargando = iniciarCargaMaestroArticuloProveedor(
    { maestroArticuloProveedor: base },
    20,
    100,
    1,
  )
  const existente = completarCargaMaestroArticuloProveedor(cargando, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 1,
    ficha: {
      artic_proveed_id: '030648',
      pack_compra: 24,
      pack_cantidad: 1,
      relacion_existe: true,
    },
  })
  const inexistente = completarCargaMaestroArticuloProveedor(cargando, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 1,
    ficha: {
      artic_proveed_id: '',
      pack_compra: 0,
      pack_cantidad: 1,
      relacion_existe: false,
    },
  })

  assert.deepEqual(existente.maestroArticuloProveedor, {
    estado: 'CARGADO',
    proveedorId: 20,
    articuloId: 100,
    requestId: 1,
    codigoProveedor: '030648',
    packCompra: 24,
    packCantidad: 1,
    relacionExiste: true,
    esCombustible: null,
    error: '',
  })
  assert.equal(inexistente.maestroArticuloProveedor.codigoProveedor, '')
  assert.equal(inexistente.maestroArticuloProveedor.packCompra, 0)
  assert.equal(inexistente.maestroArticuloProveedor.relacionExiste, false)
})

test('clasifica la comparación conservadora del código proveedor', () => {
  const maestro = (extras) => crearEstadoMaestroArticuloProveedor({
    estado: 'CARGADO',
    relacionExiste: true,
    ...extras,
  })

  assert.equal(compararCodigoProveedor({ codigoDocumento: '   ', maestroArticuloProveedor: maestro() }),
    COMPARACION_CODIGO_PROVEEDOR_ESTADOS.SIN_CODIGO_DOCUMENTO)
  assert.equal(compararCodigoProveedor({
    codigoDocumento: ' árt-  001 ',
    maestroArticuloProveedor: maestro({ codigoProveedor: 'ART- 001' }),
  }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.COINCIDE)
  assert.equal(compararCodigoProveedor({
    codigoDocumento: 'ART-001',
    maestroArticuloProveedor: maestro({ codigoProveedor: 'ART-002' }),
  }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE)
  assert.equal(compararCodigoProveedor({
    codigoDocumento: 'ART-001',
    maestroArticuloProveedor: maestro({ relacionExiste: false }),
  }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.RELACION_INEXISTENTE)
  assert.equal(compararCodigoProveedor({
    codigoDocumento: 'ART-001',
    maestroArticuloProveedor: maestro({ codigoProveedor: null }),
  }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_SIN_CODIGO)
})

test('un maestro no confiable no permite decidir una actualización', () => {
  for (const estado of ['IDLE', 'CARGANDO', 'ERROR']) {
    assert.equal(compararCodigoProveedor({
      codigoDocumento: 'ART-001',
      maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({ estado }),
    }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE)
  }
  assert.equal(compararCodigoProveedor({
    codigoDocumento: 'ART-001',
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({ estado: 'CARGADO' }),
  }), COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE)
  assert.equal(permiteActualizarCodigoProveedor(
    COMPARACION_CODIGO_PROVEEDOR_ESTADOS.MAESTRO_NO_DISPONIBLE,
  ), false)
  assert.equal(permiteActualizarCodigoProveedor(
    COMPARACION_CODIGO_PROVEEDOR_ESTADOS.DIFERENTE,
  ), true)
})

test('marca y desmarca localmente la actualización sin modificar evidencia ni maestro', () => {
  const linea = {
    actualizacionArticuloProveedor: crearEstadoActualizacionArticuloProveedor(),
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({ codigoProveedor: 'MAESTRO' }),
  }
  const marcado = establecerActualizacionCodigoProveedor(linea, true)
  const desmarcado = establecerActualizacionCodigoProveedor(marcado, false)

  assert.equal(marcado.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  assert.equal(desmarcado.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  assert.strictEqual(marcado.maestroArticuloProveedor, linea.maestroArticuloProveedor)
})

test('invalidar código reinicia la decisión, pero recargar maestro conserva la decisión explícita', () => {
  const marcada = establecerActualizacionCodigoProveedor({
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  }, true)
  const invalidada = reiniciarActualizacionArticuloProveedor(marcada)
  const cargando = iniciarCargaMaestroArticuloProveedor(marcada, 20, 100, 5)
  const reabierta = iniciarCargaMaestroArticuloProveedor(marcada, 20, 100, 6, {
    conservarActualizacion: true,
  })

  assert.equal(invalidada.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  assert.equal(cargando.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
  assert.equal(reabierta.actualizacionArticuloProveedor.actualizarCodigoProveedor, true)
})

test('cambiar el código documental reinicia la decisión tomada sobre el valor anterior', () => {
  const marcada = establecerActualizacionCodigoProveedor({
    maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
  }, true)
  const trasEditarCodigo = reiniciarActualizacionArticuloProveedor(marcada)

  assert.equal(trasEditarCodigo.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
})

test('deduplica lecturas maestras y consulta la relación con el proveedor del comprobante', async () => {
  const llamadas = []
  const lector = crearLectorMaestroArticuloProveedor(async (articuloId, proveedorId) => {
    llamadas.push({ articuloId, proveedorId })
    return { data: [{ articulos_id: articuloId, relacion_existe: true }] }
  })

  const [primera, segunda] = await Promise.all([
    lector.cargar({ proveedorId: 20, articuloId: 100 }),
    lector.cargar({ proveedorId: 20, articuloId: 100 }),
  ])

  assert.equal(primera, segunda)
  assert.deepEqual(llamadas, [{ articuloId: 100, proveedorId: 20 }])

  const lineaUno = iniciarCargaMaestroArticuloProveedor(
    { maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor() },
    20,
    100,
    10,
  )
  const lineaDos = iniciarCargaMaestroArticuloProveedor(
    { maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor() },
    20,
    100,
    11,
  )
  assert.equal(lineaUno.maestroArticuloProveedor.requestId, 10)
  assert.equal(lineaDos.maestroArticuloProveedor.requestId, 11)
})

test('limita la ráfaga de fichas maestras y reintenta una falla transitoria', async () => {
  let activas = 0
  let maximo = 0
  const intentos = new Map()
  const liberar = []
  const lector = crearLectorMaestroArticuloProveedor(async (articuloId, proveedorId) => {
    assert.equal(proveedorId, 149)
    activas += 1
    maximo = Math.max(maximo, activas)
    intentos.set(articuloId, (intentos.get(articuloId) ?? 0) + 1)
    await new Promise((resolve) => liberar.push(resolve))
    activas -= 1
    if (articuloId === 2 && intentos.get(articuloId) === 1) throw new Error('transitorio')
    return { articulos_id: articuloId }
  }, { concurrenciaMaxima: 2, reintentosAutomaticos: 1 })

  const lecturas = [1, 2, 3].map((articuloId) => lector.cargar({ proveedorId: 149, articuloId }))
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(activas, 2)
  liberar.shift()()
  liberar.shift()()
  await new Promise((resolve) => setImmediate(resolve))
  while (liberar.length > 0) {
    liberar.shift()()
    await new Promise((resolve) => setImmediate(resolve))
  }
  await Promise.all(lecturas)

  assert.equal(maximo, 2)
  assert.equal(intentos.get(2), 2)
})

test('bloquea el wizard mientras faltan fichas maestras de artículos ya seleccionados', () => {
  const base = {
    proveedor: { seleccionado: { id: 149 } },
    lineas: {
      1: {
        tipoLinea: 'ARTICULO',
        seleccionado: { articuloId: 5072 },
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
      },
      2: {
        tipoLinea: 'ARTICULO',
        seleccionado: null,
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor(),
      },
    },
  }

  assert.equal(cargasMaestrasSeleccionadasPendientes(base), true)
  assert.equal(datosMaestrosArticulosSeleccionadosListos(base), false)

  const cargado = {
    ...base,
    lineas: {
      ...base.lineas,
      1: {
        ...base.lineas[1],
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
          estado: 'CARGADO',
          proveedorId: 149,
          articuloId: 5072,
        }),
      },
    },
  }
  assert.equal(cargasMaestrasSeleccionadasPendientes(cargado), false)
  assert.equal(datosMaestrosArticulosSeleccionadosListos(cargado), true)

  const fallido = {
    ...cargado,
    lineas: {
      ...cargado.lineas,
      1: {
        ...cargado.lineas[1],
        maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor({
          estado: 'ERROR',
          proveedorId: 149,
          articuloId: 5072,
          error: 'Error interno del servidor',
        }),
      },
    },
  }
  assert.equal(cargasMaestrasSeleccionadasPendientes(fallido), true)
  assert.equal(datosMaestrosArticulosSeleccionadosListos(fallido), false)
})

test('una respuesta maestra tardía no reemplaza la consulta vigente', () => {
  const anterior = iniciarCargaMaestroArticuloProveedor(
    { maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor() },
    20,
    100,
    1,
  )
  const vigente = iniciarCargaMaestroArticuloProveedor(anterior, 20, 300, 2)
  const resultado = completarCargaMaestroArticuloProveedor(vigente, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 1,
    ficha: { artic_proveed_id: 'ANTERIOR', relacion_existe: true },
  })

  assert.strictEqual(resultado, vigente)
  assert.equal(resultado.maestroArticuloProveedor.articuloId, 300)
  assert.equal(resultado.maestroArticuloProveedor.codigoProveedor, undefined)
})

test('una respuesta ABA no reemplaza una nueva solicitud de la misma combinación', () => {
  const base = { maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor() }
  const solicitudA = iniciarCargaMaestroArticuloProveedor(base, 20, 100, 10)
  const otraCombinacion = iniciarCargaMaestroArticuloProveedor(solicitudA, 20, 300, 11)
  const solicitudB = iniciarCargaMaestroArticuloProveedor(otraCombinacion, 20, 100, 12)

  const respuestaA = completarCargaMaestroArticuloProveedor(solicitudB, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 10,
    ficha: { artic_proveed_id: 'VIEJO', pack_compra: 6, relacion_existe: true },
  })
  assert.strictEqual(respuestaA, solicitudB)
  assert.equal(respuestaA.maestroArticuloProveedor.codigoProveedor, undefined)

  const respuestaB = completarCargaMaestroArticuloProveedor(respuestaA, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 12,
    ficha: { artic_proveed_id: 'VIGENTE', pack_compra: 24, relacion_existe: true },
  })
  assert.equal(respuestaB.maestroArticuloProveedor.codigoProveedor, 'VIGENTE')
  assert.equal(respuestaB.maestroArticuloProveedor.packCompra, 24)
})

test('una respuesta del proveedor anterior no reemplaza la carga vigente', () => {
  const base = { maestroArticuloProveedor: crearEstadoMaestroArticuloProveedor() }
  const proveedorAnterior = iniciarCargaMaestroArticuloProveedor(base, 20, 100, 20)
  const proveedorVigente = iniciarCargaMaestroArticuloProveedor(proveedorAnterior, 21, 100, 21)
  const resultado = completarCargaMaestroArticuloProveedor(proveedorVigente, {
    proveedorId: 20,
    articuloId: 100,
    requestId: 20,
    ficha: { artic_proveed_id: 'ANTERIOR', relacion_existe: true },
  })

  assert.strictEqual(resultado, proveedorVigente)
  assert.equal(resultado.maestroArticuloProveedor.proveedorId, 21)
  assert.equal(resultado.maestroArticuloProveedor.codigoProveedor, undefined)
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
  revision.lineas[2] = editarCantidadSes(revision.lineas[2], '2')
  revision.lineas[4] = confirmarAsociacion(seleccionarAsociacion(
    revision.lineas[4],
    { articuloId: 400 },
    'BUSQUEDA_MANUAL',
  ))
  revision.lineas[4] = editarCantidadSes(revision.lineas[4], '4')
  revision.lineas[4] = aceptarReemplazoMapping(revision.lineas[4])
  revision.lineas[4] = establecerActualizacionCodigoProveedor(revision.lineas[4], true)
  revision.lineas[1].maestroArticuloProveedor = crearEstadoMaestroArticuloProveedor({
    esCombustible: false,
  })
  revision.lineas[2].maestroArticuloProveedor = crearEstadoMaestroArticuloProveedor({
    esCombustible: true,
  })
  const documento = { updatedAt: '2026-08-24T10:00:00.000Z' }
  conPackResuelto(revision)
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
      esCombustible: false,
      origenSeleccion: 'MAPPING_EXISTENTE',
      reemplazoMappingAceptado: false,
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
      resolucionCantidad: datos.lineas[0].resolucionCantidad,
    },
    {
      numeroLinea: 2,
      articuloId: 200,
      esCombustible: true,
      origenSeleccion: 'FUZZY',
      reemplazoMappingAceptado: false,
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
      resolucionCantidad: revision.lineas[2].resolucionCantidad,
    },
    {
      numeroLinea: 4,
      articuloId: 400,
      esCombustible: null,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: true,
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: true },
      resolucionCantidad: revision.lineas[4].resolucionCantidad,
    },
  ])
  assert.equal(payload.datos.lineas[3].extraido.tributosExtraidos[0].codigoObservado, 'ITC')
  assert.deepEqual(Object.keys(payload.articulosConfirmados[2].actualizacionArticuloProveedor), [
    'actualizarCodigoProveedor',
  ])
  assert.equal('codigoProveedor' in payload.articulosConfirmados[2].actualizacionArticuloProveedor, false)
  assert.equal('maestroArticuloProveedor' in payload.articulosConfirmados[2], false)
  assert.equal('resolucionCantidadDocumento' in payload, false)

  revision.resolucionCantidadDocumento = {
    semanticaCantidad: 'PACK',
    guardarComoDefaultProveedor: true,
  }
  const payloadConCantidad = construirPayloadConfirmacion({
    documento,
    estado: revision,
    duplicado: resolverEstadoDuplicado({ duplicado: false, comprobanteId: null }),
  })
  assert.deepEqual(payloadConCantidad.resolucionCantidadDocumento, {
    semanticaCantidad: 'PACK',
    guardarComoDefaultProveedor: true,
  })
  assert.equal('resolucionCantidadDocumento' in payloadConCantidad.datos, false)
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

test('reabrir un artículo confirmado conserva provisionalmente su contexto hasta elegir otro', () => {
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
  estado.lineas[1] = establecerActualizacionCodigoProveedor(estado.lineas[1], true)
  estado.lineas[1].resolucionCantidad = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '5.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }
  const cambiado = cambiarArticuloLocal(estado.lineas[1])
  assert.equal(cambiado.confirmado, false)
  assert.equal(cambiado.mappingAprendido, true)
  assert.equal(cambiado.mostrarAlternativas, true)
  assert.equal(cambiado.seleccionado.articuloId, 100)
  assert.equal(cambiado.origenSeleccion, 'MAPPING_EXISTENTE')
  assert.equal(estado.lineas[2].mostrarAlternativas, false)
  assert.strictEqual(cambiado.maestroArticuloProveedor, estado.lineas[1].maestroArticuloProveedor)
  assert.strictEqual(
    cambiado.actualizacionArticuloProveedor,
    estado.lineas[1].actualizacionArticuloProveedor,
  )
  assert.strictEqual(cambiado.resolucionCantidad, estado.lineas[1].resolucionCantidad)

  const nuevaSeleccion = seleccionarAsociacion(cambiado, { articuloId: 300 }, 'FUZZY')
  assert.equal(confirmarAsociacion(nuevaSeleccion).confirmado, true)
  assert.equal(nuevaSeleccion.mappingAprendido, false)
  assert.equal(nuevaSeleccion.origenSeleccion, 'FUZZY')

  const manual = editarCantidadSes(estado.lineas[1], '6')
  assert.deepEqual(
    seleccionarAsociacion(manual, { articuloId: 400 }).resolucionCantidad,
    manual.resolucionCantidad,
  )
})

test('reabrir sólo Lincoln 526 recarga maestro y transporta esCombustible false', () => {
  const persistidos = {
    ...datosResueltos,
    lineas: datos.lineas.map((linea) => linea.tipoLinea === 'ARTICULO' ? {
      ...linea,
      resolucionArticulo: {
        estado: 'RESUELTO',
        articuloId: linea.numeroLinea === 1 ? 526 : 527,
        codigoSes: linea.numeroLinea === 1 ? '526' : '527',
        descripcionSes: `Artículo ${linea.numeroLinea}`,
        esCombustible: null,
        origenMatch: 'SELECCION_OPERADOR',
      },
    } : {
      ...linea,
      resolucionArticulo: {
        estado: 'NO_APLICA', articuloId: null, codigoSes: null,
        descripcionSes: null, esCombustible: null, origenMatch: null,
      },
    }),
  }
  const estado = crearEstadoRevision({ datos: persistidos, sugerencias })
  assert.equal(estado.lineas[1].confirmado, true)
  assert.equal(estado.lineas[2].confirmado, true)

  estado.lineas[1] = cambiarArticuloLocal(estado.lineas[1])
  assert.equal(estado.lineas[1].confirmado, false)
  assert.equal(estado.lineas[1].seleccionado.articuloId, 526)
  assert.equal(estado.lineas[1].origenSeleccion, 'BUSQUEDA_MANUAL')
  assert.equal(estado.lineas[2].confirmado, true)
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true,
    semanticaCantidadModificada: false,
    cantidadSesModificada: false,
    articuloModificado: true,
  }), true)

  estado.lineas[1] = completarCargaMaestroArticuloProveedor(
    iniciarCargaMaestroArticuloProveedor(estado.lineas[1], 20, 526, 1),
    {
      proveedorId: 20,
      articuloId: 526,
      requestId: 1,
      ficha: {
        articulos_id: 526,
        artic_proveed_id: '526',
        pack_compra: 1,
        pack_cantidad: 1,
        relacion_existe: true,
        es_combustible: false,
      },
    },
  )
  estado.lineas[1] = confirmarAsociacion(estado.lineas[1])
  assert.equal(estado.lineas[1].origenSeleccion, 'BUSQUEDA_MANUAL')
  estado.lineas[1].resolucionCantidad = structuredClone(persistidos.lineas[0].resolucionCantidad)
  conPackResuelto(estado)
  const payload = construirPayloadConfirmacion({
    documento: { updatedAt: '2026-08-24T10:00:00.000Z' },
    estado,
    duplicado: crearEstadoDuplicado(DUPLICADO_ESTADOS.SIN_DUPLICADO),
  })
  assert.equal(payload.articulosConfirmados[0].articuloId, 526)
  assert.equal(payload.articulosConfirmados[0].esCombustible, false)
  assert.equal(payload.articulosConfirmados[1].articuloId, 527)
})

test('Review deja Cambiar fuera del fieldset persistido y limpia el lector antes de reabrir', async () => {
  // Bloque 3A: el botón "Cambiar" y el fieldset persistido de una línea viven
  // en SESLineaArticuloRevision.jsx; la página sólo conserva el wiring de
  // reabrirArticulo/lectorMaestroRef y la orquestación de estado.
  const [fuente, componente] = await Promise.all([
    readFile(
      new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
      'utf8',
    ),
    readFile(
      new URL('../src/components/documentos/SESLineaArticuloRevision.jsx', import.meta.url),
      'utf8',
    ),
  ])
  const inicioArticulos = fuente.indexOf('title="Artículos y conceptos"')
  const componenteLinea = fuente.indexOf('<SESLineaArticuloRevision', inicioArticulos)
  const botonPersistido = componente.indexOf(
    '{revisionPersistida && estadoLinea.confirmado && !esConcepto && (',
  )
  const fieldsetPersistido = componente.indexOf(
    'disabled={revisionPersistida && lineaArticuloEnEdicion !== linea.numeroLinea}',
  )
  assert.ok(componenteLinea > inicioArticulos)
  assert.ok(botonPersistido >= 0)
  assert.ok(botonPersistido < fieldsetPersistido)
  assert.match(fuente, /const reabrirArticulo = \(numeroLinea\) => \{\s*lectorMaestroRef\.current\.limpiar\(\)\s*cambiarEstadoLinea\(numeroLinea, reabrirSeleccionArticulo\)\s*setLineaArticuloEnEdicion\(numeroLinea\)/)
  assert.match(fuente, /articuloModificado: lineaArticuloEnEdicion != null/)
  assert.match(fuente, /setDirty\(false\)\s*setRevisionPersistida\(true\)\s*setLineaArticuloEnEdicion\(null\)/)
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
  estado.lineas[1] = establecerActualizacionCodigoProveedor(estado.lineas[1], true)
  estado.lineas[2] = establecerActualizacionCodigoProveedor(estado.lineas[2], true)
  estado.lineas[2].candidatos = [{ articuloId: 200 }]

  const cambiado = cambiarProveedorLocal(estado, { id: 21, razonSocial: 'Otro' })
  assert.equal(cambiado.proveedor.seleccionado.id, 21)
  assert.equal(cambiado.proveedor.confirmado, false)
  for (const linea of Object.values(cambiado.lineas)) {
    assert.equal(linea.sugerencia, null)
    assert.equal(linea.seleccionado, null)
    assert.equal(linea.confirmado, linea.tipoLinea === 'CONCEPTO')
    assert.deepEqual(linea.candidatos, [])
    assert.deepEqual(linea.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
    assert.deepEqual(linea.actualizacionArticuloProveedor, crearEstadoActualizacionArticuloProveedor())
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
    cantidadesConfirmables: 2,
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
    cantidadesConfirmables: 2,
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

const datosPieLincoln = () => ({
  schemaVersion: 'compras_documento_v2',
  ivaExtraido: [{ alicuota: '21.00', baseImponible: '143724.53', importe: '30182.15' }],
  tributosGlobalesExtraidos: [
    { codigoObservado: 'IMP INTERNOS', descripcionObservada: 'Impuestos internos',
      baseImponible: null, alicuota: null, importe: '10987.67' },
    { codigoObservado: 'PER.ING.BRU.BSAS', descripcionObservada: null,
      baseImponible: null, alicuota: null, importe: '0.00' },
    { codigoObservado: 'PER. 5329', descripcionObservada: null,
      baseImponible: null, alicuota: null, importe: '4311.74' },
  ],
  totalesExtraidos: {
    netoGravado: '143724.53', netoNoGravado: null, exento: null,
    iva: '30182.15',
    tributosTotalesExtraidos: [{
      codigoObservado: 'IMP INTERNOS', descripcionObservada: 'Impuestos internos', importe: '10987.6700',
    }],
    total: '189206.09',
  },
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    extraido: { tributosExtraidos: [{ codigoObservado: 'IMP INT', importe: '946.83' }] },
  }],
})

test('normaliza el pie Lincoln sin duplicar IVA ni impuesto interno y conserva importe cero', () => {
  const conceptos = construirConceptosPieFactura(datosPieLincoln())
  assert.deepEqual(conceptos.map((concepto) => [concepto.etiqueta, concepto.importe]), [
    ['Neto gravado', '143724.53'],
    ['IVA', '30182.15'],
    ['Total comprobante', '189206.09'],
    ['IMP INTERNOS', '10987.67'],
    ['PER.ING.BRU.BSAS', '0.00'],
    ['PER. 5329', '4311.74'],
  ])
  assert.deepEqual(conceptos.slice(0, 3).map((concepto) => concepto.semanticaOcr), [
    'NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE',
  ])
  assert.equal(conceptos.find((concepto) => concepto.etiqueta === 'PER. 5329').resolucion, null)
  assert.equal(conceptos.filter((concepto) => concepto.etiqueta === 'IMP INTERNOS').length, 1)
  assert.deepEqual(datosPieLincoln().lineas[0].extraido.tributosExtraidos, [
    { codigoObservado: 'IMP INT', importe: '946.83' },
  ])
})

test('la resolución del pie conserva enums e ID SES, invalida conciliación y se restaura', () => {
  const inicial = {
    datosDraft: datosPieLincoln(),
    conciliacionEconomica: { estado: 'CONCILIADA' },
  }
  const neto = construirConceptosPieFactura(inicial.datosDraft)[0]
  const estructural = {
    claveConcepto: neto.claveConcepto,
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'NETO_GRAVADO',
    tributoSesId: null,
  }
  const conNeto = cambiarResolucionConceptoPieFactura(
    inicial,
    neto.claveConcepto,
    estructural,
  )
  assert.deepEqual(conNeto.datosDraft.resolucionesPieFactura, [estructural])
  assert.equal(conNeto.conciliacionEconomica, null)

  const percepcion = construirConceptosPieFactura(conNeto.datosDraft)
    .find((concepto) => concepto.etiqueta === 'PER. 5329')
  const tributo = {
    claveConcepto: percepcion.claveConcepto,
    tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null,
    tributoSesId: 5,
    tributosRolesID: 2,
  }
  const resuelto = cambiarResolucionConceptoPieFactura(
    conNeto,
    percepcion.claveConcepto,
    tributo,
  )
  assert.equal(
    construirConceptosPieFactura(resuelto.datosDraft)
      .find((concepto) => concepto.claveConcepto === percepcion.claveConcepto)
      .resolucion.tributoSesId,
    5,
  )
  assert.equal(
    construirConceptosPieFactura(resuelto.datosDraft)
      .find((concepto) => concepto.claveConcepto === percepcion.claveConcepto)
      .resolucion.tributosRolesID,
    2,
  )
  assert.equal(puedeConfirmarCambiosRevision({
    revisionPersistida: true,
    pieFacturaModificado: true,
  }), true)
})

test('Review conecta interpretación del pie al catálogo real y al guardado existente', async () => {
  const [pagina, componente] = await Promise.all([
    readFile(new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/documentos/SESInterpretacionPieFactura.jsx', import.meta.url), 'utf8'),
  ])
  assert.match(pagina, /obtenerTributos\(\)/)
  assert.match(pagina, /obtenerTributosRoles\(\)/)
  assert.match(pagina, /setPieFacturaModificado\(true\)/)
  assert.match(pagina, /cambiarResolucionConceptoPieFactura/)
  assert.match(pagina, /pieFacturaModificado,/)
  assert.match(pagina, /catalogosTributariosListos/)
  assert.match(pagina, /catalogosTributariosListos = estado != null/)
  assert.match(pagina, /catalogoRolesTributarios\.estado === 'CARGADO'/)
  assert.match(componente, /¿Qué representa este valor\?/)
  assert.match(componente, /value="TRIBUTO_SES"/)
  assert.match(componente, /value="INFORMACION_ADICIONAL"/)
  assert.match(componente, /Información adicional — no registrar/)
  assert.match(componente, /Sin resolver/)
  assert.match(componente, /CLAVE_TOTAL_COMPROBANTE/)
  assert.match(componente, /tributo\.tributosSubTablaID/)
  assert.match(componente, /Rol tributario/)
  assert.match(componente, /rol\.tributosRolesID/)
  assert.match(componente, /tributosRolesID:\s*null/)
  assert.doesNotMatch(componente, /PER\.\s*5329|Lincoln|tributoSesId:\s*[1-9]/)
})

test('Verificación con CUIT corregido: la sugerencia por CUIT exacto propone el proveedor sin confirmarlo', async () => {
  const { incorporarSugerenciaProveedorRevision } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  // Carga inicial con CUIT OCR erróneo: el backend no sugirió proveedor.
  const sinSugerencia = crearEstadoRevision({ datos, sugerencias: { ...sugerencias, proveedor: null } })
  assert.equal(sinSugerencia.proveedor.seleccionado, null)

  // Tras confirmar Verificación, GET /revision sugiere por CUIT_EXACTO (caso Nanni).
  const sugerencia = {
    estado: 'SUGERIDO',
    origen: 'CUIT_EXACTO',
    proveedor: { id: 44, razonSocial: 'Nanni distribuidora s.a.', cuit: '30525455196' },
  }
  const propuesto = incorporarSugerenciaProveedorRevision(sinSugerencia, sugerencia)
  assert.equal(propuesto.proveedor.seleccionado.id, 44)
  assert.equal(propuesto.proveedor.confirmado, false)
  assert.deepEqual(propuesto.proveedor.sugerencia, sugerencia)
  assert.deepEqual(propuesto.datosDraft.lineas.map((linea) => linea.numeroLinea),
    sinSugerencia.datosDraft.lineas.map((linea) => linea.numeroLinea))

  // Un proveedor ya confirmado por el operador no se reemplaza; sin sugerencia no cambia nada.
  const confirmado = { ...sinSugerencia, proveedor: { ...sinSugerencia.proveedor, seleccionado: { id: 20 }, confirmado: true } }
  assert.strictEqual(incorporarSugerenciaProveedorRevision(confirmado, sugerencia), confirmado)
  assert.strictEqual(incorporarSugerenciaProveedorRevision(sinSugerencia, { estado: 'PENDIENTE', proveedor: null }), sinSugerencia)
  assert.strictEqual(incorporarSugerenciaProveedorRevision(propuesto, sugerencia), propuesto)
})

test('Review vuelve a pedir la sugerencia de proveedor al confirmar Verificación sin proveedor confirmado', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(fuente, /if \(!estado\.proveedor\.confirmado\) void actualizarSugerenciaProveedor\(\)/)
  assert.match(fuente, /const resultado = await obtenerRevision\(documentoId\)\s+const sugerencia = resultado\.sugerencias\?\.proveedor/)
  assert.match(fuente, /setEstado\(\(actual\) => incorporarSugerenciaProveedorRevision\(actual, sugerencia\)\)/)
})

test('la evaluación económica recibe la interpretación de columnas decidida en el Paso 2', async () => {
  const {
    construirInterpretacionDetalleEconomia,
    reinterpretarColumnaDetalle,
  } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const borrador = {
    estructuraColumnasDetalle: [{ ordenColumna: 5, encabezadoObservado: 'Neto', semantica: null }],
    estructuraColumnasEconomicas: [{
      ordenColumna: 5, encabezadoObservado: 'Neto', semantica: null, clasificacionSemantica: 'AMBIGUA',
    }],
    lineas: [
      {
        numeroLinea: 1,
        tipoLinea: 'ARTICULO',
        extraido: {
          netoLinea: null,
          valoresEconomicosObservados: [{ ordenColumna: 5, valorDecimal: '1048.63' }],
        },
      },
      { numeroLinea: 2, tipoLinea: 'CONCEPTO', extraido: { netoLinea: '10.00' } },
    ],
  }
  const decidido = reinterpretarColumnaDetalle(borrador, 5, 'NETO_LINEA')

  assert.deepEqual(construirInterpretacionDetalleEconomia({ datosDraft: decidido }), {
    columnas: [{ ordenColumna: 5, semantica: 'NETO_LINEA' }],
    lineas: [{ numeroLinea: 1, netoLinea: '1048.63' }],
  })
  assert.equal(construirInterpretacionDetalleEconomia({ datosDraft: { lineas: [] } }), null)

  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.equal(
    fuente.match(/construirContextoOperacionalEconomia\(estado\),\s*construirInterpretacionDetalleEconomia\(estado\),/g).length,
    2,
  )
})

test('Paso 2 exige completar destino y magnitud documental del tributo por línea', async () => {
  const {
    columnasDetallePuedenAvanzar,
    preguntasColumnasDetalle,
  } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const datosTributo = {
    estructuraColumnasDetalle: [{ ordenColumna: 6, encabezadoObservado: 'Imp. Int.', semantica: 'TRIBUTO_LINEA' }],
    estructuraColumnasEconomicas: [{ ordenColumna: 6, encabezadoObservado: 'Imp. Int.', semantica: 'TRIBUTO_LINEA' }],
    lineas: [],
  }
  assert.equal(columnasDetallePuedenAvanzar(datosTributo, {}), false)
  const incompleta = { 6: { semantica: 'TRIBUTO_LINEA', tributo: {
    destino: 'IMP_INTERNO', magnitud: null,
  } } }
  assert.equal(preguntasColumnasDetalle(datosTributo, incompleta)[0].resuelta, false)
  incompleta[6].tributo.magnitud = 'UNITARIO_DOCUMENTAL'
  assert.equal(columnasDetallePuedenAvanzar(datosTributo, incompleta), true)
})

test('Paso 2 materializa y reconstruye la regla documental V1', async () => {
  const {
    aplicarDecisionTributariaPaso2,
    reconstruirDecisionesTributariasPaso2,
  } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const reglaHistorica = {
    version: 1, tipo: 'COLUMNA', encabezado: 'Imp. Int.', magnitud: 'TOTAL_LINEA',
  }
  const datosTributo = {
    estructuraColumnasEconomicas: [{ ordenColumna: 6, encabezadoObservado: 'Imp. Int.', semantica: 'TRIBUTO_LINEA' }],
    lineas: [{ numeroLinea: 1, tipoLinea: 'ARTICULO', extraido: {} }],
  }
  const estado = {
    datosDraft: datosTributo,
    reglasEconomicasProveedor: {}, reglasEconomicasHistoricas: { IMP_INTERNO: reglaHistorica },
    reglasEconomicasDocumentales: {}, reglasEconomicasTransitorias: {}, propuestasEconomicas: [],
  }
  const documental = aplicarDecisionTributariaPaso2(estado, {
    ordenColumna: 6, destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL',
  })
  assert.deepEqual(documental.reglasEconomicasTransitorias.IMP_INTERNO, {
    version: 1, tipo: 'COLUMNA', encabezado: 'Imp. Int.', magnitud: 'UNITARIO_DOCUMENTAL',
  })
  assert.deepEqual(reconstruirDecisionesTributariasPaso2({
    datos: datosTributo, reglasEconomicas: documental.reglasEconomicas,
  })[6].tributo, {
    destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL',
  })
})

test('Paso 2 no oculta dos tributos que apuntan a la misma columna', async () => {
  const {
    columnasDetallePuedenAvanzar,
    reconstruirDecisionesTributariasPaso2,
  } = await import('../src/components/documentos/revisionDocumentoComprasState.js')
  const datos = {
    estructuraColumnasDetalle: [{ ordenColumna: 5, encabezadoObservado: 'ITC', semantica: 'TRIBUTO_LINEA' }],
    estructuraColumnasEconomicas: [{ ordenColumna: 5, encabezadoObservado: 'ITC', semantica: 'TRIBUTO_LINEA' }],
    lineas: [],
  }
  const regla = { version: 1, tipo: 'COLUMNA', encabezado: 'ITC', magnitud: 'TOTAL_LINEA' }
  const decisiones = reconstruirDecisionesTributariasPaso2({
    datos,
    reglasEconomicas: { ICL: regla, IDC: regla },
  })
  assert.equal(decisiones[5]?.tributo, undefined)
  assert.equal(columnasDetallePuedenAvanzar(datos, decisiones), false)
})

test('Paso 2 tributario no ofrece elegir maestro SES como origen de una columna documental', async () => {
  const fuente = await readFile(
    new URL('../src/components/documentos/SESColumnasDetalleRevision.jsx', import.meta.url),
    'utf8',
  )
  assert.match(fuente, /¿Qué tributo representa\?/)
  assert.match(fuente, /¿Cómo está expresado\?/)
  assert.doesNotMatch(fuente, /¿De dónde se obtiene\?|Información del artículo SES|Seleccioná una fuente/)
})

// ── PackCompra: relación proveedor-artículo, propuesta 1 y persistencia automática ─────────────────────────
test('lector maestro: sin ficha para el proveedor usa la general declarando relación inexistente', async () => {
  const llamadas = []
  const lector = crearLectorMaestroArticuloProveedor(async (articuloId, proveedorId) => {
    llamadas.push(proveedorId)
    return proveedorId === 0
      ? { data: [{ articulos_id: articuloId, pack_compra: 12, relacion_existe: true, artic_proveed_id: 'X' }] }
      : { data: [] }
  })
  const ficha = await lector.cargar({ proveedorId: 20, articuloId: 100 })
  assert.deepEqual(llamadas, [20, 0])
  assert.equal(ficha.relacion_existe, false)
  assert.equal(ficha.pack_compra, null)
  assert.equal(ficha.artic_proveed_id, null)
})

test('lector maestro: un error no se interpreta como relación inexistente y no consulta la general', async () => {
  const llamadas = []
  const lector = crearLectorMaestroArticuloProveedor(async (articuloId, proveedorId) => {
    llamadas.push(proveedorId)
    throw new Error('WinDev caído')
  }, { reintentosAutomaticos: 1 })
  await assert.rejects(lector.cargar({ proveedorId: 20, articuloId: 100 }), /WinDev caído/)
  assert.deepEqual(llamadas, [20, 20])
})

test('PackCompra: sin relación NO se propone 1: queda pendiente hasta elegir UNIDADES o PACK', () => {
  const linea = cargarMaestroParaDefaults({}, { relacion_existe: false, artic_proveed_id: null, pack_compra: null })
  assert.equal(obtenerPackCompraEfectivo(linea), null)
  assert.equal(modoPackCompraRevision(linea), null)
  assert.notEqual(linea.actualizacionArticuloProveedor.usarPackCompra, true)
  assert.deepEqual(actualizacionProveedorParaPayload(linea.actualizacionArticuloProveedor), {
    actualizarCodigoProveedor: true,
  })
})

test('PackCompra: primera vinculación con UNIDADES establece 1 y con PACK exige el valor', () => {
  const sinRelacion = cargarMaestroParaDefaults({}, { relacion_existe: false, artic_proveed_id: null, pack_compra: null })
  const unidades = editarPackCompra(sinRelacion, '1')
  assert.equal(modoPackCompraRevision(unidades), 'UNIDADES')
  assert.equal(obtenerPackCompraEfectivo(unidades), '1')
  assert.equal(unidades.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(actualizacionProveedorParaPayload(unidades.actualizacionArticuloProveedor).packCompra, '1.000000')

  const packSinValor = editarPackCompra(sinRelacion, '')
  assert.equal(modoPackCompraRevision(packSinValor), 'PACK')
  assert.equal(obtenerPackCompraEfectivo(packSinValor), null, 'PACK sin cantidad no es un multiplicador válido')
  assert.equal(packSinValor.actualizacionArticuloProveedor.actualizarPackCompra, false)
  assert.equal(actualizacionProveedorParaPayload(packSinValor.actualizacionArticuloProveedor).packCompra, undefined)

  const pack6 = editarPackCompra(packSinValor, '6')
  assert.equal(modoPackCompraRevision(pack6), 'PACK')
  assert.equal(obtenerPackCompraEfectivo(pack6), '6')
  assert.equal(pack6.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(actualizacionProveedorParaPayload(pack6.actualizacionArticuloProveedor).packCompra, '6.000000')
})

test('PackCompra: relación existente con 0, nulo o vacío es pendiente y 0 no se acepta como valor', () => {
  for (const pack_compra of [0, null, '', '0']) {
    const linea = cargarMaestroParaDefaults({}, { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra })
    assert.equal(obtenerPackCompraEfectivo(linea), null)
    assert.equal(modoPackCompraRevision(linea), null)
    assert.equal(packCompraMaestroValido(linea), false)
    assert.equal(obtenerPackCompraEfectivo(editarPackCompra(linea, '0')), null)
  }
})

test('PackCompra: relación existente con 6 se recupera como PACK, no escribe y la corrección a 12 sí', () => {
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 6 }
  const linea = cargarMaestroParaDefaults({}, ficha)
  assert.equal(obtenerPackCompraEfectivo(linea), '6')
  assert.equal(modoPackCompraRevision(linea), 'PACK')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  const corregida = editarPackCompra(linea, '12')
  assert.equal(corregida.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(editarPackCompra(corregida, '6').actualizacionArticuloProveedor.actualizarPackCompra, false)
})

test('PackCompra: cambiarlo invalida la cantidad SES derivada y el pendiente no es un multiplicador', () => {
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 6 }
  const linea = editarPackCompra(cargarMaestroParaDefaults({}, ficha), '6')
  const documento = { extraido: { cantidad: '2' } }
  const antes = entradaEvaluacionCantidad(documento, linea, 'PACK')
  assert.equal(antes.packCompra, '6')
  assert.equal(antes.relacionProveedorDisponible, true)
  const cambiada = editarPackCompra(linea, '12')
  assert.equal(cambiada.resolucionCantidad, null)
  assert.equal(cambiada.evaluacionCantidadKey, null)
  assert.equal(entradaEvaluacionCantidad(documento, cambiada, 'PACK').packCompra, '12')
  assert.notEqual(
    claveEvaluacionCantidad(documento, linea, 'PACK'),
    claveEvaluacionCantidad(documento, cambiada, 'PACK'),
  )
  const pendiente = editarPackCompra(linea, '')
  assert.equal(entradaEvaluacionCantidad(documento, pendiente, 'PACK').packCompra, null)
})

test('PackCompra pendiente bloquea el paso Presentación con cualquier semántica hasta elegir UNIDADES o PACK', () => {
  const base = crearEstadoRevision({ datos: datosResueltos, sugerencias })
  const articulos = base.datosDraft.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  assert.ok(articulos.length > 0)
  const sinRelacion = { relacion_existe: false, artic_proveed_id: null, pack_compra: null }
  let estado = {
    ...base,
    resolucionCantidadDocumento: { version: 2, semanticaCantidad: 'UNIDADES', origen: 'OPERADOR' },
    lineas: Object.fromEntries(Object.entries(base.lineas).map(([numero, linea]) => [
      numero,
      linea.tipoLinea === 'ARTICULO' ? cargarMaestroParaDefaults(linea, sinRelacion) : linea,
    ])),
  }
  assert.equal(lineasPackCompraPendiente(estado).length, articulos.length)
  assert.equal(packsCompraPuedenAvanzar(estado), false)
  assert.match(mensajePendientePasoWizard({ paso: 'PACK_COMPRA_ARTICULOS', estado }), /por Unidades o por Pack/)

  const [primera, ...resto] = articulos
  estado = cambiarPackCompraRevision(estado, primera.numeroLinea, '1')
  assert.equal(obtenerPackCompraEfectivo(estado.lineas[primera.numeroLinea]), '1')
  if (resto.length > 0) assert.equal(packsCompraPuedenAvanzar(estado), false, 'queda otro artículo pendiente')
  for (const linea of resto) estado = cambiarPackCompraRevision(estado, linea.numeroLinea, '6')
  assert.equal(lineasPackCompraPendiente(estado).length, 0)
  assert.equal(packsCompraPuedenAvanzar(estado), true)

  // PACK sin cantidad vuelve a bloquear y 0 nunca es un valor aceptado.
  const sinCantidad = cambiarPackCompraRevision(estado, primera.numeroLinea, '')
  assert.equal(packsCompraPuedenAvanzar(sinCantidad), false)
  assert.equal(packsCompraPuedenAvanzar(cambiarPackCompraRevision(estado, primera.numeroLinea, '0')), false)
})

test('PackCompra: una corrección ya decidida no se pisa al recargar la ficha del proveedor', () => {
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 6 }
  let linea = editarPackCompra(cargarMaestroParaDefaults({}, ficha), '12')
  linea = cargarMaestroParaDefaults(linea, ficha, 'ABC', 2)
  assert.equal(obtenerPackCompraEfectivo(linea), '12')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
})

// Los fixtures históricos no resuelven el Pack Compra; la confirmación ahora lo exige. Sólo completa lo pendiente.
function conPackResuelto(estado) {
  for (const linea of Object.values(estado.lineas)) {
    if (linea.tipoLinea !== 'ARTICULO' || linea.actualizacionArticuloProveedor?.usarPackCompra === true) continue
    linea.maestroArticuloProveedor = { ...linea.maestroArticuloProveedor, relacionExiste: true, packCompra: '1.000000' }
  }
  return estado
}
