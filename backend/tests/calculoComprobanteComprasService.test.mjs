import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CalculoComprobanteComprasError,
  calcularComprobanteCompras,
} from '../src/services/calculoComprobanteComprasService.js'

const item = (cambios = {}) => ({
  hfsql_articulos_id: 10,
  cantidad: 2,
  precio_costo: 10,
  alicuota_iva: 21,
  iva_tipo_id: 1,
  es_combustible: false,
  icl_unit: 0,
  idc_unit: 0,
  imp_interno_monto: 0,
  importe_linea: 999,
  importe_iva: 999,
  importe_icl: 999,
  importe_idc: 999,
  importe_imp_interno: 999,
  ...cambios,
})

const calcular = (cambios = {}) => calcularComprobanteCompras({
  items: [item()],
  percepciones: [],
  ivaDetalleManual: [],
  pieOtros: {},
  subtotalInformado: 999,
  totalInformado: 999,
  ...cambios,
})

const deepFreeze = (valor) => {
  if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
    Object.freeze(valor)
    Object.values(valor).forEach(deepFreeze)
  }
  return valor
}

test('recalcula línea, IVA, subtotal y total ignorando derivados recibidos', () => {
  const resultado = calcular()
  assert.deepEqual(resultado.itemsCalculados[0], {
    ...item(),
    cantidad: '2.000000',
    precio_costo: '10.000000',
    ajuste_precision_neto: '0.000000',
    alicuota_iva: '21.000000',
    importe_linea: '20.000000',
    importe_iva: '4.200000',
    importe_icl: '0.000000',
    importe_idc: '0.000000',
    importe_imp_interno: '0.000000',
    icl_unit: '0.000000',
    idc_unit: '0.000000',
    imp_interno_monto: '0.000000',
  })
  assert.equal(resultado.subtotal, '20.000000')
  assert.equal(resultado.totalIva, '4.200000')
  assert.equal(resultado.totalReconstruido, '24.200000')
  assert.equal(resultado.tieneTotalReconstruidoIndependiente, true)
  assert.equal(resultado.total, '24.200000')
})

test('agrupa varias líneas por tipo y alícuota y separa otra alícuota', () => {
  const resultado = calcular({
    items: [
      item({ cantidad: 1, precio_costo: 100, alicuota_iva: 21, iva_tipo_id: 1 }),
      item({ hfsql_articulos_id: 11, cantidad: 2, precio_costo: 50, alicuota_iva: '21.00', iva_tipo_id: 1 }),
      item({ hfsql_articulos_id: 12, cantidad: 1, precio_costo: 80, alicuota_iva: 10.5, iva_tipo_id: 2 }),
    ],
  })
  assert.deepEqual(resultado.ivaDetalle, [
    { iva_tipo_id: 1, alicuota: '21.000000', base_imponible: '200.000000', importe_iva: '42.000000' },
    { iva_tipo_id: 2, alicuota: '10.500000', base_imponible: '80.000000', importe_iva: '8.400000' },
  ])
  assert.equal(resultado.subtotal, '280.000000')
  assert.equal(resultado.total, '330.400000')
})

test('combustible recalcula ICL, IDC e impuesto interno sin doble suma en total', () => {
  const resultado = calcular({
    items: [item({
      cantidad: '2.5',
      precio_costo: '100',
      es_combustible: true,
      icl_unit: '3.1',
      idc_unit: '0.5',
      imp_interno_monto: 999,
    })],
  })
  assert.equal(resultado.importe_icl, '7.750000')
  assert.equal(resultado.importe_idc, '1.250000')
  assert.equal(resultado.importe_imp_interno, '9.000000')
  assert.equal(resultado.total, '311.500000')
})

