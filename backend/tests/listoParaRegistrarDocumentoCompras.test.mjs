import assert from 'node:assert/strict'
import test from 'node:test'

import { documentoComprasListoParaRegistrar } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { conciliarEconomiaDocumentoCompras } from '../src/services/resolucionEconomicaRevisionDocumentoComprasService.js'

const resolucionTotal = {
  claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
  tipoResolucion: 'ESTRUCTURAL',
  conceptoEstructural: 'TOTAL_COMPROBANTE',
  tributoSesId: null,
  tributosRolesID: null,
}
const resolucionEstructural = (conceptoEstructural) => ({
  claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`,
  tipoResolucion: 'ESTRUCTURAL',
  conceptoEstructural,
  tributoSesId: null,
  tributosRolesID: null,
})

const destinoConfirmado = (valor) => ({
  estado: 'CONFIRMADA',
  motivo: null,
  origen: 'EVALUADOR',
  valorUnitarioSesConfirmado: valor,
  valorConfirmado: valor,
  valorDocumental: null,
  magnitudDocumental: null,
})

// Línea resuelta: 10 × 100 = neto 1000; el pie declara neto 990 → DIFERENCIA_DOCUMENTAL.
const datosConDiferencia = () => ({
  schemaVersion: 'compras_documento_v2',
  resolucionCantidadDocumento: { semanticaCantidad: 'UNIDADES' },
  totalesExtraidos: { netoGravado: '990.00', iva: '207.90', total: '1197.90' },
  resolucionesPieFactura: [
    resolucionEstructural('NETO_GRAVADO'),
    resolucionEstructural('IVA_TOTAL'),
    resolucionTotal,
  ],
  lineas: [{
    numeroLinea: 1,
    tipoLinea: 'ARTICULO',
    extraido: { cantidad: '10', importeTotalLinea: null },
    resolucionArticulo: { estado: 'RESUELTO', articuloId: 501 },
    resolucionCantidad: { estado: 'CONFIRMADA', cantidadSesConfirmada: '10.000000' },
    resolucionEconomica: {
      precioCosto: destinoConfirmado('100.000000'),
      ajustePrecisionNeto: destinoConfirmado('0.000000'),
      impInterno: destinoConfirmado('0.000000'),
    },
  }],
})

const maestros = new Map([[501, { alicuota_iva: '21.000000' }]])

test('líneas resueltas + Total Final confirmado + DIFERENCIA_DOCUMENTAL ⇒ listoParaRegistrar', () => {
  const datos = datosConDiferencia()
  const conciliacion = conciliarEconomiaDocumentoCompras({ datos, maestrosPorId: maestros })

  assert.equal(conciliacion.estado, 'NO_CONCILIADA')
  assert.equal(conciliacion.motivo, 'DIFERENCIA_DOCUMENTAL')
  assert.equal(conciliacion.comprobaciones.neto, false)
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos }), true)
})

test('falta la resolución económica de una línea ⇒ no está listo', () => {
  const datos = datosConDiferencia()
  delete datos.lineas[0].resolucionEconomica
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v2', datos }), false)
})

test('CONCEPTO V2 sin contrato legacy exige resolución económica confirmada antes de ingresar', () => {
  const datos = datosConDiferencia()
  datos.lineas.push({
    numeroLinea: 7,
    tipoLinea: 'CONCEPTO',
    extraido: {
      descripcion: 'SERVICIOS LOGISTICOS', cantidad: '1',
      precioUnitarioFinal: null, netoLinea: null,
    },
    resolucionArticulo: { estado: 'NO_APLICA', articuloId: null },
  })
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos,
  }), false)

  datos.lineas[1].resolucionEconomica = {
    precioCosto: { estado: 'CONFIRMADA', valorUnitarioSesConfirmado: '2081.640000' },
    ajustePrecisionNeto: { estado: 'CONFIRMADA', valorConfirmado: '0.000000' },
    iva: { estado: 'CONFIRMADA', alicuotaConfirmada: '21.000000', ivaTipoIdConfirmado: 5 },
  }
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos,
  }), true)
})

test('CONCEPTO con importe IVA pero sin alícuota no usa el atajo legacy', () => {
  const datos = datosConDiferencia()
  datos.lineas.push({
    numeroLinea: 7,
    tipoLinea: 'CONCEPTO',
    extraido: {
      descripcion: 'SERVICIOS LOGISTICOS', cantidad: '1',
      precioUnitarioFinal: '2081.64', netoLinea: '2081.64',
      ivaImporte: '437.14', ivaAlicuota: null,
    },
    resolucionArticulo: { estado: 'NO_APLICA', articuloId: null },
  })
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos,
  }), false)
})

test('Total Final Documental sin resolver o no inequívoco ⇒ no está listo', () => {
  const sinResolver = { ...datosConDiferencia(), resolucionesPieFactura: [] }
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos: sinResolver,
  }), false)

  const duplicado = {
    ...datosConDiferencia(),
    resolucionesPieFactura: [
      resolucionTotal,
      { ...resolucionTotal, claveConcepto: 'tributosGlobalesExtraidos:0' },
    ],
  }
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos: duplicado,
  }), false)

  const sinTotal = datosConDiferencia()
  delete sinTotal.totalesExtraidos.total
  assert.equal(documentoComprasListoParaRegistrar({
    jsonSchemaVersion: 'compras_documento_v2', datos: sinTotal,
  }), false)
})

test('documentos anteriores a OCR v2 conservan listoParaRegistrar = true', () => {
  assert.equal(documentoComprasListoParaRegistrar({ jsonSchemaVersion: 'compras_documento_v1', datos: {} }), true)
})
