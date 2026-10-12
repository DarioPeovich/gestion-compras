import assert from 'node:assert/strict'
import test from 'node:test'

import { calcularComprobanteCompras } from '../src/services/calculoComprobanteComprasService.js'
import { clasificarDiferenciaTotal } from '../src/services/controlDiferenciaTotalComprasService.js'

// 4.4-D — Control del total con ICL, IDC e impuesto interno. Contrato vigente del pie fiscal (el que
// NuevoComprobante envía: sincronizarTributosFiscalesVisual): `imp_interno` es el AGREGADO de
// impuestos internos (ICL + IDC + impuesto interno no combustible), igual que el importe_imp_interno
// de cada línea; `icl` e `idc` son su desglose. El total reconstruido suma el agregado una sola vez.

const item = (cambios) => ({
  hfsql_articulos_id: 1001, articulo_descrip: 'Artículo', ajuste_precision_neto: '0.000000', importe_linea: 1,
  iva_tipo_id: '5', alicuota_iva: 21, importe_iva: 1, importe_icl: 0, importe_idc: 0, importe_imp_interno: 0,
  es_combustible: false, icl_unit: 0, idc_unit: 0, imp_interno_monto: 0, actualizar_costo: false, ...cambios,
})
const combustible = item({ cantidad: 1000, precio_costo: 100, es_combustible: true, icl_unit: 30, idc_unit: 5 }) // neto 100000; ICL 30000; IDC 5000
const conImpInterno = item({ hfsql_articulos_id: 1002, cantidad: 100, precio_costo: 200, imp_interno_monto: 40 }) // neto 20000; imp. interno 4000
const sinEspeciales = item({ hfsql_articulos_id: 1003, cantidad: 10, precio_costo: 500 }) // neto 5000

// Factura con pie fiscal confirmado: el total documental es la suma económica exacta.
const calcular = ({ items, icl = 0, idc = 0, noCombustible = 0, percepcion = 0, impInternoInformado }) => {
  const neto = items.reduce((suma, i) => suma + i.cantidad * i.precio_costo, 0)
  const iva = neto * 0.21
  const agregado = icl + idc + noCombustible
  const total = neto + iva + agregado + percepcion
  const calculo = calcularComprobanteCompras({
    items,
    tributos: percepcion === 0 ? [] : [{ tributo_id: 777, tributos_roles_id: 2, importe: percepcion }],
    ivaDetalleManual: [{ iva_tipo_id: '5', alicuota: 21, base_imponible: neto, importe_iva: iva }],
    pieOtros: { icl, idc, imp_interno: impInternoInformado ?? agregado, iibb: 0, munic: 0 },
    subtotalInformado: neto,
    totalInformado: total,
    usarPieFiscalConfirmado: true,
  })
  return { calculo, total, control: clasificarDiferenciaTotal({ totalDocumental: total.toFixed(2), totalCalculado: calculo.totalReconstruido }) }
}
const exacto = ({ calculo, total, control }) => {
  assert.equal(Number(calculo.totalReconstruido), total)
  assert.equal(Number(calculo.total), total)
  assert.equal(Number(control.diferenciaAbsoluta), 0)
}

test('sin tributos especiales: neto + IVA, sin regresión; los destinos en cero no agregan nada', () => {
  exacto(calcular({ items: [sinEspeciales] }))
})

test('ICL, IDC, impuesto interno, juntos y con percepción: el total reconstruido es exacto', () => {
  const casos = [
    { items: [combustible], icl: 30000, idc: 0, nombre: 'ICL' },
    { items: [combustible], icl: 0, idc: 5000, nombre: 'IDC' },
    { items: [conImpInterno], noCombustible: 4000, nombre: 'impuesto interno' },
    { items: [combustible], icl: 30000, idc: 5000, nombre: 'ICL + IDC' },
    { items: [combustible], icl: 30000, idc: 5000, percepcion: 3000, nombre: 'ICL + IDC + percepción' },
    { items: [combustible, conImpInterno, sinEspeciales], icl: 30000, idc: 5000, noCombustible: 4000, percepcion: 3000, nombre: 'los tres destinos' },
  ]
  for (const { nombre, ...caso } of casos) {
    const resultado = calcular(caso)
    assert.equal(Number(resultado.calculo.totalReconstruido), resultado.total, nombre)
    assert.equal(Number(resultado.control.diferenciaAbsoluta), 0, nombre)
  }
})

test('sin doble conteo: ICL e IDC entran una sola vez, dentro del agregado de impuestos internos', () => {
  const resultado = calcular({ items: [combustible], icl: 30000, idc: 5000 })
  exacto(resultado)
  assert.equal(resultado.calculo.importe_imp_interno, '35000.000000', 'agregado del pie')
  assert.deepEqual([resultado.calculo.importe_icl, resultado.calculo.importe_idc], ['30000.000000', '5000.000000'], 'desglose documental')
  // Las líneas calculan el mismo agregado: el pie es control documental del mismo importe.
  assert.equal(resultado.calculo.itemsCalculados[0].importe_imp_interno, '35000.000000')
})

test('un pie fuera de contrato (impuesto interno sin ICL/IDC) no pasa: la diferencia supera la tolerancia', () => {
  const resultado = calcular({ items: [combustible], icl: 30000, idc: 5000, impInternoInformado: 0 })
  assert.equal(Number(resultado.total) - Number(resultado.calculo.totalReconstruido), 35000)
  assert.equal(resultado.control.clasificacion, 'BLOQUEADA')
})
