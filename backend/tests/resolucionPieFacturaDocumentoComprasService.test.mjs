import assert from 'node:assert/strict'
import test from 'node:test'

import {
  construirConceptosPieFactura,
  pieFacturaListoParaRegistrar,
} from '../src/services/resolucionPieFacturaDocumentoComprasService.js'

const datos = () => ({
  ivaExtraido: [],
  tributosGlobalesExtraidos: [
    { codigoObservado: 'IMP', descripcionObservada: 'Impuesto', importe: '10.000000' },
    { codigoObservado: 'CERO', descripcionObservada: 'Cero', importe: '0.000000' },
  ],
  totalesExtraidos: {
    netoGravado: '100.000000', netoNoGravado: null, exento: null,
    iva: '21.000000', total: '131.000000',
    tributosTotalesExtraidos: [
      { codigoObservado: 'IMP', descripcionObservada: 'Impuesto', importe: '10' },
    ],
  },
  resolucionesPieFactura: [],
})

const resolverEstructurales = (entrada) => {
  entrada.resolucionesPieFactura.push(...[
    ['NETO_GRAVADO', 'NETO_GRAVADO'],
    ['IVA_TOTAL', 'IVA_TOTAL'],
    ['TOTAL_COMPROBANTE', 'TOTAL_COMPROBANTE'],
  ].map(([clave, conceptoEstructural]) => ({
    claveConcepto: `ESTRUCTURAL:${clave}`,
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural,
    tributoSesId: null,
  })))
}

test('deduplica el total tributario y conserva el cero observado', () => {
  const conceptos = construirConceptosPieFactura(datos())
  assert.deepEqual(conceptos.map((concepto) => [concepto.claveConcepto, concepto.importe]), [
    ['ESTRUCTURAL:NETO_GRAVADO', '100.000000'],
    ['ESTRUCTURAL:IVA_TOTAL', '21.000000'],
    ['ESTRUCTURAL:TOTAL_COMPROBANTE', '131.000000'],
    ['tributosGlobalesExtraidos:0', '10.000000'],
    ['tributosGlobalesExtraidos:1', '0.000000'],
  ])
})

test('listoParaRegistrar exige el total canónico y todo hecho material independiente resuelto', () => {
  const entrada = datos()
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura = []
  resolverEstructurales(entrada)
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null, tributoSesId: 5, tributosRolesID: 2,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
  entrada.resolucionesPieFactura = []
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'IVA_TOTAL', tributoSesId: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura[0].conceptoEstructural = 'TOTAL_COMPROBANTE'
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura.pop()
  entrada.totalesExtraidos.total = null
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
})

test('una segunda aparición con identidad IVA_TOTAL pertenece al concepto canónico', () => {
  const entrada = datos()
  entrada.tributosGlobalesExtraidos.push({
    codigoObservado: 'OTRA EVIDENCIA', descripcionObservada: null, importe: '999.000000',
  })
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:2', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'IVA_TOTAL', tributoSesId: null, tributosRolesID: null,
  })
  const conceptos = construirConceptosPieFactura(entrada)
  assert.equal(conceptos.filter((concepto) => (
    concepto.resolucion?.conceptoEstructural === 'IVA_TOTAL'
      || concepto.claveConcepto === 'ESTRUCTURAL:IVA_TOTAL'
  )).length, 1)
  assert.equal(conceptos.some((concepto) => concepto.claveConcepto === 'tributosGlobalesExtraidos:2'), false)
  assert.equal(entrada.tributosGlobalesExtraidos.length, 3)
  assert.equal(entrada.resolucionesPieFactura.length, 1)
})

test('igual importe no fusiona semánticas distintas, percepciones ni resúmenes', () => {
  const entrada = datos()
  entrada.totalesExtraidos.netoGravado = '21.000000'
  entrada.tributosGlobalesExtraidos[0].importe = '21.000000'
  entrada.totalesExtraidos.tributosTotalesExtraidos = [{
    codigoObservado: null, descripcionObservada: 'Resumen documental', importe: '21.000000',
  }]
  const claves = construirConceptosPieFactura(entrada).map((concepto) => concepto.claveConcepto)
  assert.ok(claves.includes('ESTRUCTURAL:NETO_GRAVADO'))
  assert.ok(claves.includes('ESTRUCTURAL:IVA_TOTAL'))
  assert.ok(claves.includes('tributosGlobalesExtraidos:0'))
  assert.ok(claves.includes('totalesExtraidos.tributosTotalesExtraidos:0'))
})

