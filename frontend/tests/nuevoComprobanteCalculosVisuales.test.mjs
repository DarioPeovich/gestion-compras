import assert from 'node:assert/strict'
import test from 'node:test'

import {
  COMPOSICION_IMPUESTO_INTERNO,
  actualizarTributoFiscalVisual,
  calcularDiferenciaVisual,
  calcularImporteIvaFiscalPropuesto,
  calcularImportesLineaVisual,
  calcularIvaAgrupadoVisual,
  calcularResumenVisual,
  calcularTotalFiscalVisual,
  calcularTotalesIvaVisual,
  impuestoInternoMixtoEsConsistente,
  registrarIntervencionIvaFiscal,
  registrarIntervencionTributoFiscal,
  sincronizarIvaFiscalVisual,
  sincronizarTributosFiscalesVisual,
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

test('el total suma una sola vez la colección genérica de tributos SES', () => {
  const base = linea({ cantidad: 1, precio_costo: 100, ajuste_precision_neto: 0 })
  const item = { ...base, ...calcularImportesLineaVisual(base) }
  assert.equal(calcularResumenVisual({
    items: [item],
    tributosAdicionales: [{ tributoSesId: 6, importe: '4.310000' }],
  }).total, '125.310000')
})

test('el Total simplificado utiliza los conceptos fiscales confirmados', () => {
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '10000.30', importe_iva: '2100.01' }],
    pieOtros: { imp_interno: 0, iibb: 0, munic: 0 },
  }), '12100.310000')
})

test('el Total detallado utiliza el pie fiscal y no la reconstrucción operativa', () => {
  const totalFiscal = calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '100.30', importe_iva: '21.01' }],
    pieOtros: { imp_interno: '2.20', iibb: 0, munic: 0 },
  })
  assert.equal(totalFiscal, '123.510000')
  assert.notEqual(totalFiscal, calcularResumenVisual({
    items: [{ importe_linea: '99', importe_iva: '20.79', importe_imp_interno: '2' }],
  }).total)
})

test('ICL e IDC son apertura y el Total incorpora Impuesto Interno una sola vez', () => {
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '10000', importe_iva: '2100' }],
    pieOtros: { icl: '3317', idc: '391', imp_interno: '3708', iibb: 0, munic: 0 },
    tributosAdicionales: [
      { tributoSesId: 8, tributosRolesID: 1, importe: '3317' },
      { tributoSesId: 9, tributosRolesID: 1, importe: '391' },
      { tributoSesId: 4, tributosRolesID: 1, importe: '3708' },
    ],
  }), '15808.000000')
})

test('el Total evita solapamientos conocidos y no incorpora retenciones', () => {
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '100', importe_iva: '21' }],
    pieOtros: { imp_interno: 0, iibb: '3', munic: '4' },
    tributosAdicionales: [
      { tributoSesId: 5, tributosRolesID: 2, importe: '3' },
      { tributoSesId: 7, tributosRolesID: 2, importe: '4' },
      { tributoSesId: 6, tributosRolesID: 2, importe: '5' },
      { tributoSesId: 10, tributosRolesID: 3, importe: '99' },
      { tributoSesId: 12, tributosRolesID: 4, importe: '99' },
      { tributoSesId: 11, tributosRolesID: 1, importe: '6', representadoEnLineas: true },
    ],
  }), '133.000000')
})

test('tributos dinámicos participan cuando sus campos legacy equivalentes son cero', () => {
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '100', importe_iva: '21' }],
    pieOtros: { imp_interno: 0, iibb: 0, munic: 0 },
    tributosAdicionales: [
      { tributoSesId: 4, tributosRolesID: 1, importe: '2' },
      { tributoSesId: 5, tributosRolesID: 2, importe: '3' },
      { tributoSesId: 7, tributosRolesID: 2, importe: '4' },
    ],
  }), '130.000000')
})

test('acumula percepciones dinámicas distintas y conserva exclusiones vigentes', () => {
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '100', importe_iva: '21' }],
    pieOtros: { imp_interno: 0, iibb: 0, munic: 0 },
    tributosAdicionales: [
      { tributoSesId: 5, tributosRolesID: 2, importe: '3' },
      { tributoSesId: 6, tributosRolesID: 2, importe: '5' },
      { tributoSesId: 13, tributosRolesID: 2, importe: '7' },
      { tributoSesId: 10, tributosRolesID: 3, importe: '99' },
      { tributoSesId: 11, tributosRolesID: 1, importe: '99', representadoEnLineas: true },
    ],
  }), '136.000000')
})

