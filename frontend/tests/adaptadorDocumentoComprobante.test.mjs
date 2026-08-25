import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AdaptadorDocumentoComprobanteError,
  cargarContextoSesDocumento,
  crearPrecargaComprobanteDesdeDocumento,
} from '../src/services/adaptadorDocumentoComprobante.js'

const tipo = { id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }
const tiposIva = [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }]
const proveedor = { id: 20, razon_social: 'Proveedor SES', cuit: '30700834979' }
const ficha = (id, overrides = {}) => ({
  articulos_id: id,
  descripcion: `Artículo SES ${id}`,
  cod_barras: `779${id}`,
  cod_proveedor: `P-${id}`,
  cod_ses: String(id),
  precio_costo: 700 + id,
  IvaTiposID: 5,
  alicuota_iva: 21,
  es_combustible: true,
  imp_transf_comb: 0,
  imp_dioxido_carbono: 0,
  imp_interno_monto: 0,
  ...overrides,
})

const tributo = (codigoObservado, importe, descripcionObservada = null) => ({
  codigoObservado,
  descripcionObservada,
  baseImponible: null,
  alicuota: null,
  importe: String(importe),
})

const extraido = (overrides = {}) => ({
  codigoProveedor: null,
  descripcion: 'Descripción documental',
  unidad: 'L',
  cantidad: '10.000',
  precioUnitarioLista: '110.000000',
  descuentoPorcentaje: '9.09',
  descuentoImporte: '100.00',
  precioUnitarioFinal: '100.000000',
  netoLinea: '1000.00',
  ivaAlicuota: '21.00',
  ivaImporte: '210.00',
  tributosExtraidos: [],
  ...overrides,
})

const lineaArticulo = (numeroLinea, articuloId, overrides = {}) => ({
  numeroLinea,
  tipoLinea: 'ARTICULO',
  extraido: extraido(overrides.extraido),
  resolucionArticulo: {
    estado: 'RESUELTO',
    articuloId,
    codigoSes: String(articuloId),
    descripcionSes: `Resuelto ${articuloId}`,
    esCombustible: null,
    origenMatch: 'SELECCION_OPERADOR',
  },
})

const lineaConcepto = (numeroLinea, overrides = {}) => ({
  numeroLinea,
  tipoLinea: 'CONCEPTO',
  extraido: extraido({ descripcion: 'Flete Zona 5', unidad: null, ...overrides }),
  resolucionArticulo: {
    estado: 'NO_APLICA', articuloId: null, codigoSes: null,
    descripcionSes: null, esCombustible: null, origenMatch: null,
  },
})

const datosBase = (lineas = [lineaArticulo(1, 6)]) => ({
  schemaVersion: 'compras_documento_v1',
  tipoDocumento: {
    categoriaExtraida: 'FACTURA', letraExtraida: 'A',
    codigoSesResuelto: 'FacCmp_A', estadoResolucion: 'RESUELTO',
  },
  proveedorExtraido: { cuit: '30700834979', razonSocial: 'Texto OCR' },
  proveedorResuelto: { estado: 'RESUELTO', proveedorId: 20 },
  encabezado: {
    fechaEmision: '2026-08-20', fechaVencimiento: '2026-09-20',
    puntoVenta: 1111, numero: 197635, periodoFiscal: '08/2026',
    motivo: null, moneda: 'ARS',
  },
  lineas,
  ivaExtraido: [{ alicuota: '21.00', baseImponible: '1000.00', importe: '210.00' }],
  tributosGlobalesExtraidos: [],
  totalesExtraidos: {
    netoGravado: '1000.00', netoNoGravado: null, exento: null,
    iva: '210.00', tributosTotalesExtraidos: [], total: '1210.00',
  },
  advertencias: [],
})

const crear = ({ datos = datosBase(), articulos = { 6: ficha(6) }, ...opciones } = {}) => (
  crearPrecargaComprobanteDesdeDocumento({
    documento: { id: 'doc-1', estado: 'PENDIENTE' },
    datos,
    tiposComprobante: [tipo],
    tiposIva,
    proveedor,
    articulosPorId: articulos,
    generarUid: (linea) => `uid-${linea.numeroLinea}`,
    ahora: new Date(2026, 7, 25),
    ...opciones,
  })
)

test('crea una precarga funcional sin mutar identidad, precio ni decisiones operativas', () => {
  const resultado = crear()
  const item = resultado.formulario.items[0]

  assert.equal(resultado.tipo.categoria, 'Factura')
  assert.equal(resultado.tipo.tipoId, 10)
  assert.equal(resultado.proveedor.proveedorId, 20)
  assert.equal(resultado.formulario.proveedorSeleccionado, proveedor)
  assert.equal(item.hfsql_articulos_id, 6)
  assert.equal(item.descripcion, 'Artículo SES 6')
  assert.equal(item.cantidad, 10)
  assert.equal(item.precio_costo, 100)
  assert.equal(item.precio_costo_original, 706)
  assert.equal(item.actualizar_costo, false)
  assert.equal(item.iva_tipo_id, '5')
  assert.equal(item.importe_iva, 210)
  assert.equal(resultado.formulario.totalManual, 1210)
  assert.equal(resultado.formulario.actualizarStock, false)
  assert.equal(resultado.formulario.sucursalId, '')
  assert.equal(resultado.formulario.depositoId, '')
})

