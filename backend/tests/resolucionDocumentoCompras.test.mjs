import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  crearResolucionDocumentoComprasService,
  normalizarCodigoProveedor,
  normalizarDescripcionProveedor,
  resolverDatosDocumentoCompras,
} from '../src/services/resolucionDocumentoComprasService.js'
import { crearDocumentosComprasService } from '../src/services/documentosComprasService.js'
import { validarComprasDocumentoV1 } from '../src/utils/comprasDocumentoV1Validator.js'

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const FECHA = new Date('2026-08-24T12:00:00Z')

const factura = async () => JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const facturaV2 = async () => {
  const datos = await factura()
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = [{
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }]
  for (const linea of datos.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4,
      valorObservado: linea.extraido.precioUnitarioLista,
      valorDecimal: linea.extraido.precioUnitarioLista,
    }]
  }
  return datos
}

const crearDbResolucion = ({ proveedorId = 42, mappingCodigo, mappingDescripcion, articulo } = {}) => {
  const llamadas = { codigo: [], descripcion: [], articulos: [], escriturasMapping: 0 }
  return {
    llamadas,
    $queryRaw: async () => proveedorId == null ? [] : [{ id: proveedorId }],
    compras_articulos_mapeo_codigo_proveedor: {
      findFirst: async (args) => { llamadas.codigo.push(args); return mappingCodigo ?? null },
      create: async () => { llamadas.escriturasMapping += 1 },
      createMany: async () => { llamadas.escriturasMapping += 1 },
      upsert: async () => { llamadas.escriturasMapping += 1 },
    },
    compras_articulos_mapeo_descripcion_proveedor: {
      findFirst: async (args) => { llamadas.descripcion.push(args); return mappingDescripcion ?? null },
      create: async () => { llamadas.escriturasMapping += 1 },
      createMany: async () => { llamadas.escriturasMapping += 1 },
      upsert: async () => { llamadas.escriturasMapping += 1 },
    },
    compras_articulos_cache: {
      findUnique: async (args) => { llamadas.articulos.push(args); return articulo ?? null },
    },
  }
}

test('normalización de mappings es mínima, determinística y tolera acentos/espacios', () => {
  assert.equal(normalizarCodigoProveedor('  ab  12-á '), 'AB 12-A')
  assert.equal(normalizarDescripcionProveedor('  Café   molido  '), 'CAFE MOLIDO')
})

test('proveedor se resuelve únicamente cuando existe una coincidencia activa por CUIT', async () => {
  const datos = await factura()
  const encontrado = await resolverDatosDocumentoCompras({
    db: crearDbResolucion({ proveedorId: 42 }), datos,
  })
  assert.deepEqual(encontrado.datos.proveedorResuelto, { estado: 'RESUELTO', proveedorId: 42 })

  const inexistente = await resolverDatosDocumentoCompras({
    db: crearDbResolucion({ proveedorId: null }), datos,
  })
  assert.deepEqual(inexistente.datos.proveedorResuelto, { estado: 'PENDIENTE', proveedorId: null })

  const duplicado = crearDbResolucion()
  duplicado.$queryRaw = async () => [{ id: 42 }, { id: 43 }]
  const ambiguo = await resolverDatosDocumentoCompras({ db: duplicado, datos })
  assert.deepEqual(ambiguo.datos.proveedorResuelto, { estado: 'PENDIENTE', proveedorId: null })
})

test('CUIT OCR inválido queda visible pero no ejecuta matching automático', async () => {
  const datos = await factura()
  datos.proveedorExtraido.cuit = '30591717850'
  let consultasCuit = 0
  const db = crearDbResolucion({ proveedorId: 42 })
  db.$queryRaw = async () => {
    consultasCuit += 1
    return [{ id: 42 }]
  }

  const resultado = await resolverDatosDocumentoCompras({ db, datos })

  assert.equal(consultasCuit, 0)
  assert.equal(resultado.datos.proveedorExtraido.cuit, '30591717850')
  assert.deepEqual(resultado.datos.proveedorResuelto, { estado: 'PENDIENTE', proveedorId: null })
})

