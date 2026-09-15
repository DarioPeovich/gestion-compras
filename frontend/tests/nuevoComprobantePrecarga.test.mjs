import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  NuevoComprobantePrecargaError,
  prepararDatosInicialesNuevoComprobante,
} from '../src/components/comprobantes/nuevoComprobantePrecarga.js'

const tiposTodos = [
  { id: 10, descrip_abrev: 'FacCmp_A', cbte_fiscal: true },
  { id: 20, descrip_abrev: 'NCCmp_A', cbte_fiscal: true },
]
const tiposIva = [{ ivaTiposID: 5, alicuota: 21 }]
const categorias = {
  Factura: { filtroTipo: (tipo) => tipo.descrip_abrev.startsWith('FacCmp_') },
  'Nota de Crédito': { filtroTipo: (tipo) => tipo.descrip_abrev.startsWith('NCCmp_') },
  Remito: { filtroTipo: (tipo) => tipo.descrip_abrev === 'RtoCmp' },
}

const item = (uid, overrides = {}) => ({
  _uid: uid,
  hfsql_articulos_id: 6,
  descripcion: 'ION Puma Diesel B10',
  pack_cantidad: 6,
  pack_compra: 24,
  cantidad: 2,
  precio_costo_original: 700,
  precio_costo: 900,
  ajuste_precision_neto: '-8.615000',
  actualizar_costo: false,
  codigoProveedor: '030648',
  actualizarCodigoProveedor: false,
  iva_tipo_id: '5',
  alicuota_iva: 21,
  es_combustible: true,
  icl_unit: 10,
  idc_unit: 5,
  imp_interno_monto: 0,
  importe_linea: 1800,
  importe_iva: 378,
  importe_icl: 20,
  importe_idc: 10,
  importe_imp_interno: 0,
  ...overrides,
})

const crearDto = (overrides = {}) => ({
  origen: 'IGNORADO_POR_EL_FORMULARIO',
  documentoId: 'tambien-ignorado',
  formulario: {
    categoria: 'Factura',
    tipoId: '10',
    proveedorId: '20',
    proveedorSeleccionado: {
      id: 20,
      razon_social: 'Lincoln refrescos s.c.c.',
      cuit: '30538375388',
    },
    puntoVenta: '4',
    nroComprobante: '12345',
    fecha: '2026-08-20',
    fechaVto: '2026-09-20',
    periodoFiscal: '08/2026',
    modoIngreso: 'detallado',
    items: [item('linea-1')],
      pieOtros: { icl: 0, idc: 0, imp_interno: 0, iibb: 2546052.91, munic: 0 },
    tributosAdicionales: [{
      claveConcepto: 'tributosGlobalesExtraidos:0', tributoSesId: 6,
      tributosRolesID: 2, rolNombre: 'Percepcion',
      importe: '4311.740000', tributoNombre: 'Percepción 5329', tributoNombreAbrev: 'P5329',
    }],
    referenciasEstructurales: [{
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      conceptoEstructural: 'TOTAL_COMPROBANTE', importe: '2208.000000',
    }],
    totalManual: 2208,
    motivo: '',
    actualizarStock: false,
    sucursalId: '',
    depositoId: '',
    ...overrides,
  },
})

const preparar = (datosIniciales) => prepararDatosInicialesNuevoComprobante({
  datosIniciales,
  categorias,
  tiposTodos,
  tiposIva,
})

test('null no produce una precarga ni altera defaults manuales', () => {
  assert.equal(preparar(null), null)
})

test('prepara encabezado, tipo, proveedor y decisiones operativas del DTO válido', () => {
  const resultado = preparar(crearDto())

  assert.deepEqual({
    categoria: resultado.categoria,
    tipoId: resultado.tipoId,
    proveedorId: resultado.proveedorId,
    puntoVenta: resultado.puntoVenta,
    nroComprobante: resultado.nroComprobante,
    fecha: resultado.fecha,
    fechaVto: resultado.fechaVto,
    periodoFiscal: resultado.periodoFiscal,
    modoIngreso: resultado.modoIngreso,
    totalManual: resultado.totalManual,
    actualizarStock: resultado.actualizarStock,
    sucursalId: resultado.sucursalId,
    depositoId: resultado.depositoId,
    pieOtros: resultado.pieOtros,
  }, {
    categoria: 'Factura',
    tipoId: '10',
    proveedorId: '20',
    puntoVenta: '4',
    nroComprobante: '12345',
    fecha: '2026-08-20',
    fechaVto: '2026-09-20',
    periodoFiscal: '08/2026',
    modoIngreso: 'detallado',
    totalManual: 2208,
    actualizarStock: false,
    sucursalId: '',
    depositoId: '',
    pieOtros: { icl: 0, idc: 0, imp_interno: 0, iibb: 2546052.91, munic: 0 },
  })
  assert.equal(resultado.proveedorSeleccionado.id, 20)
  assert.equal(resultado.proveedorSeleccionado.razon_social, 'Lincoln refrescos s.c.c.')
  assert.equal(resultado.proveedorSeleccionado.cuit, '30538375388')
})