test('Trafigura incorpora IIBB dinámica y conserva diferencia documental de un centavo', () => {
  const totalSes = calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '60835453.04', importe_iva: '12775445.14' }],
    pieOtros: {
      icl: '12767672.69', idc: '1280783.38', imp_interno: '14048456.07',
      iibb: 0, munic: 0,
    },
    tributosAdicionales: [{
      tributoSesId: 5, tributosRolesID: 2, importe: '2546052.91',
      representadoEnLineas: false,
    }],
  })

  assert.equal(totalSes, '90205407.160000')
  assert.equal(calcularDiferenciaVisual('90205407.17', totalSes), '0.010000')
})

test('editar conceptos fiscales actualiza Total y Diferencia con decimal exacto', () => {
  const inicial = calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '10000.30', importe_iva: '2100.063' }],
  })
  const editado = calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '10000.30', importe_iva: '2100.01' }],
  })
  assert.equal(inicial, '12100.363000')
  assert.equal(editado, '12100.310000')
  assert.equal(calcularDiferenciaVisual('12100.31', editado), '0.000000')
})

test('Lincoln concilia línea, IVA, impuesto interno y tributo global sin duplicación', () => {
  const item = {
    importe_linea: '143724.530000',
    importe_iva: '30182.150000',
    importe_imp_interno: '10987.670000',
  }
  assert.deepEqual(calcularResumenVisual({
    items: [item],
    tributosAdicionales: [{ tributoSesId: 6, importe: '4311.740000' }],
  }), {
    subtotal: '143724.530000',
    iva: '30182.150000',
    total: '189206.090000',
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

const combustible = ({ cantidad, costo, icl, idc }) => {
  const base = linea({
    cantidad,
    precio_costo: costo,
    ajuste_precision_neto: 0,
    es_combustible: true,
    icl_unit: icl,
    idc_unit: idc,
  })
  return { ...base, ...calcularImportesLineaVisual(base) }
}

const calculadosTributos = (items) => ({
  icl: items.reduce((total, item) => total + Number(item.importe_icl), 0),
  idc: items.reduce((total, item) => total + Number(item.importe_idc), 0),
  imp_interno: items.reduce(
    (total, item) => total + Number(item.importe_imp_interno),
    0,
  ),
})

test('source prop no interviene tributos y source event interviene ICL, IDC e Impuesto Interno', () => {
  const inicial = { icl: false, idc: false, imp_interno: false }
  for (const campo of ['icl', 'idc', 'imp_interno']) {
    assert.strictEqual(
      registrarIntervencionTributoFiscal(inicial, campo, { source: 'prop' }),
      inicial,
    )
    assert.equal(
      registrarIntervencionTributoFiscal(inicial, campo, { source: 'event' })[campo],
      true,
    )
  }
})

test('source prop no interviene Neto/IVA y source event marca sólo el concepto editado', () => {
  const inicial = { base: false, importe: false }
  assert.strictEqual(
    registrarIntervencionIvaFiscal(inicial, 'base_imponible', { source: 'prop' }),
    inicial,
  )
  assert.strictEqual(
    registrarIntervencionIvaFiscal(inicial, 'importe_iva', { source: 'prop' }),
    inicial,
  )
  assert.deepEqual(
    registrarIntervencionIvaFiscal(inicial, 'base_imponible', { source: 'event' }),
    { base: true, importe: false },
  )
  assert.deepEqual(
    registrarIntervencionIvaFiscal(inicial, 'importe_iva', { source: 'event' }),
    { base: false, importe: true },
  )
})

test('Simplificado propone IVA al cargar Base y al cambiar alícuota', () => {
  assert.equal(calcularImporteIvaFiscalPropuesto('10000.03', '21'), 2100.006)
  assert.equal(calcularImporteIvaFiscalPropuesto('10000', '21'), 2100)
  assert.equal(calcularImporteIvaFiscalPropuesto('10000', '10.5'), 1050)

  const trasCambiarAlicuota = registrarIntervencionIvaFiscal(
    { base: true, importe: false },
    'iva_tipo_id',
    { source: 'event' },
  )
  assert.deepEqual(trasCambiarAlicuota, { base: true, importe: false })
})

test('Simplificado conserva IVA manual ante cambios posteriores de Base', () => {
  const intervenciones = registrarIntervencionIvaFiscal(
    { base: true, importe: false },
    'importe_iva',
    { source: 'event' },
  )
  const filas = sincronizarIvaFiscalVisual({
    filasFiscales: [filaIva('11000.03', '2100.01')],
    filasCalculadas: [filaIva('11000.03', '2310.0063')],
    baseIntervenida: intervenciones.base,
    importeIntervenido: intervenciones.importe,
  })
  assert.equal(filas[0].base_imponible, '11000.03')
  assert.equal(filas[0].importe_iva, '2100.01')
})

test('tributos fiscales automáticos siguen cantidad, alta y baja de combustibles', () => {
  const automaticos = { icl: false, idc: false, imp_interno: false }
  const vacio = { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 }
  const nafta10 = combustible({ cantidad: 10, costo: 1180, icl: 305, idc: 19 })
  let pie = sincronizarTributosFiscalesVisual({
    pieFiscal: vacio,
    calculados: calculadosTributos([nafta10]),
    intervenidos: automaticos,
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.deepEqual(
    { icl: pie.icl, idc: pie.idc, imp_interno: pie.imp_interno },
    { icl: 3050, idc: 190, imp_interno: '3240.000000' },
  )

  const nafta1 = combustible({ cantidad: 1, costo: 1180, icl: 305, idc: 19 })
  const gasoil11 = combustible({ cantidad: 11, costo: 1592, icl: 251, idc: 31 })
  pie = sincronizarTributosFiscalesVisual({
    pieFiscal: pie,
    calculados: calculadosTributos([nafta1, gasoil11]),
    intervenidos: automaticos,
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.deepEqual(
    { icl: pie.icl, idc: pie.idc, imp_interno: pie.imp_interno },
    { icl: 3066, idc: 360, imp_interno: '3426.000000' },
  )

  pie = sincronizarTributosFiscalesVisual({
    pieFiscal: pie,
    calculados: calculadosTributos([nafta1]),
    intervenidos: automaticos,
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.deepEqual(
    { icl: pie.icl, idc: pie.idc, imp_interno: pie.imp_interno },
    { icl: 305, idc: 19, imp_interno: '324.000000' },
  )
})

test('un ICL fiscal intervenido permanece y recompone II ante un recálculo operativo', () => {
  const intervenidos = registrarIntervencionTributoFiscal(
    { icl: false, idc: false, imp_interno: false },
    'icl',
    { source: 'event' },
  )
  const pie = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: 999, idc: 19, imp_interno: 324 },
    calculados: calculadosTributos([
      combustible({ cantidad: 11, costo: 1592, icl: 251, idc: 31 }),
    ]),
    intervenidos,
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.equal(pie.icl, 999)
  assert.equal(pie.idc, 341)
  assert.equal(pie.imp_interno, '1340.000000')
})

test('combustible puro recompone II y Total al editar ICL o IDC', () => {
  const inicial = { icl: '3066', idc: '360', imp_interno: '3426' }
  const trasIcl = actualizarTributoFiscalVisual({
    pieFiscal: inicial,
    campo: 'icl',
    valor: '3066.50',
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.equal(trasIcl.imp_interno, '3426.500000')
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '18692.500', importe_iva: '3925.425' }],
    pieOtros: trasIcl,
  }), '26044.425000')

  const trasIdc = actualizarTributoFiscalVisual({
    pieFiscal: trasIcl,
    campo: 'idc',
    valor: '360.20',
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.equal(trasIdc.imp_interno, '3426.700000')
})

test('combustible puro no admite convertir II en un tercer valor independiente', () => {
  const inicial = { icl: '3066', idc: '360', imp_interno: '3426' }
  assert.strictEqual(actualizarTributoFiscalVisual({
    pieFiscal: inicial,
    campo: 'imp_interno',
    valor: '4000',
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  }), inicial)
})

test('no combustible mantiene II independiente de ICL e IDC', () => {
  const actualizado = actualizarTributoFiscalVisual({
    pieFiscal: { icl: 0, idc: 0, imp_interno: '500' },
    campo: 'imp_interno',
    valor: '500.25',
    composicion: COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE,
  })
  assert.equal(actualizado.imp_interno, '500.25')
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '100', importe_iva: '21' }],
    pieOtros: actualizado,
  }), '621.250000')
})

test('mixto preserva el componente no combustible al editar ICL e IDC', () => {
  const inicial = { icl: '3066', idc: '360', imp_interno: '3926' }
  const trasIcl = actualizarTributoFiscalVisual({
    pieFiscal: inicial,
    campo: 'icl',
    valor: '3066.50',
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
  })
  assert.equal(trasIcl.imp_interno, '3926.500000')
  const trasIdc = actualizarTributoFiscalVisual({
    pieFiscal: trasIcl,
    campo: 'idc',
    valor: '360.20',
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
  })
  assert.equal(trasIdc.imp_interno, '3926.700000')
  assert.equal(calcularTotalFiscalVisual({
    filasIva: [{ base_imponible: '18692.500', importe_iva: '3925.425' }],
    pieOtros: trasIdc,
  }), '26544.625000')
})

test('mixto reinterpreta el residual al editar II y lo preserva al cambiar ICL', () => {
  const trasIi = actualizarTributoFiscalVisual({
    pieFiscal: { icl: '3066.50', idc: '360', imp_interno: '3926.50' },
    campo: 'imp_interno',
    valor: '3927',
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
  })
  const trasIcl = actualizarTributoFiscalVisual({
    pieFiscal: trasIi,
    campo: 'icl',
    valor: '3067',
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
  })
  assert.equal(trasIcl.imp_interno, '3927.500000')
})

test('mixto detecta un residual no combustible negativo', () => {
  assert.equal(impuestoInternoMixtoEsConsistente({
    icl: '3066.50', idc: '360', imp_interno: '3426.49',
  }), false)
  assert.equal(impuestoInternoMixtoEsConsistente({
    icl: '3066.50', idc: '360', imp_interno: '3426.50',
  }), true)
})

test('mixto conserva correcciones fiscales y residual manual ante cambios de artículos', () => {
  const resultado = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: '3067', idc: '360', imp_interno: '3927.50' },
    calculados: { icl: '4000', idc: '500', imp_interno: '5100' },
    intervenidos: { icl: true, idc: true, imp_interno: true },
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
    impuestoInternoNoCombustibleCalculado: '600',
  })
  assert.deepEqual(resultado, {
    icl: '3067', idc: '360', imp_interno: '3927.500000',
  })
})