test('Trafigura reconstruye desde unitarios SES de TOTAL_LINEA sin inflar el detalle', () => {
  const resultado = calcular({
    items: [item({
      cantidad: '7005.000000',
      precio_costo: '1409.687000',
      ajuste_precision_neto: '0.005000',
      es_combustible: true,
      icl_unit: '264.721001',
      idc_unit: '30.172000',
      imp_interno_monto: '0',
    })],
  })

  assert.equal(resultado.itemsCalculados[0].importe_icl, '1854370.612005')
  assert.equal(resultado.itemsCalculados[0].importe_idc, '211354.860000')
  assert.equal(resultado.itemsCalculados[0].importe_imp_interno, '2065725.472005')
  assert.notEqual(resultado.itemsCalculados[0].importe_icl, '12989866123.050000')
  assert.notEqual(resultado.itemsCalculados[0].importe_idc, '1480540794.300000')
})

test('no combustible calcula impuesto interno unitario', () => {
  const resultado = calcular({
    items: [item({ cantidad: '3.5', precio_costo: '10', imp_interno_monto: '2.25' })],
  })
  assert.equal(resultado.itemsCalculados[0].importe_imp_interno, '7.875000')
  assert.equal(resultado.total, '50.225000')
})

test('concepto usa cantidad, precio e IVA pero fuerza tributos de combustible a cero', () => {
  const resultado = calcular({
    items: [item({
      hfsql_articulos_id: -99,
      cantidad: 1,
      precio_costo: 50,
      es_combustible: true,
      icl_unit: 100,
      idc_unit: 100,
      imp_interno_monto: 100,
    })],
  })
  assert.equal(resultado.itemsCalculados[0].importe_linea, '50.000000')
  assert.equal(resultado.itemsCalculados[0].importe_iva, '10.500000')
  assert.equal(resultado.itemsCalculados[0].importe_imp_interno, '0.000000')
})

test('preserva líneas repetidas como cálculos independientes', () => {
  const resultado = calcular({
    items: [
      item({ cantidad: 1, precio_costo: 10, actualizar_costo: true }),
      item({ cantidad: 3, precio_costo: 20, actualizar_costo: false }),
    ],
  })
  assert.equal(resultado.itemsCalculados.length, 2)
  assert.deepEqual(resultado.itemsCalculados.map((linea) => linea.importe_linea), [
    '10.000000',
    '60.000000',
  ])
  assert.deepEqual(resultado.itemsCalculados.map((linea) => linea.actualizar_costo), [true, false])
})

test('normaliza IIBB, municipal y otras percepciones globales', () => {
  const resultado = calcular({
    percepciones: [
      { tributo_id: 5, importe: '3.1' },
      { tributo_id: 7, importe: '0.2' },
      { tributo_id: 99, importe: '0.1' },
    ],
  })
  assert.equal(resultado.percepcionIibb, '3.100000')
  assert.equal(resultado.percepcionMunicipal, '0.200000')
  assert.equal(resultado.totalPercepciones, '3.400000')
  assert.equal(resultado.total, '27.600000')
})

test('tributos nuevos conservan identidad y rol; Impuesto y Percepción suman', () => {
  const resultado = calcular({
    tributos: [
      { tributo_id: 6, tributos_roles_id: 1, importe: '2.1' },
      { tributo_id: 5, tributos_roles_id: 2, importe: '3.2' },
    ],
  })
  assert.deepEqual(resultado.tributosCalculados, [
    { tributo_id: 6, tributos_roles_id: 1, importe: '2.100000' },
    { tributo_id: 5, tributos_roles_id: 2, importe: '3.200000' },
  ])
  assert.equal(resultado.total, '29.500000')
})

test('tributos nuevos rechazan Retención de forma explícita', () => {
  assert.throws(() => calcular({
    tributos: [{ tributo_id: 6, tributos_roles_id: 3, importe: '1' }],
  }), (error) => error instanceof CalculoComprobanteComprasError
    && /RETENCION todavía no está soportado/.test(error.message))
})

test('tributos nuevos exigen colección y rol válidos', () => {
  assert.throws(() => calcular({ tributos: null }), /tributos debe ser un array/)
  assert.throws(() => calcular({
    tributos: [{ tributo_id: 6, importe: '1' }],
  }), /tributos\[0\]\.tributos_roles_id debe ser un entero positivo/)
})

