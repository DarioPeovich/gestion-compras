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

test('un importe material sin resolución o TRIBUTO_SES sin ID bloquea registración', () => {
  const entrada = datos()
  resolverEstructurales(entrada)
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'tributosGlobalesExtraidos:0', tipoResolucion: 'TRIBUTO_SES',
    conceptoEstructural: null, tributoSesId: null,
  })
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura.at(-1).tributoSesId = 6
  assert.equal(pieFacturaListoParaRegistrar(entrada), false)
  entrada.resolucionesPieFactura.at(-1).tributosRolesID = 2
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
