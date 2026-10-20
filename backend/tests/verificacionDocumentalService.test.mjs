import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  crearVerificacionDocumentalService,
} from '../src/services/verificacionDocumentalService.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'

const DOCUMENTO_ID = '44444444-4444-4444-8444-444444444444'

const cargarFactura = async () => JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const crearDb = ({
  documento = null,
  escrituras = [],
} = {}) => {
  const historialEscrituras = escrituras
  const db = {
    historialEscrituras,
    // La verificación opera en una transacción (barrera del pie v2 y control optimista).
    $transaction: async (callback) => callback(db),
    compras_documentos: {
      findFirst: async ({ where }) => {
        if (!documento) return null
        if (where.id !== documento.id) return null
        if (where.estado !== documento.estado) return null
        return documento
      },
      updateMany: async ({ where, data }) => {
        if (!documento) return { count: 0 }
        if (where.id !== documento.id || where.estado !== documento.estado) return { count: 0 }
        historialEscrituras.push(structuredClone(data))
        return { count: 1 }
      },
    },
  }
  return db
}

test('confirma verificación y persiste confirmada:true', async () => {
  const datos = await cargarFactura()
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()

  const resultado = await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true })

  assert.deepEqual(resultado.verificacionDocumental, { confirmada: true })
  assert.equal(escrituras.length, 1)
  assert.deepEqual(escrituras[0].datos_json.verificacionDocumental, { confirmada: true })
})

test('desconfirma verificación y persiste confirmada:false', async () => {
  const datos = await cargarFactura()
  const datosConVerificacion = { ...datos, verificacionDocumental: { confirmada: true } }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConVerificacion, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()

  const resultado = await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: false })

  assert.deepEqual(resultado.verificacionDocumental, { confirmada: false })
  assert.deepEqual(escrituras[0].datos_json.verificacionDocumental, { confirmada: false })
})

test('sobrescribe verificación existente', async () => {
  const datos = await cargarFactura()
  const datosConVerificacion = { ...datos, verificacionDocumental: { confirmada: false } }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConVerificacion, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()

  const resultado = await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true })

  assert.deepEqual(resultado.verificacionDocumental, { confirmada: true })
  assert.deepEqual(escrituras[0].datos_json.verificacionDocumental, { confirmada: true })
})

test('preserva todos los campos del datos_json al actualizar', async () => {
  const datos = await cargarFactura()
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true })

  const guardado = escrituras[0].datos_json
  assert.equal(guardado.schemaVersion, datos.schemaVersion)
  assert.ok(Array.isArray(guardado.lineas))
  assert.equal(guardado.lineas.length, datos.lineas.length)
  assert.deepEqual(guardado.totalesExtraidos, datos.totalesExtraidos)
})

test('error 404 cuando el documento no existe', async () => {
  const db = crearDb({ documento: null })
  const service = crearVerificacionDocumentalService()

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true }),
    (e) => e.status === 404,
  )
})

test('error 404 cuando el documento no está pendiente', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PROCESADO', datos_json: datos, json_schema_version: 'compras_documento_v1' },
  })
  const service = crearVerificacionDocumentalService()

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true }),
    (e) => e.status === 404,
  )
})

test('error 422 cuando el documento no tiene datos_json', async () => {
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: null, json_schema_version: null },
  })
  const service = crearVerificacionDocumentalService()

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true }),
    (e) => e.status === 422,
  )
})

test('error 400 cuando confirmada no es booleano', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v1' },
  })
  const service = crearVerificacionDocumentalService()

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: 'true' }),
    (e) => e.status === 400,
  )

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: null }),
    (e) => e.status === 400,
  )

  await assert.rejects(
    service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: 1 }),
    (e) => e.status === 400,
  )
})

test('error 400 cuando el ID es inválido', async () => {
  const db = crearDb()
  const service = crearVerificacionDocumentalService()

  await assert.rejects(
    service.confirmarVerificacion({ db, id: 'no-es-un-uuid', confirmada: true }),
    (e) => e.status === 400,
  )

  await assert.rejects(
    service.confirmarVerificacion({ db, id: '44444444444444444444444444444444', confirmada: true }),
    (e) => e.status === 400,
  )

  await assert.rejects(
    service.confirmarVerificacion({ db, id: 123, confirmada: true }),
    (e) => e.status === 400,
  )
})

// ─── Tests de correcciones (B.2) ───────────────────────────────────────────

test('correcciones ausentes solo actualizan verificacionDocumental', async () => {
  const datos = await cargarFactura()
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true })

  const guardado = escrituras[0].datos_json
  assert.deepEqual(guardado.verificacionDocumental, { confirmada: true })
  assert.deepEqual(guardado.encabezado, datos.encabezado)
  assert.deepEqual(guardado.proveedorExtraido, datos.proveedorExtraido)
})