test('OCR fiscal protegido conserva combustible puro y mixto ante recálculos operativos', () => {
  const puro = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: '3066.50', idc: '360.20', imp_interno: '3426.70' },
    calculados: { icl: '4000', idc: '500', imp_interno: '4500' },
    intervenidos: { icl: true, idc: true, imp_interno: true },
    composicion: COMPOSICION_IMPUESTO_INTERNO.COMBUSTIBLE,
  })
  assert.deepEqual(puro, {
    icl: '3066.50', idc: '360.20', imp_interno: '3426.700000',
  })

  const mixto = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: '3066.50', idc: '360', imp_interno: '3926.50' },
    calculados: { icl: '4000', idc: '500', imp_interno: '5100' },
    intervenidos: { icl: true, idc: true, imp_interno: true },
    composicion: COMPOSICION_IMPUESTO_INTERNO.MIXTO,
    impuestoInternoNoCombustibleCalculado: '600',
  })
  assert.deepEqual(mixto, {
    icl: '3066.50', idc: '360', imp_interno: '3926.500000',
  })
})

test('Simplificado conserva la derivación histórica al informar ICL o IDC', () => {
  const resultado = actualizarTributoFiscalVisual({
    pieFiscal: { icl: 0, idc: 0, imp_interno: '500' },
    campo: 'icl',
    valor: '10',
    composicion: COMPOSICION_IMPUESTO_INTERNO.NO_COMBUSTIBLE,
  })
  assert.equal(resultado.imp_interno, '10.000000')
})