test('CUIT OCR válido conserva el matching exacto existente', async () => {
  const datos = await factura()
  datos.proveedorExtraido.cuit = '30715770810'
  let consultasCuit = 0
  const db = crearDbResolucion({ proveedorId: null })
  db.$queryRaw = async () => {
    consultasCuit += 1
    return [{ id: 2657 }]
  }

  const resultado = await resolverDatosDocumentoCompras({ db, datos })

  assert.equal(consultasCuit, 1)
  assert.equal(resultado.datos.proveedorExtraido.cuit, '30715770810')
  assert.deepEqual(resultado.datos.proveedorResuelto, { estado: 'RESUELTO', proveedorId: 2657 })
})

test('codigoProveedor encontrado resuelve identidad por mapping y cache', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].extraido.codigoProveedor = ' art-001 '
  const db = crearDbResolucion({
    mappingCodigo: { hfsql_articulos_id: 101 },
    articulo: { hfsql_articulos_id: 101, descripcion: 'Artículo SES' },
  })
  const resultado = await resolverDatosDocumentoCompras({ db, datos })
  assert.deepEqual(resultado.datos.lineas[0].resolucionArticulo, {
    estado: 'RESUELTO',
    articuloId: 101,
    codigoSes: '101',
    descripcionSes: 'Artículo SES',
    esCombustible: null,
    origenMatch: 'CODIGO_PROVEEDOR',
  })
  assert.equal(db.llamadas.codigo[0].where.codigo_normalizado, 'ART-001')
})

test('codigoProveedor sin mapping queda pendiente y no cae a descripción', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].extraido.codigoProveedor = 'SIN-MAPEO'
  const db = crearDbResolucion({
    mappingDescripcion: { hfsql_articulos_id: 101 },
    articulo: { hfsql_articulos_id: 101, descripcion: 'No debe usarse' },
  })
  const resultado = await resolverDatosDocumentoCompras({ db, datos })
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.estado, 'PENDIENTE')
  assert.equal(db.llamadas.codigo.length, 1)
  assert.equal(db.llamadas.descripcion.length, 0)
  assert.equal(db.llamadas.articulos.length, 0)
})

test('sin codigoProveedor usa exclusivamente mapping exacto por descripción', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].extraido.codigoProveedor = null
  datos.lineas[0].extraido.descripcion = ' Café   molido '
  const db = crearDbResolucion({
    mappingDescripcion: { hfsql_articulos_id: 202 },
    articulo: { hfsql_articulos_id: 202, descripcion: 'Café molido SES' },
  })
  const resultado = await resolverDatosDocumentoCompras({ db, datos })
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.estado, 'RESUELTO')
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.origenMatch, 'DESCRIPCION_APRENDIDA')
  assert.equal(db.llamadas.descripcion[0].where.descripcion_normalizada, 'CAFE MOLIDO')

  const sinMapping = await resolverDatosDocumentoCompras({
    db: crearDbResolucion(), datos: await factura(),
  })
  assert.equal(sinMapping.datos.lineas[0].resolucionArticulo.estado, 'PENDIENTE')
})

test('mapping huérfano queda pendiente y no modifica mappings', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].extraido.codigoProveedor = 'ART-HUERFANO'
  const db = crearDbResolucion({
    mappingCodigo: { hfsql_articulos_id: 404 },
    articulo: null,
  })

  const resultado = await resolverDatosDocumentoCompras({ db, datos })

  assert.equal(resultado.datos.lineas[0].resolucionArticulo.estado, 'PENDIENTE')
  assert.equal(db.llamadas.articulos.length, 1)
  assert.equal(db.llamadas.escriturasMapping, 0)
})

test('CONCEPTO permanece NO_APLICA y no consulta mappings', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0]]
  datos.lineas[0].tipoLinea = 'CONCEPTO'
  const db = crearDbResolucion()
  const resultado = await resolverDatosDocumentoCompras({ db, datos })
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.estado, 'NO_APLICA')
  assert.equal(db.llamadas.codigo.length + db.llamadas.descripcion.length, 0)
})

test('conserva líneas repetidas y no modifica ningún campo extraído', async () => {
  const datos = await factura()
  datos.lineas = [datos.lineas[0], { ...structuredClone(datos.lineas[0]), numeroLinea: 2 }]
  datos.lineas.forEach((linea) => { linea.extraido.codigoProveedor = 'ART-REPETIDO' })
  const extraidosAntes = structuredClone(datos.lineas.map((linea) => linea.extraido))
  const db = crearDbResolucion({
    mappingCodigo: { hfsql_articulos_id: 303 },
    articulo: { hfsql_articulos_id: 303, descripcion: 'Artículo repetido SES' },
  })
  const resultado = await resolverDatosDocumentoCompras({ db, datos })
  assert.equal(resultado.datos.lineas.length, 2)
  assert.deepEqual(
    resultado.datos.lineas.map((linea) => linea.resolucionArticulo.articuloId),
    [303, 303],
  )
  assert.deepEqual(resultado.datos.lineas.map((linea) => linea.extraido), extraidosAntes)
})