test('persiste la corrección documental de una línea CONCEPTO sin reclasificarla', async () => {
  const datos = await cargarFactura()
  datos.lineas[1] = {
    ...datos.lineas[1],
    tipoLinea: 'CONCEPTO',
    extraido: {
      ...datos.lineas[1].extraido,
      descripcion: 'SERVICIO DOCUMENTAL',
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
  const escrituras = []
  const db = crearDb({
    documento: {
      id: DOCUMENTO_ID,
      estado: 'PENDIENTE',
      datos_json: datos,
      json_schema_version: 'compras_documento_v1',
    },
    escrituras,
  })

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db,
    id: DOCUMENTO_ID,
    confirmada: true,
    correcciones: {
      lineas: [{ numeroLinea: 2, descripcion: 'SERVICIO DOCUMENTAL CORREGIDO' }],
    },
  })

  const concepto = escrituras[0].datos_json.lineas.find((linea) => linea.numeroLinea === 2)
  assert.equal(concepto.extraido.descripcion, 'SERVICIO DOCUMENTAL CORREGIDO')
  assert.equal(concepto.tipoLinea, 'CONCEPTO')
  assert.deepEqual(concepto.resolucionArticulo, {
    estado: 'NO_APLICA',
    articuloId: null,
    codigoSes: null,
    descripcionSes: null,
    esCombustible: null,
    origenMatch: null,
  })
})

test('aplica correcciones de encabezado', async () => {
  const datos = await cargarFactura()
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { encabezado: { fechaEmision: '2024-03-01', puntoVenta: 5, numero: 99999 } }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const guardado = escrituras[0].datos_json
  assert.equal(guardado.encabezado.fechaEmision, '2024-03-01')
  assert.equal(guardado.encabezado.puntoVenta, 5)
  assert.equal(guardado.encabezado.numero, 99999)
  assert.equal(guardado.encabezado.moneda, datos.encabezado.moneda)
})

test('aplica correcciones de proveedor.razonSocial sin invalidar proveedorResuelto', async () => {
  const datos = await cargarFactura()
  const datosConProveedor = {
    ...datos,
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 42 },
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConProveedor, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { proveedor: { razonSocial: 'Proveedor Corregido SA' } }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const guardado = escrituras[0].datos_json
  assert.equal(guardado.proveedorExtraido.razonSocial, 'Proveedor Corregido SA')
  assert.deepEqual(guardado.proveedorResuelto, { estado: 'RESUELTO', proveedorId: 42 })
})

test('correccion proveedor.cuit diferente invalida proveedorResuelto', async () => {
  const datos = await cargarFactura()
  const datosConProveedor = {
    ...datos,
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 42 },
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConProveedor, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { proveedor: { cuit: '20999999990' } }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const guardado = escrituras[0].datos_json
  assert.equal(guardado.proveedorExtraido.cuit, '20999999990')
  assert.deepEqual(guardado.proveedorResuelto, { estado: 'PENDIENTE', proveedorId: null })
})

test('correccion proveedor.cuit igual no invalida proveedorResuelto', async () => {
  const datos = await cargarFactura()
  const cuitOriginal = datos.proveedorExtraido.cuit
  const datosConProveedor = {
    ...datos,
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 42 },
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConProveedor, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { proveedor: { cuit: cuitOriginal } }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const guardado = escrituras[0].datos_json
  assert.deepEqual(guardado.proveedorResuelto, { estado: 'RESUELTO', proveedorId: 42 })
})

