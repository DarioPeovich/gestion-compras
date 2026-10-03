import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import test from 'node:test'
import { Prisma } from '@prisma/client'

import { crearDocumentosComprasService } from '../src/services/documentosComprasService.js'
import { crearDocumentoV2DesdeFixture } from './helpers/comprasDocumentoV2Sintetico.mjs'

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const STORAGE_KEY = `documentos/2026/08/${DOCUMENTO_ID}.pdf`
const FECHA = new Date('2026-08-23T12:00:00Z')

const leerFixture = async (nombre) => JSON.parse(await readFile(
  new URL(`./fixtures/${nombre}`, import.meta.url),
  'utf8',
))

const crearDocumento = (overrides = {}) => ({
  id: DOCUMENTO_ID,
  estado: 'PENDIENTE',
  pdf_storage_key: STORAGE_KEY,
  datos_json: null,
  json_schema_version: null,
  ocr_fecha: null,
  ocr_proveedor: null,
  ocr_modelo: null,
  proveedor_id: null,
  ...overrides,
})

const crearDb = (inicial) => {
  let actual = inicial
  const llamadas = []
  return {
    llamadas,
    get actual() { return actual },
    compras_documentos: {
      findUnique: async (args) => { llamadas.push(['findUnique', args]); return actual },
      updateMany: async (args) => {
        llamadas.push(['updateMany', args])
        if (actual?.estado !== 'PENDIENTE' || actual?.datos_json != null) return { count: 0 }
        actual = { ...actual, ...args.data }
        return { count: 1 }
      },
    },
  }
}

const crearDependencias = (datos) => {
  const storageLlamadas = []
  const extractorLlamadas = []
  return {
    storageLlamadas,
    extractorLlamadas,
    opciones: {
      crearStorage: () => ({
        openReadStream: async (args) => {
          storageLlamadas.push(args)
          return Readable.from('%PDF-test')
        },
      }),
      extraerDocumentoCompras: async (args) => {
        extractorLlamadas.push(args)
        return { datos, proveedor: 'OPENAI_DOBLE_LECTURA', modelo: 'modelo-test', responseId: 'resp-test' }
      },
      ahora: () => FECHA,
    },
  }
}

