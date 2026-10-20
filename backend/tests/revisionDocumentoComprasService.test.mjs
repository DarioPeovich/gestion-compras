import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  calcularSimilitudDescripcion,
  crearRevisionDocumentoComprasService,
} from '../src/services/revisionDocumentoComprasService.js'
import { confirmarPropuestaEconomica } from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'
import { crearLincolnV2Sintetico } from './helpers/comprasDocumentoV2Sintetico.mjs'

const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const UPDATED_AT = new Date('2026-08-24T10:00:00Z')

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

const crearDb = async ({
  datos,
  documento = {},
  proveedoresPorCuit = [{ id: 7 }],
  proveedor = {
    id: 7,
    razon_social: 'Proveedor SES',
    cuit: '30715770810',
    condicion_pago: 'Contado',
    dias_pago: 0,
    email: null,
    telefono: null,
    direccion: null,
    semantica_cantidad_default: null,
  },
  mappingCodigo = null,
  mappingDescripcion = null,
  articulo = null,
  tipos = [{ id: 1, descripcion: 'Factura A', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true }],
  reglasEconomicas = [],
} = {}) => {
  const datosDocumento = datos ?? await cargarFactura()
  const llamadas = {
    queryRaw: 0, codigo: 0, descripcion: 0, cache: 0, escrituras: 0, reglas: 0,
    reglasProveedorIds: [],
  }
  const db = {
    llamadas,
    compras_documentos: {
      findUnique: async () => ({
        id: DOCUMENTO_ID,
        estado: 'PENDIENTE',
        pdf_nombre_original: 'factura.pdf',
        pdf_page_count: 2,
        datos_json: datosDocumento,
        json_schema_version: 'compras_documento_v1',
        updated_at: UPDATED_AT,
        ...documento,
      }),
    },
    compras_comprobantes_tipo: {
      findMany: async () => tipos,
    },
    compras_proveedores: {
      findFirst: async ({ where }) => {
        if (where.id !== proveedor?.id || where.activo !== true) return null
        return proveedor
      },
    },
    compras_articulos_mapeo_codigo_proveedor: {
      findFirst: async () => { llamadas.codigo += 1; return mappingCodigo },
    },
    compras_articulos_mapeo_descripcion_proveedor: {
      findFirst: async () => { llamadas.descripcion += 1; return mappingDescripcion },
    },
    compras_articulos_cache: {
      findUnique: async () => { llamadas.cache += 1; return articulo },
      findMany: async () => articulo == null ? [] : [articulo],
    },
    compras_interpretacion_economica_proveedor: {
      findMany: async ({ where }) => {
        llamadas.reglas += 1
        llamadas.reglasProveedorIds.push(where.proveedor_id)
        return reglasEconomicas.filter((regla) => (
          regla.proveedor_id === where.proveedor_id && regla.activo === where.activo
        ))
      },
    },
    $queryRaw: async () => { llamadas.queryRaw += 1; return proveedoresPorCuit },
  }
  return db
}

test('revision valida inexistencia, estado, extracción y schema', async () => {
  const service = crearRevisionDocumentoComprasService()

  await assert.rejects(
    service.obtenerRevision({ db: await crearDb(), id: 'invalido' }),
    (e) => e.status === 400,
  )

  const inexistente = await crearDb()
  inexistente.compras_documentos.findUnique = async () => null
  await assert.rejects(service.obtenerRevision({ db: inexistente, id: DOCUMENTO_ID }), (e) => e.status === 404)

  const procesado = await crearDb({ documento: { estado: 'PROCESADO' } })
  await assert.rejects(service.obtenerRevision({ db: procesado, id: DOCUMENTO_ID }), (e) => e.status === 409)

  const sinJson = await crearDb({ documento: { datos_json: null } })
  await assert.rejects(
    service.obtenerRevision({ db: sinJson, id: DOCUMENTO_ID }),
    (e) => e.status === 409 && e.message === 'El documento todavía no fue extraído.',
  )

  const incompatible = await crearDb({ documento: { json_schema_version: 'otro' } })
  await assert.rejects(service.obtenerRevision({ db: incompatible, id: DOCUMENTO_ID }), (e) => e.status === 409)
})