const filaIva = (base, importe = Number(base) * 0.21) => ({
  _uid: 'iva-3-21',
  iva_tipo_id: '3',
  alicuota: '21.000000',
  base_imponible: base,
  importe_iva: importe,
})

test('editar IVA no congela Neto y editar Neto no pisa un IVA manual', () => {
  let intervenciones = registrarIntervencionIvaFiscal(
    { base: false, importe: false },
    'importe_iva',
    { source: 'event' },
  )
  let filas = sincronizarIvaFiscalVisual({
    filasFiscales: [filaIva(100, 21.01)],
    filasCalculadas: [filaIva('200.000000', '42.000000')],
    baseIntervenida: intervenciones.base,
    importeIntervenido: intervenciones.importe,
  })
  assert.equal(filas[0].base_imponible, '200.000000')
  assert.equal(filas[0].importe_iva, 21.01)

  intervenciones = registrarIntervencionIvaFiscal(
    intervenciones,
    'base_imponible',
    { source: 'event' },
  )
  filas = sincronizarIvaFiscalVisual({
    filasFiscales: [{ ...filas[0], base_imponible: 250 }],
    filasCalculadas: [filaIva('300.000000', '63.000000')],
    baseIntervenida: intervenciones.base,
    importeIntervenido: intervenciones.importe,
  })
  assert.equal(filas[0].base_imponible, 250)
  assert.equal(filas[0].importe_iva, 21.01)
})

