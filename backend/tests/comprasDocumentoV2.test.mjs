import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import Ajv2020 from 'ajv/dist/2020.js'

import { comprasDocumentoV1Schema } from '../src/schemas/comprasDocumentoV1.schema.js'
import {
  COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
  SEMANTICAS_PIE,
  comprasDocumentoV2Schema,
} from '../src/schemas/comprasDocumentoV2.schema.js'
import { validarComprasDocumentoV1 } from '../src/utils/comprasDocumentoV1Validator.js'
import { validarComprasDocumentoV2 } from '../src/utils/comprasDocumentoV2Validator.js'
import { validarDocumentoCompras } from '../src/utils/documentoComprasValidator.js'

const fixtureV1 = JSON.parse(await readFile(
  new URL('./fixtures/comprasDocumentoV1.factura.json', import.meta.url),
  'utf8',
))

const columnasBase = () => [
  {
    ordenColumna: 4,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'P.UNIT',
    semantica: 'PRECIO_UNITARIO_LISTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  },
  {
    ordenColumna: 5,
    encabezadoGrupoObservado: 'CONDICIONES\nCOMERCIALES',
    encabezadoObservado: 'BONIF.',
    semantica: 'DESCUENTO_IMPORTE',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  },
  {
    ordenColumna: 6,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'IVA %',
    semantica: 'IVA_ALICUOTA',
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  },
  {
    ordenColumna: 7,
    encabezadoGrupoObservado: null,
    encabezadoObservado: 'PRECIO',
    semantica: 'IMPORTE_TOTAL_LINEA',
    clasificacionSemantica: 'INFERIDA_DOCUMENTO',
    fundamento: 'La suma de la columna concilia con el total documental.',
  },
]

const columnasDetalleBase = () => [
  { ordenColumna: 1, encabezadoObservado: 'CÓDIGO', semantica: 'CODIGO' },
  { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' },
  { ordenColumna: 3, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
  { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
  { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
  { ordenColumna: 6, encabezadoObservado: 'IVA %', semantica: 'IVA_ALICUOTA' },
  { ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' },
]

const crearV2 = () => {
  const datos = structuredClone(fixtureV1)
  datos.schemaVersion = COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
  datos.proveedorExtraido = { ...datos.proveedorExtraido, cuitObservado: null }
  datos.estructuraColumnasEconomicas = columnasBase()
  datos.estructuraColumnasDetalle = columnasDetalleBase()
  datos.conceptosPieObservados = null
  datos.advertencias.push({
    codigo: 'SEMANTICA_ECONOMICA_AMBIGUA',
    campo: 'estructuraColumnasEconomicas',
    mensaje: 'Ejemplo contractual de advertencia económica.',
  })
  for (const linea of datos.lineas) {
    const extraido = linea.extraido
    extraido.importeTotalLinea = linea.numeroLinea === 1 ? '97707.50' : '24200.00'
    extraido.valoresEconomicosObservados = [
      {
        ordenColumna: 4,
        valorObservado: extraido.precioUnitarioLista,
        valorDecimal: extraido.precioUnitarioLista,
      },
      {
        ordenColumna: 5,
        valorObservado: extraido.descuentoImporte,
        valorDecimal: extraido.descuentoImporte,
      },
      {
        ordenColumna: 6,
        valorObservado: `${extraido.ivaAlicuota} %`,
        valorDecimal: extraido.ivaAlicuota,
      },
      {
        ordenColumna: 7,
        valorObservado: extraido.importeTotalLinea,
        valorDecimal: extraido.importeTotalLinea,
      },
    ]
    extraido.valoresColumnasDetalleObservados = columnasDetalleBase().map((columna) => {
      const economico = extraido.valoresEconomicosObservados.find(
        (valor) => valor.ordenColumna === columna.ordenColumna,
      )
      if (economico) return { ...economico }
      const valor = {
        1: extraido.codigoProveedor,
        2: extraido.cantidad,
        3: extraido.descripcion,
      }[columna.ordenColumna] ?? null
      return {
        ordenColumna: columna.ordenColumna,
        valorObservado: valor,
        valorDecimal: columna.ordenColumna === 2 ? valor : null,
      }
    })
  }
  return datos
}

const precioCostoValido = () => ({
  estado: 'CONFIRMADA',
  valorUnitarioDocumental: '11311.030000',
  valorUnitarioSesPropuesto: '11311.030000',
  valorUnitarioSesConfirmado: '11311.030000',
  origen: 'REGLA_PROVEEDOR',
  motivo: null,
})

const tributoDocumentalValido = (overrides = {}) => ({
  estado: 'CONFIRMADA',
  valorDocumental: '946.830000',
  magnitudDocumental: 'UNITARIO',
  valorUnitarioSesPropuesto: '946.830000',
  valorUnitarioSesConfirmado: '946.830000',
  origen: 'REGLA_PROVEEDOR',
  motivo: null,
  ...overrides,
})

const tributoMaestroValido = (valor = '0.000000') => ({
  estado: 'CONFIRMADA',
  valorDocumental: null,
  magnitudDocumental: null,
  valorUnitarioSesPropuesto: valor,
  valorUnitarioSesConfirmado: valor,
  origen: 'MAESTRO_SES',
  motivo: null,
})

const ajustePrecisionNetoValido = (overrides = {}) => ({
  estado: 'CONFIRMADA',
  netoDocumental: null,
  valorPropuesto: '0.000000',
  valorConfirmado: '0.000000',
  origen: 'EVALUADOR',
  motivo: null,
  ...overrides,
})

const resolucionEconomicaNoCombustible = () => ({
  precioCosto: precioCostoValido(),
  impInterno: tributoDocumentalValido(),
  ajustePrecisionNeto: ajustePrecisionNetoValido(),
})

const resolucionEconomicaCombustible = () => ({
  precioCosto: precioCostoValido(),
  icl: tributoDocumentalValido(),
  idc: tributoMaestroValido(),
  ajustePrecisionNeto: ajustePrecisionNetoValido(),
})

const resolucionEconomicaConcepto = () => ({
  precioCosto: {
    estado: 'CONFIRMADA', valorUnitarioDocumental: '2081.640000',
    valorUnitarioSesPropuesto: '2081.640000', valorUnitarioSesConfirmado: '2081.640000',
    origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
  },
  ajustePrecisionNeto: {
    estado: 'CONFIRMADA', netoDocumental: '2081.640000',
    valorPropuesto: '0.000000', valorConfirmado: '0.000000',
    origen: 'EVALUADOR', motivo: null,
  },
  iva: {
    estado: 'CONFIRMADA', importeDocumental: '437.140000',
    alicuotaPropuesta: '21.000000', alicuotaConfirmada: '21.000000',
    ivaTipoIdConfirmado: 5, origen: 'EVIDENCIA_DOCUMENTAL', motivo: null,
  },
})

const validarDocumentoV2Operacional = (datos) => validarDocumentoCompras({
  datos,
  jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
})

const debeFallarV2 = (mutar) => {
  const datos = crearV2()
  mutar(datos)
  assert.throws(() => validarComprasDocumentoV2(datos), { code: 'INVALID_STRUCTURED_OUTPUT' })
}

test('schema compras_documento_v2', async (t) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  const validarSchema = ajv.compile(comprasDocumentoV2Schema)

  await t.test('acepta documento mínimo v2 e importeTotalLinea', () => {
    const datos = crearV2()
    assert.equal(validarSchema(datos), true, JSON.stringify(validarSchema.errors))
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('acepta importeTotalLinea null', () => {
    const datos = crearV2()
    datos.lineas[0].extraido.importeTotalLinea = null
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('acepta columnas DIRECTA e INFERIDA_DOCUMENTO', () => {
    assert.equal(validarComprasDocumentoV2(crearV2()).estructuraColumnasEconomicas.length, 4)
  })

  await t.test('acepta columna AMBIGUA con semántica null y celda no proyectada', () => {
    const datos = crearV2()
    datos.estructuraColumnasEconomicas.push({
      ordenColumna: 8,
      encabezadoGrupoObservado: null,
      encabezadoObservado: 'VALOR',
      semantica: null,
      clasificacionSemantica: 'AMBIGUA',
      fundamento: 'No se distingue su rol económico.',
    })
    for (const linea of datos.lineas) linea.extraido.valoresEconomicosObservados.push({
      ordenColumna: 8,
      valorObservado: 'S/CARGO',
      valorDecimal: null,
    })
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('rechaza AMBIGUA con semántica y semántica null no ambigua', () => {
    debeFallarV2((datos) => {
      datos.estructuraColumnasEconomicas[0].clasificacionSemantica = 'AMBIGUA'
    })
    debeFallarV2((datos) => {
      datos.estructuraColumnasEconomicas[0].semantica = null
    })
  })

  await t.test('preserva encabezados literal, agrupado y multilínea', () => {
    const datos = validarComprasDocumentoV2(crearV2())
    assert.equal(datos.estructuraColumnasEconomicas[0].encabezadoObservado, 'P.UNIT')
    assert.equal(datos.estructuraColumnasEconomicas[1].encabezadoGrupoObservado, 'CONDICIONES\nCOMERCIALES')
  })

  await t.test('acepta valor literal y decimal canónico', () => {
    const datos = crearV2()
    const valor = datos.lineas[0].extraido.valoresEconomicosObservados[0]
    valor.valorObservado = '$ 850,000000'
    valor.valorDecimal = '850.000000'
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('acepta valor no numérico y celda vacía', () => {
    const datos = crearV2()
    const noNumerico = datos.lineas[0].extraido.valoresEconomicosObservados[1]
    noNumerico.valorObservado = 'S/CARGO'
    noNumerico.valorDecimal = null
    const vacia = datos.lineas[1].extraido.valoresEconomicosObservados[1]
    vacia.valorObservado = null
    vacia.valorDecimal = null
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('rechaza additionalProperties', () => {
    const datos = crearV2()
    datos.estructuraColumnasEconomicas[0].confidence = 0.9
    assert.equal(validarSchema(datos), false)
  })

  await t.test('rechaza semántica y clasificación fuera de enum', () => {
    for (const [campo, valor] of [['semantica', 'PRECIO'], ['clasificacionSemantica', 'PROBABLE']]) {
      const datos = crearV2()
      datos.estructuraColumnasEconomicas[0][campo] = valor
      assert.equal(validarSchema(datos), false)
    }
  })

  await t.test('cumple restricciones estáticas de Structured Outputs', () => {
    const objetos = [comprasDocumentoV2Schema, ...Object.values(comprasDocumentoV2Schema.$defs)]
      .filter((schema) => schema.type === 'object')
    for (const objeto of objetos) {
      assert.equal(objeto.additionalProperties, false)
      assert.deepEqual([...objeto.required].sort(), Object.keys(objeto.properties).sort())
    }
  })
})

test('integridad determinística compras_documento_v2', async (t) => {
  await t.test('rechaza orden duplicado en definiciones', () => {
    debeFallarV2((datos) => { datos.estructuraColumnasEconomicas[1].ordenColumna = 4 })
  })

  await t.test('rechaza referencia inexistente, repetida, faltante o sobrante', () => {
    debeFallarV2((datos) => { datos.lineas[0].extraido.valoresEconomicosObservados[0].ordenColumna = 99 })
    debeFallarV2((datos) => { datos.lineas[0].extraido.valoresEconomicosObservados[1].ordenColumna = 4 })
    debeFallarV2((datos) => { datos.lineas[0].extraido.valoresEconomicosObservados.pop() })
    debeFallarV2((datos) => { datos.lineas[0].extraido.valoresEconomicosObservados.push({
      ordenColumna: 99,
      valorObservado: null,
      valorDecimal: null,
    }) })
  })

  await t.test('rechaza dos columnas para una semántica escalar', () => {
    debeFallarV2((datos) => { datos.estructuraColumnasEconomicas[1].semantica = 'PRECIO_UNITARIO_LISTA' })
  })

  await t.test('permite múltiples columnas TRIBUTO_LINEA', () => {
    const datos = crearV2()
    datos.estructuraColumnasEconomicas.push(
      {
        ordenColumna: 8,
        encabezadoGrupoObservado: null,
        encabezadoObservado: 'IMP INT',
        semantica: 'TRIBUTO_LINEA',
        clasificacionSemantica: 'INFERIDA_DOCUMENTO',
        fundamento: 'Concilia con el total tributario.',
      },
      {
        ordenColumna: 9,
        encabezadoGrupoObservado: null,
        encabezadoObservado: 'OTRO IMP',
        semantica: 'TRIBUTO_LINEA',
        clasificacionSemantica: 'DIRECTA',
        fundamento: null,
      },
    )
    for (const linea of datos.lineas) linea.extraido.valoresEconomicosObservados.push(
      { ordenColumna: 8, valorObservado: '10,00', valorDecimal: '10.00' },
      { ordenColumna: 9, valorObservado: null, valorDecimal: null },
    )
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('acepta equivalencia decimal y rechaza contradicción', () => {
    const datos = crearV2()
    datos.lineas[0].extraido.valoresEconomicosObservados[0].valorDecimal = '850.000'
    assert.equal(validarComprasDocumentoV2(datos), datos)
    debeFallarV2((invalido) => {
      invalido.lineas[0].extraido.valoresEconomicosObservados[0].valorDecimal = '850.01'
    })
  })
})

test('despacho versionado conserva v1 y separa contratos', async (t) => {
  await t.test('v1 existente sigue validando con v1 y despacho', () => {
    assert.equal(validarComprasDocumentoV1(fixtureV1), fixtureV1)
    assert.equal(validarDocumentoCompras({
      datos: fixtureV1,
      jsonSchemaVersion: 'compras_documento_v1',
    }), fixtureV1)
  })

  await t.test('v2 valida mediante despacho', () => {
    const datos = crearV2()
    assert.equal(validarDocumentoCompras({
      datos,
      jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
    }), datos)
  })

  await t.test('versión desconocida produce error controlado', () => {
    assert.throws(() => validarDocumentoCompras({
      datos: fixtureV1,
      jsonSchemaVersion: 'compras_documento_v99',
    }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
  })

  await t.test('una línea null llega al validador OCR y produce el error contractual', () => {
    const datos = structuredClone(fixtureV1)
    datos.lineas = [null]
    assert.throws(() => validarDocumentoCompras({
      datos,
      jsonSchemaVersion: 'compras_documento_v1',
    }), { name: 'ComprasDocumentoV1ValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
  })

  await t.test('extensión operacional de cantidad acepta ausencia, UNIDADES y PACK sin modificar el original', () => {
    assert.equal(validarDocumentoCompras({
      datos: fixtureV1,
      jsonSchemaVersion: 'compras_documento_v1',
    }), fixtureV1)
    for (const semanticaCantidad of ['UNIDADES', 'PACK']) {
      const datos = crearV2()
      datos.resolucionCantidadDocumento = { semanticaCantidad }
      const original = structuredClone(datos)
      assert.equal(validarDocumentoCompras({
        datos,
        jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      }), datos)
      assert.deepEqual(datos, original)
    }
  })

  await t.test('extensión operacional de cantidad rechaza valor desconocido y claves adicionales', () => {
    for (const resolucionCantidadDocumento of [
      { semanticaCantidad: 'BULTOS' },
      { semanticaCantidad: 'PACK', guardarComoDefaultProveedor: true },
    ]) {
      const datos = crearV2()
      datos.resolucionCantidadDocumento = resolucionCantidadDocumento
      assert.throws(() => validarDocumentoCompras({
        datos,
        jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
    }
  })

  await t.test('cantidad V2 y resolución de Presentación conviven sin reinterpretar legacy', () => {
    const datos = crearV2()
    datos.resolucionCantidadDocumento = {
      version: 2,
      semanticaCantidad: 'PRESENTACION',
      ordenColumnaUnidadesPorPresentacion: 2,
    }
    datos.lineas[0].resolucionPresentacion = {
      estado: 'CONFIRMADA',
      unidadesPorPresentacion: '10.000000',
      packVenta: '1.000000',
      origen: 'COLUMNA_DOCUMENTO',
    }
    assert.equal(validarDocumentoV2Operacional(datos), datos)

    for (const mutar of [
      (actual) => { actual.resolucionCantidadDocumento.version = 1 },
      (actual) => { actual.resolucionCantidadDocumento.semanticaCantidad = 'PACK' },
      (actual) => { actual.lineas[0].resolucionPresentacion.origen = 'OCR' },
      (actual) => { actual.lineas[0].resolucionPresentacion.unidadesPorPresentacion = '10' },
    ]) {
      const invalido = structuredClone(datos)
      mutar(invalido)
      assert.throws(() => validarDocumentoV2Operacional(invalido), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('resolución operacional por línea se valida fuera de los schemas OCR', () => {
    const datos = crearV2()
    datos.lineas[0].resolucionCantidad = {
      estado: 'CONFIRMADA',
      cantidadSesPropuesta: '0.144000',
      cantidadSesConfirmada: '6.000000',
      origen: 'OPERADOR',
      motivo: null,
    }
    const original = structuredClone(datos)

    assert.equal(validarDocumentoCompras({
      datos,
      jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
    }), datos)
    assert.deepEqual(datos, original)
    assert.equal(comprasDocumentoV1Schema.$defs.linea.properties?.resolucionCantidad, undefined)
    assert.equal(comprasDocumentoV2Schema.$defs.linea.properties?.resolucionCantidad, undefined)
  })

  await t.test('resolución operacional por línea rechaza conceptos, estados y propiedades extra', () => {
    for (const mutar of [
      (datos) => { datos.lineas[0].resolucionCantidad.estado = 'PROPUESTA' },
      (datos) => { datos.lineas[0].resolucionCantidad.packCompra = '24' },
      (datos) => { datos.lineas[0].tipoLinea = 'CONCEPTO' },
      (datos) => { datos.lineas[0].resolucionCantidad.cantidadSesConfirmada = '0.000000' },
      (datos) => { datos.lineas[0].resolucionCantidad.cantidadSesConfirmada = '18' },
      (datos) => { datos.lineas[0].resolucionCantidad.cantidadSesConfirmada = '19.000000' },
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionCantidad = {
        estado: 'CONFIRMADA', cantidadSesPropuesta: '18.000000',
        cantidadSesConfirmada: '18.000000', origen: 'EVALUADOR', motivo: null,
      }
      mutar(datos)
      assert.throws(() => validarDocumentoCompras({
        datos,
        jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
    }
  })

  await t.test('acepta resoluciones económicas confirmadas no combustible y combustible', () => {
    for (const [esCombustible, resolucionEconomica] of [
      [false, resolucionEconomicaNoCombustible()],
      [true, resolucionEconomicaCombustible()],
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionArticulo.esCombustible = esCombustible
      datos.lineas[0].resolucionEconomica = resolucionEconomica
      const original = structuredClone(datos)
      assert.equal(validarDocumentoV2Operacional(datos), datos)
      assert.deepEqual(datos, original)
    }
  })

  await t.test('shape económico de ARTICULO no se admite en CONCEPTO y exige CONFIRMADA', () => {
    for (const mutar of [
      (datos) => { datos.lineas[0].tipoLinea = 'CONCEPTO' },
      (datos) => { datos.lineas[0].resolucionEconomica.precioCosto.estado = 'PROPUESTA' },
      (datos) => { datos.lineas[0].resolucionEconomica.impInterno.estado = 'AMBIGUA' },
      (datos) => { datos.lineas[0].resolucionEconomica.ajustePrecisionNeto.estado = 'PENDIENTE' },
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
      mutar(datos)
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('acepta el contrato económico mínimo confirmado de CONCEPTO', () => {
    const datos = crearV2()
    datos.lineas[0].tipoLinea = 'CONCEPTO'
    datos.lineas[0].resolucionArticulo = {
      estado: 'NO_APLICA', articuloId: null, codigoSes: null,
      descripcionSes: null, esCombustible: null, origenMatch: null,
    }
    datos.lineas[0].resolucionEconomica = resolucionEconomicaConcepto()
    assert.equal(validarDocumentoV2Operacional(datos), datos)

    datos.lineas[0].resolucionEconomica.iva.ivaTipoIdConfirmado = null
    assert.throws(() => validarDocumentoV2Operacional(datos), {
      name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
    })
  })

  await t.test('rechaza decimales económicos no canónicos y admite ajuste negativo', () => {
    for (const valor of ['12.5', '12', '12.5000000', '1,25', 'abc']) {
      const datos = crearV2()
      datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
      datos.lineas[0].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado = valor
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
    const datos = crearV2()
    datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
    datos.lineas[0].resolucionEconomica.ajustePrecisionNeto = ajustePrecisionNetoValido({
      valorPropuesto: '-0.000001', valorConfirmado: '-0.000001',
    })
    assert.equal(validarDocumentoV2Operacional(datos), datos)
  })

  await t.test('conserva cero documental explícito como valor válido', () => {
    const datos = crearV2()
    datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
    datos.lineas[0].resolucionEconomica.impInterno = tributoDocumentalValido({
      valorDocumental: '0.000000',
      valorUnitarioSesPropuesto: '0.000000',
      valorUnitarioSesConfirmado: '0.000000',
    })
    assert.equal(validarDocumentoV2Operacional(datos), datos)
  })

  await t.test('MAESTRO_SES exige ausencia documental y propuesta automática coincidente', () => {
    for (const mutar of [
      (tributo) => { tributo.valorDocumental = '0.000000' },
      (tributo) => { tributo.magnitudDocumental = 'UNITARIO' },
      (tributo) => { tributo.valorUnitarioSesPropuesto = null },
      (tributo) => { tributo.valorUnitarioSesConfirmado = '1.000000' },
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
      datos.lineas[0].resolucionEconomica.impInterno = tributoMaestroValido()
      mutar(datos.lineas[0].resolucionEconomica.impInterno)
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('REGLA_PROVEEDOR exige evidencia, magnitud y propuesta coincidente', () => {
    for (const mutar of [
      (tributo) => { tributo.valorDocumental = null; tributo.magnitudDocumental = null },
      (tributo) => { tributo.magnitudDocumental = null },
      (tributo) => { tributo.valorUnitarioSesPropuesto = null },
      (tributo) => { tributo.valorUnitarioSesConfirmado = '1.000000' },
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
      mutar(datos.lineas[0].resolucionEconomica.impInterno)
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('orígenes automáticos exigen igualdad y OPERADOR permite override', () => {
    for (const mutar of [
      (resolucion) => { resolucion.precioCosto.valorUnitarioSesConfirmado = '1.000000' },
      (resolucion) => { resolucion.ajustePrecisionNeto.valorConfirmado = '-0.000001' },
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
      mutar(datos.lineas[0].resolucionEconomica)
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }

    const datos = crearV2()
    datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
    Object.assign(datos.lineas[0].resolucionEconomica.precioCosto, {
      origen: 'OPERADOR', valorUnitarioSesConfirmado: '1.000000',
    })
    Object.assign(datos.lineas[0].resolucionEconomica.impInterno, {
      origen: 'OPERADOR', valorUnitarioSesConfirmado: '2.000000',
    })
    Object.assign(datos.lineas[0].resolucionEconomica.ajustePrecisionNeto, {
      origen: 'OPERADOR', valorConfirmado: '-0.000001',
    })
    assert.equal(validarDocumentoV2Operacional(datos), datos)
  })

  await t.test('aplicabilidad usa esCombustible cuando está disponible', () => {
    for (const [esCombustible, resolucionEconomica] of [
      [false, resolucionEconomicaCombustible()],
      [true, resolucionEconomicaNoCombustible()],
    ]) {
      const datos = crearV2()
      datos.lineas[0].resolucionArticulo.esCombustible = esCombustible
      datos.lineas[0].resolucionEconomica = resolucionEconomica
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('esCombustible null limita el control contextual pero conserva shapes cerrados', () => {
    for (const resolucionEconomica of [
      resolucionEconomicaNoCombustible(), resolucionEconomicaCombustible(),
    ]) {
      const datos = crearV2()
      assert.equal(datos.lineas[0].resolucionArticulo.esCombustible, null)
      datos.lineas[0].resolucionEconomica = resolucionEconomica
      assert.equal(validarDocumentoV2Operacional(datos), datos)
    }
  })

  await t.test('resolucionEconomica convive con resolucionCantidad fuera del schema OCR v2', () => {
    const datos = crearV2()
    datos.lineas[0].resolucionCantidad = {
      estado: 'CONFIRMADA', cantidadSesPropuesta: '18.000000',
      cantidadSesConfirmada: '18.000000', origen: 'EVALUADOR', motivo: null,
    }
    datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
    const original = structuredClone(datos)
    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)
    assert.equal(comprasDocumentoV1Schema.$defs.linea.properties?.resolucionEconomica, undefined)
    assert.equal(comprasDocumentoV2Schema.$defs.linea.properties?.resolucionEconomica, undefined)
  })

  await t.test('resolucionEconomica no se admite como extensión de OCR v1', () => {
    const datos = structuredClone(fixtureV1)
    datos.lineas[0].resolucionEconomica = resolucionEconomicaNoCombustible()
    assert.throws(() => validarDocumentoCompras({
      datos, jsonSchemaVersion: 'compras_documento_v1',
    }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
  })

  await t.test('resoluciones del pie se validan como extensión operacional sólo de OCR v2', () => {
    const datos = crearV2()
    datos.resolucionesPieFactura = [
      {
        claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO',
        tipoResolucion: 'ESTRUCTURAL',
        conceptoEstructural: 'NETO_GRAVADO',
        tributoSesId: null,
      },
      {
        claveConcepto: 'tributosGlobalesExtraidos:0',
        tipoResolucion: 'TRIBUTO_SES',
        conceptoEstructural: null,
        tributoSesId: 5,
        tributosRolesID: 2,
      },
      {
        claveConcepto: 'tributosGlobalesExtraidos:1',
        tipoResolucion: 'INFORMACION_ADICIONAL',
        conceptoEstructural: null,
        tributoSesId: null,
        tributosRolesID: null,
      },
    ]
    const original = structuredClone(datos)
    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)
    assert.equal(comprasDocumentoV2Schema.properties.resolucionesPieFactura, undefined)

    const v1 = structuredClone(fixtureV1)
    v1.resolucionesPieFactura = structuredClone(datos.resolucionesPieFactura)
    assert.throws(() => validarDocumentoCompras({
      datos: v1, jsonSchemaVersion: 'compras_documento_v1',
    }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
  })

  await t.test('resoluciones del pie rechazan shapes, IDs, enums y claves repetidas inválidos', () => {
    for (const resolucionesPieFactura of [
      [{ claveConcepto: 'x', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'IVA', tributoSesId: null }],
      [{ claveConcepto: 'x', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', tributoSesId: 5 }],
      [{ claveConcepto: 'x', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 0 }],
      [{ claveConcepto: 'x', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 5, label: 'IIBB' }],
      [{ claveConcepto: 'x', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 5, tributosRolesID: 0 }],
      [{ claveConcepto: 'x', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', tributoSesId: null, tributosRolesID: 2 }],
      [{ claveConcepto: 'x', tipoResolucion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', tributoSesId: null }],
      [{ claveConcepto: 'x', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: 'IVA_TOTAL', tributoSesId: null, tributosRolesID: null }],
      [{ claveConcepto: 'x', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null }],
      [{ claveConcepto: 'x', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: 5, tributosRolesID: null }],
      [{ claveConcepto: 'x', tipoResolucion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoSesId: null, tributosRolesID: 2 }],
      [
        { claveConcepto: 'x', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 5 },
        { claveConcepto: 'x', tipoResolucion: 'TRIBUTO_SES', conceptoEstructural: null, tributoSesId: 6 },
      ],
    ]) {
      const datos = crearV2()
      datos.resolucionesPieFactura = resolucionesPieFactura
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('resoluciones históricas sin rol cargan y el contrato nuevo preserva cero/null', () => {
    const datos = crearV2()
    datos.resolucionesPieFactura = [{
      claveConcepto: 'tributosGlobalesExtraidos:0',
      tipoResolucion: 'TRIBUTO_SES',
      conceptoEstructural: null,
      tributoSesId: 6,
    }, {
      claveConcepto: 'tributosGlobalesExtraidos:1',
      tipoResolucion: 'TRIBUTO_SES',
      conceptoEstructural: null,
      tributoSesId: null,
      tributosRolesID: null,
    }]
    assert.equal(validarDocumentoV2Operacional(datos), datos)
  })

  await t.test('interpretación económica confirmada es una extensión operacional cerrada de v2', () => {
    const datos = crearV2()
    datos.interpretacionEconomicaConfirmada = {
      reglas: {
        PRECIO_COSTO: {
          version: 1,
          tipo: 'EXPRESION',
          tokens: [
            { tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL' },
            { tipo: 'OPERADOR', valor: '-' },
            { tipo: 'COLUMNA', encabezado: 'BONIF.', magnitudValor: 'TOTAL_LINEA' },
          ],
        },
        IMP_INTERNO: {
          version: 1,
          tipo: 'COLUMNA',
          encabezado: 'IMP INT',
          magnitud: 'TOTAL_LINEA',
        },
      },
    }
    const original = structuredClone(datos)
    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)
    assert.equal(comprasDocumentoV2Schema.properties.interpretacionEconomicaConfirmada, undefined)

    const sinExtension = crearV2()
    assert.equal(validarDocumentoV2Operacional(sinExtension), sinExtension)

    const v1 = structuredClone(fixtureV1)
    v1.interpretacionEconomicaConfirmada = structuredClone(
      datos.interpretacionEconomicaConfirmada,
    )
    assert.throws(() => validarDocumentoCompras({
      datos: v1, jsonSchemaVersion: 'compras_documento_v1',
    }), { name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT' })
  })

  await t.test('interpretación económica confirmada admite UNITARIO_SES', () => {
    const datos = crearV2()
    datos.interpretacionEconomicaConfirmada = {
      reglas: {
        PRECIO_COSTO: {
          version: 1,
          tipo: 'EXPRESION',
          tokens: [{
            tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES',
          }],
        },
        IMP_INTERNO: {
          version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_SES',
        },
      },
    }
    const original = structuredClone(datos)

    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)
  })

  await t.test('procedencia económica V2 admite reglas parciales y snapshot histórico cerrado', () => {
    const reglaPrecio = {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [{
        tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL',
      }],
    }
    const datos = crearV2()
    datos.interpretacionEconomicaConfirmada = {
      version: 2,
      reglas: {
        IMP_INTERNO: {
          version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'TOTAL_LINEA',
        },
      },
      snapshotHistorico: { proveedorId: 7, reglas: { PRECIO_COSTO: reglaPrecio } },
    }
    assert.equal(validarDocumentoV2Operacional(datos), datos)

    const sinSnapshot = crearV2()
    sinSnapshot.interpretacionEconomicaConfirmada = { version: 2, reglas: {} }
    assert.equal(validarDocumentoV2Operacional(sinSnapshot), sinSnapshot)

    for (const invalida of [
      { version: 3, reglas: {} },
      { version: 2, reglas: {}, snapshotHistorico: { proveedorId: 0, reglas: { PRECIO_COSTO: reglaPrecio } } },
      { version: 2, reglas: {}, snapshotHistorico: { proveedorId: 7, reglas: {} } },
    ]) {
      const documento = crearV2()
      documento.interpretacionEconomicaConfirmada = invalida
      assert.throws(() => validarDocumentoV2Operacional(documento), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('interpretación económica confirmada conserva escalares y constantes', () => {
    const datos = crearV2()
    datos.interpretacionEconomicaConfirmada = {
      reglas: {
        PRECIO_COSTO: {
          version: 1,
          tipo: 'EXPRESION',
          tokens: [
            { tipo: 'COLUMNA', encabezado: 'PRECIO', magnitudValor: 'UNITARIO_SES' },
            { tipo: 'OPERADOR', valor: '*' },
            { tipo: 'COLUMNA_ESCALAR', encabezado: 'DTO' },
            { tipo: 'OPERADOR', valor: '/' },
            { tipo: 'CONSTANTE', valor: '100' },
          ],
        },
      },
    }
    const original = structuredClone(datos)
    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)

    datos.interpretacionEconomicaConfirmada.reglas.PRECIO_COSTO.tokens[2].magnitudValor = 'TOTAL_LINEA'
    assert.throws(() => validarDocumentoV2Operacional(datos), {
      name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
    })
  })

  await t.test('interpretación económica confirmada admite expresiones con paréntesis', () => {
    const datos = crearV2()
    datos.interpretacionEconomicaConfirmada = {
      reglas: {
        PRECIO_COSTO: {
          version: 1,
          tipo: 'EXPRESION',
          tokens: [
            { tipo: 'COLUMNA', encabezado: 'Neto', magnitudValor: 'UNITARIO_DOCUMENTAL' },
            { tipo: 'OPERADOR', valor: '*' },
            { tipo: 'PARENTESIS', valor: '(' },
            { tipo: 'CONSTANTE', valor: '1' },
            { tipo: 'OPERADOR', valor: '-' },
            { tipo: 'COLUMNA_ESCALAR', encabezado: 'Dto' },
            { tipo: 'OPERADOR', valor: '/' },
            { tipo: 'CONSTANTE', valor: '100' },
            { tipo: 'PARENTESIS', valor: ')' },
          ],
        },
      },
    }
    const original = structuredClone(datos)

    assert.equal(validarDocumentoV2Operacional(datos), datos)
    assert.deepEqual(datos, original)
  })

  await t.test('interpretación económica confirmada exige fórmula y magnitudes explícitas', () => {
    const casosInvalidos = [
      { reglas: {} },
      {
        reglas: {
          PRECIO_COSTO: {
            version: 1, tipo: 'EXPRESION',
            tokens: [{ tipo: 'COLUMNA', encabezado: 'P.UNIT' }],
          },
        },
      },
      {
        reglas: {
          PRECIO_COSTO: {
            version: 1, tipo: 'EXPRESION',
            tokens: [{
              tipo: 'COLUMNA', encabezado: 'P.UNIT', magnitudValor: 'UNITARIO_DOCUMENTAL',
            }],
          },
          IMP_INTERNO: {
            version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO',
          },
        },
      },
    ]
    for (const interpretacionEconomicaConfirmada of casosInvalidos) {
      const datos = crearV2()
      datos.interpretacionEconomicaConfirmada = interpretacionEconomicaConfirmada
      assert.throws(() => validarDocumentoV2Operacional(datos), {
        name: 'DocumentoComprasValidationError', code: 'INVALID_STRUCTURED_OUTPUT',
      })
    }
  })

  await t.test('v1 no valida como v2 y v2 no valida como v1', () => {
    assert.throws(() => validarComprasDocumentoV2(fixtureV1))
    assert.throws(() => validarComprasDocumentoV1(crearV2()))
  })

  await t.test('schema v1 permanece sin campos v2', () => {
    assert.equal(comprasDocumentoV1Schema.properties.estructuraColumnasEconomicas, undefined)
    assert.equal(comprasDocumentoV1Schema.$defs.lineaExtraida.properties.importeTotalLinea, undefined)
    assert.equal(comprasDocumentoV1Schema.$defs.lineaExtraida.properties.valoresEconomicosObservados, undefined)
    assert.equal(comprasDocumentoV1Schema.properties.resolucionCantidadDocumento, undefined)
    assert.equal(comprasDocumentoV2Schema.properties.resolucionCantidadDocumento, undefined)
  })
})

test('fixture técnico tipo Lincoln preserva evidencia económica sin reglas de proveedor', () => {
  const datos = crearV2()
  datos.estructuraColumnasEconomicas = [
    { ordenColumna: 4, encabezadoGrupoObservado: null, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA', clasificacionSemantica: 'DIRECTA', fundamento: null },
    { ordenColumna: 5, encabezadoGrupoObservado: null, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE', clasificacionSemantica: 'DIRECTA', fundamento: null },
    { ordenColumna: 6, encabezadoGrupoObservado: null, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA', clasificacionSemantica: 'INFERIDA_DOCUMENTO', fundamento: 'La columna concilia con el total tributario observado.' },
    { ordenColumna: 7, encabezadoGrupoObservado: null, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA', clasificacionSemantica: 'INFERIDA_DOCUMENTO', fundamento: 'La columna concilia con el total documental.' },
  ]
  datos.estructuraColumnasDetalle = [
    { ordenColumna: 1, encabezadoObservado: 'CÓDIGO', semantica: 'CODIGO' },
    { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' },
    { ordenColumna: 3, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
    { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
    { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
    { ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
    { ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' },
  ]
  const ejemplos = [
    ['1.000', '13307.10', '1996.07', '946.83', '14972.51'],
    ['1.000', '12407.21', null, '426.32', '15811.26'],
    ['0.006', '19689.48', null, '354.47', '6458.21'],
  ]
  datos.lineas = ejemplos.map(([cantidad, precio, descuento, tributo, total], indice) => {
    const linea = structuredClone(datos.lineas[0])
    linea.numeroLinea = indice + 1
    Object.assign(linea.extraido, {
      cantidad,
      precioUnitarioLista: precio,
      descuentoImporte: descuento,
      importeTotalLinea: total,
      valoresEconomicosObservados: [
        { ordenColumna: 4, valorObservado: precio, valorDecimal: precio },
        { ordenColumna: 5, valorObservado: descuento, valorDecimal: descuento },
        { ordenColumna: 6, valorObservado: tributo, valorDecimal: tributo },
        { ordenColumna: 7, valorObservado: total, valorDecimal: total },
      ],
      tributosExtraidos: [{
        codigoObservado: 'IMP INT',
        descripcionObservada: null,
        baseImponible: null,
        alicuota: null,
        importe: tributo,
      }],
    })
    return linea
  })
  assert.equal(validarComprasDocumentoV2(datos), datos)
  assert.equal(datos.lineas[2].extraido.cantidad, '0.006')

  assert.equal(datos.estructuraColumnasDetalle.length, 7)
  assert.deepEqual(
    datos.estructuraColumnasDetalle.map((columna) => columna.ordenColumna),
    [1, 2, 3, 4, 5, 6, 7],
  )
  const porOrden = new Map(datos.estructuraColumnasDetalle.map((columna) => [columna.ordenColumna, columna]))
  assert.deepEqual(porOrden.get(1), { ordenColumna: 1, encabezadoObservado: 'CÓDIGO', semantica: 'CODIGO' })
  assert.deepEqual(porOrden.get(2), { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' })
  assert.deepEqual(porOrden.get(3), { ordenColumna: 3, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' })
  assert.equal(porOrden.get(4).semantica, 'PRECIO_UNITARIO_LISTA')
  assert.equal(porOrden.get(5).semantica, 'DESCUENTO_IMPORTE')
  assert.equal(porOrden.get(6).semantica, 'TRIBUTO_LINEA')
  assert.equal(porOrden.get(7).semantica, 'IMPORTE_TOTAL_LINEA')
})

test('estructuraColumnasDetalle', async (t) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  const validarSchema = ajv.compile(comprasDocumentoV2Schema)

  await t.test('acepta la estructura completa CÓDIGO/CANTIDAD/DESCRIPCIÓN/P.UNIT./BONIF./IMP INT/PRECIO', () => {
    const datos = crearV2()
    datos.estructuraColumnasDetalle = [
      { ordenColumna: 1, encabezadoObservado: 'CÓDIGO', semantica: 'CODIGO' },
      { ordenColumna: 2, encabezadoObservado: 'CANTIDAD', semantica: 'CANTIDAD' },
      { ordenColumna: 3, encabezadoObservado: 'DESCRIPCIÓN', semantica: 'DESCRIPCION' },
      { ordenColumna: 4, encabezadoObservado: 'P.UNIT', semantica: 'PRECIO_UNITARIO_LISTA' },
      { ordenColumna: 5, encabezadoObservado: 'BONIF.', semantica: 'DESCUENTO_IMPORTE' },
      { ordenColumna: 6, encabezadoObservado: 'IMP INT', semantica: 'TRIBUTO_LINEA' },
      { ordenColumna: 7, encabezadoObservado: 'PRECIO', semantica: 'IMPORTE_TOTAL_LINEA' },
    ]
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('conserva encabezado y semántica de CODIGO/CANTIDAD/DESCRIPCION, y admite UNIDAD', () => {
    const datos = crearV2()
    datos.estructuraColumnasDetalle.push({ ordenColumna: 8, encabezadoObservado: 'UN.', semantica: 'UNIDAD' })
    for (const linea of datos.lineas) linea.extraido.valoresColumnasDetalleObservados.push({
      ordenColumna: 8, valorObservado: linea.extraido.unidad, valorDecimal: null,
    })
    const validado = validarComprasDocumentoV2(datos)
    assert.equal(validado.estructuraColumnasDetalle[0].encabezadoObservado, 'CÓDIGO')
    assert.equal(validado.estructuraColumnasDetalle[0].semantica, 'CODIGO')
    assert.equal(validado.estructuraColumnasDetalle[1].encabezadoObservado, 'CANTIDAD')
    assert.equal(validado.estructuraColumnasDetalle[1].semantica, 'CANTIDAD')
    assert.equal(validado.estructuraColumnasDetalle[2].encabezadoObservado, 'DESCRIPCIÓN')
    assert.equal(validado.estructuraColumnasDetalle[2].semantica, 'DESCRIPCION')
    assert.equal(validado.estructuraColumnasDetalle[7].semantica, 'UNIDAD')
  })

  await t.test('admite semántica null para una columna no identificada con seguridad', () => {
    const datos = crearV2()
    datos.estructuraColumnasDetalle.push({ ordenColumna: 8, encabezadoObservado: 'OBS.', semantica: null })
    for (const linea of datos.lineas) linea.extraido.valoresColumnasDetalleObservados.push({
      ordenColumna: 8, valorObservado: null, valorDecimal: null,
    })
    assert.equal(validarComprasDocumentoV2(datos), datos)
  })

  await t.test('rechaza semántica fuera de enum y additionalProperties', () => {
    const conSemanticaInvalida = crearV2()
    conSemanticaInvalida.estructuraColumnasDetalle[0].semantica = 'PACK'
    assert.equal(validarSchema(conSemanticaInvalida), false)

    const conPropiedadExtra = crearV2()
    conPropiedadExtra.estructuraColumnasDetalle[0].clasificacionSemantica = 'DIRECTA'
    assert.equal(validarSchema(conPropiedadExtra), false)
  })

  await t.test('las columnas económicas y su flujo siguen funcionando exactamente como antes', () => {
    const datos = crearV2()
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal(datos.estructuraColumnasEconomicas.length, 4)
    assert.equal(datos.estructuraColumnasEconomicas[0].semantica, 'PRECIO_UNITARIO_LISTA')
    // estructuraColumnasDetalle es independiente: mutarla no afecta la validación económica.
    debeFallarV2((invalido) => { invalido.estructuraColumnasEconomicas[1].ordenColumna = 4 })
  })

  await t.test('un documento v2 histórico sin estructuraColumnasDetalle sigue siendo válido', () => {
    const datos = crearV2()
    delete datos.estructuraColumnasDetalle
    for (const linea of datos.lineas) delete linea.extraido.valoresColumnasDetalleObservados
    // El schema crudo (el mismo que usa Structured Outputs) sí la exige: la compatibilidad no
    // viene de aflojar el contrato, sino del validador que la documentación describe abajo.
    assert.equal(validarSchema(datos), false)
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal('estructuraColumnasDetalle' in datos, false)
  })

  await t.test('rechaza evidencia completa presente sólo en algunas líneas', () => {
    const datos = crearV2()
    delete datos.lineas[0].extraido.valoresColumnasDetalleObservados
    assert.throws(() => validarComprasDocumentoV2(datos))
  })
})

test('conceptosPieObservados', async (t) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  const validarSchema = ajv.compile(comprasDocumentoV2Schema)

  await t.test('SEMANTICAS_PIE exporta los cinco identificadores esperados', () => {
    assert.deepEqual([...SEMANTICAS_PIE], [
      'NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA_TOTAL', 'TOTAL_COMPROBANTE',
    ])
  })

  await t.test('A — concepto con semantica conocida valida correctamente', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = [
      {
        orden: 1,
        etiquetaObservada: 'SUBTOTAL',
        valorObservado: '255057.15',
        valorDecimal: '255057.15',
        semantica: 'NETO_GRAVADO',
      },
    ]
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal(datos.conceptosPieObservados[0].etiquetaObservada, 'SUBTOTAL')
  })

  await t.test('B — concepto con semantica null (tributo u origen desconocido) valida correctamente', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = [
      {
        orden: 1,
        etiquetaObservada: 'SUBTOTAL',
        valorObservado: '255057.15',
        valorDecimal: '255057.15',
        semantica: 'NETO_GRAVADO',
      },
      {
        orden: 2,
        etiquetaObservada: 'PER. XYZ',
        valorObservado: '800,00',
        valorDecimal: '800.00',
        semantica: null,
      },
    ]
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal(datos.conceptosPieObservados[1].semantica, null)
    assert.equal(datos.conceptosPieObservados[1].etiquetaObservada, 'PER. XYZ')
  })

  await t.test('C — documento v2 histórico sin conceptosPieObservados sigue siendo válido', () => {
    const datos = crearV2()
    delete datos.conceptosPieObservados // simula documento persistido antes de este campo
    assert.equal('conceptosPieObservados' in datos, false)
    // El schema crudo lo exige (strict mode); el validador inyecta null para compatibilidad.
    assert.equal(validarSchema(datos), false)
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal('conceptosPieObservados' in datos, false)
  })

  await t.test('C — documento v2 con conceptosPieObservados null también valida', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = null
    assert.equal(validarComprasDocumentoV2(datos), datos)
    assert.equal(datos.conceptosPieObservados, null)
  })

  await t.test('D — el campo sobrevive validarDocumentoCompras sin ser eliminado', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = [
      {
        orden: 1,
        etiquetaObservada: 'SUBTOTAL',
        valorObservado: '255057.15',
        valorDecimal: '255057.15',
        semantica: 'NETO_GRAVADO',
      },
    ]
    const resultado = validarDocumentoCompras({
      datos,
      jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
    })
    assert.equal(resultado, datos)
    assert.equal(resultado.conceptosPieObservados[0].etiquetaObservada, 'SUBTOTAL')
  })

  await t.test('rechaza semantica fuera del enum permitido', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = [
      {
        orden: 1,
        etiquetaObservada: 'TOTAL',
        valorObservado: '308619.15',
        valorDecimal: '308619.15',
        semantica: 'OTRO',
      },
    ]
    assert.equal(validarSchema(datos), false)
  })

  await t.test('rechaza additionalProperties en un concepto', () => {
    const datos = crearV2()
    datos.conceptosPieObservados = [
      {
        orden: 1,
        etiquetaObservada: 'SUBTOTAL',
        valorObservado: '255057.15',
        valorDecimal: '255057.15',
        semantica: 'NETO_GRAVADO',
        campoExtra: 'no permitido',
      },
    ]
    assert.equal(validarSchema(datos), false)
  })
})

test('cuitObservado en proveedorExtraido', async (t) => {
  const ajv = new Ajv2020({ allErrors: true, strict: true })
  const validarSchema = ajv.compile(comprasDocumentoV2Schema)

  await t.test('A — documento con cuitObservado literal valida correctamente', () => {
    const datos = crearV2()
    datos.proveedorExtraido.cuitObservado = '30-71577081-0'
    assert.equal(validarSchema(datos), true, JSON.stringify(validarSchema.errors))
    assert.equal(validarComprasDocumentoV2(datos).proveedorExtraido.cuitObservado, '30-71577081-0')
    assert.equal(validarComprasDocumentoV2(datos).proveedorExtraido.cuit, datos.proveedorExtraido.cuit)
  })

  await t.test('B — cuitObservado null también valida', () => {
    const datos = crearV2()
    datos.proveedorExtraido.cuitObservado = null
    assert.equal(validarSchema(datos), true, JSON.stringify(validarSchema.errors))
  })

  await t.test('C — documento v2 histórico sin cuitObservado sigue siendo válido (conCamposCompatibles)', () => {
    const datos = crearV2()
    delete datos.proveedorExtraido.cuitObservado
    assert.equal(Object.hasOwn(datos.proveedorExtraido, 'cuitObservado'), false)
    assert.doesNotThrow(() => validarComprasDocumentoV2(datos))
    assert.equal(Object.hasOwn(datos.proveedorExtraido, 'cuitObservado'), false)
  })

  await t.test('D — cuitObservado sobrevive validarDocumentoCompras sin ser eliminado', () => {
    const datos = crearV2()
    datos.proveedorExtraido.cuitObservado = '30-71577081-0'
    const resultado = validarDocumentoCompras({
      datos,
      jsonSchemaVersion: COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
    })
    assert.equal(resultado.proveedorExtraido.cuitObservado, '30-71577081-0')
  })

  await t.test('rechaza additionalProperties en proveedorExtraido', () => {
    const datos = crearV2()
    datos.proveedorExtraido.campoExtra = 'no permitido'
    assert.equal(validarSchema(datos), false)
  })
})
