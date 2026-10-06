import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  columnasEconomicasRevision,
  completarPrecioConColumnaValidadaEnDetalle,
  construirReglaPrecioFuncional,
  crearConfiguracionPrecioFuncional,
  preseleccionarConfiguracionPrecioDesdeOcr,
  reinterpretarColumnaDetalle,
  TIPOS_DESCUENTO_PRECIO,
} from '../src/components/documentos/revisionDocumentoComprasState.js'

const VACIA = crearConfiguracionPrecioFuncional(null)

const economica = (ordenColumna, encabezadoObservado, semantica, clasificacionSemantica) => ({
  ordenColumna, encabezadoObservado, semantica, clasificacionSemantica, fundamento: null,
})

// Estructura real de Lincoln (0004-00254179): OCR clasificó P.UNIT y BONIF. como INFERIDA_DOCUMENTO.
const datosLincoln = () => ({
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'CODIGO', semantica: 'CODIGO' },
    { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' },
    { ordenColumna: 3, encabezadoObservado: 'DESCRIPCION', semantica: 'DESCRIPCION' },
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
    { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
    { ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
    { ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' },
  ],
  estructuraColumnasEconomicas: [
    economica(4, 'P.UNIT', 'PRECIO_UNITARIO_LISTA', 'INFERIDA_DOCUMENTO'),
    economica(5, 'BONIF.', 'DESCUENTO_IMPORTE', 'INFERIDA_DOCUMENTO'),
    economica(6, 'IMP INT', 'TRIBUTO_LINEA', 'DIRECTA'),
    economica(7, 'PRECIO', 'IMPORTE_TOTAL_LINEA', 'INFERIDA_DOCUMENTO'),
  ],
  lineas: [],
})

const configuracionPaso6 = (datos) => preseleccionarConfiguracionPrecioDesdeOcr({
  configuracionPrecio: completarPrecioConColumnaValidadaEnDetalle({ configuracionPrecio: VACIA, datos }),
  reglaPersistida: null,
  columnas: columnasEconomicasRevision(datos),
})

test('Lincoln: el precio validado en Paso 2 (INFERIDA_DOCUMENTO) alimenta el Paso 6', () => {
  const configuracion = configuracionPaso6(datosLincoln())
  assert.deepEqual(configuracion.precio, { encabezado: 'P.UNIT', magnitudValor: '' })

  const regla = construirReglaPrecioFuncional({
    configuracion: {
      ...configuracion,
      reconocida: true,
      precio: { ...configuracion.precio, magnitudValor: 'UNITARIO_DOCUMENTAL' },
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.IMPORTE,
      descuento: { encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
    },
  })
  assert.deepEqual(regla.tokens, [
    { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
  ])
})

test('Precio unitario confirmado sin bonificación genera PRECIO_COSTO de un solo token', () => {
  const base = datosLincoln()
  const datos = {
    ...base,
    estructuraColumnasDetalle: base.estructuraColumnasDetalle.filter(
      (columna) => columna.semantica !== 'DESCUENTO_IMPORTE',
    ),
    estructuraColumnasEconomicas: base.estructuraColumnasEconomicas.filter(
      (columna) => columna.semantica !== 'DESCUENTO_IMPORTE',
    ),
  }
  const configuracion = configuracionPaso6(datos)
  assert.deepEqual(construirReglaPrecioFuncional({
    configuracion: {
      ...configuracion,
      reconocida: true,
      precio: { ...configuracion.precio, magnitudValor: 'UNITARIO_SES' },
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.NO,
    },
  }), {
    version: 1,
    tipo: 'EXPRESION',
    tokens: [{
      tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_SES',
    }],
  })
})

test('columna de precio reasignada por el operador en Paso 2 alimenta el Paso 6', () => {
  const base = datosLincoln()
  const sinPrecio = {
    ...base,
    estructuraColumnasDetalle: base.estructuraColumnasDetalle.map((columna) => (
      columna.ordenColumna === 4 ? { ...columna, semantica: null } : columna)),
    estructuraColumnasEconomicas: base.estructuraColumnasEconomicas.map((columna) => (
      columna.ordenColumna === 4 ? { ...columna, semantica: null, clasificacionSemantica: 'AMBIGUA' } : columna)),
  }
  assert.equal(configuracionPaso6(sinPrecio).precio.encabezado, '')

  const decidido = reinterpretarColumnaDetalle(sinPrecio, 4, 'PRECIO_UNITARIO_LISTA')
  assert.equal(configuracionPaso6(decidido).precio.encabezado, 'P.UNIT')
})

test('OCR DIRECTA sigue preseleccionando igual y no es reemplazado', () => {
  const datos = {
    ...datosLincoln(),
    estructuraColumnasEconomicas: [
      economica(4, 'P.UNIT', 'PRECIO_UNITARIO_LISTA', 'DIRECTA'),
      economica(8, 'P.FINAL', 'PRECIO_UNITARIO_FINAL', 'INFERIDA_DOCUMENTO'),
    ],
  }
  assert.deepEqual(configuracionPaso6(datos).precio, { encabezado: 'P.UNIT', magnitudValor: '' })
})

test('sin Paso 2 (documento sin estructuraColumnasDetalle) no se completa el precio', () => {
  const datos = { ...datosLincoln(), estructuraColumnasDetalle: undefined }
  assert.equal(configuracionPaso6(datos).precio.encabezado, '')
})

test('si Paso 2 muestra otra semántica para la columna no se usa', () => {
  const base = datosLincoln()
  const datos = {
    ...base,
    estructuraColumnasDetalle: base.estructuraColumnasDetalle.map((columna) => (
      columna.ordenColumna === 4 ? { ...columna, semantica: 'NETO_LINEA' } : columna)),
  }
  assert.equal(configuracionPaso6(datos).precio.encabezado, '')
})

test('con Precio unitario y Precio unitario final validados, la bonificación usa el Precio unitario', () => {
  const base = datosLincoln()
  const datos = {
    ...base,
    estructuraColumnasDetalle: [
      ...base.estructuraColumnasDetalle,
      { ordenColumna: 8, encabezadoObservado: 'P.FINAL', semantica: 'PRECIO_UNITARIO_FINAL' },
    ],
    estructuraColumnasEconomicas: [
      ...base.estructuraColumnasEconomicas,
      economica(8, 'P.FINAL', 'PRECIO_UNITARIO_FINAL', 'INFERIDA_DOCUMENTO'),
    ],
  }
  assert.deepEqual(configuracionPaso6(datos).precio, { encabezado: 'P.UNIT', magnitudValor: '' })
})

test('dos columnas validadas como Precio unitario no eligen arbitrariamente', () => {
  const base = datosLincoln()
  const datos = {
    ...base,
    estructuraColumnasDetalle: [
      ...base.estructuraColumnasDetalle,
      { ordenColumna: 8, encabezadoObservado: 'P.LISTA', semantica: 'PRECIO_UNITARIO_LISTA' },
    ],
    estructuraColumnasEconomicas: [
      ...base.estructuraColumnasEconomicas,
      economica(8, 'P.LISTA', 'PRECIO_UNITARIO_LISTA', 'INFERIDA_DOCUMENTO'),
    ],
  }
  assert.equal(configuracionPaso6(datos).precio.encabezado, '')
})

test('una columna DIRECTA Precio unitario final no se adelanta al Precio unitario validado en Paso 2', () => {
  const base = datosLincoln()
  const datos = {
    ...base,
    estructuraColumnasDetalle: [
      ...base.estructuraColumnasDetalle,
      { ordenColumna: 8, encabezadoObservado: 'P.FINAL', semantica: 'PRECIO_UNITARIO_FINAL' },
    ],
    estructuraColumnasEconomicas: [
      ...base.estructuraColumnasEconomicas,
      economica(8, 'P.FINAL', 'PRECIO_UNITARIO_FINAL', 'DIRECTA'),
    ],
  }
  assert.equal(configuracionPaso6(datos).precio.encabezado, 'P.UNIT')
})

// Estructura real de Nanni (Factura A 00056-00126093): OCR dejó Sugerido y Neto ambiguas.
const datosNanni = () => ({
  estructuraColumnasDetalle: [
    { ordenColumna: 1, encabezadoObservado: 'Código', semantica: 'CODIGO' },
    { ordenColumna: 2, encabezadoObservado: 'Cant.', semantica: 'CANTIDAD' },
    { ordenColumna: 3, encabezadoObservado: 'Descripción', semantica: 'DESCRIPCION' },
    { ordenColumna: 4, encabezadoObservado: 'Sugerido', semantica: null },
    { ordenColumna: 5, encabezadoObservado: 'Neto', semantica: null },
    { ordenColumna: 6, encabezadoObservado: 'Imp. Int.', semantica: 'TRIBUTO_LINEA' },
    { ordenColumna: 7, encabezadoObservado: 'Dto', semantica: 'DESCUENTO_PORCENTAJE' },
    { ordenColumna: 8, encabezadoObservado: 'Final', semantica: 'PRECIO_UNITARIO_FINAL' },
    { ordenColumna: 9, encabezadoObservado: 'Total', semantica: 'IMPORTE_TOTAL_LINEA' },
  ],
  estructuraColumnasEconomicas: [
    economica(4, 'Sugerido', null, 'AMBIGUA'),
    economica(5, 'Neto', null, 'AMBIGUA'),
    economica(6, 'Imp. Int.', 'TRIBUTO_LINEA', 'DIRECTA'),
    economica(7, 'Dto', 'DESCUENTO_PORCENTAJE', 'DIRECTA'),
    economica(8, 'Final', 'PRECIO_UNITARIO_FINAL', 'INFERIDA_DOCUMENTO'),
    economica(9, 'Total', 'IMPORTE_TOTAL_LINEA', 'DIRECTA'),
  ],
  lineas: [],
})

test('Nanni: Neto → Precio unitario y Dto → descuento % permiten la bonificación Porcentaje sin volver a pedir el precio', () => {
  let datos = datosNanni()
  for (const [orden, semantica] of [
    [4, 'NO_APLICA'], [5, 'PRECIO_UNITARIO_LISTA'], [7, 'DESCUENTO_PORCENTAJE'],
    [8, 'PRECIO_UNITARIO_FINAL'], [9, 'IMPORTE_TOTAL_LINEA'], [6, 'TRIBUTO_LINEA'],
  ]) datos = reinterpretarColumnaDetalle(datos, orden, semantica)

  const configuracion = configuracionPaso6(datos)
  assert.deepEqual(configuracion.precio, { encabezado: 'Neto', magnitudValor: '' })

  const regla = construirReglaPrecioFuncional({
    configuracion: {
      ...configuracion,
      reconocida: true,
      precio: { ...configuracion.precio, magnitudValor: 'UNITARIO_DOCUMENTAL' },
      tipoDescuento: TIPOS_DESCUENTO_PRECIO.PORCENTAJE,
      descuento: { encabezado: 'Dto', magnitudValor: '' },
    },
  })
  assert.deepEqual(regla.tokens, [
    { tipo: 'COLUMNA', encabezado: 'Neto', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    { tipo: 'OPERADOR', valor: '-' },
    { tipo: 'COLUMNA', encabezado: 'Neto', magnitudValor: 'UNITARIO_DOCUMENTAL' },
    { tipo: 'OPERADOR', valor: '*' },
    { tipo: 'COLUMNA_ESCALAR', encabezado: 'Dto' },
    { tipo: 'OPERADOR', valor: '/' },
    { tipo: 'CONSTANTE', valor: '100' },
  ])
})

test('el contrato V1 de preselección OCR no cambia: INFERIDA_DOCUMENTO sola no preselecciona', () => {
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA,
    reglaPersistida: null,
    columnas: columnasEconomicasRevision(datosLincoln()),
  })
  assert.equal(resultado.precio.encabezado, '')
})

test('SESBonificacionWizard toma primero el precio del Paso 2 y sólo después la preselección OCR', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /preseleccionarConfiguracionPrecioDesdeOcr\(\{\s*configuracionPrecio: completarPrecioConColumnaValidadaEnDetalle\(/)
  assert.match(componente, /title="Precio de costo"/)
  assert.match(componente, /Sin descuento\/bonificación/)
  assert.match(componente, /if \(regla\) return persistida/)
  assert.match(componente, /reglaOriginal: reglasEconomicas\?\.PRECIO_COSTO/)
  assert.match(componente, /const \[tipoDescuentoConfirmadoPorOperador, setTipoDescuentoConfirmadoPorOperador\] = useState\(false\)/)
  assert.match(componente, /const sinDescuentoDerivado = !hayBonificacionDocumental/)
  assert.match(componente, /configuracion\.tipoDescuento === TIPOS_DESCUENTO_PRECIO\.NO && !sinDescuentoDerivado/)
  assert.match(componente, /esta derivación no se presenta como una decisión del operador/)
  assert.match(componente, /setTipoDescuentoConfirmadoPorOperador\(true\)/)
})
