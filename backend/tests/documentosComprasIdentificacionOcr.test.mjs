import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { crearDocumentosComprasService } from '../src/services/documentosComprasService.js'
import { identificacionDocumentoOcr } from '../src/utils/identificacionDocumentoOcr.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'

// Identificación OCR en el listado de Documentos de Compras. Sin red, sin OCR ni IA y sin bases reales.

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const FECHA = new Date('2026-08-23T12:00:00Z')

const datosOcr = ({ categoria = 'FACTURA', letra = 'A', razonSocial = 'Proveedor de Prueba S.A.', cuit = '30500010911', puntoVenta = 6, numero = 2169 } = {}) => ({
  tipoDocumento: { categoriaExtraida: categoria, letraExtraida: letra, codigoSesResuelto: null, estadoResolucion: 'PENDIENTE' },
  proveedorExtraido: { cuit, razonSocial },
  encabezado: { puntoVenta, numero },
})

test('la identificación toma sólo categoría, letra, razón social, punto de venta y número del datos_json, sin el CUIT', () => {
  const identificacion = identificacionDocumentoOcr(datosOcr())
  assert.deepEqual(identificacion, { categoria: 'FACTURA', letra: 'A', razonSocial: 'Proveedor de Prueba S.A.', puntoVenta: 6, numero: 2169 })
  assert.ok(!JSON.stringify(identificacion).includes('30500010911'), 'no expone el CUIT')
})

test('identificación incompleta: lo que el OCR no leyó queda en null y sin datos_json no hay identificación', () => {
  assert.equal(identificacionDocumentoOcr(null), null)
  assert.equal(identificacionDocumentoOcr(undefined), null)
  assert.equal(identificacionDocumentoOcr([]), null)
  assert.deepEqual(
    identificacionDocumentoOcr(datosOcr({ categoria: 'NO_IDENTIFICADO', letra: null, razonSocial: null, cuit: null, puntoVenta: null, numero: null })),
    { categoria: 'NO_IDENTIFICADO', letra: null, razonSocial: null, puntoVenta: null, numero: null },
  )
  assert.deepEqual(
    identificacionDocumentoOcr({ tipoDocumento: {}, proveedorExtraido: { razonSocial: '  ' }, encabezado: { puntoVenta: '6', numero: -1 } }),
    { categoria: null, letra: null, razonSocial: null, puntoVenta: null, numero: null },
    'valores inválidos o vacíos se descartan',
  )
})

const filaListado = (overrides = {}) => ({
  id: DOCUMENTO_ID,
  origen: 'CAPTURA_MOVIL',
  estado: 'PENDIENTE',
  pdf_nombre_original: null,
  pdf_size_bytes: 123n,
  pdf_page_count: 1,
  proveedor_id: null,
  json_schema_version: null,
  datos_json: null,
  created_at: FECHA,
  creado_por_usuario_id: USUARIO_ID,
  ...overrides,
})
const listar = (filas) => crearDocumentosComprasService().listarPendientes({ db: { compras_documentos: { findMany: async () => filas } } })

test('listado: la captura móvil con OCR expone la identificación y conserva pdfNombreOriginal en null', async () => {
  const [documento] = await listar([filaListado({ json_schema_version: 'compras_documento_v2', datos_json: datosOcr() })])
  assert.equal(documento.pdfNombreOriginal, null, 'no se inventa ni se persiste un nombre de archivo')
  assert.deepEqual(documento.identificacionOcr, { categoria: 'FACTURA', letra: 'A', razonSocial: 'Proveedor de Prueba S.A.', puntoVenta: 6, numero: 2169 })
  assert.equal(documento.proveedorId, null, 'el proveedor OCR no se presenta como proveedor SES')
})

test('listado: un documento subido desde PC conserva su nombre original y suma la identificación OCR', async () => {
  const [documento] = await listar([filaListado({ origen: 'PDF_SUBIDO', pdf_nombre_original: 'factura-julio.pdf', json_schema_version: 'compras_documento_v2', datos_json: datosOcr({ numero: 55 }) })])
  assert.equal(documento.pdfNombreOriginal, 'factura-julio.pdf')
  assert.equal(documento.identificacionOcr.numero, 55)
})

test('listado: antes del OCR la identificación es null y no se expone datos_json ni el CUIT', async () => {
  const [sinOcr, conOcr] = await listar([filaListado(), filaListado({ id: 'otro', json_schema_version: 'compras_documento_v2', datos_json: datosOcr() })])
  assert.equal(sinOcr.identificacionOcr, null)
  assert.equal(sinOcr.tieneJson, false)
  for (const documento of [sinOcr, conOcr]) {
    assert.equal(documento.datos_json, undefined)
    assert.equal(documento.datos, undefined)
    assert.ok(!JSON.stringify(documento).includes('30500010911'))
  }
})

test('el detalle de un documento no cambia: no incluye identificacionOcr', async () => {
  const detalle = { id: DOCUMENTO_ID, clase: 'COMPROBANTE_COMPRAS', origen: 'CAPTURA_MOVIL', estado: 'PENDIENTE', pdf_nombre_original: null, pdf_size_bytes: 1n, pdf_page_count: 1, proveedor_id: null, json_schema_version: null, comprobante_id: null, remito_id: null, procesado_at: null, created_at: FECHA, updated_at: FECHA }
  const resultado = await crearDocumentosComprasService().obtenerDocumento({ db: { compras_documentos: { findUnique: async () => detalle } }, id: DOCUMENTO_ID })
  assert.equal('identificacionOcr' in resultado, false)
})

test('al procesar, la respuesta de extracción trae la identificación para actualizar la fila sin recargar', async () => {
  const datos = await crearDocumentoV2DesdeFixture('comprasDocumentoV1.factura.json')
  let actual = { id: DOCUMENTO_ID, estado: 'PENDIENTE', pdf_storage_key: 'documentos/x.pdf', datos_json: null, json_schema_version: null, ocr_fecha: null, ocr_proveedor: null, ocr_modelo: null, proveedor_id: null }
  const db = {
    compras_documentos: {
      findUnique: async () => actual,
      updateMany: async ({ data }) => { actual = { ...actual, ...data }; return { count: 1 } },
    },
  }
  const servicio = crearDocumentosComprasService({
    crearStorage: () => ({ openReadStream: async () => Readable.from('%PDF-test') }),
    extraerDocumentoCompras: async () => ({ datos, proveedor: 'OPENAI_DOBLE_LECTURA', modelo: 'modelo-test' }),
    ahora: () => FECHA,
  })
  const resultado = await servicio.extraerPendiente({ db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID })
  const esperada = identificacionDocumentoOcr(datos)
  assert.deepEqual(resultado.documento.identificacionOcr, esperada)
  assert.ok(esperada.categoria != null && esperada.numero != null, 'la fixture tiene identificación')
  assert.equal(resultado.documento.ocrProveedor, 'OPENAI_DOBLE_LECTURA', 'ocrProveedor sigue siendo el motor de OCR, no el proveedor comercial')
  assert.equal(actual.pdf_nombre_original, undefined, 'la extracción no toca pdf_nombre_original')
  // Un documento reutilizado (ya procesado) responde lo mismo.
  const reutilizado = await servicio.extraerPendiente({ db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID })
  assert.equal(reutilizado.reutilizado, true)
  assert.deepEqual(reutilizado.documento.identificacionOcr, esperada)
})
