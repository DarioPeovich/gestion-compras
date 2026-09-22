import assert from 'node:assert/strict'
import test from 'node:test'

import {
  columnasEconomicasRevision,
  crearConfiguracionPrecioFuncional,
  preseleccionarConfiguracionPrecioDesdeOcr,
  TIPOS_DESCUENTO_PRECIO,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const columna = (semantica, clasificacionSemantica, encabezado, ordenColumna = 1) => ({
  ordenColumna, encabezado, semantica, clasificacionSemantica, fundamento: null,
})

const VACIA = crearConfiguracionPrecioFuncional(undefined)

test('columnasEconomicasRevision conserva semantica/clasificacionSemantica/fundamento (Paso 5)', () => {
  const datos = {
    estructuraColumnasEconomicas: [{
      ordenColumna: 4,
      encabezadoObservado: 'P.UNIT',
      semantica: 'PRECIO_UNITARIO_LISTA',
      clasificacionSemantica: 'DIRECTA',
      fundamento: null,
    }],
  }
  assert.deepEqual(columnasEconomicasRevision(datos), [{
    ordenColumna: 4,
    encabezado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }])
})

test('A. PRECIO_UNITARIO_LISTA + DIRECTA preselecciona la columna de Precio de Costo', () => {
  const columnas = [columna('PRECIO_UNITARIO_LISTA', 'DIRECTA', 'P.UNIT')]
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas,
  })
  assert.deepEqual(resultado.precio, { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' })
})

test('B. PRECIO_UNITARIO_FINAL + DIRECTA preselecciona la columna de Precio de Costo', () => {
  const columnas = [columna('PRECIO_UNITARIO_FINAL', 'DIRECTA', 'PRECIO NETO')]
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas,
  })
  assert.deepEqual(resultado.precio, { encabezado: 'PRECIO NETO', magnitudValor: 'UNITARIO_DOCUMENTAL' })
})

test('C. DESCUENTO_IMPORTE + DIRECTA preselecciona bonificación como importe', () => {
  const columnas = [columna('DESCUENTO_IMPORTE', 'DIRECTA', 'BONIF.')]
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas,
  })
  assert.equal(resultado.tipoDescuento, TIPOS_DESCUENTO_PRECIO.IMPORTE)
  assert.deepEqual(resultado.descuento, { encabezado: 'BONIF.', magnitudValor: 'UNITARIO_DOCUMENTAL' })
})

test('D. DESCUENTO_PORCENTAJE + DIRECTA preselecciona bonificación como porcentaje', () => {
  const columnas = [columna('DESCUENTO_PORCENTAJE', 'DIRECTA', 'DESC %')]
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas,
  })
  assert.equal(resultado.tipoDescuento, TIPOS_DESCUENTO_PRECIO.PORCENTAJE)
  assert.deepEqual(resultado.descuento, { encabezado: 'DESC %', magnitudValor: '' })
})

test('E. clasificación distinta de DIRECTA no preselecciona nada', () => {
  for (const clasificacion of ['INFERIDA_DOCUMENTO', 'AMBIGUA']) {
    const columnas = [
      columna('PRECIO_UNITARIO_LISTA', clasificacion, 'P.UNIT'),
      columna('DESCUENTO_IMPORTE', clasificacion, 'BONIF.'),
    ]
    const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
      configuracionPrecio: VACIA, reglaPersistida: undefined, columnas,
    })
    assert.deepEqual(resultado, VACIA)
  }
})

test('F. dos columnas candidatas compatibles no eligen arbitrariamente', () => {
  const columnasPrecio = [
    columna('PRECIO_UNITARIO_LISTA', 'DIRECTA', 'P.UNIT', 1),
    columna('PRECIO_UNITARIO_FINAL', 'DIRECTA', 'P.NETO', 2),
  ]
  const resultadoPrecio = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas: columnasPrecio,
  })
  assert.equal(resultadoPrecio.precio.encabezado, '')

  const columnasDescuento = [
    columna('DESCUENTO_IMPORTE', 'DIRECTA', 'BONIF.', 1),
    columna('DESCUENTO_PORCENTAJE', 'DIRECTA', 'DESC %', 2),
  ]
  const resultadoDescuento = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA, reglaPersistida: undefined, columnas: columnasDescuento,
  })
  assert.equal(resultadoDescuento.tipoDescuento, TIPOS_DESCUENTO_PRECIO.NO)
  assert.equal(resultadoDescuento.descuento.encabezado, '')
})

test('G. una regla PRECIO_COSTO persistida completa prevalece sobre la semántica OCR', () => {
  const reglaPersistida = {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{ tipo: 'COLUMNA', encabezado: 'PRECIO CONTADO', magnitudValor: 'UNITARIO_DOCUMENTAL' }],
  }
  const configuracionPersistida = crearConfiguracionPrecioFuncional(reglaPersistida)
  const columnas = [
    columna('PRECIO_UNITARIO_LISTA', 'DIRECTA', 'P.UNIT'),
    columna('DESCUENTO_IMPORTE', 'DIRECTA', 'BONIF.'),
  ]
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: configuracionPersistida, reglaPersistida, columnas,
  })
  assert.deepEqual(resultado, configuracionPersistida)
  assert.equal(resultado.precio.encabezado, 'PRECIO CONTADO')
})

test('H. una decisión ya presente en configuracionPrecio no es sobrescrita por OCR', () => {
  const columnas = [
    columna('PRECIO_UNITARIO_LISTA', 'DIRECTA', 'P.UNIT'),
    columna('DESCUENTO_IMPORTE', 'DIRECTA', 'BONIF.'),
  ]
  const configuracionConDecisionPrevia = {
    ...VACIA,
    precio: { encabezado: 'OTRA COLUMNA', magnitudValor: 'TOTAL_LINEA' },
    tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
    descuento: { encabezado: 'OTRO DESCUENTO', magnitudValor: '' },
  }
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: configuracionConDecisionPrevia, reglaPersistida: undefined, columnas,
  })
  assert.deepEqual(resultado, configuracionConDecisionPrevia)
})