test('correccion linea.codigoProveedor diferente invalida resolucionArticulo si no es SELECCION_OPERADOR', async () => {
  const datos = await cargarFactura()
  const datosConResolucion = {
    ...datos,
    lineas: datos.lineas.map((linea) => linea.numeroLinea !== 1 ? linea : {
      ...linea,
      resolucionArticulo: {
        estado: 'RESUELTO',
        articuloId: 55,
        codigoSes: 'ART-001',
        descripcionSes: 'Artículo resuelto',
        esCombustible: false,
        origenMatch: 'CODIGO_PROVEEDOR',
      },
    }),
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConResolucion, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { lineas: [{ numeroLinea: 1, codigoProveedor: 'NUEVO-COD' }] }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const linea = escrituras[0].datos_json.lineas.find((l) => l.numeroLinea === 1)
  assert.equal(linea.resolucionArticulo.estado, 'PENDIENTE')
  assert.equal(linea.resolucionArticulo.articuloId, null)
})

test('correccion linea.codigoProveedor con SELECCION_OPERADOR no invalida resolucionArticulo', async () => {
  const datos = await cargarFactura()
  const datosConResolucion = {
    ...datos,
    lineas: datos.lineas.map((linea) => linea.numeroLinea !== 1 ? linea : {
      ...linea,
      resolucionArticulo: {
        estado: 'RESUELTO',
        articuloId: 55,
        codigoSes: 'ART-001',
        descripcionSes: 'Artículo resuelto',
        esCombustible: false,
        origenMatch: 'SELECCION_OPERADOR',
      },
    }),
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConResolucion, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { lineas: [{ numeroLinea: 1, codigoProveedor: 'NUEVO-COD' }] }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const linea = escrituras[0].datos_json.lineas.find((l) => l.numeroLinea === 1)
  assert.equal(linea.resolucionArticulo.estado, 'RESUELTO')
  assert.equal(linea.resolucionArticulo.articuloId, 55)
})

test('correccion linea.cantidad diferente invalida resolucionCantidad si no es OPERADOR', async () => {
  const datos = await cargarFactura()
  const datosConCantidad = {
    ...datos,
    lineas: datos.lineas.map((linea) => linea.numeroLinea !== 1 ? linea : {
      ...linea,
      resolucionCantidad: {
        estado: 'CONFIRMADA',
        cantidadSesPropuesta: '100.000000',
        cantidadSesConfirmada: '100.000000',
        origen: 'EVALUADOR',
        motivo: null,
      },
    }),
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConCantidad, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { lineas: [{ numeroLinea: 1, cantidad: '200.000' }] }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const linea = escrituras[0].datos_json.lineas.find((l) => l.numeroLinea === 1)
  assert.equal(linea.extraido.cantidad, '200.000')
  assert.equal(linea.resolucionCantidad, null)
})

test('correccion linea.cantidad con origen OPERADOR no invalida resolucionCantidad', async () => {
  const datos = await cargarFactura()
  const datosConCantidad = {
    ...datos,
    lineas: datos.lineas.map((linea) => linea.numeroLinea !== 1 ? linea : {
      ...linea,
      resolucionCantidad: {
        estado: 'CONFIRMADA',
        cantidadSesPropuesta: null,
        cantidadSesConfirmada: '5.000000',
        origen: 'OPERADOR',
        motivo: null,
      },
    }),
  }
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datosConCantidad, json_schema_version: 'compras_documento_v1' },
    escrituras,
  })
  const service = crearVerificacionDocumentalService()
  const correcciones = { lineas: [{ numeroLinea: 1, cantidad: '999.000' }] }

  await service.confirmarVerificacion({ db, id: DOCUMENTO_ID, confirmada: true, correcciones })

  const linea = escrituras[0].datos_json.lineas.find((l) => l.numeroLinea === 1)
  assert.equal(linea.resolucionCantidad.origen, 'OPERADOR')
  assert.equal(linea.resolucionCantidad.cantidadSesConfirmada, '5.000000')
})

test('persiste CUIT observado y normalizado', async () => {
  const datos = await cargarFactura()
  datos.proveedorExtraido.cuitObservado = datos.proveedorExtraido.cuit
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v2' },
    escrituras,
  })
  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: { proveedor: { cuitObservado: '30-12345678-9', cuit: '30123456789' } },
  })
  assert.equal(escrituras[0].datos_json.proveedorExtraido.cuitObservado, '30-12345678-9')
  assert.equal(escrituras[0].datos_json.proveedorExtraido.cuit, '30123456789')
})

test('persiste evidencia económica sin modificar el escalar interpretado', async () => {
  const datos = await cargarFactura()
  const linea = datos.lineas.find((actual) => actual.tipoLinea === 'ARTICULO')
  linea.extraido.importeTotalLinea = '211554.59'
  linea.extraido.valoresEconomicosObservados = [{
    ordenColumna: 7, valorObservado: '211554.59', valorDecimal: '211554.59',
  }]
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v2' },
    escrituras,
  })
  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: { lineas: [{
      numeroLinea: linea.numeroLinea,
      valoresEconomicosObservados: [{
        ordenColumna: 7, valorObservado: '21554.59', valorDecimal: '21554.59',
      }],
    }] },
  })
  const guardada = escrituras[0].datos_json.lineas.find((actual) => actual.numeroLinea === linea.numeroLinea)
  assert.equal(guardada.extraido.valoresEconomicosObservados[0].valorDecimal, '21554.59')
  assert.equal(guardada.extraido.importeTotalLinea, '211554.59')
})

