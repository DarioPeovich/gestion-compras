import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  actualizarConceptoPieObservado,
  actualizarCuitDocumental,
  actualizarIvaExtraido,
  actualizarProveedorExtraido,
  actualizarTotalExtraido,
  actualizarTributoGlobal,
  actualizarVerificacionDocumental,
  actualizarValorEconomicoObservado,
  extraerCorreccionesVerificacion,
  normalizarDecimalDocumental,
  verificacionDocumentalConfirmada,
  verificacionDocumentalPuedeAvanzar,
  PASOS_WIZARD_REVISION,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const cargarFactura = async () => JSON.parse(await readFile(
  new URL('../../backend/tests/fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

test('ENCABEZADO es el primer paso del wizard; VERIFICACION_DOCUMENTAL no es un paso', () => {
  assert.equal(PASOS_WIZARD_REVISION[0], 'ENCABEZADO')
  assert.equal(PASOS_WIZARD_REVISION.includes('VERIFICACION_DOCUMENTAL'), false)
})

test('verificacionDocumentalConfirmada devuelve false cuando no hay verificacionDocumental', async () => {
  const datos = await cargarFactura()
  assert.equal(verificacionDocumentalConfirmada(datos), false)
  assert.equal(verificacionDocumentalConfirmada({ ...datos, verificacionDocumental: undefined }), false)
  assert.equal(verificacionDocumentalConfirmada(null), false)
})

test('verificacionDocumentalConfirmada devuelve true solo cuando confirmada es true', async () => {
  const datos = await cargarFactura()
  const confirmado = { ...datos, verificacionDocumental: { confirmada: true } }
  const desconfirmado = { ...datos, verificacionDocumental: { confirmada: false } }
  assert.equal(verificacionDocumentalConfirmada(confirmado), true)
  assert.equal(verificacionDocumentalConfirmada(desconfirmado), false)
})

test('verificacionDocumentalPuedeAvanzar requiere confirmada:true', async () => {
  const datos = await cargarFactura()
  assert.equal(verificacionDocumentalPuedeAvanzar(datos), false)
  assert.equal(verificacionDocumentalPuedeAvanzar({ ...datos, verificacionDocumental: { confirmada: false } }), false)
  assert.equal(verificacionDocumentalPuedeAvanzar({ ...datos, verificacionDocumental: { confirmada: true } }), true)
})

test('actualizarVerificacionDocumental actualiza confirmada y preserva campos', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarVerificacionDocumental(datos, true)
  assert.deepEqual(resultado.verificacionDocumental, { confirmada: true })
  assert.equal(resultado.schemaVersion, datos.schemaVersion)
  assert.deepEqual(resultado.encabezado, datos.encabezado)
  assert.ok(Array.isArray(resultado.lineas))
})

test('actualizarVerificacionDocumental puede desconfirmar', async () => {
  const datos = await cargarFactura()
  const confirmado = actualizarVerificacionDocumental(datos, true)
  const desconfirmado = actualizarVerificacionDocumental(confirmado, false)
  assert.deepEqual(desconfirmado.verificacionDocumental, { confirmada: false })
})

test('actualizarProveedorExtraido actualiza campos del proveedor y preserva el resto', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarProveedorExtraido(datos, 'razonSocial', 'Nuevo Proveedor SA')
  assert.equal(resultado.proveedorExtraido.razonSocial, 'Nuevo Proveedor SA')
  assert.equal(resultado.proveedorExtraido.cuit, datos.proveedorExtraido.cuit)
  assert.deepEqual(resultado.encabezado, datos.encabezado)
})

test('actualizarProveedorExtraido convierte cadena vacía a null', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarProveedorExtraido(datos, 'razonSocial', '')
  assert.equal(resultado.proveedorExtraido.razonSocial, null)
})

test('actualizarTotalExtraido actualiza un campo de totales y preserva el resto', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarTotalExtraido(datos, 'netoGravado', '999.00')
  assert.equal(resultado.totalesExtraidos.netoGravado, '999.00')
  assert.equal(resultado.totalesExtraidos.total, datos.totalesExtraidos.total)
})

test('actualizarTotalExtraido convierte cadena vacía a null', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarTotalExtraido(datos, 'netoGravado', '')
  assert.equal(resultado.totalesExtraidos.netoGravado, null)
})

test('actualizarIvaExtraido actualiza importe en el índice correcto', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarIvaExtraido(datos, 0, 'importe', '9999.00')
  assert.equal(resultado.ivaExtraido[0].importe, '9999.00')
  assert.equal(resultado.ivaExtraido[0].alicuota, datos.ivaExtraido[0].alicuota)
})