test('el selector hidrata el texto visible del proveedor OCR sin alterar la búsqueda manual', async () => {
  const selector = await readFile(
    new URL('../src/components/comprobantes/SESProveedorSection.jsx', import.meta.url),
    'utf8',
  )

  assert.match(
    selector,
    /const \[texto, setTexto\] = useState\(\s*proveedorSeleccionado\?\.razon_social \?\? ""\s*\)/,
  )
  assert.match(selector, /value=\{texto\}/)
  assert.match(selector, /onChange=\{\(event\) => \{\s*const nuevoTexto = event\.target\.value;\s*setTexto\(nuevoTexto\);/)
  assert.match(selector, /const seleccionar = \(proveedor\) => \{\s*onSeleccionarProveedor\(proveedor\);\s*setTexto\(proveedor\.razon_social\);/)
  assert.match(selector, /onClear=\{\(\) => \{\s*setTexto\(""\);/)
})

test('preserva identidad, importes, tributos, uid y actualizar_costo del item', () => {
  const original = item('ses-6')
  const resultado = preparar(crearDto({ items: [original] })).items[0]

  assert.deepEqual(resultado, original)
  assert.notEqual(resultado, original)
  assert.equal(resultado.pack_cantidad, 6)
  assert.equal(resultado.pack_compra, 24)
  assert.equal(resultado.actualizar_costo, false)
  assert.equal(resultado.codigoProveedor, '030648')
  assert.equal(resultado.actualizarCodigoProveedor, false)
  assert.equal(resultado.ajuste_precision_neto, '-8.615000')
})

test('la frontera HTTP traduce la decisión y una línea manual nueva no altera las existentes', async () => {
  const nuevoComprobante = await readFile(
    new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url),
    'utf8',
  )
  const itemsFactura = await readFile(
    new URL('../src/components/comprobantes/SESItemsFactura.jsx', import.meta.url),
    'utf8',
  )

  assert.match(nuevoComprobante, /codigo_proveedor:\s*i\.codigoProveedor/)
  assert.match(
    nuevoComprobante,
    /actualizar_codigo_proveedor:\s*i\.actualizarCodigoProveedor === true/,
  )
  assert.match(itemsFactura, /codigoProveedor:\s*null/)
  assert.match(itemsFactura, /actualizarCodigoProveedor:\s*false/)
  assert.match(itemsFactura, /return \[\s*\.\.\.prev,/)
})

test('inicializa ajuste en cero cuando datosIniciales no lo informa', () => {
  const original = item('sin-ajuste')
  delete original.ajuste_precision_neto
  assert.equal(
    preparar(crearDto({ items: [original] })).items[0].ajuste_precision_neto,
    '0.000000',
  )
})

test('preserva conceptos y artículos repetidos como líneas independientes', () => {
  const resultado = preparar(crearDto({
    items: [
      item('repetido-1'),
      item('repetido-2', { cantidad: 3, precio_costo: 850 }),
      item('concepto', {
        hfsql_articulos_id: -99,
        descripcion: 'Flete',
        es_combustible: false,
        precio_costo_original: 0,
      }),
    ],
  }))

  assert.deepEqual(resultado.items.map((fila) => fila._uid), ['repetido-1', 'repetido-2', 'concepto'])
  assert.deepEqual(resultado.items.map((fila) => fila.hfsql_articulos_id), [6, 6, -99])
  assert.equal(resultado.items[1].cantidad, 3)
  assert.equal(resultado.items[2].descripcion, 'Flete')
})

test('admite periodoFiscal vacío sin autocompletarlo', () => {
  assert.equal(preparar(crearDto({ periodoFiscal: '' })).periodoFiscal, '')
})

test('conserva el vencimiento fiscal explícito válido', () => {
  assert.equal(
    preparar(crearDto({ fecha: '2026-06-11', fechaVto: '2026-06-20' })).fechaVto,
    '2026-06-20',
  )
})

test('usa la emisión como vencimiento fiscal cuando el documento no lo informa', () => {
  assert.equal(
    preparar(crearDto({ fecha: '2026-08-20', fechaVto: null })).fechaVto,
    '2026-08-20',
  )
})

test('Lincoln usa 2026-06-11 como vencimiento cuando el OCR no lo informa', () => {
  const resultado = preparar(crearDto({ fecha: '2026-06-11', fechaVto: null }))

  assert.equal(resultado.fecha, '2026-06-11')
  assert.equal(resultado.fechaVto, '2026-06-11')
})

test('una emisión inválida sin vencimiento conserva la intervención actual', () => {
  assert.equal(
    preparar(crearDto({ fecha: '2026-02-30', fechaVto: null })).fechaVto,
    '',
  )
})

test('una factura no fiscal no recibe vencimiento derivado', () => {
  const resultado = prepararDatosInicialesNuevoComprobante({
    datosIniciales: crearDto({ fecha: '2026-06-11', fechaVto: null }),
    categorias,
    tiposTodos: [{ id: 10, descrip_abrev: 'FacCmp_A', cbte_fiscal: false }],
    tiposIva,
  })

  assert.equal(resultado.fechaVto, '')
})

test('un remito conserva vacío el vencimiento operativo', () => {
  const resultado = prepararDatosInicialesNuevoComprobante({
    datosIniciales: crearDto({
      categoria: 'Remito',
      tipoId: '30',
      fecha: '2026-06-11',
      fechaVto: null,
    }),
    categorias,
    tiposTodos: [{ id: 30, descrip_abrev: 'RtoCmp', cbte_fiscal: false }],
    tiposIva,
  })

  assert.equal(resultado.fechaVto, '')
})

test('precarga IIBB global y mantiene percepción municipal en cero', () => {
  const resultado = preparar(crearDto())
  assert.deepEqual(resultado.pieOtros, {
    icl: 0, idc: 0, imp_interno: 0, iibb: 2546052.91, munic: 0,
  })
})

test('preserva tributo SES genérico con importe e identidad estables', () => {
  const resultado = preparar(crearDto())
  const [tributo] = resultado.tributosAdicionales
  assert.equal(tributo.tributoSesId, 6)
  assert.equal(tributo.tributosRolesID, 2)
  assert.equal(tributo.rolNombre, 'Percepcion')
  assert.equal(tributo.importe, '4311.740000')
  assert.equal(tributo.tributoNombre, 'Percepción 5329')
  assert.equal(resultado.referenciasEstructurales[0].conceptoEstructural, 'TOTAL_COMPROBANTE')
})

test('rechaza categoría inválida antes de producir valores aplicables', () => {
  assert.throws(
    () => preparar(crearDto({ categoria: 'OCR' })),
    (error) => error instanceof NuevoComprobantePrecargaError && error.codigo === 'CATEGORIA_INVALIDA',
  )
})

test('rechaza tipo inexistente o ajeno a la categoría', () => {
  assert.throws(() => preparar(crearDto({ tipoId: '999' })), (error) => error.codigo === 'TIPO_INVALIDO')
  assert.throws(() => preparar(crearDto({ tipoId: '20' })), (error) => error.codigo === 'TIPO_INVALIDO')
})

test('rechaza proveedor inconsistente, UID repetido e item inválido', () => {
  assert.throws(
    () => preparar(crearDto({ proveedorSeleccionado: { id: 21 } })),
    (error) => error.codigo === 'PROVEEDOR_INVALIDO',
  )
  assert.throws(
    () => preparar(crearDto({ items: [item('igual'), item('igual')] })),
    (error) => error.codigo === 'UID_REPETIDO',
  )
  assert.throws(
    () => preparar(crearDto({ items: [item('invalido', { cantidad: 0 })] })),
    (error) => error.codigo === 'ITEM_INVALIDO',
  )
})

test('rechaza IVA ajeno al catálogo y total inválido', () => {
  assert.throws(
    () => preparar(crearDto({ items: [item('iva', { iva_tipo_id: '999' })] })),
    (error) => error.codigo === 'IVA_INVALIDO',
  )
  assert.throws(() => preparar(crearDto({ totalManual: -1 })), (error) => error.codigo === 'TOTAL_INVALIDO')
})

test('no muta datos iniciales congelados', () => {
  const dto = crearDto()
  Object.freeze(dto.formulario.proveedorSeleccionado)
  Object.freeze(dto.formulario.items[0])
  Object.freeze(dto.formulario.items)
  Object.freeze(dto.formulario)
  Object.freeze(dto)

  const resultado = preparar(dto)
  assert.equal(resultado.items[0].descripcion, 'ION Puma Diesel B10')
  assert.notEqual(resultado.items, dto.formulario.items)
  assert.notEqual(resultado.proveedorSeleccionado, dto.formulario.proveedorSeleccionado)
})