test('conserva cero y modo sin detalle mantiene total informado no derivable', () => {
  const resultado = calcular({
    items: [],
    subtotalInformado: 0,
    totalInformado: '100.000000',
  })
  assert.equal(resultado.subtotal, '0.000000')
  assert.equal(resultado.total, '100.000000')
})

test('modo manual calcula componentes cuando existen filas IVA y pie', () => {
  const resultado = calcular({
    items: [],
    subtotalInformado: 100,
    totalInformado: 999,
    ivaDetalleManual: [{ iva_tipo_id: '3', alicuota: 21, base_imponible: 100, importe_iva: 21 }],
    pieOtros: { imp_interno: 5 },
  })
  assert.equal(resultado.ivaDetalle[0].iva_tipo_id, 3)
  assert.equal(resultado.total, '126.000000')
})

test('pie fiscal confirmado prevalece sin deformar los cálculos operativos de las líneas', () => {
  const resultado = calcular({
    usarPieFiscalConfirmado: true,
    subtotalInformado: '213573.10',
    totalInformado: '277057.90',
    ivaDetalleManual: [{
      iva_tipo_id: 1,
      alicuota: 21,
      base_imponible: '213573.10',
      importe_iva: '44850.35',
    }],
    pieOtros: { imp_interno: '12227.30', icl: 0, idc: 0 },
    tributos: [{ tributo_id: 6, tributos_roles_id: 2, importe: '6407.19' }],
    items: [item({
      cantidad: 48,
      precio_costo: '2162.006233333333',
      imp_interno_monto: '254.70',
    })],
  })

  assert.equal(resultado.subtotal, '213573.100000')
  assert.equal(resultado.totalIva, '44850.350000')
  assert.equal(resultado.importe_imp_interno, '12227.300000')
  assert.equal(resultado.total, '277057.900000')
  assert.equal(resultado.itemsCalculados[0].importe_imp_interno, '12225.600000')
  assert.equal(resultado.itemsCalculados[0].imp_interno_monto, '254.700000')
})

test('simplificado admite IVA fiscal explícito distinto del cálculo matemático', () => {
  const resultado = calcularComprobanteCompras({
    items: [],
    tributos: [],
    usarPieFiscalConfirmado: true,
    subtotalInformado: '213573.10',
    totalInformado: '258423.45',
    ivaDetalleManual: [{
      iva_tipo_id: 1,
      alicuota: 21,
      base_imponible: '213573.10',
      importe_iva: '44850.35',
    }],
    pieOtros: {},
  })
  assert.equal(resultado.ivaDetalle[0].importe_iva, '44850.350000')
  assert.equal(resultado.total, '258423.450000')
  assert.deepEqual(resultado.itemsCalculados, [])
})

test('caso Trafigura conserva neto interno de seis decimales', () => {
  const resultado = calcular({
    items: [item({ cantidad: 28727, precio_costo: 1283.095, alicuota_iva: 21 })],
  })
  assert.equal(resultado.itemsCalculados[0].importe_linea, '36859470.065000')
  assert.equal(resultado.itemsCalculados[0].importe_iva, '7740488.713650')
})

test('caso Trafigura aplica ajuste negativo a neto, IVA, subtotal y total', () => {
  const resultado = calcular({
    items: [item({
      cantidad: 28727,
      precio_costo: 1283.095,
      ajuste_precision_neto: '-8.615000',
      alicuota_iva: 21,
    })],
  })
  assert.equal(resultado.itemsCalculados[0].ajuste_precision_neto, '-8.615000')
  assert.equal(resultado.itemsCalculados[0].importe_linea, '36859461.450000')
  assert.equal(resultado.itemsCalculados[0].importe_iva, '7740486.904500')
  assert.equal(resultado.subtotal, '36859461.450000')
  assert.equal(resultado.total, '44599948.354500')
})