test('actualizarTributoGlobal actualiza importe en el índice correcto', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarTributoGlobal(datos, 0, 'importe', '5000.00')
  assert.equal(resultado.tributosGlobalesExtraidos[0].importe, '5000.00')
  assert.equal(resultado.tributosGlobalesExtraidos[1].importe, datos.tributosGlobalesExtraidos[1].importe)
})

test('actualizarTributoGlobal no modifica otros índices', async () => {
  const datos = await cargarFactura()
  const resultado = actualizarTributoGlobal(datos, 1, 'importe', '100.00')
  assert.equal(resultado.tributosGlobalesExtraidos[0].importe, datos.tributosGlobalesExtraidos[0].importe)
  assert.equal(resultado.tributosGlobalesExtraidos[1].importe, '100.00')
  assert.equal(resultado.tributosGlobalesExtraidos[2].importe, datos.tributosGlobalesExtraidos[2].importe)
})

// ─── Tests de extraerCorreccionesVerificacion (B.2) ────────────────────────

test('extraerCorreccionesVerificacion extrae encabezado y proveedor', async () => {
  const datos = await cargarFactura()
  const correcciones = extraerCorreccionesVerificacion(datos)

  assert.equal(correcciones.encabezado.fechaEmision, datos.encabezado.fechaEmision)
  assert.equal(correcciones.encabezado.puntoVenta, datos.encabezado.puntoVenta)
  assert.equal(correcciones.encabezado.numero, datos.encabezado.numero)
  assert.equal(correcciones.proveedor.razonSocial, datos.proveedorExtraido.razonSocial)
  assert.equal(correcciones.proveedor.cuit, datos.proveedorExtraido.cuit)
})

test('Verificación muestra y transporta líneas ARTICULO y CONCEPTO con su evidencia', async () => {
  const datos = await cargarFactura()
  datos.lineas[1] = {
    ...datos.lineas[1],
    tipoLinea: 'CONCEPTO',
    extraido: {
      ...datos.lineas[1].extraido,
      descripcion: 'SERVICIO DOCUMENTAL',
      valoresColumnasDetalleObservados: [{
        ordenColumna: 2,
        valorObservado: 'SERVICIO DOCUMENTAL',
        valorDecimal: null,
      }],
    },
    resolucionArticulo: {
      estado: 'NO_APLICA',
      articuloId: null,
      codigoSes: null,
      descripcionSes: null,
      esCombustible: null,
      origenMatch: null,
    },
  }
  const correcciones = extraerCorreccionesVerificacion(datos)

  assert.ok(Array.isArray(correcciones.lineas))
  assert.equal(correcciones.lineas.length, datos.lineas.length)

  const linea = correcciones.lineas[0]
  assert.ok(Object.hasOwn(linea, 'numeroLinea'))
  assert.ok(Object.hasOwn(linea, 'codigoProveedor'))
  assert.ok(Object.hasOwn(linea, 'descripcion'))
  assert.ok(Object.hasOwn(linea, 'unidad'))
  assert.ok(Object.hasOwn(linea, 'cantidad'))
  assert.ok(!Object.hasOwn(linea, 'precioUnitarioLista'))
  assert.ok(!Object.hasOwn(linea, 'netoLinea'))

  const concepto = correcciones.lineas.find((actual) => actual.numeroLinea === 2)
  assert.equal(concepto.descripcion, 'SERVICIO DOCUMENTAL')
  assert.deepEqual(concepto.valoresColumnasDetalleObservados, [{
    ordenColumna: 2,
    valorObservado: 'SERVICIO DOCUMENTAL',
    valorDecimal: null,
  }])
  assert.equal(Object.hasOwn(concepto, 'tipoLinea'), false)

  const componente = await readFile(
    new URL('../src/components/documentos/SESVerificacionDocumental.jsx', import.meta.url),
    'utf8',
  )
  assert.match(componente, /const lineas = datos\?\.lineas \?\? \[\]/)
  assert.doesNotMatch(componente, /lineas \?\? \[\]\)\.filter\([^\n]+tipoLinea/)
})

test('extraerCorreccionesVerificacion refleja ediciones al datos', async () => {
  const datos = await cargarFactura()
  const datosEditados = actualizarProveedorExtraido(datos, 'razonSocial', 'Nuevo Proveedor SA')
  const correcciones = extraerCorreccionesVerificacion(datosEditados)

  assert.equal(correcciones.proveedor.razonSocial, 'Nuevo Proveedor SA')
  assert.equal(correcciones.proveedor.cuit, datos.proveedorExtraido.cuit)
})

