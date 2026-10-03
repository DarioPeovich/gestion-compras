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

const configuracionPaso6 = (datos) => completarPrecioConColumnaValidadaEnDetalle({
  configuracionPrecio: preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA,
    reglaPersistida: null,
    columnas: columnasEconomicasRevision(datos),
  }),
  datos,
})

test('Lincoln: el precio validado en Paso 2 (INFERIDA_DOCUMENTO) alimenta el Paso 6', () => {
  const configuracion = configuracionPaso6(datosLincoln())
  assert.deepEqual(configuracion.precio, { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' })

  const regla = construirReglaPrecioFuncional({
    configuracion: {
      ...configuracion,
      reconocida: true,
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
  assert.deepEqual(configuracionPaso6(datos).precio, { encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' })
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

test('dos columnas de precio validadas no eligen arbitrariamente', () => {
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
  assert.equal(configuracionPaso6(datos).precio.encabezado, '')
})

test('el contrato V1 de preselección OCR no cambia: INFERIDA_DOCUMENTO sola no preselecciona', () => {
  const resultado = preseleccionarConfiguracionPrecioDesdeOcr({
    configuracionPrecio: VACIA,
    reglaPersistida: null,
    columnas: columnasEconomicasRevision(datosLincoln()),
  })
  assert.equal(resultado.precio.encabezado, '')
})

test('SESBonificacionWizard completa el precio con el Paso 2 después de la preselección OCR', async () => {
  const componente = await readFile(new URL(
    '../src/components/documentos/SESBonificacionWizard.jsx', import.meta.url,
  ), 'utf8')
  assert.match(componente, /completarPrecioConColumnaValidadaEnDetalle\(\{\s*configuracionPrecio: preseleccionarConfiguracionPrecioDesdeOcr\(/)
})
