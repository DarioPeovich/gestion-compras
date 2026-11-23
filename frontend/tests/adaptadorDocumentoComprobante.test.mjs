import assert from 'node:assert/strict'
import test from 'node:test'

import {
  AdaptadorDocumentoComprobanteError,
  cargarContextoSesDocumento,
  crearPrecargaComprobanteDesdeDocumento,
} from '../src/services/adaptadorDocumentoComprobante.js'
import { diagnosticarPrecargaTributaria } from './helpers/diagnosticoPrecargaTributaria.mjs'
import { decimalDesde } from '../src/utils/decimalDocumentos.js'
import { crearGrupoDescuentos } from '../src/utils/descuentosComercialesAbsorbidos.js'

const tipo = { id: 10, descripcion: 'Factura Compra A', descrip_abrev: 'FacCmp_A' }
const tiposIva = [{ ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' }]
const proveedor = { id: 20, razon_social: 'Proveedor SES', cuit: '30700834979' }
const ficha = (id, overrides = {}) => ({
  articulos_id: id,
  descripcion: `Artículo SES ${id}`,
  cod_barras: `779${id}`,
  cod_proveedor: `P-${id}`,
  cod_ses: String(id),
  pack_cantidad: 6,
  pack_compra: 24,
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
  resolucionCantidad: {
    estado: 'CONFIRMADA',
    cantidadSesPropuesta: null,
    cantidadSesConfirmada: `${(overrides.extraido?.cantidad ?? '10').split('.')[0]}.${((overrides.extraido?.cantidad ?? '10').split('.')[1] ?? '').padEnd(6, '0')}`,
    origen: 'OPERADOR', motivo: null,
  },
  resolucionArticulo: {
    estado: 'RESUELTO',
    articuloId,
    codigoSes: String(articuloId),
    descripcionSes: `Resuelto ${articuloId}`,
    esCombustible: null,
    origenMatch: 'SELECCION_OPERADOR',
  },
  actualizacionArticuloProveedor: {
    actualizarCodigoProveedor:
      overrides.actualizarCodigoProveedor === true,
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

const resolucionEconomicaConfirmada = ({
  precio,
  ajuste = '0.000000',
  impInterno = '0.000000',
  icl,
  idc,
}) => ({
  precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: precio },
  ...(icl == null ? {
    impInterno: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: impInterno },
  } : {
    icl: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: icl },
    idc: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: idc },
  }),
  ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: ajuste },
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

const resolverEstructuralesV2 = (datos) => {
  datos.resolucionesPieFactura = [
    ['NETO_GRAVADO', datos.totalesExtraidos.netoGravado],
    ['NETO_NO_GRAVADO', datos.totalesExtraidos.netoNoGravado],
    ['EXENTO', datos.totalesExtraidos.exento],
    ['IVA_TOTAL', datos.totalesExtraidos.iva],
    ['TOTAL_COMPROBANTE', datos.totalesExtraidos.total],
  ].filter(([, importe]) => importe != null).map(([conceptoEstructural]) => ({
    claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`,
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural,
    tributoSesId: null,
  }))
  return datos
}

// Configuración explícita de destinos tributarios de una empresa (validada por el backend). Los IDs
// son de esta empresa de prueba; el adaptador no les atribuye semántica propia.
const DESTINOS_EMPRESA_A = Object.freeze({
  ICL: { estado: 'CONFIGURADO', tributoSesId: 8, tributosRolesID: 1 },
  IDC: { estado: 'CONFIGURADO', tributoSesId: 9, tributosRolesID: 1 },
  IMP_INTERNO: { estado: 'CONFIGURADO', tributoSesId: 4, tributosRolesID: 1 },
})
const crear = ({ datos = datosBase(), articulos = { 6: ficha(6) }, ...opciones } = {}) => (
  crearPrecargaComprobanteDesdeDocumento({
    destinosTributarios: DESTINOS_EMPRESA_A,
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
  assert.equal(item.pack_cantidad, 6)
  assert.equal(item.pack_compra, 24)
  assert.equal(item.cantidad, 10)
  assert.equal(item.precio_costo, 100)
  assert.equal(item.precio_costo_original, 706)
  assert.equal(item.ajuste_precision_neto, '0.000000')
  assert.equal(item.actualizar_costo, true)
  assert.equal(item.actualizarCodigoProveedor, false)
  assert.equal(item.iva_tipo_id, '5')
  assert.equal(item.importe_iva, 210)
  assert.equal(resultado.formulario.totalManual, 1210)
  assert.equal(resultado.formulario.actualizarStock, false)
  assert.equal(resultado.formulario.sucursalId, '')
  assert.equal(resultado.formulario.depositoId, '')
})

test('cantidad operacional usa exclusivamente la confirmada automática o manual y preserva evidencia', () => {
  for (const [evidencia, propuesta, confirmada, origen, esperado] of [
    ['3', '18.000000', '18.000000', 'EVALUADOR', 18],
    ['0.006', '0.144000', '6.000000', 'OPERADOR', 6],
    ['10', null, '0.500000', 'OPERADOR', 0.5],
  ]) {
    const linea = lineaArticulo(1, 6, { extraido: { cantidad: evidencia } })
    linea.resolucionCantidad = {
      estado: 'CONFIRMADA', cantidadSesPropuesta: propuesta,
      cantidadSesConfirmada: confirmada, origen, motivo: null,
    }
    const original = structuredClone(linea)
    Object.freeze(linea.extraido)
    const item = crear({ datos: datosBase([linea]) }).formulario.items[0]
    assert.equal(item.cantidad, esperado)
    assert.equal(typeof item.cantidad, 'number')
    assert.deepEqual(linea, original)
  }
})

test('rechaza ausencia de resolución, confirmada ausente y propuesta sin confirmar sin fallback OCR', () => {
  for (const resolucion of [
    undefined,
    { estado: 'CONFIRMADA', cantidadSesPropuesta: '18.000000' },
    { estado: 'PROPUESTA', cantidadSesPropuesta: '18.000000', cantidadSesConfirmada: null },
    { estado: 'PROPUESTA', cantidadSesPropuesta: '18.000000', cantidadSesConfirmada: '18.000000' },
  ]) {
    const linea = lineaArticulo(1, 6, { extraido: { cantidad: '10' } })
    if (resolucion === undefined) delete linea.resolucionCantidad
    else linea.resolucionCantidad = resolucion
    assert.throws(() => crear({ datos: datosBase([linea]) }), (e) => (
      e instanceof AdaptadorDocumentoComprobanteError
      && e.codigo === 'CANTIDAD_SES_NO_CONFIRMADA'
      && /Review/.test(e.message)
    ))
    assert.equal(linea.extraido.cantidad, '10')
  }
})

test('rechaza cantidad confirmada cero, negativa, inválida o fuera del contrato canónico', () => {
  for (const valor of [null, '', '0.000000', '-1.000000', 'inválida', 'NaN', 'Infinity',
    '1.0000001', '100000000.000000', '6', 6, ' 6.000000 ', '1e1']) {
    const linea = lineaArticulo(1, 6)
    linea.resolucionCantidad.cantidadSesConfirmada = valor
    assert.throws(() => crear({ datos: datosBase([linea]) }),
      (e) => e.codigo === 'CANTIDAD_SES_NO_CONFIRMADA')
  }
})

test('cantidad resuelta no agrega fallback cuando falta precioUnitarioFinal', () => {
  const linea = lineaArticulo(1, 6, { extraido: { cantidad: '0.006', precioUnitarioFinal: null } })
  linea.resolucionCantidad.cantidadSesConfirmada = '6.000000'
  assert.throws(() => crear({ datos: datosBase([linea]) }),
    (e) => e.codigo === 'DATO_DOCUMENTAL_INCOMPLETO' && /precioUnitarioFinal/.test(e.message))
})

test('transporta literalmente el código documental autorizado sin usar el código de la ficha', () => {
  const datos = datosBase([lineaArticulo(1, 6, {
    extraido: { codigoProveedor: '  Ab-001  ' },
    actualizarCodigoProveedor: true,
  })])
  const resultado = crear({
    datos,
    articulos: { 6: ficha(6, { cod_proveedor: 'CODIGO-MAESTRO' }) },
  })
  const item = resultado.formulario.items[0]

  assert.equal(item.codigoProveedor, '  Ab-001  ')
  assert.equal(item.actualizarCodigoProveedor, true)
  assert.equal(item.cod_proveedor, 'CODIGO-MAESTRO')
})

test('v2 consume resolución económica confirmada y v1 conserva su contrato documental', () => {
  const datosV1 = datosBase([lineaArticulo(1, 6, { extraido: {
    netoLinea: '1000.125000',
    tributosExtraidos: [tributo('ITC', 120), tributo('IDC', 30)],
  } })])
  datosV1.totalesExtraidos.total = '1360.125000'

  const datosV2 = structuredClone(datosV1)
  datosV2.schemaVersion = 'compras_documento_v2'
  datosV2.estructuraColumnasEconomicas = [{
    ordenColumna: 1,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'Total línea',
    semantica: 'IMPORTE_TOTAL_LINEA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: 'Encabezado observado',
  }]
  datosV2.lineas[0].extraido.importeTotalLinea = '999999.99'
  datosV2.lineas[0].extraido.valoresEconomicosObservados = [{
    ordenColumna: 1,
    valorObservado: '999999,99',
    valorDecimal: '999999.99',
  }]
  datosV2.lineas[0].resolucionArticulo.esCombustible = true
  datosV2.lineas[0].resolucionEconomica = resolucionEconomicaConfirmada({
    precio: '100.000000', ajuste: '0.125000', icl: '12.000000', idc: '3.000000',
  })
  resolverEstructuralesV2(datosV2)

  const precargaV1 = crear({ datos: datosV1 })
  const precargaV2 = crear({ datos: datosV2 })
  const camposOperativos = (precarga) => {
    const item = precarga.formulario.items[0]
    return {
      cantidad: item.cantidad,
      precio_costo: item.precio_costo,
      ajuste_precision_neto: item.ajuste_precision_neto,
      iva_tipo_id: item.iva_tipo_id,
      importe_iva: item.importe_iva,
      icl_unit: item.icl_unit,
      idc_unit: item.idc_unit,
      imp_interno_monto: item.imp_interno_monto,
      totalManual: precarga.formulario.totalManual,
    }
  }

  assert.deepEqual(camposOperativos(precargaV2), camposOperativos(precargaV1))
  assert.throws(
    () => crear({ datos: { ...datosV1, schemaVersion: 'compras_documento_v999' } }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError
      && e.codigo === 'SCHEMA_DOCUMENTAL_NO_SOPORTADO',
  )
})

test('v2 no exige precioUnitarioFinal y transporta precios Lincoln desde resolucionEconomica', () => {
  const casos = [
    { articuloId: 526, cantidad: '6.000000', precio: '1885.171667', impInterno: '157.805000' },
    { articuloId: 5072, cantidad: '12.000000', precio: '1033.934167', impInterno: '35.526667' },
    { articuloId: 7035, cantidad: '6.000000', precio: '19.689480', impInterno: '0.354470' },
  ]
  const lineas = casos.map((caso, indice) => {
    const linea = lineaArticulo(indice + 1, caso.articuloId, {
      extraido: { cantidad: indice === 2 ? '0.006' : '1', precioUnitarioFinal: null },
    })
    linea.resolucionCantidad.cantidadSesConfirmada = caso.cantidad
    linea.resolucionArticulo.esCombustible = false
    linea.resolucionEconomica = resolucionEconomicaConfirmada(caso)
    return linea
  })
  const datosV2 = datosBase(lineas)
  datosV2.schemaVersion = 'compras_documento_v2'
  datosV2.estructuraColumnasEconomicas = []
  resolverEstructuralesV2(datosV2)
  const resultado = crear({
    datos: datosV2,
    articulos: Object.fromEntries(casos.map(({ articuloId }) => [
      articuloId,
      ficha(articuloId, { es_combustible: false }),
    ])),
  })

  assert.deepEqual(resultado.formulario.items.map((item) => item.precio_costo), [
    1885.171667, 1033.934167, 19.68948,
  ])
  assert.equal(resultado.formulario.items[0].imp_interno_monto, 157.805)
  assert.deepEqual(resultado.formulario.items.map((item) => item.imp_interno_monto), [
    157.805, 35.526667, 0.35447,
  ])
  assert.equal(datosV2.lineas.every((linea) => linea.extraido.precioUnitarioFinal === null), true)
})

test('v2 rechaza propuesta transitoria o resolución ausente antes de precargar', () => {
  for (const resolucionEconomica of [undefined, {
    precioCosto: { estado: 'PROPUESTA', valorUnitarioSesConfirmado: null },
  }]) {
    const linea = lineaArticulo(1, 6)
    linea.resolucionArticulo.esCombustible = false
    if (resolucionEconomica !== undefined) linea.resolucionEconomica = resolucionEconomica
    const datosV2 = datosBase([linea])
    datosV2.schemaVersion = 'compras_documento_v2'
    datosV2.estructuraColumnasEconomicas = []
    assert.throws(() => crear({ datos: datosV2 }),
      (e) => e.codigo === 'RESOLUCION_ECONOMICA_NO_CONFIRMADA')
  }
})

test('v2 transporta tributos por ID SES y no duplica los ya representados en líneas', () => {
  const linea = lineaArticulo(1, 526, { extraido: { cantidad: '1', precioUnitarioFinal: null } })
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({
    precio: '143724.530000', impInterno: '10987.670000',
  })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.totalesExtraidos.total = '189206.09'
  datos.tributosGlobalesExtraidos = [
    tributo('IMP INTERNOS', '10987.67'),
    tributo('PER. 5329', '4311.74'),
    tributo('PER. CERO', '0'),
  ]
  resolverEstructuralesV2(datos)
  datos.resolucionesPieFactura.push(
    { claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 4, tributosRolesID: 1 },
    { claveConcepto: 'tributosGlobalesExtraidos:1', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 6, tributosRolesID: 2 },
    { claveConcepto: 'tributosGlobalesExtraidos:2', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 5, tributosRolesID: 2 },
  )
  const catalogo = [4, 5, 6].map((id) => ({
    tributosSubTablaID: id,
    tributosTablaID: 2,
    tributoNombre: `Tributo ${id}`,
    tributoNombreAbrev: `T${id}`,
    tributoAfipId: id,
    tributoTablaDescripcion: 'Impuestos',
  }))
  const resultado = crear({
    datos,
    articulos: { 526: ficha(526, { es_combustible: false }) },
    tributos: catalogo,
    tributosRoles: [
      { tributosRolesID: 1, nombre: 'Impuesto' },
      { tributosRolesID: 2, nombre: 'Percepcion' },
    ],
  })

  assert.deepEqual(resultado.formulario.tributosAdicionales.map((item) => ({
    id: item.tributoSesId, rol: item.tributosRolesID, nombreRol: item.rolNombre,
    importe: item.importe,
  })), [
    { id: 6, rol: 2, nombreRol: 'Percepcion', importe: '4311.74' },
    { id: 5, rol: 2, nombreRol: 'Percepcion', importe: '0' },
  ])
  assert.equal(resultado.metadataDocumental.tributosPieResueltos[0].representadoEnLineas, true)
  assert.equal(resultado.formulario.totalManual, 189206.09)
  assert.deepEqual(resultado.formulario.ivaFilas, [{
    _uid: 'iva-documental-0',
    iva_tipo_id: '5',
    alicuota: 21,
    base_imponible: 1000,
    importe_iva: 210,
    _importeEditado: true,
  }])
  assert.equal(resultado.formulario.pieOtros.imp_interno, 10987.67)
  assert.equal(resultado.formulario.pieFiscalOrigen.imp_interno, true)
  assert.equal(resultado.formulario.pieOtros.iibb, 0)
})

test('v2 omite un concepto material sin resolución y bloquea un tributo ajeno al catálogo', () => {
  const linea = lineaArticulo(1, 6)
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.tributosGlobalesExtraidos = [tributo('X', '1')]
  const sinResolver = crear({ datos })
  assert.equal(sinResolver.formulario.tributosAdicionales.length, 0)
  datos.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null, tributoSesId: 99, tributosRolesID: 2,
  })
  assert.throws(() => crear({
    datos,
    tributos: [],
    tributosRoles: [{ tributosRolesID: 2, nombre: 'Percepcion' }],
  }),
    (e) => e.codigo === 'TRIBUTO_SES_NO_REPRESENTABLE')
})

test('v2 omite INFORMACION_ADICIONAL sin generar tributo ni referencia estructural', () => {
  const linea = lineaArticulo(1, 6)
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.tributosGlobalesExtraidos = [tributo('RESUMEN', '25')]
  datos.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0',
    tipoResolucion: 'INFORMACION_ADICIONAL',
    conceptoEstructural: null,
    tributoSesId: null,
    tributosRolesID: null,
  })

  const resultado = crear({ datos })
  assert.equal(resultado.formulario.tributosAdicionales.length, 0)
  assert.equal(resultado.formulario.referenciasEstructurales.some(
    (item) => item.claveConcepto === 'tributosGlobalesExtraidos:0'), false)
  assert.equal(resultado.metadataDocumental.tributosPieResueltos.length, 0)
  assert.deepEqual(resultado.metadataDocumental.resolucionesPieFactura.at(-1),
    datos.resolucionesPieFactura.at(-1))
})

test('v2 exige el total final canónico confirmado y sin competidores', () => {
  const linea = lineaArticulo(1, 6)
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  const total = datos.resolucionesPieFactura.find(
    (item) => item.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  datos.resolucionesPieFactura = datos.resolucionesPieFactura.filter((item) => item !== total)
  assert.throws(() => crear({ datos }),
    (error) => error.codigo === 'TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO')
  datos.resolucionesPieFactura.push(total, {
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null,
  })
  assert.throws(() => crear({ datos }),
    (error) => error.codigo === 'TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO')
})

test('v2 acumula ITC e IDC repetidos y omite resúmenes informativos sin duplicarlos', () => {
  const linea = lineaArticulo(1, 6)
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.tributosGlobalesExtraidos = [
    tributo('ITC A', '9459010.77'),
    tributo('IDC A', '202677.48'),
    tributo('IDC B', '1078105.90'),
    tributo('ITC B', '3308661.92'),
    tributo('RESUMEN ITC IDC', '14048456.08'),
    tributo('RESUMEN IIBB', '2546052.91'),
  ]
  datos.resolucionesPieFactura.push(
    ...[
      [0, 8], [1, 9], [2, 9], [3, 8],
    ].map(([indice, tributoSesId]) => ({
      claveConcepto: `tributosGlobalesExtraidos:${indice}`,
      tipoResolucion: 'TRIBUTO_SES',
      conceptoEstructural: null,
      tributoSesId,
      tributosRolesID: 1,
    })),
    ...[4, 5].map((indice) => ({
      claveConcepto: `tributosGlobalesExtraidos:${indice}`,
      tipoResolucion: 'INFORMACION_ADICIONAL',
      conceptoEstructural: null,
      tributoSesId: null,
      tributosRolesID: null,
    })),
  )
  const catalogo = [8, 9].map((id) => ({
    tributosSubTablaID: id,
    tributosTablaID: 2,
    tributoNombre: `Tributo ${id}`,
    tributoNombreAbrev: `T${id}`,
    tributoAfipId: id,
    tributoTablaDescripcion: 'Impuestos',
  }))

  const resultado = crear({
    datos,
    tributos: catalogo,
    tributosRoles: [{ tributosRolesID: 1, nombre: 'Impuesto' }],
  })
  assert.equal(resultado.formulario.pieOtros.icl, 12767672.69)
  assert.equal(resultado.formulario.pieOtros.idc, 1280783.38)
  assert.equal(resultado.metadataDocumental.tributosPieResueltos.length, 4)
  assert.equal(resultado.formulario.tributosAdicionales.length, 4)
})

test('v2 exige rol para un tributo material y conserva Retención para validación backend', () => {
  const linea = lineaArticulo(1, 6)
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.tributosGlobalesExtraidos = [tributo('X', '1')]
  datos.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0',
    tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null,
    tributoSesId: 6,
  })
  const catalogos = {
    tributos: [{
      tributosSubTablaID: 6, tributosTablaID: 2, tributoNombre: 'Tributo 6',
      tributoNombreAbrev: 'T6', tributoAfipId: 6, tributoTablaDescripcion: 'Impuestos',
    }],
    tributosRoles: [{ tributosRolesID: 3, nombre: 'Retencion' }],
  }
  assert.throws(() => crear({ datos, ...catalogos }),
    (e) => e.codigo === 'ROL_TRIBUTARIO_NO_REPRESENTABLE')

  datos.resolucionesPieFactura.at(-1).tributosRolesID = 3
  const resultado = crear({ datos, ...catalogos })
  assert.equal(resultado.formulario.tributosAdicionales[0].tributosRolesID, 3)
  assert.equal(resultado.formulario.tributosAdicionales[0].rolNombre, 'Retencion')
})

test('deriva por línea ajustes negativo, positivo y cero explícito usando netoLinea observado', () => {
  const datos = datosBase([
    lineaArticulo(1, 6, { extraido: {
      cantidad: '28727', precioUnitarioFinal: '1283.095', netoLinea: '36859461.45',
    } }),
    lineaArticulo(2, 3, { extraido: {
      cantidad: '2', precioUnitarioFinal: '10', netoLinea: '20.125',
    } }),
    lineaArticulo(3, 1, { extraido: {
      cantidad: '1', precioUnitarioFinal: '10', netoLinea: '0',
    } }),
  ])
  const items = crear({ datos, articulos: { 1: ficha(1), 3: ficha(3), 6: ficha(6) } }).formulario.items
  assert.deepEqual(items.map((item) => item.ajuste_precision_neto), [
    '-8.615000', '0.125000', '-10.000000',
  ])
  assert.deepEqual(items.map((item) => item.cantidad), [28727, 2, 1])
  assert.deepEqual(items.map((item) => item.precio_costo), [1283.095, 10, 10])
})

test('ausencia de netoLinea produce cero y no distribuye diferencia de cabecera', () => {
  const datos = datosBase([
    lineaArticulo(1, 6, { extraido: {
      cantidad: '2', precioUnitarioFinal: '10', netoLinea: '20.125',
    } }),
    lineaArticulo(2, 3, { extraido: {
      cantidad: '3', precioUnitarioFinal: '7', netoLinea: null,
    } }),
    lineaArticulo(3, 1, { extraido: {
      cantidad: '4', precioUnitarioFinal: '8', netoLinea: undefined,
    } }),
  ])
  datos.totalesExtraidos.total = '999999.99'
  const items = crear({ datos, articulos: { 1: ficha(1), 3: ficha(3), 6: ficha(6) } }).formulario.items
  assert.deepEqual(items.map((item) => item.ajuste_precision_neto), [
    '0.125000', '0.000000', '0.000000',
  ])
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
  assert.equal(item.cantidad, 10)
  assert.equal(item.pack_cantidad, null)
  assert.equal(item.pack_compra, null)
  assert.equal(item.descripcion, 'Flete Zona 5')
  assert.equal(item.precio_costo, 100)
  assert.equal(item.precio_costo_original, 0)
  assert.equal(item.actualizar_costo, false)
})

test('concepto sin precio deriva representación operativa exacta desde cantidad y neto', () => {
  const resultado = crear({
    datos: datosBase([lineaConcepto(1, {
      unidad: 'KM', cantidad: '45772.000', precioUnitarioFinal: null,
      netoLinea: '2764628.80', ivaAlicuota: '21.00', ivaImporte: '580572.05',
    })]),
    articulos: {},
  })
  const item = resultado.formulario.items[0]

  assert.equal(item.hfsql_articulos_id, -99)
  assert.equal(item.cantidad, 45772)
  assert.equal(item.precio_costo, 60.4)
  assert.equal(item.ajuste_precision_neto, '0.000000')
  assert.equal(item.actualizar_costo, false)
  assert.equal(
    decimalDesde(item.cantidad).times(item.precio_costo).plus(item.ajuste_precision_neto).toFixed(2),
    '2764628.80',
  )
})

test('concepto sin precio conserva neto con ajuste cuando la división no es exacta a seis decimales', () => {
  const resultado = crear({
    datos: datosBase([lineaConcepto(1, {
      cantidad: '3.000', precioUnitarioFinal: null, netoLinea: '10.00',
    })]),
    articulos: {},
  })
  const item = resultado.formulario.items[0]

  assert.equal(item.precio_costo, 3.333333)
  assert.equal(item.ajuste_precision_neto, '0.000001')
  assert.equal(
    decimalDesde(item.cantidad).times(item.precio_costo).plus(item.ajuste_precision_neto).toFixed(6),
    '10.000000',
  )
})

const resolucionConceptoV2 = () => ({
  precioCosto: {
    estado: 'CONFIRMADA', valorUnitarioDocumental: '2081.640000',
    valorUnitarioSesPropuesto: '2081.640000', valorUnitarioSesConfirmado: '2081.640000',
    origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
  },
  ajustePrecisionNeto: {
    estado: 'CONFIRMADA', netoDocumental: '2081.640000',
    valorPropuesto: '0.000000', valorConfirmado: '0.000000',
    origen: 'EVALUADOR', motivo: null,
  },
  iva: {
    estado: 'CONFIRMADA', importeDocumental: '437.140000',
    alicuotaPropuesta: '21.000000', alicuotaConfirmada: '21.000000',
    ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
  },
})

const datosConceptoBaidistV2 = () => {
  const linea = lineaConcepto(1, {
    cantidad: '1', precioUnitarioLista: '2081.64', precioUnitarioFinal: null,
    netoLinea: null, ivaAlicuota: null, ivaImporte: '437.14', importeTotalLinea: '2518.78',
  })
  linea.resolucionEconomica = resolucionConceptoV2()
  const datos = datosBase([linea])
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: '2081.64', importe: '437.14' }]
  datos.totalesExtraidos = {
    netoGravado: '2081.64', netoNoGravado: null, exento: null,
    iva: '437.14', tributosTotalesExtraidos: [], total: '2518.78',
  }
  return resolverEstructuralesV2(datos)
}

test('concepto V2 consume precio, ajuste e IVA confirmados sin exigir precioUnitarioFinal', () => {
  const resultado = crear({ datos: datosConceptoBaidistV2(), articulos: {} })
  const item = resultado.formulario.items[0]
  assert.equal(item.hfsql_articulos_id, -99)
  assert.equal(item.cantidad, 1)
  assert.equal(item.precio_costo, 2081.64)
  assert.equal(item.ajuste_precision_neto, '0.000000')
  assert.equal(item.iva_tipo_id, '5')
  assert.equal(item.alicuota_iva, 21)
  assert.equal(item.actualizar_costo, false)
})

test('concepto con resolución V2 incompleta falla sin activar fallback legacy', () => {
  const datos = datosConceptoBaidistV2()
  datos.lineas[0].extraido.precioUnitarioFinal = '999.00'
  delete datos.lineas[0].resolucionEconomica.iva
  assert.throws(
    () => crear({ datos, articulos: {} }),
    (error) => error.codigo === 'RESOLUCION_ECONOMICA_NO_CONFIRMADA',
  )
})

test('concepto sin precio ni neto utilizable mantiene error documental', () => {
  assert.throws(
    () => crear({
      datos: datosBase([lineaConcepto(1, {
        precioUnitarioFinal: null, netoLinea: null,
      })]),
      articulos: {},
    }),
    (e) => e.codigo === 'DATO_DOCUMENTAL_INCOMPLETO' && /precioUnitarioFinal/.test(e.message),
  )
})

test('concepto sin precio no admite cantidad cero para derivar desde neto', () => {
  assert.throws(
    () => crear({
      datos: datosBase([lineaConcepto(1, {
        cantidad: '0', precioUnitarioFinal: null, netoLinea: '10.00',
      })]),
      articulos: {},
    }),
    (e) => e.codigo === 'DATO_DOCUMENTAL_INVALIDO' && /cantidad/.test(e.message),
  )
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

test('OCR v2 Trafigura transporta unitarios derivados de TOTAL_LINEA y reconstruye los importes', () => {
  const linea = lineaArticulo(1, 6, {
    extraido: {
      cantidad: '7005.000',
      precioUnitarioFinal: '1409.687',
      netoLinea: '9874857.44',
      tributosExtraidos: [tributo('ITC', '1854370.61'), tributo('IDC', '211354.86')],
    },
  })
  linea.resolucionArticulo.esCombustible = true
  linea.resolucionEconomica = resolucionEconomicaConfirmada({
    precio: '1409.687000',
    ajuste: '0.005000',
    icl: '264.721001',
    idc: '30.172000',
  })
  const datos = resolverEstructuralesV2(datosBase([linea]))
  datos.schemaVersion = 'compras_documento_v2'

  const item = crear({ datos }).formulario.items[0]

  assert.equal(item.cantidad, 7005)
  assert.equal(item.icl_unit, 264.721001)
  assert.equal(item.idc_unit, 30.172)
  assert.equal(item.importe_icl, 1854370.612)
  assert.equal(item.importe_idc, 211354.86)
  assert.equal(item.importe_imp_interno, 2065725.472)
  assert.notEqual(item.importe_icl, 12989866123.05)
  assert.notEqual(item.importe_idc, 1480540794.3)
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

test('percepción IIBB global inequívoca se traslada al pie sin alterar items ni otros impuestos', () => {
  const datos = datosBase()
  datos.tributosGlobalesExtraidos = [{
    codigoObservado: 'PERC IIBB BA COMB',
    descripcionObservada: 'Percepción de Ingresos Brutos',
    baseImponible: null,
    alicuota: '3.4',
    importe: '2546052.91',
  }]
  datos.totalesExtraidos.tributosTotalesExtraidos = [{
    codigoObservado: null,
    descripcionObservada: 'Importe total de ingresos brutos',
    importe: '2546052.91',
  }]
  const congelados = structuredClone(datos)
  Object.freeze(datos.tributosGlobalesExtraidos[0])
  Object.freeze(datos.tributosGlobalesExtraidos)

  const resultado = crear({ datos })

  assert.deepEqual(resultado.formulario.pieOtros, { iibb: 2546052.91, munic: 0 })
  assert.equal(resultado.formulario.items[0].precio_costo, 100)
  assert.equal(resultado.formulario.items[0].precio_costo_original, 706)
  assert.equal(resultado.formulario.items[0].icl_unit, 0)
  assert.equal(resultado.formulario.items[0].idc_unit, 0)
  assert.equal(resultado.formulario.items[0].imp_interno_monto, 0)
  assert.deepEqual(datos, congelados)
})

test('suma múltiples IIBB detalladas, evita duplicar el total y conserva cero sin clasificación', () => {
  const datos = datosBase()
  datos.tributosGlobalesExtraidos = [
    tributo('PERC IIBB', 100),
    tributo(null, 50, 'Percepción Ingresos Brutos'),
  ]
  datos.totalesExtraidos.tributosTotalesExtraidos = [{
    codigoObservado: null, descripcionObservada: 'Importe total de ingresos brutos', importe: '150',
  }]
  assert.deepEqual(crear({ datos }).formulario.pieOtros, { iibb: 150, munic: 0 })
  const soloTotal = datosBase()
  soloTotal.totalesExtraidos.tributosTotalesExtraidos = [{
    codigoObservado: null, descripcionObservada: 'Importe total de ingresos brutos', importe: '75',
  }]
  assert.deepEqual(crear({ datos: soloTotal }).formulario.pieOtros, { iibb: 75, munic: 0 })
  assert.deepEqual(crear().formulario.pieOtros, { iibb: 0, munic: 0 })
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

test('período fiscal histórico válido se conserva para el documento', () => {
  const datos = datosBase()
  datos.encabezado.fechaEmision = '2003-08-20'
  datos.encabezado.periodoFiscal = '08/2003'
  const resultado = crear({ datos })
  assert.equal(resultado.formulario.periodoFiscal, '08/2003')
  assert.ok(!resultado.advertencias.some((w) => w.codigo === 'PERIODO_FISCAL_REQUIERE_OPERADOR'))
})

test('Lincoln deriva 06/2026 sin persistirlo en el documento ni requerir operador', () => {
  const datos = datosBase()
  datos.encabezado.fechaEmision = '2026-06-11'
  datos.encabezado.periodoFiscal = null
  const resultado = crear({ datos, ahora: new Date(2026, 8, 12) })
  assert.equal(resultado.formulario.periodoFiscal, '06/2026')
  assert.equal(datos.encabezado.periodoFiscal, null)
  assert.ok(!resultado.advertencias.some((w) => w.codigo === 'PERIODO_FISCAL_REQUIERE_OPERADOR'))
})

test('fecha y período ausentes todavía requieren intervención del operador', () => {
  const datos = datosBase()
  datos.encabezado.fechaEmision = null
  datos.encabezado.periodoFiscal = null
  const resultado = crear({ datos })
  assert.equal(resultado.formulario.periodoFiscal, '')
  assert.ok(resultado.advertencias.some((w) => w.codigo === 'PERIODO_FISCAL_REQUIERE_OPERADOR'))
})

test('artículos repetidos permanecen separados con uid distinto y sólo una línea actualiza el costo', () => {
  const datos = datosBase([lineaArticulo(1, 6), lineaArticulo(2, 6)])
  const items = crear({ datos }).formulario.items
  assert.equal(items.length, 2)
  assert.notEqual(items[0]._uid, items[1]._uid)
  assert.ok(items.every((item) => item.hfsql_articulos_id === 6))
  assert.deepEqual(items.map((item) => item.actualizar_costo), [true, false])
  assert.deepEqual(items.map((item) => item.importe_linea), [1000, 1000])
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
  assert.deepEqual(items.map((item) => item.actualizar_costo), [true, true, true, false])
  assert.equal(resultado.formulario.totalManual, 190575)
  assert.equal(Object.hasOwn(resultado.formulario, 'actualizarStock'), true)
  assert.equal(resultado.formulario.actualizarStock, false)
})

test('diagnóstico Trafigura descompone exactamente la diferencia residual sin cambiar redondeos', () => {
  const lineas = [
    lineaConcepto(1, {
      unidad: 'KM', cantidad: '45772.000', precioUnitarioFinal: '60.400',
      netoLinea: '2764628.80', ivaImporte: '580572.05',
      tributosExtraidos: [tributo('ITC', 0), tributo('IDC', 0)],
    }),
    lineaArticulo(2, 6, { extraido: {
      cantidad: '7005.000', precioUnitarioFinal: '1409.687', netoLinea: '9874857.44',
      ivaImporte: '2073720.06', tributosExtraidos: [tributo('ITC', 1854370.61), tributo('IDC', 211354.86)],
    } }),
    lineaArticulo(3, 3, { extraido: {
      cantidad: '28727.000', precioUnitarioFinal: '1283.095', netoLinea: '36859461.45',
      ivaImporte: '7740486.90', tributosExtraidos: [tributo('ITC', 7604640.17), tributo('IDC', 866751.04)],
    } }),
    lineaArticulo(4, 1, { extraido: {
      cantidad: '10040.000', precioUnitarioFinal: '1129.134', netoLinea: '11336505.36',
      ivaImporte: '2380666.13', tributosExtraidos: [tributo('ITC', 3308661.92), tributo('IDC', 202677.48)],
    } }),
  ]
  const datos = datosBase(lineas)
  datos.ivaExtraido = [{ alicuota: '21.000', baseImponible: null, importe: '12775445.14' }]
  datos.tributosGlobalesExtraidos = [{
    codigoObservado: 'PERC IIBB BA COMB',
    descripcionObservada: 'Percepcion de Ingresos Burtos - Buenos Aires Combustibles',
    baseImponible: null,
    alicuota: '3.400',
    importe: '2546052.91',
  }]
  datos.totalesExtraidos = {
    netoGravado: '60835453.04', netoNoGravado: '0.00', exento: '0.00',
    iva: '12775445.14', total: '90205407.17',
    tributosTotalesExtraidos: [{
      codigoObservado: null,
      descripcionObservada: 'Importe total de ingresos brutos',
      importe: '2546052.91',
    }],
  }
  const dto = crear({
    datos,
    articulos: { 6: ficha(6), 3: ficha(3), 1: ficha(1) },
  })
  const diagnostico = diagnosticarPrecargaTributaria({ datos, dto })

  assert.deepEqual(diagnostico, {
    neto: { documental: 60835453.04, calculado: 60835461.66, diferencia: -8.62 },
    iva: { documental: 12775445.14, calculado: 12775446.949, diferencia: -1.809 },
    icl: { documental: 12767672.7, calculado: 12767672.692, diferencia: 0.008 },
    idc: { documental: 1280783.38, calculado: 1280783.384, diferencia: -0.004 },
    impuestoInterno: { documental: 14048456.08, calculado: 14048456.076, diferencia: 0.004 },
    percepcionIibb: { documental: 2546052.91, calculado: 2546052.91, diferencia: 0 },
    percepcionMunicipal: { documental: 0, calculado: 0, diferencia: 0 },
    total: { documental: 90205407.17, calculado: 90205417.595, diferencia: -10.425 },
  })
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

const tiposIvaMixtos = [
  { ivaTiposID: 3, alicuota: 0, descripcion: 'Exento' },
  { ivaTiposID: 4, alicuota: 10.5, descripcion: 'IVA 10,5%' },
  { ivaTiposID: 5, alicuota: 21, descripcion: 'IVA 21%' },
]

const lineaV2SinTasa = (numeroLinea, articuloId) => {
  const linea = lineaArticulo(numeroLinea, articuloId, {
    extraido: { ivaAlicuota: null, ivaImporte: null },
  })
  linea.resolucionArticulo.esCombustible = false
  linea.resolucionEconomica = resolucionEconomicaConfirmada({ precio: '100.000000' })
  return linea
}

const datosV2IvaSinTasa = ({ lineas, ivaExtraido, netoGravado = '1000.00', iva = '210.00', total = '1210.00' }) => {
  const datos = datosBase(lineas)
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.ivaExtraido = ivaExtraido
  datos.totalesExtraidos = { ...datos.totalesExtraidos, netoGravado, iva, total }
  return resolverEstructuralesV2(datos)
}

test('IVA documental con alícuota impresa conserva el comportamiento actual', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 7)],
    ivaExtraido: [{ alicuota: '21.00', baseImponible: '1000.00', importe: '210.00' }],
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: { 7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }) },
  })

  assert.equal(resultado.formulario.items[0].alicuota_iva, 10.5)
  assert.deepEqual(resultado.formulario.ivaFilas, [{
    _uid: 'iva-documental-0', iva_tipo_id: '5', alicuota: 21,
    base_imponible: 1000, importe_iva: 210, _importeEditado: true,
  }])
})

test('IVA documental sin alícuota usa la única alícuota SES de los renglones y conserva importe y base', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 6), lineaV2SinTasa(2, 7)],
    ivaExtraido: [{ alicuota: null, baseImponible: '1999.00', importe: '419.79' }],
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: {
      6: ficha(6, { es_combustible: false }),
      7: ficha(7, { es_combustible: false }),
    },
  })

  assert.deepEqual(resultado.formulario.ivaFilas, [{
    _uid: 'iva-documental-0', iva_tipo_id: '5', alicuota: 21,
    base_imponible: 1999, importe_iva: 419.79, _importeEditado: true,
  }])
  assert.equal(resultado.formulario.pieFiscalOrigen.iva, true)
  assert.equal(datos.ivaExtraido[0].alicuota, null)
})

test('IVA documental sin alícuota con renglones de alícuotas distintas no se infiere', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 6), lineaV2SinTasa(2, 7)],
    ivaExtraido: [{ alicuota: null, baseImponible: null, importe: '315.00' }],
  })
  assert.throws(
    () => crear({
      datos,
      tiposIva: tiposIvaMixtos,
      articulos: {
        6: ficha(6, { es_combustible: false }),
        7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }),
      },
    }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError
      && e.codigo === 'IVA_ALICUOTA_NO_DETERMINABLE'
      && e.detalle.alicuotasRenglones.length === 2,
  )
})

test('IVA documental sin alícuota y sin renglones gravados que la determinen no se inventa', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 6)],
    ivaExtraido: [{ alicuota: null, baseImponible: null, importe: '210.00' }],
  })
  assert.throws(
    () => crear({
      datos,
      tiposIva: tiposIvaMixtos,
      articulos: { 6: ficha(6, { es_combustible: false, IvaTiposID: 3, alicuota_iva: 0 }) },
    }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError && e.codigo === 'IVA_ALICUOTA_NO_DETERMINABLE',
  )
})

test('varias filas IVA documentales con una sin alícuota no se completan desde los renglones', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 6)],
    ivaExtraido: [
      { alicuota: '21.00', baseImponible: '1000.00', importe: '210.00' },
      { alicuota: null, baseImponible: null, importe: '0.00' },
    ],
  })
  assert.throws(
    () => crear({ datos, tiposIva: tiposIvaMixtos, articulos: { 6: ficha(6, { es_combustible: false }) } }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError
      && e.codigo === 'DATO_DOCUMENTAL_INCOMPLETO'
      && e.message === 'ivaExtraido[1].alicuota no está informado',
  )
})

test('Nanni: una fila IVA cero sin base no duplica el neto gravado confirmado', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 7)],
    ivaExtraido: [
      { alicuota: '21.00', baseImponible: '221323.54', importe: '46477.94' },
      { alicuota: '10.50', baseImponible: null, importe: '0.00' },
    ],
    netoGravado: '221323.54',
    iva: '46477.94',
    total: '1094194.36',
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: { 7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }) },
  })

  assert.deepEqual(resultado.formulario.ivaFilas, [
    {
      _uid: 'iva-documental-0', iva_tipo_id: '5', alicuota: 21,
      base_imponible: 221323.54, importe_iva: 46477.94, _importeEditado: true,
    },
    {
      _uid: 'iva-documental-1', iva_tipo_id: '4', alicuota: 10.5,
      base_imponible: 0, importe_iva: 0, _importeEditado: true,
    },
  ])
  assert.equal(
    resultado.formulario.ivaFilas.reduce((total, fila) => total + fila.base_imponible, 0),
    221323.54,
  )
})

test('Nanni: una fila IVA cero descarta una base OCR contradictoria', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 7)],
    ivaExtraido: [
      { alicuota: '21.00', baseImponible: null, importe: '46477.94' },
      { alicuota: '10.50', baseImponible: '221323.54', importe: '0.00' },
    ],
    netoGravado: '221323.54',
    iva: '46477.94',
    total: '1094194.36',
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: { 7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }) },
  })

  assert.deepEqual(resultado.formulario.ivaFilas.map((fila) => fila.base_imponible), [221323.54, 0])
})

test('Nanni: la única fila IVA material sin base usa el neto aunque exista otra fila en cero', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 7)],
    ivaExtraido: [
      { alicuota: '21.00', baseImponible: null, importe: '46477.94' },
      { alicuota: '10.50', baseImponible: null, importe: '0.00' },
    ],
    netoGravado: '221323.54',
    iva: '46477.94',
    total: '1094194.36',
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: { 7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }) },
  })

  assert.deepEqual(resultado.formulario.ivaFilas.map((fila) => fila.base_imponible), [221323.54, 0])
})

test('varias filas IVA no inventan la base faltante de una fila material', () => {
  const datos = datosV2IvaSinTasa({
    lineas: [lineaV2SinTasa(1, 7)],
    ivaExtraido: [
      { alicuota: '21.00', baseImponible: '1000.00', importe: '210.00' },
      { alicuota: '10.50', baseImponible: null, importe: '10.50' },
    ],
  })

  assert.throws(
    () => crear({
      datos,
      tiposIva: tiposIvaMixtos,
      articulos: { 7: ficha(7, { es_combustible: false, IvaTiposID: 4, alicuota_iva: 10.5 }) },
    }),
    (e) => e instanceof AdaptadorDocumentoComprobanteError
      && e.codigo === 'IVA_BASE_NO_DETERMINABLE',
  )
})

test('Lincoln: IVA INSCRIPTO sin tasa impresa con 11 artículos SES 21% conserva 28115.20', () => {
  const ids = [526, 522, 5004, 5015, 5343, 13379, 6881, 4973, 5072, 7035, 13319]
  const datos = datosV2IvaSinTasa({
    lineas: ids.map((id, indice) => lineaV2SinTasa(indice + 1, id)),
    ivaExtraido: [{ importe: '28115.20', alicuota: null, baseImponible: null }],
    netoGravado: '133801.88',
    iva: '28115.20',
    total: '175568.63',
  })
  const resultado = crear({
    datos,
    tiposIva: tiposIvaMixtos,
    articulos: Object.fromEntries(ids.map((id) => [id, ficha(id, { es_combustible: false })])),
  })

  assert.deepEqual(resultado.formulario.ivaFilas, [{
    _uid: 'iva-documental-0', iva_tipo_id: '5', alicuota: 21,
    base_imponible: 133801.88, importe_iva: 28115.2, _importeEditado: true,
  }])
  assert.equal(datos.ivaExtraido[0].alicuota, null)
})

const actualizaciones = (items) => items.map((item) => item.actualizar_costo)

test('artículos repetidos con el mismo precio marcan sólo la primera línea y todas participan en importes', () => {
  const datos = datosBase([
    lineaArticulo(1, 6),
    lineaArticulo(2, 6, { extraido: { cantidad: '4.000', netoLinea: '400.00' } }),
  ])
  const items = crear({ datos }).formulario.items
  assert.deepEqual(actualizaciones(items), [true, false])
  assert.deepEqual(items.map((item) => item.cantidad), [10, 4])
  assert.deepEqual(items.map((item) => item.precio_costo), [100, 100])
  assert.deepEqual(items.map((item) => item.importe_linea), [1000, 400])
})

test('línea gratuita o de costo cero no se marca y no impide marcar la línea con costo', () => {
  const gratuita = lineaArticulo(1, 6, { extraido: { precioUnitarioFinal: '0.000000', netoLinea: '0.00' } })
  const pagada = lineaArticulo(2, 6)
  const items = crear({ datos: datosBase([gratuita, pagada]) }).formulario.items
  assert.deepEqual(actualizaciones(items), [false, true])
  assert.deepEqual(items.map((item) => item.cantidad), [10, 10])
  assert.deepEqual(items.map((item) => item.importe_linea), [0, 1000])
})

test('un artículo con un único costo cero queda sin marcar', () => {
  const gratuita = lineaArticulo(1, 6, { extraido: { precioUnitarioFinal: '0.000000', netoLinea: '0.00' } })
  const items = crear({ datos: datosBase([gratuita]) }).formulario.items
  assert.deepEqual(actualizaciones(items), [false])
})

test('un costo promocional inferior al 10 % del mayor queda excluido y se marca la línea normal', () => {
  const promocional = lineaArticulo(1, 6, { extraido: { precioUnitarioFinal: '5.000000', netoLinea: '50.00' } })
  const normal = lineaArticulo(2, 6)
  const items = crear({ datos: datosBase([promocional, normal]) }).formulario.items
  assert.deepEqual(actualizaciones(items), [false, true])
  assert.deepEqual(items.map((item) => item.precio_costo), [5, 100])
})

test('precios distintos y plausibles para un mismo artículo no se resuelven automáticamente', () => {
  const caro = lineaArticulo(1, 6)
  const barato = lineaArticulo(2, 6, { extraido: { precioUnitarioFinal: '80.000000', netoLinea: '800.00' } })
  const items = crear({ datos: datosBase([caro, barato]) }).formulario.items
  assert.deepEqual(actualizaciones(items), [false, false])
})

test('el concepto nunca marca costo y los artículos distintos se evalúan por separado', () => {
  const datos = datosBase([lineaArticulo(1, 6), lineaConcepto(2), lineaArticulo(3, 3)])
  const items = crear({ datos, articulos: { 3: ficha(3), 6: ficha(6) } }).formulario.items
  assert.deepEqual(items.map((item) => item.hfsql_articulos_id), [6, -99, 3])
  assert.deepEqual(actualizaciones(items), [true, false, true])
})

test('la marca inicial no modifica el precio de costo confirmado por Review', () => {
  const items = crear({ datos: datosBase([lineaArticulo(1, 6)]) }).formulario.items
  assert.equal(items[0].precio_costo, 100)
  assert.equal(items[0].ajuste_precision_neto, '0.000000')
  assert.equal(items[0].actualizar_costo, true)
})

// ── Descuentos comerciales asociados a un artículo (agrupaciones confirmadas) ─────────────
const PARES_DESCUENTO = [
  { cantidad: '6.000', bruto: '7376.34', descuento: '-1069.56', unitario: '1051.130000' },
  { cantidad: '6.000', bruto: '7376.34', descuento: '-1069.56', unitario: '1051.130000' },
  { cantidad: '6.000', bruto: '7376.28', descuento: '-1069.56', unitario: '1051.120000' },
  { cantidad: '6.000', bruto: '7376.34', descuento: '-1069.56', unitario: '1051.130000' },
  { cantidad: '6.000', bruto: '7376.34', descuento: '-1069.56', unitario: '1051.130000' },
  { cantidad: '6.000', bruto: '7376.28', descuento: '-1069.56', unitario: '1051.120000' },
  { cantidad: '10.000', bruto: '7709.30', descuento: '-886.60', unitario: '682.270000' },
  { cantidad: '36.000', bruto: '22916.16', descuento: '-2979.00', unitario: '553.810000' },
]

const datosConDescuentosAsociados = (pares = PARES_DESCUENTO) => {
  const lineas = pares.flatMap((par, indice) => {
    const articulo = lineaArticulo(indice * 2 + 1, indice + 1, { extraido: {
      cantidad: par.cantidad, precioUnitarioFinal: null, netoLinea: par.bruto,
      ivaAlicuota: '21.00', ivaImporte: null,
    } })
    articulo.resolucionEconomica = resolucionEconomicaConfirmada({ precio: par.unitario })
    const concepto = lineaConcepto(indice * 2 + 2, {
      cantidad: null, precioUnitarioFinal: null, netoLinea: par.descuento,
      ivaAlicuota: '21.00', ivaImporte: null,
    })
    return [articulo, concepto]
  })
  const datos = datosBase(lineas)
  datos.schemaVersion = 'compras_documento_v2'
  datos.estructuraColumnasEconomicas = []
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: '64600.42', importe: '13566.07' }]
  datos.totalesExtraidos = {
    netoGravado: '64600.42', netoNoGravado: null, exento: null,
    iva: '13566.07', tributosTotalesExtraidos: [], total: '78166.49',
  }
  resolverEstructuralesV2(datos)
  datos.interpretacionDescuentosConfirmada = {
    version: 1,
    grupos: pares.map((_, indice) => crearGrupoDescuentos(datos, indice * 2 + 1, [indice * 2 + 2], 'IA')),
  }
  return datos
}
const fichasNoCombustibles = (cantidad = 8) => Object.fromEntries(
  Array.from({ length: cantidad }, (_, indice) => [indice + 1, ficha(indice + 1, { es_combustible: false })]),
)

test('16 renglones con 8 descuentos asociados producen 8 ítems sin CONCEPTO', () => {
  const datos = datosConDescuentosAsociados()
  const copia = structuredClone(datos)
  const precarga = crear({ datos, articulos: fichasNoCombustibles() })
  const items = precarga.formulario.items

  assert.equal(datos.lineas.length, 16)
  assert.deepEqual(datos, copia)
  assert.equal(items.length, 8)
  assert.ok(items.every((item) => item.hfsql_articulos_id !== -99))
  assert.deepEqual(items.map((item) => item.hfsql_articulos_id), [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual(precarga.metadataDocumental.renglonesAbsorbidos, [2, 4, 6, 8, 10, 12, 14, 16])
  assert.equal(Object.keys(precarga.metadataDocumental.unidadesPorLinea).length, 16)
  // El precio de costo proviene de la resolución económica confirmada (evaluador SES).
  assert.deepEqual(
    items.map((item) => item.precio_costo),
    PARES_DESCUENTO.map((par) => Number(par.unitario)),
  )
  assert.ok(items.every((item) => item.ajuste_precision_neto === '0.000000'))
  const suma = items.reduce((total, item) => total.plus(item.importe_linea), decimalDesde(0))
  assert.equal(suma.toFixed(2), '64600.42')
  assert.equal(items[0].importe_linea, 6306.78)
  assert.equal(items[0].actualizar_costo, true)
})

test('una asociación obsoleta no excluye el descuento y exige resolver el concepto', () => {
  const datos = datosConDescuentosAsociados()
  datos.lineas[1].extraido.netoLinea = '-1000.00'
  assert.throws(() => crear({ datos, articulos: fichasNoCombustibles() }))
})

test('un costo cero por bonificación total conserva el ítem y no marca actualizar costo', () => {
  const datos = datosConDescuentosAsociados([
    { cantidad: '6.000', bruto: '7376.34', descuento: '-7376.34', unitario: '0.000000' },
  ])
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: '0.00', importe: '0.00' }]
  datos.totalesExtraidos = {
    netoGravado: '0.00', netoNoGravado: null, exento: null,
    iva: '0.00', tributosTotalesExtraidos: [], total: '0.00',
  }
  resolverEstructuralesV2(datos)
  const items = crear({ datos, articulos: fichasNoCombustibles(1) }).formulario.items
  assert.equal(items.length, 1)
  assert.equal(items[0].cantidad, 6)
  assert.equal(items[0].precio_costo, 0)
  assert.equal(items[0].importe_linea, 0)
  assert.equal(items[0].actualizar_costo, false)
})

test('sin relación confirmada el documento se adapta exactamente como antes', () => {
  const datos = datosConDescuentosAsociados()
  delete datos.interpretacionDescuentosConfirmada
  for (const linea of datos.lineas.filter((l) => l.tipoLinea === 'CONCEPTO')) {
    linea.extraido.cantidad = '1.000'
    linea.extraido.precioUnitarioFinal = '0.000000'
    linea.extraido.netoLinea = '0.00'
  }
  const precarga = crear({ datos, articulos: fichasNoCombustibles() })
  assert.equal(precarga.formulario.items.length, 16)
  assert.deepEqual(precarga.metadataDocumental.renglonesAbsorbidos, [])
})

// ── PackCompra confirmado: camino normal y CONTINGENCIA ─────────────────────────────────────────────
const conDecisionPack = (decision) => {
  const linea = lineaArticulo(1, 6)
  linea.actualizacionArticuloProveedor = { actualizarCodigoProveedor: false, ...decision }
  return datosBase([linea])
}
const comoContingencia = (datos) => resolverEstructuralesV2({
  ...datos,
  schemaVersion: 'compras_documento_v2',
  resultadoRevision: { version: 1, estado: 'CONTINGENCIA', confirmadoPorOperador: true, motivosContingencia: [] },
})
const itemsPrecarga = (datos, articulos) => crear({ datos, articulos }).formulario.items

test('PackCompra: la corrección confirmada en Review viaja y no la pisa el valor recuperado de HFSQL', () => {
  const datos = conDecisionPack({ usarPackCompra: true, packCompra: '12.000000', actualizarPackCompra: true })
  const [item] = itemsPrecarga(datos, { 6: ficha(6, { pack_compra: 6, relacion_existe: true }) })
  assert.equal(item.packCompra, 12)
  assert.equal(item.actualizarPackCompra, true)
  assert.equal(item.packCompraMaestro, 6)
  assert.equal(item.pack_compra, 6)
})

test('PackCompra: relación existente sin corrección conserva el valor y no pide actualizar', () => {
  const [item] = itemsPrecarga(datosBase(), { 6: ficha(6, { pack_compra: 6, relacion_existe: true }) })
  assert.equal(item.packCompra, 6)
  assert.equal(item.actualizarPackCompra, false)
})

test('PackCompra: sin relación ni decisión queda PENDIENTE (no se propone 1) y no escribe', () => {
  for (const f of [
    { pack_compra: null, relacion_existe: false },
    { pack_compra: 0, relacion_existe: true },
    { pack_compra: '', relacion_existe: true },
  ]) {
    const [item] = itemsPrecarga(datosBase(), { 6: ficha(6, f) })
    assert.equal(item.packCompra, null)
    assert.equal(item.packCompraModo, null)
    assert.equal(item.actualizarPackCompra, false)
    assert.equal(item.packCompraMaestro, null)
  }
})

test('PackCompra: decisión confirmada sin relación existente (6) escribe aunque el flag histórico sea false', () => {
  for (const flag of [false, true]) {
    const datos = conDecisionPack({ usarPackCompra: true, packCompra: '6.000000', actualizarPackCompra: flag })
    const [item] = itemsPrecarga(datos, { 6: ficha(6, { pack_compra: null, relacion_existe: false }) })
    assert.equal(item.packCompra, 6)
    assert.equal(item.packCompraModo, 'PACK')
    assert.equal(item.actualizarPackCompra, true)
  }
})

test('PackCompra: maestro 6 y confirmado 12 con flag histórico false escribe; confirmado 6 no escribe', () => {
  const maestro = { 6: ficha(6, { pack_compra: 6, relacion_existe: true }) }
  const corregido = itemsPrecarga(conDecisionPack({ usarPackCompra: true, packCompra: '12.000000', actualizarPackCompra: false }), maestro)[0]
  assert.equal(corregido.packCompra, 12)
  assert.equal(corregido.actualizarPackCompra, true)
  for (const flag of [false, true]) {
    const igual = itemsPrecarga(conDecisionPack({ usarPackCompra: true, packCompra: '6.000000', actualizarPackCompra: flag }), maestro)[0]
    assert.equal(igual.packCompra, 6)
    assert.equal(igual.actualizarPackCompra, false, 'sin escritura redundante aunque el flag histórico sea true')
  }
})

test('PackCompra: UNIDADES confirmado (1) se distingue de PACK y una decisión inválida no se interpreta', () => {
  const sinRelacion = { 6: ficha(6, { pack_compra: null, relacion_existe: false }) }
  const unidades = itemsPrecarga(conDecisionPack({ usarPackCompra: true, packCompra: '1.000000', actualizarPackCompra: true }), sinRelacion)[0]
  assert.equal(unidades.packCompra, 1)
  assert.equal(unidades.packCompraModo, 'UNIDADES')
  assert.equal(unidades.actualizarPackCompra, true)
  const invalida = itemsPrecarga(conDecisionPack({ usarPackCompra: true, packCompra: '0.000000', actualizarPackCompra: true }), sinRelacion)[0]
  assert.equal(invalida.packCompra, null)
  assert.equal(invalida.actualizarPackCompra, false)
})

test('PackCompra: el camino CONTINGENCIA transporta la misma decisión', () => {
  const precargar = (datos) => crearPrecargaComprobanteDesdeDocumento({
    destinosTributarios: DESTINOS_EMPRESA_A,
    documento: { id: 'doc-1', estado: 'PENDIENTE' },
    datos: comoContingencia(datos),
    tiposComprobante: [tipo],
    tiposIva,
    proveedor,
    articulosPorId: { 6: ficha(6, { pack_compra: 6, relacion_existe: true }) },
    generarUid: (linea) => `uid-${linea.numeroLinea}`,
    ahora: new Date(2026, 7, 25),
  })
  const corregida = precargar(conDecisionPack({ usarPackCompra: true, packCompra: '12.000000', actualizarPackCompra: true }))
  assert.equal(corregida.modo, 'CONTINGENCIA')
  assert.equal(corregida.formulario.items[0].packCompra, 12)
  assert.equal(corregida.formulario.items[0].actualizarPackCompra, true)
  const historica = precargar(conDecisionPack({ usarPackCompra: true, packCompra: '12.000000', actualizarPackCompra: false }))
  assert.equal(historica.formulario.items[0].actualizarPackCompra, true, 'el flag histórico false no descarta la decisión')
  const sinDecision = precargar(datosBase())
  assert.equal(sinDecision.formulario.items[0].packCompra, 6)
  assert.equal(sinDecision.formulario.items[0].actualizarPackCompra, false)
})

test('PackCompra: un concepto no recibe campos de Pack Compra', () => {
  const datos = datosBase([lineaArticulo(1, 6), lineaConcepto(2)])
  const items = itemsPrecarga(datos, { 6: ficha(6, { pack_compra: 6, relacion_existe: true }) })
  const concepto = items.find((item) => item.hfsql_articulos_id === -99)
  assert.ok(concepto)
  assert.equal(Object.hasOwn(concepto, 'packCompra'), false)
  assert.equal(Object.hasOwn(concepto, 'actualizarPackCompra'), false)
})
