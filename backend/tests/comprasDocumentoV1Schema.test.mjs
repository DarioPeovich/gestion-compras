import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import Ajv2020 from 'ajv/dist/2020.js'

import {
  COMPRAS_DOCUMENTO_SCHEMA_VERSION,
  comprasDocumentoV1Schema,
} from '../src/schemas/comprasDocumentoV1.schema.js'

const fixturesRoot = new URL('./fixtures/', import.meta.url)

const leerFixture = async (nombre) =>
  JSON.parse(await readFile(new URL(nombre, fixturesRoot), 'utf8'))

const clonar = (valor) => structuredClone(valor)

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validar = ajv.compile(comprasDocumentoV1Schema)

test('contrato compras_documento_v1', async (t) => {
  const factura = await leerFixture('comprasDocumentoV1.factura.json')
  const remito = await leerFixture('comprasDocumentoV1.remito.json')
  const facturaResuelta = await leerFixture('comprasDocumentoV1.facturaResuelta.json')

  const debeSerValido = (documento) => {
    assert.equal(validar(documento), true, JSON.stringify(validar.errors))
  }

  const debeSerInvalido = (documento) => {
    assert.equal(validar(documento), false)
  }

  await t.test('A. acepta fixture de Factura', () => debeSerValido(factura))
  await t.test('B. acepta fixture de Remito', () => debeSerValido(remito))
  await t.test('C. acepta Factura corregida y matcheada', () => debeSerValido(facturaResuelta))

  await t.test('D. rechaza schemaVersion incorrecta', () => {
    debeSerInvalido({ ...factura, schemaVersion: 'v1' })
  })

  await t.test('E. rechaza propiedad desconocida en la raíz', () => {
    debeSerInvalido({ ...factura, empresaId: 'empresa-ficticia' })
  })

  await t.test('F. rechaza propiedad desconocida en una línea', () => {
    const documento = clonar(factura)
    documento.lineas[0].confidence = 0.95
    debeSerInvalido(documento)
  })

  await t.test('G. rechaza decimal con formato visual argentino', () => {
    const documento = clonar(factura)
    documento.totalesExtraidos.total = '1.234,56'
    debeSerInvalido(documento)
  })

  await t.test('H. acepta decimal canónico', () => {
    const documento = clonar(factura)
    documento.totalesExtraidos.total = '1234.56'
    debeSerValido(documento)
  })

  await t.test('I. rechaza fecha DD/MM/YYYY', () => {
    const documento = clonar(factura)
    documento.encabezado.fechaEmision = '20/08/2026'
    debeSerInvalido(documento)
  })

  await t.test('J. acepta fecha YYYY-MM-DD', () => {
    const documento = clonar(factura)
    documento.encabezado.fechaEmision = '2026-08-20'
    debeSerValido(documento)
  })

  await t.test('K. acepta moneda null', () => {
    const documento = clonar(factura)
    documento.encabezado.moneda = null
    debeSerValido(documento)
  })

  await t.test('L. acepta líneas repetidas con el mismo articuloId', () => {
    const documento = clonar(facturaResuelta)
    documento.lineas.push({ ...clonar(documento.lineas[0]), numeroLinea: 2 })
    debeSerValido(documento)
  })

  await t.test('M. acepta una advertencia válida', () => {
    const documento = clonar(remito)
    documento.advertencias.push({
      codigo: 'CAMPO_ILEGIBLE',
      campo: 'encabezado.numero',
      mensaje: 'No fue posible leer el número.',
    })
    debeSerValido(documento)
  })

  await t.test('N. rechaza confidence no declarado', () => {
    debeSerInvalido({ ...factura, confidence: 0.99 })
  })

  await t.test('O. rechaza storageKey', () => {
    debeSerInvalido({ ...factura, storageKey: 'documentos/ruta.pdf' })
  })

  await t.test('P. rechaza empresaId', () => {
    debeSerInvalido({ ...factura, empresaId: 1 })
  })

  await t.test('Q. rechaza total como number JSON', () => {
    const documento = clonar(factura)
    documento.totalesExtraidos.total = 1234.56
    debeSerInvalido(documento)
  })

  await t.test('R. rechaza un array como raíz', () => debeSerInvalido([factura]))

  await t.test('S. acepta datos parciales expresados mediante null', () => {
    const documento = clonar(remito)
    documento.proveedorExtraido.cuit = null
    documento.proveedorExtraido.razonSocial = null
    documento.encabezado.fechaEmision = null
    documento.lineas[0].extraido.descripcion = null
    debeSerValido(documento)
  })

  await t.test('T. acepta Remito con campos monetarios null', () => debeSerValido(remito))

  await t.test('cumple restricciones estáticas para Structured Outputs strict', () => {
    assert.equal(comprasDocumentoV1Schema.type, 'object')
    assert.equal(comprasDocumentoV1Schema.additionalProperties, false)
    assert.deepEqual(comprasDocumentoV1Schema.properties.schemaVersion.enum, [
      COMPRAS_DOCUMENTO_SCHEMA_VERSION,
    ])

    const objetos = [comprasDocumentoV1Schema, ...Object.values(comprasDocumentoV1Schema.$defs)]
      .filter((schema) => schema.type === 'object')

    for (const objeto of objetos) {
      assert.equal(objeto.additionalProperties, false)
      assert.deepEqual([...objeto.required].sort(), Object.keys(objeto.properties).sort())
    }
  })
})