test('CUIT documental conserva observado y normaliza once dígitos', async () => {
  const datos = await cargarFactura()
  datos.proveedorExtraido.cuitObservado = datos.proveedorExtraido.cuit
  const resultado = actualizarCuitDocumental(datos, '30-12345678-9')
  assert.equal(resultado.proveedorExtraido.cuitObservado, '30-12345678-9')
  assert.equal(resultado.proveedorExtraido.cuit, '30123456789')
})

test('normaliza evidencia decimal sin modificar su texto observado', async () => {
  const datos = await cargarFactura()
  datos.estructuraColumnasDetalle = [{ ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' }]
  datos.lineas[0].extraido.valoresEconomicosObservados = [{
    ordenColumna: 7, valorObservado: '211554.59', valorDecimal: '211554.59',
  }]
  datos.lineas[0].extraido.importeTotalLinea = '211554.59'
  const resultado = actualizarValorEconomicoObservado({
    datos, numeroLinea: datos.lineas[0].numeroLinea, ordenColumna: 7, valor: '21.554,59',
  })
  const observado = resultado.lineas[0].extraido.valoresEconomicosObservados[0]
  assert.equal(observado.valorObservado, '21.554,59')
  assert.equal(observado.valorDecimal, '21554.59')
  assert.equal(resultado.lineas[0].extraido.importeTotalLinea, '211554.59')
  assert.equal(normalizarDecimalDocumental('dato ilegible'), null)
})

test('pie observado permite corregir etiqueta y valor sin modificar semántica', async () => {
  const datos = await cargarFactura()
  datos.conceptosPieObservados = [{
    orden: 1,
    etiquetaObservada: 'SUBT0TAL',
    valorObservado: '255057.15',
    valorDecimal: '255057.15',
    semantica: 'NETO_GRAVADO',
  }]
  const etiqueta = actualizarConceptoPieObservado({
    datos, orden: 1, campo: 'etiquetaObservada', valor: 'SUBTOTAL',
  })
  const resultado = actualizarConceptoPieObservado({
    datos: etiqueta, orden: 1, campo: 'valorObservado', valor: '255.057,15',
  })
  assert.equal(resultado.conceptosPieObservados[0].etiquetaObservada, 'SUBTOTAL')
  assert.equal(resultado.conceptosPieObservados[0].valorObservado, '255.057,15')
  assert.equal(resultado.conceptosPieObservados[0].valorDecimal, '255057.15')
  assert.equal(resultado.conceptosPieObservados[0].semantica, 'NETO_GRAVADO')
})

test('extrae evidencia económica y pie observado sin escalares interpretados', async () => {
  const datos = await cargarFactura()
  datos.proveedorExtraido.cuitObservado = '30-12345678-9'
  datos.lineas[0].extraido.valoresEconomicosObservados = [{
    ordenColumna: 7, valorObservado: '21554.59', valorDecimal: '21554.59',
  }]
  datos.conceptosPieObservados = [{
    orden: 1, etiquetaObservada: 'TOTAL', valorObservado: '308619.1',
    valorDecimal: '308619.1', semantica: 'TOTAL_COMPROBANTE',
  }]
  const correcciones = extraerCorreccionesVerificacion(datos)
  assert.deepEqual(correcciones.lineas[0].valoresEconomicosObservados, [{
    ordenColumna: 7, valorObservado: '21554.59', valorDecimal: '21554.59',
  }])
  assert.equal(Object.hasOwn(correcciones.lineas[0], 'importeTotalLinea'), false)
  assert.deepEqual(correcciones.pie.conceptosPieObservados[0], {
    orden: 1, etiquetaObservada: 'TOTAL', valorObservado: '308619.1', valorDecimal: '308619.1',
  })
})

test('editar un dato documental permite exigir una nueva confirmación', async () => {
  const datos = { ...(await cargarFactura()), verificacionDocumental: { confirmada: true } }
  const editado = actualizarProveedorExtraido(datos, 'razonSocial', 'Corregido')
  const pendiente = actualizarVerificacionDocumental(editado, false)
  assert.equal(verificacionDocumentalConfirmada(pendiente), false)
})

test('la pantalla confirma enviando correcciones y prioriza evidencia observada', async () => {
  const componente = await readFile(
    new URL('../src/components/documentos/SESVerificacionDocumental.jsx', import.meta.url),
    'utf8',
  )
  const pagina = await readFile(
    new URL('../src/components/documentos/RevisionDocumentoComprasPage.jsx', import.meta.url),
    'utf8',
  )
  assert.match(componente, /onConfirmar\(true, extraerCorreccionesVerificacion\(datos\)\)/)
  assert.match(componente, /datos\.conceptosPieObservados/)
  assert.match(componente, /concepto\.etiquetaObservada/)
  assert.match(componente, /concepto\.valorObservado/)
  assert.match(pagina, /confirmarVerificacion\(documentoId, confirmada, correccionesActuales\)/)
})