test('enriquecimiento read-only usa IDs resueltos, preserva repetidos y omite conceptos', async () => {
  const datos = datosBase([lineaArticulo(1, 6), lineaArticulo(2, 6), lineaConcepto(3)])
  const proveedores = []
  const articulos = []
  const contexto = await cargarContextoSesDocumento({
    datos,
    cargarProveedorPorId: async (id) => { proveedores.push(id); return proveedor },
    cargarArticuloPorId: async (identidad) => { articulos.push(identidad); return ficha(6) },
  })

  assert.deepEqual(proveedores, [20])
  assert.deepEqual(articulos, [{ proveedorId: 20, articuloId: 6 }])
  assert.equal(contexto.articulosPorId[6].articulos_id, 6)
})

test('concepto usa -99, precio documental y nunca actualiza costo', () => {
  const resultado = crear({ datos: datosBase([lineaConcepto(1)]) , articulos: {} })
  const item = resultado.formulario.items[0]
  assert.equal(item.hfsql_articulos_id, -99)
  assert.equal(item.descripcion, 'Flete Zona 5')
  assert.equal(item.precio_costo, 100)
  assert.equal(item.precio_costo_original, 0)
  assert.equal(item.actualizar_costo, false)
})

test('IVA explícito requiere una coincidencia única', () => {
  assert.throws(
    () => crear({ tiposIva: [...tiposIva, { ivaTiposID: 6, alicuota: 21 }] }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError && e.codigo === 'IVA_NO_RESOLUBLE',
  )
})

test('ITC, ICL e IDC de combustible se convierten de total a unitario', () => {
  const datos = datosBase([lineaArticulo(1, 6, {
    extraido: {
      cantidad: '10',
      tributosExtraidos: [tributo('ITC', 120), tributo('IDC', 30)],
    },
  })])
  const item = crear({ datos }).formulario.items[0]
  assert.equal(item.icl_unit, 12)
  assert.equal(item.idc_unit, 3)
  assert.equal(item.importe_icl, 120)
  assert.equal(item.importe_idc, 30)

  datos.lineas[0].extraido.tributosExtraidos[0].codigoObservado = 'ICL'
  assert.equal(crear({ datos }).formulario.items[0].icl_unit, 12)
})

test('no combustible no recibe ICL/IDC, advierte contradicción y admite Impuesto Interno', () => {
  const datos = datosBase([lineaArticulo(1, 6, {
    extraido: {
      cantidad: '5',
      tributosExtraidos: [
        tributo('ITC', 50),
        tributo(null, 25, 'Impuesto Interno'),
      ],
    },
  })])
  const resultado = crear({ articulos: { 6: ficha(6, { es_combustible: false }) }, datos })
  const item = resultado.formulario.items[0]
  assert.equal(item.icl_unit, 0)
  assert.equal(item.idc_unit, 0)
  assert.equal(item.imp_interno_monto, 5)
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'TRIBUTO_INCOMPATIBLE_CON_ARTICULO'))
})

test('tributos globales no se distribuyen y capacidades ausentes generan warnings', () => {
  const datos = datosBase()
  datos.tributosGlobalesExtraidos = [tributo('ITC', 90)]
  datos.totalesExtraidos.tributosTotalesExtraidos = [{
    codigoObservado: 'IDC', descripcionObservada: null, importe: '30',
  }]
  datos.totalesExtraidos.netoNoGravado = '10'
  datos.totalesExtraidos.exento = '5'
  const resultado = crear({ datos })
  const item = resultado.formulario.items[0]
  assert.equal(item.icl_unit, 0)
  assert.equal(item.idc_unit, 0)
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'TRIBUTOS_GLOBALES_NO_DISTRIBUIDOS'))
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'NETO_NO_GRAVADO_NO_REPRESENTADO'))
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'EXENTO_NO_REPRESENTADO'))
})