test('revision devuelve metadata, JSON intacto y sugerencias nunca confirmadas', async () => {
  const datos = await cargarFactura()
  const original = structuredClone(datos)
  const db = await crearDb({
    datos,
    mappingCodigo: { hfsql_articulos_id: 101 },
    articulo: { hfsql_articulos_id: 101, descripcion: 'Artículo SES' },
  })
  const service = crearRevisionDocumentoComprasService()
  const resultado = await service.obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.equal(resultado.documento.updatedAt, UPDATED_AT)
  assert.equal(resultado.documento.nombreOriginal, 'factura.pdf')
  assert.equal(resultado.documento.listoParaRegistrar, true)
  assert.deepEqual(resultado.datos, original)
  assert.deepEqual(datos, original)
  assert.equal(resultado.sugerencias.tipo.tipo.descripAbrev, 'FacCmp_A')
  assert.equal(resultado.sugerencias.proveedor.origen, 'CUIT_EXACTO')
  assert.equal(resultado.sugerencias.proveedor.proveedor.razonSocial, 'Proveedor SES')
  assert.equal(resultado.sugerencias.proveedor.proveedor.semanticaCantidadDefault, null)
  assert.equal(resultado.sugerencias.lineas[0].sugerencia.origen, 'CODIGO_PROVEEDOR')
  assert.equal(resultado.sugerencias.lineas[0].sugerencia.articulo.articuloId, 101)
  assert.deepEqual(resultado.reglasEconomicas, {})
  assert.equal(JSON.stringify(resultado).includes('confirmado'), false)
  assert.equal('update' in db.compras_documentos, false)
})

test('revision transporta literalmente el default de cantidad del proveedor', async () => {
  for (const semantica_cantidad_default of [null, 'UNIDADES', 'PACK']) {
    const db = await crearDb({
      proveedor: {
        id: 7,
        razon_social: 'Proveedor SES',
        cuit: '30715770810',
        condicion_pago: 'Contado',
        dias_pago: 0,
        email: null,
        telefono: null,
        direccion: null,
        semantica_cantidad_default,
      },
    })
    const resultado = await crearRevisionDocumentoComprasService()
      .obtenerRevision({ db, id: DOCUMENTO_ID })
    assert.equal(
      resultado.sugerencias.proveedor.proveedor.semanticaCantidadDefault,
      semantica_cantidad_default,
    )
  }
})

test('lectura focal obtiene sólo defaults activos del proveedor y no escribe datos', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const regla = { version: 1, tipo: 'TRIBUTO', fuente: 'DOCUMENTO', magnitud: 'UNITARIO_SES' }
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    reglasEconomicas: [
      { proveedor_id: 7, activo: true, destino: 'ICL', definicion_json: regla },
      { proveedor_id: 8, activo: true, destino: 'IDC', definicion_json: { version: 1 } },
      { proveedor_id: 7, activo: false, destino: 'IMP_INTERNO', definicion_json: { version: 1 } },
    ],
  })
  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerReglasEconomicasProveedor({ db, id: DOCUMENTO_ID, proveedorId: '7' })
  assert.deepEqual(resultado, { ICL: regla })
  assert.equal(db.llamadas.reglas, 1)
  assert.equal(db.llamadas.escrituras, 0)
})

test('lectura focal admite proveedor sin defaults y rechaza proveedor ajeno o inválido', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    reglasEconomicas: [],
  })
  const service = crearRevisionDocumentoComprasService()
  assert.deepEqual(await service.obtenerReglasEconomicasProveedor({
    db, id: DOCUMENTO_ID, proveedorId: '7',
  }), {})
  await assert.rejects(service.obtenerReglasEconomicasProveedor({
    db, id: DOCUMENTO_ID, proveedorId: '8',
  }), (error) => error.status === 404)
  await assert.rejects(service.obtenerReglasEconomicasProveedor({
    db, id: DOCUMENTO_ID, proveedorId: 'x',
  }), (error) => error.status === 400)
})

test('reapertura prioriza proveedor y artículos persistidos sobre una nueva resolución OCR', async () => {
  const datos = await cargarFactura()
  datos.proveedorExtraido.cuit = '30523837538'
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO',
    articuloId: 526,
    codigoSes: '526',
    descripcionSes: 'Artículo persistido manual',
    esCombustible: null,
    origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[1].resolucionArticulo = {
    estado: 'RESUELTO',
    articuloId: 527,
    codigoSes: '527',
    descripcionSes: 'Artículo persistido fuzzy',
    esCombustible: null,
    origenMatch: 'BUSQUEDA_APROXIMADA',
  }
  const original = structuredClone(datos)
  const db = await crearDb({ datos, proveedoresPorCuit: [{ id: 99 }] })
  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.equal(resultado.sugerencias.proveedor.origen, 'RESOLUCION_PERSISTIDA')
  assert.equal(resultado.sugerencias.proveedor.proveedor.id, 7)
  assert.equal(db.llamadas.queryRaw, 0)
  assert.equal(resultado.sugerencias.lineas[0].sugerencia.articulo.articuloId, 526)
  assert.equal(resultado.sugerencias.lineas[0].sugerencia.origen, 'SELECCION_OPERADOR')
  assert.equal(resultado.sugerencias.lineas[1].sugerencia.articulo.articuloId, 527)
  assert.equal(resultado.sugerencias.lineas[1].sugerencia.origen, 'BUSQUEDA_APROXIMADA')
  assert.deepEqual(resultado.datos, original)
})

