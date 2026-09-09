import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { evaluarCantidadDocumentoCompras } from '../../backend/src/services/evaluadorCantidadDocumentoComprasService.js'

import {
  aceptarReemplazoMapping,
  aplicarEvaluacionCantidad,
  calcularProgresoRevision,
  cambiarArticuloLocal,
  cambiarProveedorLocal,
  cambiarTipoLocal,
  clasificarErrorConfirmacion,
  COMPARACION_CODIGO_PROVEEDOR_ESTADOS,
  compararCodigoProveedor,
  CONFIRMACION_REVISION_ESTADOS,
  confirmarAsociacion,
  completarCargaMaestroArticuloProveedor,
  continuarRevisionDocumentoCompras,
  construirPayloadConfirmacion,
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
  editarCantidadSes,
  editarPackCompra,
  establecerActualizacionPackCompra,
  obtenerPackCompraEfectivo,
  packCompraMaestroValido,
  entradaEvaluacionCantidad,
  puedeConfirmarCambiosRevision,
  establecerRecordarSemanticaCantidadLocal,
  incorporarCandidatos,
  iniciarCargaMaestroArticuloProveedor,
  iniciarCambioProveedorLocal,
  liberarConfirmacion,
  permiteActualizarCodigoProveedor,
  reservarConfirmacion,
  RESOLUCION_CANTIDAD_ORIGENES,
  reiniciarActualizacionArticuloProveedor,
  resolverEstadoDuplicado,
  seleccionarSemanticaCantidadLocal,
  seleccionarAsociacion,
  TOTALES_DOCUMENTALES,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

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

test('Pack Compra propone aprender sólo diferencias y mantiene la excepción operacional destildada', () => {
  const ficha = { relacion_existe: true, artic_proveed_id: 'ABC', pack_compra: 24 }
  const original = cargarMaestroParaDefaults({}, ficha)
  assert.equal(editarPackCompra(original, '24.000000').actualizacionArticuloProveedor.actualizarPackCompra, false)
  assert.equal(editarPackCompra(original, '00024').actualizacionArticuloProveedor.actualizarPackCompra, false)
  assert.equal(editarPackCompra(original, 'inválido').actualizacionArticuloProveedor.actualizarPackCompra, false)
  let linea = editarPackCompra(original, '30')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, true)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarCodigoProveedor, false)
  linea = establecerActualizacionPackCompra(linea, false)
  linea = cargarMaestroParaDefaults(linea, ficha, 'ABC', 2)
  assert.equal(obtenerPackCompraEfectivo(linea), '30')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  linea = editarPackCompra(linea, '30.000000')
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

test('Pack Compra persistido destildado se conserva sólo para el mismo valor; cada novedad inicia aprendizaje', () => {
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
  linea = establecerActualizacionPackCompra(linea, false)
  linea = aplicarEvaluacionCantidad(linea, { estado: 'PROPUESTA', cantidadSesPropuesta: '25.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null })
  linea = cargarMaestroParaDefaults(linea, ficha, 'ABC', 2)
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
  linea = editarPackCompra(linea, '25.000000')
  assert.equal(linea.actualizacionArticuloProveedor.actualizarPackCompra, false)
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

test('reapertura preserva true y false persistidos para código y Pack Compra incluso tras carga y evaluación', () => {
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
      assert.deepEqual(linea.actualizacionArticuloProveedor, decision)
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
  assert.deepEqual(cargada.actualizacionArticuloProveedor, decision)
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
  const fuente = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.equal(
    fuente.match(/¿Cómo expresa las cantidades este proveedor\?/g)?.length,
    1,
  )
  assert.match(fuente, /type="radio"/)
  assert.match(fuente, /\['UNIDADES', 'Unidades'\]/)
  assert.match(fuente, /\['PACK', 'Pack'\]/)
  assert.match(fuente, /label="Recordar para este proveedor"/)
  const cierreProteccionHistorica = fuente.indexOf('</fieldset>', fuente.indexOf('disabled={revisionPersistida}'))
  assert.ok(cierreProteccionHistorica < fuente.indexOf('¿Cómo expresa las cantidades este proveedor?'))
  assert.match(fuente, /!puedeContinuarIngreso && !puedeConfirmarCambios/)
  assert.match(fuente, /setCantidadSesModificada\(true\)/)
  assert.doesNotMatch(fuente, /Guardar decisión/)
  assert.match(fuente, /revisionPersistida\s*\? 'Continuar al ingreso'/)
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
  assert.match(fuente, /recargarRevision: cargarRevision/)
  assert.match(fuente, /const resultado = await obtenerRevision\(documentoId\)/)
  assert.match(fuente, /setEstado\(crearEstadoRevision\(resultado\)\)/)
  assert.match(fuente, /Revisión guardada\. Continúe con los datos pendientes\./)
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
    semanticaCantidad: 'UNIDADES',
    guardarComoDefaultProveedor: false,
    origen: RESOLUCION_CANTIDAD_ORIGENES.OPERADOR,
  })
  assert.equal(recordar.resolucionCantidadDocumento.guardarComoDefaultProveedor, true)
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

test('deduplica lecturas maestras por proveedor y artículo y normaliza objeto o array', async () => {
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
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
      resolucionCantidad: datos.lineas[0].resolucionCantidad,
    },
    {
      numeroLinea: 2,
      articuloId: 200,
      origenSeleccion: 'FUZZY',
      reemplazoMappingAceptado: false,
      actualizacionArticuloProveedor: { actualizarCodigoProveedor: false },
      resolucionCantidad: revision.lineas[2].resolucionCantidad,
    },
    {
      numeroLinea: 4,
      articuloId: 400,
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
  estado.lineas[1] = establecerActualizacionCodigoProveedor(estado.lineas[1], true)
  estado.lineas[1].resolucionCantidad = {
    estado: 'PROPUESTA', cantidadSesPropuesta: '5.000000',
    cantidadSesConfirmada: null, origen: 'EVALUADOR', motivo: null,
  }
  const cambiado = cambiarArticuloLocal(estado.lineas[1])
  assert.equal(cambiado.confirmado, false)
  assert.equal(cambiado.mappingAprendido, false)
  assert.equal(cambiado.mostrarAlternativas, true)
  assert.equal(cambiado.seleccionado.articuloId, 100)
  assert.equal(estado.lineas[2].mostrarAlternativas, false)
  assert.deepEqual(cambiado.maestroArticuloProveedor, crearEstadoMaestroArticuloProveedor())
  assert.deepEqual(cambiado.actualizacionArticuloProveedor, crearEstadoActualizacionArticuloProveedor())
  assert.equal(cambiado.resolucionCantidad, null)

  const nuevaSeleccion = seleccionarAsociacion(cambiado, { articuloId: 300 })
  assert.equal(confirmarAsociacion(nuevaSeleccion).confirmado, true)
  assert.equal(nuevaSeleccion.mappingAprendido, false)

  const manual = editarCantidadSes(estado.lineas[1], '6')
  assert.deepEqual(
    seleccionarAsociacion(manual, { articuloId: 400 }).resolucionCantidad,
    manual.resolucionCantidad,
  )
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