test('persiste etiqueta y valor del pie sin modificar semántica y alinea la proyección confirmada', async () => {
  const datos = await cargarFactura()
  datos.conceptosPieObservados = [{
    orden: 1, etiquetaObservada: 'SUBT0TAL', valorObservado: '255057.15',
    valorDecimal: '255057.15', semantica: 'NETO_GRAVADO',
  }]
  const totalesOriginales = structuredClone(datos.totalesExtraidos)
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v2' },
    escrituras,
  })
  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: { pie: { conceptosPieObservados: [{
      orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '255.057,15', valorDecimal: '255057.15',
    }] } },
  })
  const guardado = escrituras[0].datos_json
  assert.deepEqual(guardado.conceptosPieObservados[0], {
    orden: 1, etiquetaObservada: 'SUBTOTAL', valorObservado: '255.057,15',
    valorDecimal: '255057.15', semantica: 'NETO_GRAVADO',
  })
  assert.deepEqual(guardado.totalesExtraidos, { ...totalesOriginales, netoGravado: '255057.15' })
})

// ─── Tests de sincronización escalar (B.2 fix) ────────────────────────────

const crearDocumentoV2Minimo = ({ importeTotalLinea, valorDecimal }) => ({
  schemaVersion: 'compras_documento_v2',
  tipoDocumento: { categoriaExtraida: 'FACTURA', letraExtraida: 'A', codigoSesResuelto: null, estadoResolucion: 'PENDIENTE' },
  proveedorExtraido: { cuit: null, razonSocial: null, cuitObservado: null },
  proveedorResuelto: { estado: 'PENDIENTE', proveedorId: null },
  encabezado: { fechaEmision: null, fechaVencimiento: null, puntoVenta: null, numero: null, periodoFiscal: null, motivo: null, moneda: null },
  estructuraColumnasDetalle: [],
  estructuraColumnasEconomicas: [{
    ordenColumna: 5,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'IMPORTE TOTAL',
    semantica: 'IMPORTE_TOTAL_LINEA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }],
  conceptosPieObservados: null,
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    extraido: {
      codigoProveedor: null, descripcion: null, unidad: null, cantidad: null,
      precioUnitarioLista: null, descuentoPorcentaje: null, descuentoImporte: null,
      precioUnitarioFinal: null, netoLinea: null, ivaAlicuota: null, ivaImporte: null,
      tributosExtraidos: [],
      importeTotalLinea,
      valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: valorDecimal, valorDecimal }],
    },
    resolucionArticulo: { estado: 'PENDIENTE', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null },
  }],
  ivaExtraido: [],
  tributosGlobalesExtraidos: [],
  totalesExtraidos: { netoGravado: null, netoNoGravado: null, exento: null, iva: null, tributosTotalesExtraidos: [], total: null },
  advertencias: [],
})

test('corrección de valorDecimal sincroniza el escalar documental y supera validarComprasDocumentoV2', async () => {
  const datos = crearDocumentoV2Minimo({ importeTotalLinea: '2592.17', valorDecimal: '2592.17' })
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v2' },
    escrituras,
  })

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: { lineas: [{
      numeroLinea: 1,
      valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: '2592,18', valorDecimal: '2592.18' }],
    }] },
  })

  const guardada = escrituras[0].datos_json.lineas[0]
  assert.equal(guardada.extraido.valoresEconomicosObservados[0].valorDecimal, '2592.18')
  assert.equal(guardada.extraido.importeTotalLinea, '2592.18')

  assert.doesNotThrow(() => validarDocumentoCompras({ datos: escrituras[0].datos_json, jsonSchemaVersion: 'compras_documento_v2' }))
})

test('corrección de valorDecimal a null sincroniza el escalar a null sin inventar valor', async () => {
  const datos = crearDocumentoV2Minimo({ importeTotalLinea: '2592.17', valorDecimal: '2592.17' })
  const escrituras = []
  const db = crearDb({
    documento: { id: DOCUMENTO_ID, estado: 'PENDIENTE', datos_json: datos, json_schema_version: 'compras_documento_v2' },
    escrituras,
  })

  await crearVerificacionDocumentalService().confirmarVerificacion({
    db, id: DOCUMENTO_ID, confirmada: true,
    correcciones: { lineas: [{
      numeroLinea: 1,
      valoresEconomicosObservados: [{ ordenColumna: 5, valorObservado: 'S/CARGO', valorDecimal: null }],
    }] },
  })

  const guardada = escrituras[0].datos_json.lineas[0]
  assert.equal(guardada.extraido.valoresEconomicosObservados[0].valorDecimal, null)
  assert.equal(guardada.extraido.importeTotalLinea, null)

  assert.doesNotThrow(() => validarDocumentoCompras({ datos: escrituras[0].datos_json, jsonSchemaVersion: 'compras_documento_v2' }))
})