test('proveedor persistido inexistente queda inconsistente y no cae al encontrado por CUIT', async () => {
  const datos = await cargarFactura()
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 99 }
  const db = await crearDb({ datos, proveedor: null, proveedoresPorCuit: [{ id: 7 }] })
  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.equal(resultado.sugerencias.proveedor, null)
  assert.equal(db.llamadas.queryRaw, 0)
  assert.deepEqual(resultado.datos.proveedorResuelto, { estado: 'RESUELTO', proveedorId: 99 })
})

test('revision acepta contrato v2 y conserva su evidencia económica', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
  })
  const resultado = await crearRevisionDocumentoComprasService().obtenerRevision({ db, id: DOCUMENTO_ID })
  assert.deepEqual(resultado.datos.estructuraColumnasEconomicas, datos.estructuraColumnasEconomicas)
  assert.deepEqual(
    resultado.datos.lineas[0].extraido.valoresEconomicosObservados,
    datos.lineas[0].extraido.valoresEconomicosObservados,
  )
  assert.deepEqual(resultado.reglasEconomicas, {})
  assert.equal(db.llamadas.reglas, 1)
})

test('documento v2 mixto conciliado queda listo sin economía ni matching para CONCEPTO', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  datos.tipoDocumento = {
    ...datos.tipoDocumento,
    codigoSesResuelto: 'FacCmp_A',
    estadoResolucion: 'RESUELTO',
  }
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.tributosGlobalesExtraidos = []
  datos.totalesExtraidos = {
    ...datos.totalesExtraidos,
    tributosTotalesExtraidos: [],
    total: '125107.50',
  }
  datos.resolucionesPieFactura = ['NETO_GRAVADO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE']
    .map((conceptoEstructural) => ({
      claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`,
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural,
      tributoSesId: null,
    }))

  const articulo = datos.lineas[0]
  articulo.extraido.importeTotalLinea = '100907.50'
  articulo.resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 101, codigoSes: '101',
    descripcionSes: 'Combustible SES', esCombustible: true,
    origenMatch: 'SELECCION_OPERADOR',
  }
  articulo.resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '100.000000',
    cantidadSesConfirmada: '100.000000', origen: 'EVALUADOR', motivo: null,
  }
  articulo.resolucionEconomica = {
    precioCosto: {
      estado: 'CONFIRMADA', valorUnitarioDocumental: '807.500000',
      valorUnitarioSesPropuesto: '807.500000', valorUnitarioSesConfirmado: '807.500000',
      origen: 'REGLA_PROVEEDOR', motivo: null,
    },
    ajustePrecisionNeto: {
      estado: 'CONFIRMADA', netoDocumental: '80750.000000',
      valorPropuesto: '0.000000', valorConfirmado: '0.000000',
      origen: 'EVALUADOR', motivo: null,
    },
    icl: {
      estado: 'CONFIRMADA', valorDocumental: '1200.000000',
      magnitudDocumental: 'TOTAL_LINEA', valorUnitarioSesPropuesto: '12.000000',
      valorUnitarioSesConfirmado: '12.000000', origen: 'REGLA_PROVEEDOR', motivo: null,
    },
    idc: {
      estado: 'CONFIRMADA', valorDocumental: '2000.000000',
      magnitudDocumental: 'TOTAL_LINEA', valorUnitarioSesPropuesto: '20.000000',
      valorUnitarioSesConfirmado: '20.000000', origen: 'REGLA_PROVEEDOR', motivo: null,
    },
  }

  const concepto = datos.lineas[1]
  concepto.tipoLinea = 'CONCEPTO'
  concepto.extraido.importeTotalLinea = '24200.00'
  concepto.resolucionArticulo = {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  }

  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    articulo: {
      hfsql_articulos_id: 101,
      descripcion: 'Combustible SES',
      extra: { es_combustible: true },
      imp_interno_monto: '0.000000',
      imp_transf_comb: '12.000000',
      imp_dioxido_carbono: '20.000000',
      alicuota_iva: '21.000000',
    },
  })

  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.equal(resultado.conciliacionEconomica.estado, 'CONCILIADA')
  assert.equal(resultado.documento.listoParaRegistrar, true)
  assert.equal('resolucionCantidad' in resultado.datos.lineas[1], false)
  assert.equal('resolucionEconomica' in resultado.datos.lineas[1], false)
  assert.equal(resultado.sugerencias.lineas[1].tipoLinea, 'CONCEPTO')
  assert.equal(resultado.sugerencias.lineas[1].sugerencia, null)
})

test('evaluación transitoria carga documento real y produce Lincoln sin escribir datos_json', async () => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[2]]
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 7035, codigoSes: '7035',
    descripcionSes: 'Lincoln', esCombustible: false, origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[0].resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '0.144000',
    cantidadSesConfirmada: '1.000000', origen: 'OPERADOR', motivo: null,
  }
  datos.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  datos.interpretacionEconomicaConfirmada = {
    reglas: {
      PRECIO_COSTO: {
        version: 1,
        tipo: 'EXPRESION',
        tokens: [{ tipo: 'CONSTANTE', valor: '1.000000' }],
      },
    },
  }
  const original = structuredClone(datos)
  const articulo = {
    hfsql_articulos_id: 7035,
    descripcion: 'Lincoln',
    extra: { es_combustible: false },
    imp_interno_monto: '99.000000',
    imp_transf_comb: null,
    imp_dioxido_carbono: null,
  }
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    articulo,
    proveedor: {
      id: 8,
      razon_social: 'Proveedor operativo B',
      cuit: '30715770810',
      condicion_pago: 'Contado',
      dias_pago: 0,
      email: null,
      telefono: null,
      direccion: null,
      semantica_cantidad_default: null,
    },
    reglasEconomicas: [{
      proveedor_id: 8,
      activo: true,
      destino: 'PRECIO_COSTO',
      definicion_json: {
        version: 1,
        tipo: 'EXPRESION',
        tokens: [{
          tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL',
        }],
      },
    }],
  })
  const resultado = await crearRevisionDocumentoComprasService().evaluarEconomiaRevision({
    db,
    id: DOCUMENTO_ID,
    payload: {
      reglasEconomicas: {
        IMP_INTERNO: {
          version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA',
        },
      },
      proveedorId: 8,
      packsCompraOperacionales: [{ numeroLinea: 3, packCompra: '24.000000' }],
      contextoOperacional: {
        semanticaCantidad: 'PACK',
        articulos: [{
          numeroLinea: 3,
          articuloId: 7035,
          esCombustible: false,
          cantidadSesConfirmada: '6.000000',
        }],
      },
    },
  })
  const [propuesta] = resultado.propuestasEconomicas
  assert.equal(propuesta.resolucionEconomica.precioCosto.valorUnitarioDocumental, '19689.480000')
  assert.equal(propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '820.395000')
  assert.equal(propuesta.resolucionEconomica.impInterno.valorDocumental, '354.470000')
  assert.equal(propuesta.resolucionEconomica.impInterno.valorUnitarioSesPropuesto, '59.078333')
  assert.equal(propuesta.resolucionEconomica.ajustePrecisionNeto.valorPropuesto, '0.000000')
  assert.deepEqual(datos, original)
  assert.deepEqual(db.llamadas.reglasProveedorIds, [8])
  assert.equal('update' in db.compras_documentos, false)
})

test('GET revision expone reglas activas y propuestas Lincoln desde una sola lectura', async () => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[0]]
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 7035, codigoSes: '7035',
    descripcionSes: 'Lincoln', esCombustible: false, origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[0].resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
  }
  const precio = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [
      { tipo: 'COLUMNA', encabezado: 'P.UNIT' },
      { tipo: 'OPERADOR', valor: '-' },
      { tipo: 'COLUMNA', encabezado: 'BONIF.' },
    ],
  }
  const impInterno = {
    version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO',
  }
  const icl = { version: 1, tipo: 'COLUMNA', encabezado: 'ICL', magnitud: 'TOTAL_LINEA' }
  const idc = { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'UNITARIO' }
  const reglasEconomicas = [
    { id: 1n, proveedor_id: 7, destino: 'PRECIO_COSTO', definicion_json: precio, activo: true },
    { id: 2n, proveedor_id: 7, destino: 'IMP_INTERNO', definicion_json: impInterno, activo: true },
    { id: 3n, proveedor_id: 7, destino: 'ICL', definicion_json: icl, activo: true },
    { id: 4n, proveedor_id: 7, destino: 'IDC', definicion_json: idc, activo: true },
    { id: 5n, proveedor_id: 7, destino: 'PRECIO_COSTO', definicion_json: { inactiva: true }, activo: false },
  ]
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    articulo: {
      hfsql_articulos_id: 7035,
      descripcion: 'Lincoln',
      extra: { es_combustible: false },
      imp_interno_monto: '99.000000',
      imp_transf_comb: null,
      imp_dioxido_carbono: null,
    },
    reglasEconomicas,
  })
  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.equal(resultado.documento.listoParaRegistrar, false)
  assert.deepEqual(resultado.reglasEconomicas, {
    PRECIO_COSTO: precio,
    IMP_INTERNO: impInterno,
    ICL: icl,
    IDC: idc,
  })
  assert.deepEqual(resultado.reglasEconomicasProveedor, resultado.reglasEconomicas)
  assert.deepEqual(resultado.reglasEconomicasDocumentales, {})
  assert.deepEqual(resultado.reglasEconomicasHistoricas, {})
  assert.equal(resultado.propuestasEconomicas[0]
    .resolucionEconomica.precioCosto.valorUnitarioSesPropuesto, '11311.030000')
  assert.equal(db.llamadas.reglas, 1)
  assert.equal(JSON.stringify(resultado.reglasEconomicas).includes('proveedor_id'), false)
  assert.equal(JSON.stringify(resultado.reglasEconomicas).includes('activo'), false)
  assert.equal(JSON.stringify(resultado.reglasEconomicas).includes('created_at'), false)
})

test('GET revision prioriza la interpretación confirmada del documento y conserva sus magnitudes', async () => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[0]]
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 7035, codigoSes: '7035',
    descripcionSes: 'Lincoln', esCombustible: false, origenMatch: 'SELECCION_OPERADOR',
  }
  datos.lineas[0].resolucionCantidad = {
    estado: 'CONFIRMADA', cantidadSesPropuesta: '1.000000',
    cantidadSesConfirmada: '1.000000', origen: 'EVALUADOR', motivo: null,
  }
  const reglaDocumental = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{
      tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL',
    }],
  }
  datos.interpretacionEconomicaConfirmada = {
    reglas: { PRECIO_COSTO: reglaDocumental },
  }
  const reglaProveedorPosterior = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'TOTAL_LINEA' }],
  }
  const db = await crearDb({
    datos,
    documento: { json_schema_version: 'compras_documento_v2' },
    articulo: {
      hfsql_articulos_id: 7035,
      descripcion: 'Lincoln',
      extra: { es_combustible: false },
      imp_interno_monto: '0.000000',
      imp_transf_comb: null,
      imp_dioxido_carbono: null,
      alicuota_iva: '21.000000',
    },
    reglasEconomicas: [{
      proveedor_id: 7,
      destino: 'PRECIO_COSTO',
      definicion_json: reglaProveedorPosterior,
      activo: true,
    }],
  })
  const resultado = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db, id: DOCUMENTO_ID })

  assert.deepEqual(resultado.reglasEconomicas.PRECIO_COSTO, reglaDocumental)
  assert.deepEqual(resultado.reglasEconomicasProveedor.PRECIO_COSTO, reglaProveedorPosterior)
  assert.deepEqual(resultado.reglasEconomicasDocumentales, {})
  assert.deepEqual(resultado.reglasEconomicasHistoricas.PRECIO_COSTO, reglaDocumental)
  assert.equal(resultado.propuestasEconomicas.length, 1)
  assert.equal(resultado.propuestasEconomicas[0].estado, 'PROPUESTA')
  assert.equal(
    resultado.propuestasEconomicas[0].resolucionEconomica.precioCosto.valorUnitarioDocumental,
    '13307.100000',
  )
})

test('evaluación transitoria exige payload cerrado, OCR v2 y proveedor operativo válido', async () => {
  const service = crearRevisionDocumentoComprasService()
  await assert.rejects(service.evaluarEconomiaRevision({
    db: await crearDb(), id: DOCUMENTO_ID,
    payload: { proveedorId: 7, reglasEconomicas: {}, datos: {} },
  }), (error) => error.status === 400)
  await assert.rejects(service.evaluarEconomiaRevision({
    db: await crearDb(), id: DOCUMENTO_ID,
    payload: { proveedorId: 7, reglasEconomicas: {} },
  }), (error) => error.status === 409 && error.message.includes('OCR v2'))

  const datos = convertirFacturaV2(await cargarFactura())
  await assert.rejects(service.evaluarEconomiaRevision({
    db: await crearDb({ datos, documento: { json_schema_version: 'compras_documento_v2' } }),
    id: DOCUMENTO_ID,
    payload: { proveedorId: 8, reglasEconomicas: {} },
  }), (error) => error.status === 404 && error.message.includes('Proveedor'))
  await assert.rejects(service.evaluarEconomiaRevision({
    db: await crearDb({ datos, documento: { json_schema_version: 'compras_documento_v2' } }),
    id: DOCUMENTO_ID,
    payload: { proveedorId: 'x', reglasEconomicas: {} },
  }), (error) => error.status === 400)
})

test('proveedor con cero o múltiples coincidencias no se sugiere', async () => {
  const service = crearRevisionDocumentoComprasService()
  for (const proveedoresPorCuit of [[], [{ id: 7 }, { id: 8 }]]) {
    const db = await crearDb({ proveedoresPorCuit })
    const resultado = await service.obtenerRevision({ db, id: DOCUMENTO_ID })
    assert.equal(resultado.sugerencias.proveedor, null)
    assert.equal(resultado.sugerencias.lineas.every((linea) => linea.sugerencia == null), true)
  }
})

test('codigo sin mapping no cae a descripción', async () => {
  const db = await crearDb({
    mappingDescripcion: { hfsql_articulos_id: 202 },
    articulo: { hfsql_articulos_id: 202, descripcion: 'No usar' },
  })
  const resultado = await crearRevisionDocumentoComprasService().obtenerRevision({ db, id: DOCUMENTO_ID })
  assert.equal(resultado.sugerencias.lineas[0].sugerencia, null)
  assert.equal(db.llamadas.codigo > 0, true)
  assert.equal(db.llamadas.descripcion, 0)
})

test('sin codigo usa mapping exacto por descripción y concepto queda sin sugerencia', async () => {
  const datos = await cargarFactura()
  datos.lineas[0].extraido.codigoProveedor = null
  datos.lineas[1].tipoLinea = 'CONCEPTO'
  datos.lineas[1].resolucionArticulo.estado = 'NO_APLICA'
  const db = await crearDb({
    datos,
    mappingDescripcion: { hfsql_articulos_id: 202 },
    articulo: { hfsql_articulos_id: 202, descripcion: 'Artículo por descripción' },
  })
  const resultado = await crearRevisionDocumentoComprasService().obtenerRevision({ db, id: DOCUMENTO_ID })
  assert.equal(resultado.sugerencias.lineas[0].sugerencia.origen, 'DESCRIPCION_APRENDIDA')
  assert.deepEqual(resultado.sugerencias.lineas[1], {
    numeroLinea: 2,
    tipoLinea: 'CONCEPTO',
    sugerencia: null,
  })
})

test('tipo ambiguo o no resoluble queda sin sugerencia', async () => {
  const ambiguo = await crearDb({ tipos: [
    { id: 1, descripcion: 'A', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true },
    { id: 2, descripcion: 'A duplicada', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true },
  ] })
  const resultadoAmbiguo = await crearRevisionDocumentoComprasService().obtenerRevision({ db: ambiguo, id: DOCUMENTO_ID })
  assert.equal(resultadoAmbiguo.sugerencias.tipo, null)

  const datos = await cargarFactura()
  datos.tipoDocumento.categoriaExtraida = 'NO_IDENTIFICADO'
  datos.tipoDocumento.letraExtraida = null
  const noResoluble = await crearDb({ datos })
  const resultadoNoResoluble = await crearRevisionDocumentoComprasService().obtenerRevision({ db: noResoluble, id: DOCUMENTO_ID })
  assert.equal(resultadoNoResoluble.sugerencias.tipo, null)
})

test('fuzzy valida línea inexistente, concepto y descripción vacía', async () => {
  const service = crearRevisionDocumentoComprasService({ preseleccionar: async () => assert.fail() })
  const db = await crearDb()
  await assert.rejects(
    service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1.5' }),
    (e) => e.status === 400,
  )
  await assert.rejects(
    service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '99' }),
    (e) => e.status === 404,
  )

  const conceptoDatos = await cargarFactura()
  conceptoDatos.lineas[0].tipoLinea = 'CONCEPTO'
  conceptoDatos.lineas[0].resolucionArticulo.estado = 'NO_APLICA'
  const concepto = await crearDb({ datos: conceptoDatos })
  // El OCR no decide definitivamente la naturaleza del renglón: un concepto puede reclasificarse
  // como artículo, así que también recibe candidatos (sólo lectura).
  const serviceConcepto = crearRevisionDocumentoComprasService({ preseleccionar: async () => [] })
  assert.deepEqual(await serviceConcepto.obtenerCandidatos({ db: concepto, id: DOCUMENTO_ID, numeroLinea: '1' }), [])

  const vacioDatos = await cargarFactura()
  vacioDatos.lineas[0].extraido.descripcion = null
  const vacio = await crearDb({ datos: vacioDatos })
  assert.deepEqual(await service.obtenerCandidatos({ db: vacio, id: DOCUMENTO_ID, numeroLinea: '1' }), [])
})

test('fuzzy devuelve máximo cinco candidatos con orden determinístico y proyección segura', async () => {
  const candidatos = [
    'Puma Diesel B10',
    'Puma Diesel Grado 2 B10',
    'Diesel Puma B10 Premium',
    'Puma Super E15',
    'Puma Diesel B10 Aditivado',
    'Puma Diesel B10 Extra',
    'Artículo sin relación',
  ].map((descripcion, index) => ({
    hfsql_articulos_id: index + 1,
    descripcion,
    cod_barras: index === 0 ? '779000000001' : null,
    precio_costo: 999,
    alicuota_iva: 21,
    stock: 20,
  }))
  const datos = await cargarFactura()
  datos.lineas[0].extraido.descripcion = 'Puma Diesel B10'
  const db = await crearDb({ datos })
  const service = crearRevisionDocumentoComprasService({ preseleccionar: async () => candidatos })
  const resultado = await service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1' })

  assert.equal(resultado.length, 5)
  assert.equal(resultado[0].descripcion, 'Puma Diesel B10')
  for (const candidato of resultado) {
    assert.deepEqual(Object.keys(candidato).sort(), ['articuloId', 'codBarras', 'codigoSes', 'descripcion'])
  }
})

test('fuzzy filtra resultados sin similitud razonable y soporta líneas repetidas', async () => {
  const datos = await cargarFactura()
  datos.lineas[1].extraido.descripcion = datos.lineas[0].extraido.descripcion
  const db = await crearDb({ datos })
  let llamadas = 0
  const service = crearRevisionDocumentoComprasService({
    preseleccionar: async () => {
      llamadas += 1
      return [{ hfsql_articulos_id: 90, descripcion: 'Objeto completamente distinto', cod_barras: null }]
    },
  })
  assert.deepEqual(await service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1' }), [])
  assert.deepEqual(await service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '2' }), [])
  assert.equal(llamadas, 2)
})

test('proveedor draft debe ser entero positivo, existir y estar activo sin persistirse', async () => {
  const db = await crearDb()
  const service = crearRevisionDocumentoComprasService({ preseleccionar: async () => [] })
  await assert.rejects(
    service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1', proveedorId: 'x' }),
    (e) => e.status === 400,
  )
  await assert.rejects(
    service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1', proveedorId: '999' }),
    (e) => e.status === 404,
  )
  assert.deepEqual(
    await service.obtenerCandidatos({ db, id: DOCUMENTO_ID, numeroLinea: '1', proveedorId: '7' }),
    [],
  )
  assert.equal('update' in db.compras_documentos, false)
})

test('ranking por descripción es determinístico, tolera diacríticos y prioriza exacto', () => {
  assert.equal(calcularSimilitudDescripcion('Café molido', 'CAFE MOLIDO'), 1)
  assert.ok(
    calcularSimilitudDescripcion('Puma Diesel B10', 'Puma Diesel Grado 2 B10')
      > calcularSimilitudDescripcion('Puma Diesel B10', 'Aceite multigrado'),
  )
})

test('servicio read-only no importa OpenAI ni ejecuta escrituras', async () => {
  const source = await readFile(
    new URL('../src/services/revisionDocumentoComprasService.js', import.meta.url),
    'utf8',
  )
  assert.doesNotMatch(source, /openai|extractorDocumento/i)
  assert.doesNotMatch(source, /\.create(?:Many)?\(|\.update(?:Many)?\(|\.upsert\(|\.delete(?:Many)?\(/)
})

const escenarioEvaluacionTransitoria = async (modificarDatos = (datos) => datos) => {
  const datos = await crearLincolnV2Sintetico()
  datos.lineas = [datos.lineas[2]]
  datos.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 7 }
  datos.lineas[0].resolucionArticulo = {
    estado: 'RESUELTO', articuloId: 7035, codigoSes: '7035',
    descripcionSes: 'Lincoln', esCombustible: false, origenMatch: 'SELECCION_OPERADOR',
  }
  datos.resolucionCantidadDocumento = { semanticaCantidad: 'PACK' }
  const db = await crearDb({
    datos: modificarDatos(datos),
    documento: { json_schema_version: 'compras_documento_v2' },
    articulo: {
      hfsql_articulos_id: 7035, descripcion: 'Lincoln', extra: { es_combustible: false },
      imp_interno_monto: '99.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
    },
    proveedor: {
      id: 8, razon_social: 'Proveedor operativo B', cuit: '30715770810', condicion_pago: 'Contado',
      dias_pago: 0, email: null, telefono: null, direccion: null, semantica_cantidad_default: null,
    },
    reglasEconomicas: [{
      proveedor_id: 8, activo: true, destino: 'PRECIO_COSTO',
      definicion_json: {
        version: 1, tipo: 'EXPRESION',
        tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' }],
      },
    }],
  })
  return db
}

const payloadEvaluacion = (interpretacionDetalle) => ({
  reglasEconomicas: {},
  proveedorId: 8,
  packsCompraOperacionales: [{ numeroLinea: 3, packCompra: '24.000000' }],
  contextoOperacional: {
    semanticaCantidad: 'PACK',
    articulos: [{ numeroLinea: 3, articuloId: 7035, esCombustible: false, cantidadSesConfirmada: '6.000000' }],
  },
  ...(interpretacionDetalle === undefined ? {} : { interpretacionDetalle }),
})

// Paso 2: el operador interpreta la columna PRECIO como importe neto de la línea.
const interpretacionPaso2 = {
  columnas: [{ ordenColumna: 7, semantica: 'NETO_LINEA' }],
  lineas: [{ numeroLinea: 3, netoLinea: '6458.21' }],
}
const borradorPaso2 = (datos) => ({
  ...datos,
  estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas.map((columna) => (
    columna.ordenColumna === 7 ? { ...columna, semantica: 'NETO_LINEA' } : columna
  )),
  lineas: datos.lineas.map((linea) => ({ ...linea, extraido: { ...linea.extraido, netoLinea: '6458.21' } })),
})

const aceptarPropuesta = (resolucionEconomica) => Object.fromEntries(
  Object.entries(resolucionEconomica).map(([clave, destino]) => [clave, clave === 'ajustePrecisionNeto'
    ? { ...destino, estado: 'CONFIRMADA', valorConfirmado: destino.valorPropuesto }
    : { ...destino, estado: 'CONFIRMADA', valorUnitarioSesConfirmado: destino.valorUnitarioSesPropuesto }]),
)

test('evaluación transitoria usa la interpretación de columnas del Paso 2, la misma que reevalúa confirmar-revision', async () => {
  const service = crearRevisionDocumentoComprasService()
  const conInterpretacion = await service.evaluarEconomiaRevision({
    db: await escenarioEvaluacionTransitoria(), id: DOCUMENTO_ID, payload: payloadEvaluacion(interpretacionPaso2),
  })
  const sinInterpretacion = await service.evaluarEconomiaRevision({
    db: await escenarioEvaluacionTransitoria(), id: DOCUMENTO_ID, payload: payloadEvaluacion(),
  })
  // Lo que confirmar-revision obtiene al reevaluar desde el borrador del Wizard.
  const desdeBorrador = await service.evaluarEconomiaRevision({
    db: await escenarioEvaluacionTransitoria(borradorPaso2), id: DOCUMENTO_ID, payload: payloadEvaluacion(),
  })

  const [propuesta] = conInterpretacion.propuestasEconomicas
  const [vigente] = desdeBorrador.propuestasEconomicas
  assert.equal(propuesta.resolucionEconomica.ajustePrecisionNeto.netoDocumental, '6458.210000')
  assert.deepEqual(propuesta, vigente)
  assert.notEqual(
    confirmarPropuestaEconomica({ propuesta: vigente, confirmacion: aceptarPropuesta(propuesta.resolucionEconomica) }),
    null,
  )

  const [desactualizada] = sinInterpretacion.propuestasEconomicas
  assert.equal(desactualizada.resolucionEconomica.ajustePrecisionNeto.netoDocumental, null)
  assert.equal(
    confirmarPropuestaEconomica({ propuesta: vigente, confirmacion: aceptarPropuesta(desactualizada.resolucionEconomica) }),
    null,
  )
})

test('interpretación de columnas inválida en la evaluación transitoria responde 400', async () => {
  const service = crearRevisionDocumentoComprasService()
  for (const interpretacionDetalle of [
    { columnas: [{ ordenColumna: 99, semantica: 'NETO_LINEA' }], lineas: [] },
    { columnas: [{ ordenColumna: 7, semantica: 'INVENTADA' }], lineas: [] },
    { columnas: [], lineas: [{ numeroLinea: 3, netoLinea: 'abc' }] },
    { columnas: [], lineas: [{ numeroLinea: 99, netoLinea: null }] },
    { columnas: [] },
  ]) {
    await assert.rejects(service.evaluarEconomiaRevision({
      db: await escenarioEvaluacionTransitoria(), id: DOCUMENTO_ID, payload: payloadEvaluacion(interpretacionDetalle),
    }), (error) => error.status === 400)
  }
})

test('obtenerRevision informa la capacidad de IA contextual según la habilitación de la empresa', async () => {
  const datos = convertirFacturaV2(await cargarFactura())
  const db = () => crearDb({ datos, documento: { json_schema_version: 'compras_documento_v2' } })
  const habilitada = await crearRevisionDocumentoComprasService({ empresaHabilitadaIA: () => true })
    .obtenerRevision({ db: await db(), id: DOCUMENTO_ID, empresaId: 'e' })
  assert.deepEqual(habilitada.capacidades, { interpretacionContextualIA: true, interpretacionIntegralIA: false, confirmacionPieV2: false })
  const deshabilitada = await crearRevisionDocumentoComprasService({ empresaHabilitadaIA: () => false })
    .obtenerRevision({ db: await db(), id: DOCUMENTO_ID, empresaId: 'e' })
  assert.deepEqual(deshabilitada.capacidades, { interpretacionContextualIA: false, interpretacionIntegralIA: false, confirmacionPieV2: false })
  // Sin empresa identificada o con una respuesta no booleana, la capacidad es falsa.
  const sinEmpresa = await crearRevisionDocumentoComprasService()
    .obtenerRevision({ db: await db(), id: DOCUMENTO_ID })
  assert.deepEqual(sinEmpresa.capacidades, { interpretacionContextualIA: false, interpretacionIntegralIA: false, confirmacionPieV2: false })
  const ambigua = await crearRevisionDocumentoComprasService({ empresaHabilitadaIA: () => 'si' })
    .obtenerRevision({ db: await db(), id: DOCUMENTO_ID, empresaId: 'e' })
  assert.equal(ambigua.capacidades.interpretacionContextualIA, false)
})
