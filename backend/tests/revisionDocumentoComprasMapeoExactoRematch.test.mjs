import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const PROVEEDOR_ID = 9

const cargarFactura = async () => JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const crearDb = ({
  datos,
  proveedor = { id: PROVEEDOR_ID, activo: true },
  mappingCodigo = null,
  mappingDescripcion = null,
  articulo = null,
} = {}) => {
  const llamadas = { codigo: 0, descripcion: 0, cache: 0 }
  return {
    llamadas,
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID,
        estado: 'PENDIENTE',
        pdf_nombre_original: 'factura.pdf',
        pdf_page_count: 1,
        datos_json: datos,
        json_schema_version: 'compras_documento_v1',
        updated_at: new Date('2026-08-24T10:00:00Z'),
      }),
    },
    compras_proveedores: {
      findFirst: async ({ where }) => (
        where.id === proveedor.id && where.activo === true ? proveedor : null
      ),
    },
    compras_articulos_mapeo_codigo_proveedor: {
      findFirst: async () => { llamadas.codigo += 1; return mappingCodigo },
    },
    compras_articulos_mapeo_descripcion_proveedor: {
      findFirst: async () => { llamadas.descripcion += 1; return mappingDescripcion },
    },
    compras_articulos_cache: {
      findUnique: async () => { llamadas.cache += 1; return articulo },
    },
  }
}

test('proveedor con mapping exacto por código devuelve el artículo mapeado para cada línea', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    mappingCodigo: { hfsql_articulos_id: 501 },
    articulo: { hfsql_articulos_id: 501, descripcion: 'Combustible mapeado' },
  })
  const mapeos = await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.equal(mapeos.length, 2)
  for (const [indice, mapeo] of mapeos.entries()) {
    assert.deepEqual(mapeo, {
      numeroLinea: indice + 1,
      articuloId: 501,
      codigoSes: '501',
      descripcion: 'Combustible mapeado',
      origenMatch: 'CODIGO_PROVEEDOR',
    })
  }
})

test('línea con código pero sin mapping por código no hace fallback por descripción', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    mappingCodigo: null,
    mappingDescripcion: { hfsql_articulos_id: 900 },
    articulo: { hfsql_articulos_id: 900, descripcion: 'No debería usarse' },
  })
  const mapeos = await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.deepEqual(mapeos, [])
  assert.equal(db.llamadas.descripcion, 0)
})

test('línea sin código usa mapping exacto por descripción; la línea con código sin match queda afuera', async () => {
  const datos = await cargarFactura()
  datos.lineas[0].extraido.codigoProveedor = null
  const db = crearDb({
    datos,
    mappingCodigo: null,
    mappingDescripcion: { hfsql_articulos_id: 700 },
    articulo: { hfsql_articulos_id: 700, descripcion: 'Artículo por descripción' },
  })
  const mapeos = await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.deepEqual(mapeos, [{
    numeroLinea: 1,
    articuloId: 700,
    codigoSes: '700',
    descripcion: 'Artículo por descripción',
    origenMatch: 'DESCRIPCION_APRENDIDA',
  }])
})

test('línea sin ningún mapping no devuelve resolución exacta', async () => {
  const datos = await cargarFactura()
  const db = crearDb({ datos, mappingCodigo: null, mappingDescripcion: null, articulo: null })
  const mapeos = await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.deepEqual(mapeos, [])
})

test('la operación de rematch es de sólo lectura: no escribe mapping ni documento', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    mappingCodigo: { hfsql_articulos_id: 501 },
    articulo: { hfsql_articulos_id: 501, descripcion: 'Combustible mapeado' },
  })
  await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.equal(db.compras_documentos.update, undefined)
  assert.equal(db.compras_articulos_mapeo_codigo_proveedor.create, undefined)
  assert.equal(db.compras_articulos_mapeo_codigo_proveedor.update, undefined)
  assert.equal(db.compras_articulos_mapeo_codigo_proveedor.upsert, undefined)
  assert.equal(db.compras_articulos_mapeo_descripcion_proveedor.create, undefined)
  assert.equal(db.compras_articulos_mapeo_descripcion_proveedor.update, undefined)
  assert.equal(db.compras_articulos_mapeo_descripcion_proveedor.upsert, undefined)
})

test('las líneas CONCEPTO no participan del rematch exacto', async () => {
  const datos = await cargarFactura()
  datos.lineas[1].tipoLinea = 'CONCEPTO'
  datos.lineas[1].resolucionArticulo.estado = 'NO_APLICA'
  const db = crearDb({
    datos,
    mappingCodigo: { hfsql_articulos_id: 501 },
    articulo: { hfsql_articulos_id: 501, descripcion: 'Combustible mapeado' },
  })
  const mapeos = await crearRevisionDocumentoComprasService().obtenerMapeosExactosProveedor({
    db, id: DOCUMENTO_ID, proveedorId: PROVEEDOR_ID,
  })
  assert.deepEqual(mapeos.map((mapeo) => mapeo.numeroLinea), [1])
  assert.equal(db.llamadas.codigo, 1)
})