test('INFORMACION_ADICIONAL no bloquea el pie ni compite con el total final', () => {
  const entrada = datos()
  resolverEstructurales(entrada)
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0',
    tipoResolucion: 'INFORMACION_ADICIONAL',
    conceptoEstructural: null,
    tributoSesId: null,
    tributosRolesID: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
})

test('cero no bloquea y Decimal(14,6) debe ser exactamente representable', () => {
  const entrada = datos()
  resolverEstructurales(entrada)
  entrada.tributosGlobalesExtraidos[0].importe = '0'
  entrada.totalesExtraidos.tributosTotalesExtraidos[0].importe = '0'
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
  entrada.totalesExtraidos.total = '1.0000001'
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.totalesExtraidos.total = '1.0000000'
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
})

test('una etiqueta estructural sin importe conserva evidencia pero no crea concepto económico', () => {
  const entrada = datos()
  resolverEstructurales(entrada)
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0',
    tipoResolucion: 'INFORMACION_ADICIONAL',
    conceptoEstructural: null,
    tributoSesId: null,
    tributosRolesID: null,
  })
  entrada.conceptosPieObservados = [
    {
      orden: 1,
      semantica: 'EXENTO',
      etiquetaObservada: 'Exento',
      valorObservado: null,
      valorDecimal: null,
    },
    {
      orden: 2,
      semantica: 'NETO_NO_GRAVADO',
      etiquetaObservada: 'No gravado',
      valorObservado: '',
      valorDecimal: null,
    },
  ]

  const conceptos = construirConceptosPieFactura(entrada)
  assert.equal(conceptos.some(({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:EXENTO'), false)
  assert.equal(conceptos.some(({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_NO_GRAVADO'), false)
  assert.equal(entrada.conceptosPieObservados.length, 2)
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
})

test('cero explícito y un importe material estructural continúan siendo hechos documentales', () => {
  const entrada = datos()
  entrada.totalesExtraidos.netoGravado = null
  entrada.conceptosPieObservados = [
    {
      orden: 1,
      semantica: 'EXENTO',
      etiquetaObservada: 'Exento',
      valorObservado: '0,00',
      valorDecimal: 0,
    },
    {
      orden: 2,
      semantica: 'NETO_NO_GRAVADO',
      etiquetaObservada: 'No gravado',
      valorObservado: '0,00',
      valorDecimal: 0,
    },
    {
      orden: 3,
      semantica: 'NETO_GRAVADO',
      etiquetaObservada: 'Neto gravado',
      valorObservado: '125,50',
      valorDecimal: '125.50',
    },
  ]

  const conceptos = construirConceptosPieFactura(entrada)
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:EXENTO',
  )?.importe, '0')
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_NO_GRAVADO',
  )?.importe, '0')
  assert.equal(conceptos.find(
    ({ claveConcepto }) => claveConcepto === 'ESTRUCTURAL:NETO_GRAVADO',
  )?.importe, '125.50')
})

test('recupera el total canónico desde evidencia estructural segura sin relajar su resolución', () => {
  const entrada = {
    conceptosPieObservados: [{
      orden: 8,
      semantica: 'TOTAL_COMPROBANTE',
      valorObservado: '65787.1',
      valorDecimal: null,
      etiquetaObservada: 'Total',
    }],
    totalesExtraidos: { total: null },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [],
  }
  const total = construirConceptosPieFactura(entrada).find(
    (concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  )
  assert.equal(total?.importe, '65787.1')
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)

  entrada.resolucionesPieFactura.push({
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
    tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE',
    tributoSesId: null,
    tributosRolesID: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), true)
})

test('evidencia estructural no parseable permanece pendiente sin fabricar un total', () => {
  const entrada = {
    conceptosPieObservados: [{
      orden: 1,
      semantica: 'TOTAL_COMPROBANTE',
      valorObservado: '65.787.10',
      valorDecimal: null,
      etiquetaObservada: 'Total',
    }],
    totalesExtraidos: { total: null },
    ivaExtraido: [],
    tributosGlobalesExtraidos: [],
    resolucionesPieFactura: [{
      claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
      tipoResolucion: 'ESTRUCTURAL',
      conceptoEstructural: 'TOTAL_COMPROBANTE',
      tributoSesId: null,
      tributosRolesID: null,
    }],
  }
  const total = construirConceptosPieFactura(entrada).find(
    (concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  )
  assert.ok(total)
  assert.equal(total.importe, null)
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
})