test('IVA agrupado y total usan netos ajustados sin sumar el ajuste dos veces', () => {
  const resultado = calcular({
    items: [
      item({ cantidad: 2, precio_costo: 10, ajuste_precision_neto: '0.125' }),
      item({ hfsql_articulos_id: 11, cantidad: 1, precio_costo: 5 }),
    ],
  })
  assert.equal(resultado.subtotal, '25.125000')
  assert.deepEqual(resultado.ivaDetalle, [{
    iva_tipo_id: 1,
    alicuota: '21.000000',
    base_imponible: '25.125000',
    importe_iva: '5.276250',
  }])
  assert.equal(resultado.total, '30.401250')
})

test('normaliza iva_tipo_id string o numérico a entero positivo', () => {
  const desdeTexto = calcular({ items: [item({ iva_tipo_id: '3' })] })
  const desdeNumero = calcular({ items: [item({ iva_tipo_id: 3 })] })

  assert.equal(desdeTexto.itemsCalculados[0].iva_tipo_id, 3)
  assert.equal(desdeTexto.ivaDetalle[0].iva_tipo_id, 3)
  assert.equal(desdeNumero.itemsCalculados[0].iva_tipo_id, 3)
  assert.equal(desdeNumero.ivaDetalle[0].iva_tipo_id, 3)
})

test('rechaza iva_tipo_id que no sea un entero positivo', () => {
  for (const ivaTipoId of [null, '', 'abc', '3.5', NaN, Infinity, 0, -1]) {
    assert.throws(
      () => calcular({ items: [item({ iva_tipo_id: ivaTipoId })] }),
      (error) => error instanceof CalculoComprobanteComprasError
        && error.status === 400
        && /iva_tipo_id debe ser un entero positivo/.test(error.message),
    )
  }
})

test('rechaza payload económico inválido con error funcional 400', () => {
  assert.throws(
    () => calcular({ items: [item({ cantidad: '1.234,56' })] }),
    (error) => error instanceof CalculoComprobanteComprasError && error.status === 400,
  )
  assert.throws(
    () => calcular({ items: [item({ es_combustible: false, icl_unit: 1 })] }),
    /no combustible/,
  )
})

test('service no muta inputs congelados', () => {
  const entrada = deepFreeze({
    items: [item()],
    percepciones: [{ tributo_id: 5, importe: '1.2' }],
    ivaDetalleManual: [],
    pieOtros: {},
    subtotalInformado: 999,
    totalInformado: 999,
  })
  const copia = structuredClone(entrada)
  calcularComprobanteCompras(entrada)
  assert.deepEqual(entrada, copia)
})

test('admite valores negativos matemáticos cuando no contradicen tributos', () => {
  const resultado = calcular({
    items: [item({ cantidad: -2, precio_costo: 10, alicuota_iva: 21 })],
  })
  assert.equal(resultado.subtotal, '-20.000000')
  assert.equal(resultado.total, '-24.200000')
})

test('lo no gravado o exento del pie se suma al control sólo en la parte que no está en renglones al 0 %', async () => {
  const { netoSinIvaNoRepresentado } = await import('../src/services/calculoComprobanteComprasService.js')
  const netos = { neto_no_gravado: '100', neto_exento: '300' }
  const renglon = (importe, alicuota) => ({ importe_linea: importe, alicuota_iva: alicuota })
  const resto = (items, ivaDetalle = []) => netoSinIvaNoRepresentado({ netos, ivaDetalle, itemsCalculados: items })
  assert.equal(resto([renglon('1000', '21')]), '400.000000', 'todo está sólo en el pie')
  assert.equal(resto([renglon('1000', '21'), renglon('300', '0')]), '100.000000', 'el exento ya está en un renglón')
  assert.equal(resto([renglon('400', '0')]), '0.000000')
  assert.equal(resto([renglon('900', '0')]), '0.000000', 'nunca resta')
  assert.equal(resto([renglon('450', '0')], [{ alicuota: '0', base_imponible: '50' }]), '0.000000', 'la base gravada al 0 % también cuenta una vez')
})
