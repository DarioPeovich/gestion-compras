import assert from 'node:assert/strict'
import test from 'node:test'

import {
  ESCALA_ECONOMICA,
  REDONDEO_ECONOMICO,
  absDecimal,
  agruparIvaDecimal,
  calcularImpuestoInterno,
  calcularImporteLineaAjustado,
  calcularIva,
  calcularLineaComprobanteDecimal,
  calcularNetoLinea,
  calcularTotalComprobanteDecimal,
  calcularTributoUnitario,
  compararDecimal,
  decimalAString6,
  decimalDesde,
  decimalOpcionalDesde,
  diferenciaDecimal,
  dividirDecimal,
  estaDentroDeTolerancia,
  igualDecimal,
  multiplicarDecimal,
  restarDecimal,
  sumarDecimal,
  sumarNetosLineas,
  sumarPercepciones,
  sumarTotalesTributos,
} from '../src/utils/decimalCompras.js'

const deepFreeze = (valor) => {
  if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
    Object.freeze(valor)
    Object.values(valor).forEach(deepFreeze)
  }
  return valor
}

test('declara escala 6 y redondeo HALF_UP', () => {
  assert.equal(ESCALA_ECONOMICA, 6)
  assert.equal(REDONDEO_ECONOMICO, 'ROUND_HALF_UP')
  assert.equal(decimalAString6('1.2345675'), '1.234568')
  assert.equal(decimalAString6('-1.2345675'), '-1.234568')
})

test('parsea strings, numbers finitos y decimales de la librería', () => {
  assert.equal(decimalAString6(decimalDesde('001.20')), '1.200000')
  assert.equal(decimalAString6(decimalDesde(21)), '21.000000')
  assert.equal(decimalAString6(decimalDesde(decimalDesde('.5'))), '0.500000')
})

test('rechaza entradas ambiguas o no finitas', () => {
  for (const valor of [null, undefined, '', ' ', '1.234,56', '1,2', '1e3', NaN, Infinity, true, {}]) {
    assert.throws(() => decimalDesde(valor, 'importe'), TypeError)
  }
})

test('distingue cero de ausencia', () => {
  assert.equal(decimalAString6(decimalOpcionalDesde('0.000000')), '0.000000')
  assert.equal(decimalOpcionalDesde(null), null)
  assert.equal(decimalOpcionalDesde(undefined), null)
})

test('serializa siempre seis decimales sin notación científica', () => {
  assert.equal(decimalAString6('0'), '0.000000')
  assert.equal(decimalAString6('-8.615'), '-8.615000')
  assert.equal(decimalAString6('0.000001'), '0.000001')
  assert.equal(decimalAString6('9999999999999.999999'), '9999999999999.999999')
})

test('operaciones básicas son decimales exactas', () => {
  assert.equal(sumarDecimal('0.1', '0.2'), '0.300000')
  assert.equal(restarDecimal('1', '0.2'), '0.800000')
  assert.equal(multiplicarDecimal('1.25', '8'), '10.000000')
  assert.equal(dividirDecimal('1', '8'), '0.125000')
  assert.throws(() => dividirDecimal('1', '0'), RangeError)
  assert.equal(igualDecimal('1.0', '1.000000'), true)
  assert.equal(compararDecimal('-1', '0'), -1)
  assert.equal(absDecimal('-8.615'), '8.615000')
  assert.equal(diferenciaDecimal('10', '10.25'), '-0.250000')
})

test('calcula neto Trafigura exactamente', () => {
  assert.equal(calcularNetoLinea({
    cantidad: '28727.000000',
    precioUnitario: '1283.095000',
  }), '36859470.065000')
})

test('aplica ajuste de precisión al neto antes de calcular IVA', () => {
  assert.equal(calcularImporteLineaAjustado({
    netoCalculado: '36859470.065000',
    ajustePrecisionNeto: '-8.615000',
  }), '36859461.450000')

  const linea = calcularLineaComprobanteDecimal({
    cantidad: '28727.000000',
    precio_costo: '1283.095000',
    ajuste_precision_neto: '-8.615000',
    alicuota_iva: '21',
    es_combustible: false,
  })
  assert.equal(linea.ajuste_precision_neto, '-8.615000')
  assert.equal(linea.importe_linea, '36859461.450000')
  assert.equal(linea.importe_iva, '7740486.904500')
})

test('admite ajuste positivo y normaliza ausencia, null y ceros al mismo resultado', () => {
  const base = {
    cantidad: '2',
    precio_costo: '10',
    alicuota_iva: '21',
    es_combustible: false,
  }
  const positivo = calcularLineaComprobanteDecimal({
    ...base,
    ajuste_precision_neto: '0.125',
  })
  assert.equal(positivo.importe_linea, '20.125000')
  assert.equal(positivo.importe_iva, '4.226250')

  const variantes = [undefined, null, 0, '0', '0.000000']
    .map((ajuste) => calcularLineaComprobanteDecimal({
      ...base,
      ajuste_precision_neto: ajuste,
    }))
  for (const resultado of variantes) {
    assert.equal(resultado.ajuste_precision_neto, '0.000000')
    assert.equal(resultado.importe_linea, '20.000000')
    assert.equal(resultado.importe_iva, '4.200000')
  }
})

test('ajuste cambia neto e IVA pero no ICL, IDC ni impuesto interno combustible', () => {
  const linea = calcularLineaComprobanteDecimal({
    cantidad: '2',
    precio_costo: '100',
    ajuste_precision_neto: '-0.5',
    alicuota_iva: '21',
    es_combustible: true,
    icl_unit: '3.1',
    idc_unit: '0.5',
  })
  assert.equal(linea.importe_linea, '199.500000')
  assert.equal(linea.importe_iva, '41.895000')
  assert.equal(linea.importe_icl, '6.200000')
  assert.equal(linea.importe_idc, '1.000000')
  assert.equal(linea.importe_imp_interno, '7.200000')
})

