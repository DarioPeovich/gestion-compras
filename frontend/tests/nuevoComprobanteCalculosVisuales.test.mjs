import assert from 'node:assert/strict'
import test from 'node:test'

import {
  calcularDiferenciaVisual,
  calcularImportesLineaVisual,
  calcularIvaAgrupadoVisual,
  calcularResumenVisual,
  calcularTotalesIvaVisual,
} from '../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js'
import { actualizarCampoItem } from '../src/components/comprobantes/nuevoComprobanteAjuste.js'

const linea = (overrides = {}) => ({
  cantidad: '28727',
  precio_costo: '1283.095',
  ajuste_precision_neto: '-8.615000',
  alicuota_iva: '21',
  iva_tipo_id: '5',
  es_combustible: false,
  icl_unit: 0,
  idc_unit: 0,
  imp_interno_monto: 0,
  ...overrides,
})

test('calcula importe e IVA Trafigura con ajuste decimal exacto', () => {
  const resultado = calcularImportesLineaVisual(linea())
  assert.equal(resultado.importe_linea, '36859461.450000')
  assert.equal(resultado.importe_iva, '7740486.904500')
})

test('mantiene compatibilidad con ajuste cero y admite ajuste positivo', () => {
  assert.deepEqual(
    calcularImportesLineaVisual(linea({ cantidad: 2, precio_costo: 10, ajuste_precision_neto: 0 })),
    {
      importe_linea: '20.000000', importe_iva: '4.200000',
      importe_icl: '0.000000', importe_idc: '0.000000', importe_imp_interno: '0.000000',
    },
  )
  const positivo = calcularImportesLineaVisual(linea({
    cantidad: 2, precio_costo: 10, ajuste_precision_neto: '0.125000',
  }))
  assert.equal(positivo.importe_linea, '20.125000')
  assert.equal(positivo.importe_iva, '4.226250')
})

test('agrupa IVA y resume importes ajustados sin contabilizar dos veces el ajuste', () => {
  const item = {
    ...linea({ cantidad: 1, precio_costo: 100, ajuste_precision_neto: -1 }),
    ...calcularImportesLineaVisual(linea({ cantidad: 1, precio_costo: 100, ajuste_precision_neto: -1 })),
  }
  const grupos = calcularIvaAgrupadoVisual([item])
  assert.equal(grupos[0].base_imponible, '99.000000')
  assert.equal(grupos[0].importe_iva, '20.790000')
  assert.deepEqual(calcularTotalesIvaVisual(grupos), {
    base: '99.000000', iva: '20.790000',
  })
  assert.deepEqual(calcularResumenVisual({ items: [item] }), {
    subtotal: '99.000000', iva: '20.790000', total: '119.790000',
  })
  assert.equal(calcularDiferenciaVisual('119.790000', '119.790000'), '0.000000')
})

test('el total suma impuesto interno y percepciones una sola vez', () => {
  const base = linea({ cantidad: 1, precio_costo: 100, ajuste_precision_neto: -1 })
  const item = {
    ...base,
    ...calcularImportesLineaVisual({ ...base, imp_interno_monto: 2 }),
  }
  assert.deepEqual(calcularResumenVisual({
    items: [item], percepcionIibb: '3', percepcionMunicipal: '4',
  }), {
    subtotal: '99.000000', iva: '20.790000', total: '128.790000',
  })
})

test('ICL e IDC no reciben el ajuste y conservan la semántica de impuesto interno', () => {
  const resultado = calcularImportesLineaVisual(linea({
    cantidad: 2, precio_costo: 10, ajuste_precision_neto: -1,
    es_combustible: true, icl_unit: '3', idc_unit: '2',
  }))
  assert.equal(resultado.importe_linea, '19.000000')
  assert.equal(resultado.importe_icl, '6.000000')
  assert.equal(resultado.importe_idc, '4.000000')
  assert.equal(resultado.importe_imp_interno, '10.000000')
})

test('editar cantidad o precio elimina el ajuste antes de recalcular el importe visual', () => {
  const porCantidad = actualizarCampoItem(linea(), 'cantidad', 2)
  const porPrecio = actualizarCampoItem(linea(), 'precio_costo', 10)
  assert.equal(calcularImportesLineaVisual(porCantidad).importe_linea, '2566.190000')
  assert.equal(calcularImportesLineaVisual(porPrecio).importe_linea, '287270.000000')
})
