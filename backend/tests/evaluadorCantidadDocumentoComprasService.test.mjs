import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  evaluarCantidadDocumentoCompras,
  RESOLUCION_CANTIDAD_MOTIVOS,
} from '../src/services/evaluadorCantidadDocumentoComprasService.js'

const evaluar = (cambios = {}) => evaluarCantidadDocumentoCompras({
  cantidadDocumental: '20',
  semanticaCantidad: 'UNIDADES',
  packVenta: '4',
  packCompra: '24',
  relacionProveedorDisponible: true,
  ...cambios,
})

test('evalúa UNIDADES mediante división decimal por pack venta', () => {
  assert.equal(evaluar().cantidadSesPropuesta, '5.000000')
  assert.equal(evaluar({ cantidadDocumental: '10', packVenta: '1' }).cantidadSesPropuesta, '10.000000')
})

test('evalúa PACK mediante pack compra y pack venta', () => {
  assert.equal(evaluar({ cantidadDocumental: '3', semanticaCantidad: 'PACK' }).cantidadSesPropuesta, '18.000000')
  assert.equal(evaluar({ cantidadDocumental: '2', semanticaCantidad: 'PACK', packVenta: '1' }).cantidadSesPropuesta, '48.000000')
})

test('Pack Venta cero, null o no positivo usa uno; positivo se respeta', () => {
  for (const packVenta of [0, '0', null, -2]) {
    const resultado = evaluar({ packVenta })
    assert.equal(resultado.estado, 'PROPUESTA')
    assert.equal(resultado.cantidadSesPropuesta, '20.000000')
  }
  assert.equal(evaluar({ packVenta: 4 }).cantidadSesPropuesta, '5.000000')
})

test('PACK usa Pack Venta efectivo sin aplicar default a Pack Compra', () => {
  for (const packVenta of [0, null]) {
    assert.equal(evaluar({ cantidadDocumental: '2', semanticaCantidad: 'PACK', packVenta })
      .cantidadSesPropuesta, '48.000000')
    for (const packCompra of [0, null, -1, 'inválido']) {
      const resultado = evaluar({ semanticaCantidad: 'PACK', packVenta, packCompra })
      assert.equal(resultado.estado, 'AMBIGUA')
      assert.equal(resultado.motivo, RESOLUCION_CANTIDAD_MOTIVOS.PACK_COMPRA_INVALIDO)
      assert.equal(resultado.cantidadSesPropuesta, null)
    }
  }
  assert.equal(evaluar({ cantidadDocumental: '1', semanticaCantidad: 'PACK', packVenta: 0 })
    .cantidadSesPropuesta, '24.000000')
})

test('rechaza resultados no exactos sin redondear a la precisión de Decimal ni a seis decimales', () => {
  for (const entrada of [
    { cantidadDocumental: '1.00000000000000000000000000000000000000001', packVenta: 1 },
    { cantidadDocumental: '1.0000001', packVenta: '1' },
    { cantidadDocumental: '1', packVenta: '3' },
    { cantidadDocumental: '100000000', packVenta: '1' },
    { cantidadDocumental: '1', semanticaCantidad: 'PACK',
      packCompra: '1.00000000000000000000000000000000000000001', packVenta: '1' },
  ]) {
    assert.deepEqual(evaluar(entrada), {
      estado: 'AMBIGUA', cantidadSesPropuesta: null, cantidadSesConfirmada: null,
      origen: 'EVALUADOR', motivo: 'RESULTADO_NO_REPRESENTABLE',
    })
  }
})

test('acepta cancelaciones exactas y límites de Decimal(14,6)', () => {
  const preciso = '1.00000000000000000000000000000000000000001'
  for (const [entrada, esperado] of [
    [{ cantidadDocumental: preciso, packVenta: preciso }, '1.000000'],
    [{ cantidadDocumental: '0.000001', packVenta: '1' }, '0.000001'],
    [{ cantidadDocumental: '99999999.999999', packVenta: '1' }, '99999999.999999'],
  ]) assert.equal(evaluar(entrada).cantidadSesPropuesta, esperado)
})

test('devuelve motivos estables para entradas ambiguas', () => {
  assert.equal(evaluar({ packVenta: 'inválido' }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.PACK_VENTA_INVALIDO)
  assert.equal(evaluar({ semanticaCantidad: 'PACK', packCompra: null }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.PACK_COMPRA_INVALIDO)
  assert.equal(evaluar({ semanticaCantidad: null }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.SEMANTICA_NO_DEFINIDA)
  assert.equal(evaluar({ cantidadDocumental: 'no-decimal' }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.CANTIDAD_DOCUMENTAL_INVALIDA)
  assert.equal(evaluar({ semanticaCantidad: 'PACK', relacionProveedorDisponible: false }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.RELACION_PROVEEDOR_NO_DISPONIBLE)
  assert.equal(evaluar({ cantidadDocumental: '1', packVenta: '3' }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.RESULTADO_NO_REPRESENTABLE)
})

test('PACK positivo menor que uno conserva propuesta pero requiere revisión', () => {
  for (const packVenta of ['1', 0, null]) {
    const resultado = evaluar({ cantidadDocumental: '0.006', semanticaCantidad: 'PACK', packVenta })
    assert.deepEqual(resultado, {
      estado: 'AMBIGUA',
      cantidadSesPropuesta: '0.144000',
      cantidadSesConfirmada: null,
      origen: 'EVALUADOR',
      motivo: 'REQUIERE_REVISION_OPERADOR',
    })
  }
})

test('PRESENTACION usa UxB documental sin exigir relación maestra', () => {
  for (const [unidadesPorPresentacion, esperado] of [
    ['10', '10.000000'], ['24', '24.000000'], ['10', '10.000000'],
  ]) {
    const resultado = evaluarCantidadDocumentoCompras({
      cantidadDocumental: '1',
      semanticaCantidad: 'PRESENTACION',
      unidadesPorPresentacion,
      packVenta: '1',
      relacionProveedorDisponible: false,
    })
    assert.equal(resultado.estado, 'PROPUESTA')
    assert.equal(resultado.cantidadSesPropuesta, esperado)
  }
})

test('PRESENTACION conserva PackVenta y OTRA requiere confirmación directa', () => {
  assert.equal(evaluarCantidadDocumentoCompras({
    cantidadDocumental: '1',
    semanticaCantidad: 'PRESENTACION',
    unidadesPorPresentacion: '10',
    packVenta: '2',
  }).cantidadSesPropuesta, '5.000000')
  assert.equal(evaluarCantidadDocumentoCompras({
    cantidadDocumental: '1', semanticaCantidad: 'PRESENTACION',
  }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.PACK_COMPRA_INVALIDO)
  assert.equal(evaluarCantidadDocumentoCompras({
    cantidadDocumental: '1', semanticaCantidad: 'OTRA',
  }).motivo, RESOLUCION_CANTIDAD_MOTIVOS.REQUIERE_REVISION_OPERADOR)
})

test('Evaluator no contiene Number, parseFloat ni excepciones de proveedor o artículo', async () => {
  const fuente = await readFile(new URL('../src/services/evaluadorCantidadDocumentoComprasService.js', import.meta.url), 'utf8')
  assert.doesNotMatch(fuente, /\b(?:Number|parseFloat)\s*\(/)
  assert.doesNotMatch(fuente, /Lincoln|7035|0\.006\s*(?:=>|->)\s*6/i)
})
