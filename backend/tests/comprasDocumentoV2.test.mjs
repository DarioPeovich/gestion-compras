import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import Ajv2020 from 'ajv/dist/2020.js'

import { comprasDocumentoV1Schema } from '../src/schemas/comprasDocumentoV1.schema.js'
import {
  COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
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

const crearV2 = () => {
  const datos = structuredClone(fixtureV1)
  datos.schemaVersion = COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION
  datos.estructuraColumnasEconomicas = columnasBase()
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
  }
  return datos
}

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
})