test('moneda no soportada y documento incompleto son errores bloqueantes', () => {
  const moneda = datosBase()
  moneda.encabezado.moneda = 'USD'
  assert.throws(() => crear({ datos: moneda }), (e) => e.codigo === 'MONEDA_NO_SOPORTADA')

  const pendiente = datosBase()
  pendiente.proveedorResuelto = { estado: 'PENDIENTE', proveedorId: null }
  assert.throws(() => crear({ datos: pendiente }), (e) => e.codigo === 'DOCUMENTO_NO_RESUELTO')

  const articuloPendiente = datosBase()
  articuloPendiente.lineas[0].resolucionArticulo.estado = 'PENDIENTE'
  articuloPendiente.lineas[0].resolucionArticulo.articuloId = null
  assert.throws(
    () => crear({ datos: articuloPendiente }),
    (e) => e.codigo === 'DOCUMENTO_NO_RESUELTO',
  )

  const precioAusente = datosBase()
  precioAusente.lineas[0].extraido.precioUnitarioFinal = null
  assert.throws(
    () => crear({ datos: precioAusente }),
    (e) => e.codigo === 'DATO_DOCUMENTAL_INCOMPLETO',
  )
})

test('ficha SES incompleta y concepto sin descripción son bloqueantes', () => {
  assert.throws(
    () => crear({ articulos: { 6: ficha(6, { es_combustible: null }) } }),
    (e) => e.codigo === 'ARTICULO_SES_INCOMPLETO',
  )
  assert.throws(
    () => crear({ datos: datosBase([lineaConcepto(1, { descripcion: null })]), articulos: {} }),
    (e) => e.codigo === 'CONCEPTO_DOCUMENTAL_INCOMPLETO',
  )
})

test('período fiscal histórico queda pendiente y genera warning', () => {
  const datos = datosBase()
  datos.encabezado.fechaEmision = '2003-08-20'
  datos.encabezado.periodoFiscal = '08/2003'
  const resultado = crear({ datos })
  assert.equal(resultado.formulario.periodoFiscal, '')
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'PERIODO_FISCAL_REQUIERE_OPERADOR'))
})

test('artículos repetidos permanecen separados con uid distinto y costo sin actualizar', () => {
  const datos = datosBase([lineaArticulo(1, 6), lineaArticulo(2, 6)])
  const items = crear({ datos }).formulario.items
  assert.equal(items.length, 2)
  assert.notEqual(items[0]._uid, items[1]._uid)
  assert.ok(items.every((item) => item.hfsql_articulos_id === 6 && !item.actualizar_costo))
})

test('caso sintético Trafigura produce tres combustibles y un concepto', () => {
  const lineas = [
    lineaArticulo(1, 6, { extraido: { cantidad: '100', precioUnitarioFinal: '900', tributosExtraidos: [tributo('ITC', 1200), tributo('IDC', 300)] } }),
    lineaArticulo(2, 3, { extraido: { cantidad: '50', precioUnitarioFinal: '850', tributosExtraidos: [tributo('ICL', 500), tributo('IDC', 100)] } }),
    lineaArticulo(3, 1, { extraido: { cantidad: '25', precioUnitarioFinal: '800', tributosExtraidos: [tributo('ITC', 200), tributo('IDC', 50)] } }),
    lineaConcepto(4, { cantidad: '1', precioUnitarioFinal: '5000', netoLinea: '5000' }),
  ]
  const datos = datosBase(lineas)
  datos.totalesExtraidos.total = '190575'
  const resultado = crear({
    datos,
    articulos: { 1: ficha(1), 3: ficha(3), 6: ficha(6) },
  })
  const items = resultado.formulario.items
  assert.equal(items.length, 4)
  assert.deepEqual(items.slice(0, 3).map((item) => item.hfsql_articulos_id), [6, 3, 1])
  assert.equal(items[3].hfsql_articulos_id, -99)
  assert.deepEqual(items.map((item) => item.precio_costo), [900, 850, 800, 5000])
  assert.deepEqual(items.slice(0, 3).map((item) => item.precio_costo_original), [706, 703, 701])
  assert.deepEqual(items.slice(0, 3).map((item) => [item.icl_unit, item.idc_unit]), [[12, 3], [10, 2], [8, 2]])
  assert.ok(items.every((item) => item.actualizar_costo === false))
  assert.equal(resultado.formulario.totalManual, 190575)
  assert.equal(Object.hasOwn(resultado.formulario, 'actualizarStock'), true)
  assert.equal(resultado.formulario.actualizarStock, false)
})

test('transformación pura no muta inputs congelados', () => {
  const deepFreeze = (valor) => {
    if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
      Object.freeze(valor)
      Object.values(valor).forEach(deepFreeze)
    }
    return valor
  }
  const entradas = deepFreeze({
    documento: { id: 'doc-frozen' },
    datos: datosBase(),
    tiposComprobante: [tipo],
    tiposIva,
    proveedor,
    articulosPorId: { 6: ficha(6) },
  })
  const resultado = crearPrecargaComprobanteDesdeDocumento({
    ...entradas,
    generarUid: () => 'uid-frozen',
    ahora: new Date(2026, 7, 25),
  })
  assert.equal(resultado.documentoId, 'doc-frozen')
  assert.equal(entradas.datos.lineas[0].extraido.precioUnitarioFinal, '100.000000')
})