test('calcula IVA Trafigura sin redondear previamente la base', () => {
  assert.equal(calcularIva({
    base: '36859461.450000',
    alicuota: '21.00',
  }), '7740486.904500')
})

test('ICL e IDC dependen sólo de cantidad e importe unitario', () => {
  assert.equal(calcularTributoUnitario({ cantidad: '10.5', importeUnitario: '2.125' }), '22.312500')
  assert.equal(calcularTributoUnitario({ cantidad: '10.5', importeUnitario: '0.125' }), '1.312500')
})

test('impuesto interno combustible suma ICL e IDC', () => {
  assert.equal(calcularImpuestoInterno({
    esCombustible: true,
    cantidad: '999',
    importeIcl: '22.312500',
    importeIdc: '1.312500',
    importeUnitario: '500',
  }), '23.625000')
})

test('impuesto interno no combustible multiplica cantidad por importe unitario', () => {
  assert.equal(calcularImpuestoInterno({
    esCombustible: false,
    cantidad: '3.5',
    importeUnitario: '2.25',
  }), '7.875000')
})

test('calcula una línea completa combustible con strings canónicos', () => {
  assert.deepEqual(calcularLineaComprobanteDecimal({
    cantidad: '2.000000',
    precio_costo: '100.125000',
    alicuota_iva: '21.00',
    es_combustible: true,
    icl_unit: '3.100000',
    idc_unit: '0.500000',
    imp_interno_monto: '999',
  }), {
    cantidad: '2.000000',
    precio_costo: '100.125000',
    ajuste_precision_neto: '0.000000',
    importe_linea: '200.250000',
    importe_iva: '42.052500',
    importe_icl: '6.200000',
    importe_idc: '1.000000',
    importe_imp_interno: '7.200000',
  })
})

test('suma subtotal exacto sin Number', () => {
  assert.equal(sumarNetosLineas([
    { importe_linea: '0.100000' },
    { importe_linea: '0.200000' },
    { importe_linea: '10.123456' },
  ]), '10.423456')
})

test('agrupa IVA por tipo y alícuota sin mutar líneas', () => {
  const items = deepFreeze([
    { iva_tipo_id: 1, alicuota: '21', importe_linea: '100.000001', importe_iva: '21.000000' },
    { iva_tipo_id: 1, alicuota: '21.00', importe_linea: '0.000009', importe_iva: '0.000002' },
    { iva_tipo_id: 2, alicuota: '10.5', importe_linea: '50', importe_iva: '5.25' },
  ])
  const copia = structuredClone(items)

  assert.deepEqual(agruparIvaDecimal(items), [
    { iva_tipo_id: '1', alicuota: '21.000000', base_imponible: '100.000010', importe_iva: '21.000002' },
    { iva_tipo_id: '2', alicuota: '10.500000', base_imponible: '50.000000', importe_iva: '5.250000' },
  ])
  assert.deepEqual(items, copia)
})

test('suma tributos por separado sin duplicarlos', () => {
  assert.deepEqual(sumarTotalesTributos([
    { importe_icl: '10.1', importe_idc: '1.2', importe_imp_interno: '11.3' },
    { importe_icl: '20.2', importe_idc: '2.3', importe_imp_interno: '22.5' },
  ]), {
    importe_icl: '30.300000',
    importe_idc: '3.500000',
    importe_imp_interno: '33.800000',
  })
})

test('suma percepciones globales ya clasificadas', () => {
  assert.equal(sumarPercepciones({ iibb: '2546052.91', municipal: '0' }), '2546052.910000')
})

test('total respeta fórmula funcional sin volver a sumar ICL e IDC', () => {
  assert.equal(calcularTotalComprobanteDecimal({
    subtotal: '100.000000',
    iva: '21.000000',
    impuestoInterno: '5.000000',
    percepcionIibb: '3.000000',
    percepcionMunicipal: '1.000000',
  }), '130.000000')
})

test('compara tolerancias 0.05 y 0.001 exactamente', () => {
  assert.equal(estaDentroDeTolerancia('100', '100.05', '0.050000'), true)
  assert.equal(estaDentroDeTolerancia('100', '100.050001', '0.050000'), false)
  assert.equal(estaDentroDeTolerancia('1', '1.001', '0.001000'), true)
  assert.equal(estaDentroDeTolerancia('1', '1.001001', '0.001000'), false)
  assert.throws(() => estaDentroDeTolerancia('1', '1', '-0.1'), RangeError)
})

test('soporta signos negativos sin imponer semántica fiscal', () => {
  assert.equal(calcularNetoLinea({ cantidad: '-2', precioUnitario: '10.5' }), '-21.000000')
  assert.equal(calcularNetoLinea({ cantidad: '2', precioUnitario: '-10.5' }), '-21.000000')
  assert.equal(calcularIva({ base: '-21', alicuota: '21' }), '-4.410000')
})

test('funciones de dominio no mutan entradas congeladas', () => {
  const entrada = deepFreeze({
    cantidad: '1.5',
    precio_costo: '2.25',
    alicuota_iva: '21',
    es_combustible: false,
    icl_unit: '0',
    idc_unit: '0',
    imp_interno_monto: '0.5',
  })
  const copia = structuredClone(entrada)
  calcularLineaComprobanteDecimal(entrada)
  assert.deepEqual(entrada, copia)
})