test('extracción valida UUID, existencia y estado antes de storage/OpenAI', async () => {
  const deps = crearDependencias({})
  const service = crearDocumentosComprasService(deps.opciones)
  await assert.rejects(
    service.extraerPendiente({ db: {}, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: 'malo' }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    service.extraerPendiente({
      db: crearDb(null), empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
    }),
    (error) => error.status === 404,
  )
  await assert.rejects(
    service.extraerPendiente({
      db: crearDb(crearDocumento({ estado: 'PROCESADO' })),
      empresaId: EMPRESA_ID,
      usuarioId: USUARIO_ID,
      id: DOCUMENTO_ID,
    }),
    (error) => error.status === 409,
  )
  assert.equal(deps.extractorLlamadas.length, 0)
  assert.equal(deps.storageLlamadas.length, 0)
})

test('JSON existente se reutiliza sin abrir storage ni llamar OpenAI', async () => {
  const factura = await leerFixture('comprasDocumentoV1.factura.json')
  const deps = crearDependencias(factura)
  const existente = crearDocumento({
    datos_json: factura,
    json_schema_version: 'compras_documento_v1',
    ocr_fecha: FECHA,
    ocr_proveedor: 'OPENAI',
    ocr_modelo: 'modelo-anterior',
  })
  const result = await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db: crearDb(existente), empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(result.reutilizado, true)
  assert.equal(result.datos, factura)
  assert.equal(deps.extractorLlamadas.length, 0)
  assert.equal(deps.storageLlamadas.length, 0)
})

for (const [nombre, fixture] of [
  ['Factura', 'comprasDocumentoV1.factura.json'],
  ['Remito', 'comprasDocumentoV1.remito.json'],
]) {
  test(`extracción válida de ${nombre} persiste JSON y metadatos sin cambiar estado ni proveedor`, async () => {
    const datos = await crearDocumentoV2DesdeFixture(fixture)
    const deps = crearDependencias(datos)
    const db = crearDb(crearDocumento())
    const result = await crearDocumentosComprasService(deps.opciones).extraerPendiente({
      db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
    })

    assert.deepEqual(deps.storageLlamadas, [{ empresaId: EMPRESA_ID, storageKey: STORAGE_KEY }])
    assert.equal(deps.extractorLlamadas.length, 1)
    const update = db.llamadas.find(([name]) => name === 'updateMany')[1]
    assert.deepEqual(update.where, {
      id: DOCUMENTO_ID,
      estado: 'PENDIENTE',
      datos_json: { equals: Prisma.DbNull },
    })
    assert.deepEqual(update.data, {
      datos_json: datos,
      json_schema_version: 'compras_documento_v2',
      ocr_fecha: FECHA,
      ocr_proveedor: 'OPENAI_DOBLE_LECTURA',
      ocr_modelo: 'modelo-test',
      json_updated_at: FECHA,
      ocr_por_usuario_id: USUARIO_ID,
      json_updated_by_usuario_id: USUARIO_ID,
      updated_at: FECHA,
    })
    assert.equal(db.actual.estado, 'PENDIENTE')
    assert.equal(db.actual.proveedor_id, null)
    assert.equal(result.reutilizado, false)
    assert.equal(result.documento.tieneJson, true)
    assert.equal('storageKey' in result.documento, false)
  })
}

test('fallo OpenAI o salida AJV inválida no persisten datos_json', async () => {
  const dbFalla = crearDb(crearDocumento())
  const serviceFalla = crearDocumentosComprasService({
    ...crearDependencias({}).opciones,
    extraerDocumentoCompras: async () => { throw Object.assign(new Error('OpenAI'), { status: 502 }) },
  })
  await assert.rejects(serviceFalla.extraerPendiente({
    db: dbFalla, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  }), /OpenAI/)
  assert.equal(dbFalla.actual.datos_json, null)
  assert.equal(dbFalla.llamadas.some(([name]) => name === 'updateMany'), false)

  const dbInvalido = crearDb(crearDocumento())
  const deps = crearDependencias({ schemaVersion: 'incorrecta' })
  await assert.rejects(crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db: dbInvalido, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  }), (error) => error.code === 'INVALID_STRUCTURED_OUTPUT')
  assert.equal(dbInvalido.actual.datos_json, null)
})

test('coalescing evita doble OpenAI simultáneo dentro del proceso', async () => {
  const factura = await crearDocumentoV2DesdeFixture()
  let resolver
  let llamadas = 0
  const pendiente = new Promise((resolve) => { resolver = resolve })
  const db = crearDb(crearDocumento())
  const deps = crearDependencias(factura)
  const service = crearDocumentosComprasService({
    ...deps.opciones,
    extraerDocumentoCompras: async () => {
      llamadas += 1
      await pendiente
      return { datos: factura, proveedor: 'OPENAI', modelo: 'modelo-test' }
    },
  })
  const args = { db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID }
  const primera = service.extraerPendiente(args)
  const segunda = service.extraerPendiente(args)
  resolver()
  const [resultadoPrimero, resultadoSegundo] = await Promise.all([primera, segunda])
  assert.equal(llamadas, 1)
  assert.equal(resultadoPrimero.reutilizado, false)
  assert.equal(resultadoSegundo.reutilizado, true)
})

test('contrato permite CONCEPTO con NO_APLICA y conserva resoluciones OCR sin IDs SES', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.lineas[0].tipoLinea = 'CONCEPTO'
  datos.lineas[0].resolucionArticulo.estado = 'NO_APLICA'
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(db.actual.datos_json.proveedorResuelto.estado, 'PENDIENTE')
  assert.equal(db.actual.datos_json.proveedorResuelto.proveedorId, null)
  assert.equal(db.actual.datos_json.lineas[0].resolucionArticulo.estado, 'NO_APLICA')
  assert.equal(db.actual.datos_json.lineas[1].resolucionArticulo.estado, 'PENDIENTE')
})