test('Neto manual propone IVA a tres decimales mientras el importe siga automático', () => {
  const intervenciones = registrarIntervencionIvaFiscal(
    { base: false, importe: false },
    'base_imponible',
    { source: 'event' },
  )
  const filas = sincronizarIvaFiscalVisual({
    filasFiscales: [filaIva(100.01, 21)],
    filasCalculadas: [filaIva('200.000000', '42.000000')],
    baseIntervenida: intervenciones.base,
    importeIntervenido: intervenciones.importe,
  })
  assert.equal(filas[0].base_imponible, 100.01)
  assert.equal(filas[0].importe_iva, 21.002)
})

test('OCR protege Neto e IVA documentales WINEROD frente a efectos automáticos', () => {
  const filas = sincronizarIvaFiscalVisual({
    filasFiscales: [filaIva('213573.10', '44850.35')],
    filasCalculadas: [filaIva('213572.899200', '44850.308832')],
    baseIntervenida: true,
    importeIntervenido: true,
  })
  assert.equal(filas[0].base_imponible, '213573.10')
  assert.equal(filas[0].importe_iva, '44850.35')

  const pie = sincronizarTributosFiscalesVisual({
    pieFiscal: { icl: 0, idc: 0, imp_interno: '12227.30' },
    calculados: { icl: 0, idc: 0, imp_interno: '12225.600000' },
    intervenidos: { icl: false, idc: false, imp_interno: true },
  })
  assert.equal(pie.imp_interno, '12227.30')
})

test('reset conceptual de flags devuelve la carga manual al seguimiento automático', () => {
  const filas = sincronizarIvaFiscalVisual({
    filasFiscales: [filaIva(100, 21.01)],
    filasCalculadas: [filaIva('200.000000', '42.000000')],
    baseIntervenida: false,
    importeIntervenido: false,
  })
  assert.equal(filas[0].base_imponible, '200.000000')
  assert.equal(filas[0].importe_iva, '42.000000')
})

test('ingreso simplificado: la fila inicial y la agregada usan IVA 21 % buscado por porcentaje; sin 21 % en el catálogo se conserva el primero', async () => {
  const { readFile } = await import('node:fs/promises')
  const { tipoIvaPredeterminado } = await import('../src/components/comprobantes/nuevoComprobanteCalculosVisuales.js')
  const cero = { ivaTiposID: 1, alicuota: 0 }
  const diez = { ivaTiposID: 2, alicuota: 10.5 }
  assert.equal(tipoIvaPredeterminado([cero, diez, { ivaTiposID: 3, alicuota: 21 }]).ivaTiposID, 3)
  assert.equal(tipoIvaPredeterminado([{ ivaTiposID: 8, alicuota: '21.00' }, cero]).ivaTiposID, 8, 'por porcentaje, no por identificador')
  assert.equal(tipoIvaPredeterminado([cero, diez]), cero)
  assert.equal(tipoIvaPredeterminado([]), null)
  const componente = await readFile(new URL('../src/components/comprobantes/NuevoComprobante.jsx', import.meta.url), 'utf8')
  assert.equal(componente.split('tipoIvaPredeterminado(tiposIva)').length - 1, 2, 'fila inicial y «Agregar alícuota»')
})