test('resultado valida compras_documento_v1 y no crea mappings', async () => {
  const db = crearDbResolucion()
  const resultado = await resolverDatosDocumentoCompras({ db, datos: await factura() })
  assert.equal(validarComprasDocumentoV1(resultado.datos), resultado.datos)
  assert.equal(db.llamadas.escriturasMapping, 0)
})

test('resolución acepta v2 y conserva evidencia económica', async () => {
  const datos = await facturaV2()
  const evidencia = structuredClone(datos.lineas.map((linea) => linea.extraido.valoresEconomicosObservados))
  const resultado = await resolverDatosDocumentoCompras({ db: crearDbResolucion(), datos })
  assert.deepEqual(
    resultado.datos.lineas.map((linea) => linea.extraido.valoresEconomicosObservados),
    evidencia,
  )
})

test('persistencia es transaccional, coherente con proveedor_id e idempotente', async () => {
  const datosIniciales = await factura()
  let documento = {
    id: DOCUMENTO_ID,
    estado: 'PENDIENTE',
    datos_json: datosIniciales,
    json_schema_version: 'compras_documento_v1',
    proveedor_id: null,
    updated_at: new Date('2026-08-24T10:00:00Z'),
  }
  const updates = []
  const resolucionDb = crearDbResolucion()
  const tx = {
    ...resolucionDb,
    compras_documentos: {
      findUnique: async () => documento,
      updateMany: async (args) => {
        updates.push(args)
        documento = { ...documento, ...args.data }
        return { count: 1 }
      },
    },
  }
  const db = { $transaction: async (callback) => callback(tx) }
  const service = crearResolucionDocumentoComprasService({ ahora: () => FECHA })
  const primera = await service.resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO_ID })
  const segunda = await service.resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO_ID })

  assert.equal(primera.reutilizado, false)
  assert.equal(segunda.reutilizado, true)
  assert.equal(updates.length, 1)
  assert.equal(updates[0].data.proveedor_id, 42)
  assert.equal(updates[0].data.json_updated_by_usuario_id, USUARIO_ID)
  assert.equal('estado' in updates[0].data, false)
  assert.equal('extraido' in updates[0].data, false)
})

test('rechaza sobrescribir una resolución si cambió updated_at concurrentemente', async () => {
  const updatedAtOriginal = new Date('2026-08-24T10:00:00Z')
  let updateArgs
  const tx = {
    ...crearDbResolucion(),
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID,
        estado: 'PENDIENTE',
        datos_json: await factura(),
        json_schema_version: 'compras_documento_v1',
        proveedor_id: null,
        updated_at: updatedAtOriginal,
      }),
      updateMany: async (args) => { updateArgs = args; return { count: 0 } },
    },
  }
  const db = { $transaction: async (callback) => callback(tx) }
  const service = crearResolucionDocumentoComprasService({ ahora: () => FECHA })

  await assert.rejects(
    service.resolverDocumento({ db, documentoId: DOCUMENTO_ID, usuarioId: USUARIO_ID }),
    (error) => error.status === 409,
  )
  assert.equal(updateArgs.where.updated_at, updatedAtOriginal)
})

test('documentosComprasService valida el ID y delega la resolución sin ampliar contrato', async () => {
  let args
  const service = crearDocumentosComprasService({
    resolverDocumentoCompras: async (value) => { args = value; return { documentoId: value.documentoId } },
  })
  const db = { tenant: 'A' }
  const resultado = await service.resolverPendiente({ db, usuarioId: USUARIO_ID, id: DOCUMENTO_ID })
  assert.deepEqual(args, { db, usuarioId: USUARIO_ID, documentoId: DOCUMENTO_ID })
  assert.deepEqual(resultado, { documentoId: DOCUMENTO_ID })
  assert.throws(
    () => service.resolverPendiente({ db, usuarioId: USUARIO_ID, id: 'invalido' }),
    (error) => error.status === 400,
  )
})