test('rechaza resoluciones SES producidas durante OCR inicial', async () => {
  const resuelta = await crearDocumentoV2DesdeFixture()
  resuelta.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  resuelta.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO',
    articuloId: 101,
    codigoSes: '101',
    descripcionSes: 'Artículo SES',
    esCombustible: false,
    origenMatch: 'SELECCION_OPERADOR',
  }
  const deps = crearDependencias(resuelta)
  const db = crearDb(crearDocumento())
  await assert.rejects(crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  }), (error) => error.code === 'INVALID_STRUCTURED_OUTPUT')
  assert.equal(db.actual.datos_json, null)
  assert.equal(db.llamadas.some(([name]) => name === 'updateMany'), false)
})

const advertenciasCuitProveedor = (datos) => datos.advertencias.filter(
  (item) => item.codigo === 'OTRO' && item.campo === 'proveedorExtraido.cuit',
)

test('CUIT válido en proveedorExtraido no agrega advertencia', async () => {
  const datos = await crearDocumentoV2DesdeFixture() // cuit '30715770810', válido por mod-11
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(advertenciasCuitProveedor(db.actual.datos_json).length, 0)
})

test('CUIT inválido en proveedorExtraido agrega advertencia OTRO sin corregir el dato ni bloquear el OCR', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.proveedorExtraido.cuit = '30514521696' // inválido por mod-11
  datos.proveedorExtraido.razonSocial = 'INGOLLA Refrescos'
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  const result = await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(result.reutilizado, false)
  assert.equal(db.actual.datos_json.proveedorExtraido.cuit, '30514521696')
  assert.equal(db.actual.datos_json.proveedorExtraido.razonSocial, 'INGOLLA Refrescos')
  assert.equal(db.actual.datos_json.proveedorResuelto.estado, 'PENDIENTE')
  assert.equal(db.actual.datos_json.proveedorResuelto.proveedorId, null)
  const [advertencia] = advertenciasCuitProveedor(db.actual.datos_json)
  assert.ok(advertencia)
  assert.equal(typeof advertencia.mensaje, 'string')
  assert.ok(advertencia.mensaje.length > 0)
})

test('CUIT null en proveedorExtraido no agrega la advertencia determinística de CUIT', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.proveedorExtraido.cuit = null
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(db.actual.datos_json.proveedorExtraido.cuit, null)
  assert.equal(advertenciasCuitProveedor(db.actual.datos_json).length, 0)
})

test('una advertencia equivalente ya presente para proveedorExtraido.cuit no se duplica', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.proveedorExtraido.cuit = '30514521696'
  datos.advertencias.push({
    codigo: 'OTRO',
    campo: 'proveedorExtraido.cuit',
    mensaje: 'Advertencia ya registrada por una ejecución anterior.',
  })
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  const coincidencias = advertenciasCuitProveedor(db.actual.datos_json)
  assert.equal(coincidencias.length, 1)
  assert.equal(coincidencias[0].mensaje, 'Advertencia ya registrada por una ejecución anterior.')
})

test('la advertencia de CUIT inválido convive con otras advertencias OCR ya presentes en el documento', async () => {
  const datos = await crearDocumentoV2DesdeFixture()
  datos.proveedorExtraido.cuit = '30514521696'
  // La fixture ya trae una advertencia LINEA_PARCIAL ajena a proveedorExtraido.
  assert.equal(datos.advertencias.length, 1)
  const deps = crearDependencias(datos)
  const db = crearDb(crearDocumento())
  await crearDocumentosComprasService(deps.opciones).extraerPendiente({
    db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID,
  })
  assert.equal(db.actual.datos_json.advertencias.length, 2)
  assert.ok(db.actual.datos_json.advertencias.some((item) => item.codigo === 'LINEA_PARCIAL'))
  assert.equal(advertenciasCuitProveedor(db.actual.datos_json).length, 1)
})
