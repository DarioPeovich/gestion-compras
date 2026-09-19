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

test('sólo el total canónico confirmado bloquea y el resto del pie puede quedar sin resolver', () => {
  const entrada = datos()
  entrada.resolucionesPieFactura.push({
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL',
    conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null,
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
