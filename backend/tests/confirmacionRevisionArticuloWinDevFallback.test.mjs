import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearConfirmacionRevisionDocumentoComprasService } from '../src/services/confirmacionRevisionDocumentoComprasService.js'

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const UPDATED_AT = new Date('2026-08-24T10:00:00.000Z')
const FECHA_CONFIRMACION = new Date('2026-08-24T11:00:00.000Z')
const WINDEV_API_URL = 'http://empresa-e2e.local:8080'

const cargarFactura = async () => JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const convertirFacturaV2 = (datos) => {
  const resultado = structuredClone(datos)
  resultado.schemaVersion = 'compras_documento_v2'
  resultado.estructuraColumnasEconomicas = [{
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }]
  for (const linea of resultado.lineas) {
    linea.extraido.importeTotalLinea = null
    linea.extraido.valoresEconomicosObservados = [{
      ordenColumna: 4,
      valorObservado: linea.extraido.precioUnitarioLista,
      valorDecimal: linea.extraido.precioUnitarioLista,
    }]
  }
  return resultado
}

const reglaPrecioUnitarioSes = {
  version: 1,
  tipo: 'EXPRESION',
  tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES' }],
}

const crearPayload = async (datos, cambios = {}) => ({
  updatedAt: UPDATED_AT.toISOString(),
  datos,
  tipoConfirmado: { tipoId: 1, codigoSes: 'FacCmp_A' },
  proveedorConfirmado: { proveedorId: 7 },
  articulosConfirmados: [
    {
      numeroLinea: 1,
      articuloId: 101,
      origenSeleccion: 'FUZZY',
      reemplazoMappingAceptado: false,
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
        cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
      },
    },
    {
      numeroLinea: 2,
      articuloId: 202,
      origenSeleccion: 'BUSQUEDA_MANUAL',
      reemplazoMappingAceptado: false,
      resolucionCantidad: {
        estado: 'CONFIRMADA', cantidadSesPropuesta: null,
        cantidadSesConfirmada: '1.000000', origen: 'OPERADOR', motivo: null,
      },
    },
  ],
  ...cambios,
})

const crearRepositorioMapping = () => ({
  findFirst: async () => null,
  create: async ({ data }) => ({ id: 1n, ...data }),
  update: async ({ data }) => data,
})

const crearDb = ({ datos, jsonSchemaVersion = 'compras_documento_v1', articulosCache = [] } = {}) => {
  const llamadas = { cache: 0, proveedorFindUnique: 0, documento: [] }
  const db = {
    llamadas,
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID,
        estado: 'PENDIENTE',
        datos_json: datos,
        json_schema_version: jsonSchemaVersion,
        updated_at: UPDATED_AT,
      }),
      updateMany: async (args) => {
        llamadas.documento.push(args)
        return { count: 1 }
      },
    },
    compras_comprobantes_tipo: {
      findUnique: async () => ({ id: 1, descrip_abrev: 'FacCmp_A' }),
    },
    compras_proveedores: {
      findFirst: async () => ({ id: 7 }),
      findUnique: async () => {
        llamadas.proveedorFindUnique += 1
        return { hfsql_proveedores_id: 149 }
      },
      update: async (args) => args.data,
    },
    compras_articulos_cache: {
      findMany: async ({ where }) => {
        llamadas.cache += 1
        return articulosCache.filter((item) => where.hfsql_articulos_id.in.includes(item.hfsql_articulos_id))
      },
    },
    compras_interpretacion_economica_proveedor: {
      findMany: async () => [],
    },
    compras_articulos_mapeo_codigo_proveedor: crearRepositorioMapping(),
    compras_articulos_mapeo_descripcion_proveedor: crearRepositorioMapping(),
    compras_comprobantes: {
      findFirst: async () => null,
    },
    compras_remitos: {
      findUnique: async () => null,
    },
    $transaction: async (callback) => callback(db),
  }
  return db
}

const crearFetchWinDevMock = (respuestasPorId) => {
  const llamadas = []
  const fetchImpl = async (url) => {
    llamadas.push(url)
    const match = /\/por-id\/(\d+)\/(\d+)$/.exec(url)
    const articuloId = match ? Number(match[2]) : null
    if (!Object.hasOwn(respuestasPorId, articuloId)) return { ok: false, status: 404 }
    const articulo = respuestasPorId[articuloId]
    if (articulo === null) return { ok: false, status: 404 }
    return { ok: true, json: async () => [articulo] }
  }
  fetchImpl.llamadas = llamadas
  return fetchImpl
}

const confirmar = (db, payload, { windevApiUrl = WINDEV_API_URL, fetchImpl } = {}) => (
  crearConfirmacionRevisionDocumentoComprasService({ ahora: () => FECHA_CONFIRMACION, fetchImpl })
    .confirmarRevision({ db, id: DOCUMENTO_ID, usuarioId: USUARIO_ID, payload, windevApiUrl })
)

test('artículo presente en caché: confirma como antes y no llama WinDev', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    articulosCache: [
      { hfsql_articulos_id: 101, descripcion: 'Combustible SES', extra: { es_combustible: true } },
      { hfsql_articulos_id: 202, descripcion: 'Artículo SES', extra: { es_combustible: false } },
    ],
  })
  const fetchImpl = crearFetchWinDevMock({})
  const resultado = await confirmar(db, await crearPayload(structuredClone(datos)), { fetchImpl })
  assert.equal(resultado.datos.lineas[0].resolucionArticulo.descripcionSes, 'Combustible SES')
  assert.equal(fetchImpl.llamadas.length, 0)
  assert.equal(db.llamadas.proveedorFindUnique, 0)
})

test('artículo ausente en caché pero presente en WinDev: confirma, hidrata resolucionArticulo y datos fiscales del maestro', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const db = crearDb({
    datos,
    jsonSchemaVersion: 'compras_documento_v2',
    articulosCache: [
      { hfsql_articulos_id: 101, descripcion: 'Combustible SES', imp_interno_monto: null, imp_transf_comb: null, imp_dioxido_carbono: null, alicuota_iva: '21.00', extra: { es_combustible: false } },
    ],
  })
  const fetchImpl = crearFetchWinDevMock({
    202: {
      articulos_id: 202,
      descripcion: 'GASEOSA H2OH MANZANA 1.5L',
      alicuota_iva: 21,
      imp_interno_monto: 0,
      imp_transf_comb: 0,
      imp_dioxido_carbono: 0,
      es_combustible: false,
    },
  })
  const payload = await crearPayload(structuredClone(datos), {
    reglasEconomicasTransitorias: { PRECIO_COSTO: reglaPrecioUnitarioSes },
  })
  const resultado = await confirmar(db, payload, { fetchImpl })

  const lineaWinDev = resultado.datos.lineas[1]
  assert.equal(lineaWinDev.resolucionArticulo.estado, 'RESUELTO')
  assert.equal(lineaWinDev.resolucionArticulo.articuloId, 202)
  assert.equal(lineaWinDev.resolucionArticulo.codigoSes, '202')
  assert.equal(lineaWinDev.resolucionArticulo.descripcionSes, 'GASEOSA H2OH MANZANA 1.5L')
  assert.equal(lineaWinDev.resolucionArticulo.esCombustible, false)

  const propuestaWinDev = resultado.propuestasEconomicas.find((item) => item.numeroLinea === 2)
  // Sin el fallback, `maestroArticulo.es_combustible` no sería boolean y el Evaluator devolvería
  // AMBIGUA/TIPO_ARTICULO_NO_RESUELTO para toda la línea, sin llegar a evaluar nada más.
  assert.equal(propuestaWinDev.motivo, null)
  assert.notEqual(propuestaWinDev.estado, 'AMBIGUA')
})

test('artículo ausente tanto en caché como en WinDev: mantiene el 409 y no persiste nada', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    articulosCache: [{ hfsql_articulos_id: 101, descripcion: 'Combustible SES', extra: { es_combustible: true } }],
  })
  const fetchImpl = crearFetchWinDevMock({ 202: null })
  await assert.rejects(
    confirmar(db, await crearPayload(structuredClone(datos)), { fetchImpl }),
    (error) => error.status === 409 && error.message === 'Uno o más artículos no existen',
  )
  assert.equal(db.llamadas.documento.length, 0)
})

test('con varios artículos confirmados, sólo consulta WinDev para los que faltan en caché', async () => {
  const datos = await cargarFactura()
  const db = crearDb({
    datos,
    articulosCache: [{ hfsql_articulos_id: 101, descripcion: 'Combustible SES', extra: { es_combustible: true } }],
  })
  const fetchImpl = crearFetchWinDevMock({
    202: { articulos_id: 202, descripcion: 'Artículo nuevo', alicuota_iva: 21, es_combustible: false },
  })
  await confirmar(db, await crearPayload(structuredClone(datos)), { fetchImpl })
  assert.equal(fetchImpl.llamadas.length, 1)
  assert.match(fetchImpl.llamadas[0], /\/por-id\/149\/202$/)
})

test('el fallback usa el windevApiUrl de la empresa de la request, no una URL global', async () => {
  const datos = await cargarFactura()
  const db = crearDb({ datos, articulosCache: [] })
  const fetchImpl = crearFetchWinDevMock({
    101: { articulos_id: 101, descripcion: 'Combustible SES', alicuota_iva: 21, es_combustible: true },
    202: { articulos_id: 202, descripcion: 'Artículo SES', alicuota_iva: 21, es_combustible: false },
  })
  const windevApiUrl = 'http://otra-empresa.example.org:9999'
  await confirmar(db, await crearPayload(structuredClone(datos)), { fetchImpl, windevApiUrl })
  assert.equal(fetchImpl.llamadas.length, 2)
  for (const url of fetchImpl.llamadas) {
    assert.equal(new URL(url).origin, 'http://otra-empresa.example.org:9999')
  }
})
