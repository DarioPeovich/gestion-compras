import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import {
  crearExtractorDocumentoCompras,
  ExtractorDocumentoComprasError,
  INSTRUCCIONES_EXTRACCION_DOCUMENTO,
  INSTRUCCIONES_IDENTIFICACION_FISCAL,
  identificacionFiscalSchema,
} from '../src/services/extractorDocumentoCompras.js'
import { comprasDocumentoV2Schema } from '../src/schemas/comprasDocumentoV2.schema.js'
import {
  crearAmbiguoV2Sintetico,
  crearLincolnV2Sintetico,
} from './helpers/comprasDocumentoV2Sintetico.mjs'

const config = { apiKey: 'clave-de-prueba', model: 'modelo-documental-test', timeoutMs: 4321 }
const salida = await crearLincolnV2Sintetico()
const identificacionFiscal = {
  razonSocial: salida.proveedorExtraido.razonSocial,
  cuitObservado: '30-71577081-0',
  cuitNormalizado: '30715770810',
  lecturaSegura: true,
}

const crearClienteFake = (response, { createError, responseError } = {}) => {
  const llamadas = { uploads: [], responses: [], deletes: [] }
  return {
    llamadas,
    cliente: {
      files: {
        create: async (args) => {
          llamadas.uploads.push(args)
          if (createError) throw createError
          return { id: 'file-test' }
        },
        delete: async (id) => { llamadas.deletes.push(id) },
      },
      responses: {
        create: async (args) => {
          llamadas.responses.push(args)
          if (responseError) throw responseError
          if (args.text?.format?.name === 'identificacion_fiscal_emisor') {
            return {
              id: 'resp-fiscal-test',
              status: 'completed',
              model: response?.model,
              output: [{
                type: 'message',
                content: [{ type: 'output_text', text: JSON.stringify(identificacionFiscal) }],
              }],
            }
          }
          return response
        },
      },
    },
  }
}

test('adapter OpenAI construye Files + Responses strict y limpia el archivo remoto', async () => {
  const fake = crearClienteFake({
    id: 'resp-test',
    status: 'completed',
    model: 'modelo-efectivo',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(salida) }] }],
  })
  let clientConfig
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: (value) => { clientConfig = value; return fake.cliente },
  })
  const pdf = Readable.from('%PDF-test')
  const result = await extractor({ pdf })

  assert.deepEqual(clientConfig, config)
  assert.deepEqual(fake.llamadas.uploads, [{ file: pdf, purpose: 'user_data' }])
  assert.equal(fake.llamadas.responses.length, 2)
  const request = fake.llamadas.responses.find(
    (item) => item.text.format.name === 'compras_documento_v2',
  )
  const requestFiscal = fake.llamadas.responses.find(
    (item) => item.text.format.name === 'identificacion_fiscal_emisor',
  )
  assert.equal(request.model, config.model)
  assert.equal(request.instructions, INSTRUCCIONES_EXTRACCION_DOCUMENTO)
  assert.equal(request.input[0].content[0].type, 'input_file')
  assert.equal(request.input[0].content[0].file_id, 'file-test')
  assert.equal(request.input[0].content[0].detail, 'high')
  assert.deepEqual(request.text.format, {
    type: 'json_schema',
    name: 'compras_documento_v2',
    strict: true,
    schema: comprasDocumentoV2Schema,
  })
  assert.equal(request.store, false)
  assert.equal(requestFiscal.instructions, INSTRUCCIONES_IDENTIFICACION_FISCAL)
  assert.equal(requestFiscal.input[0].content[0].file_id, 'file-test')
  assert.deepEqual(requestFiscal.text.format, {
    type: 'json_schema',
    name: 'identificacion_fiscal_emisor',
    strict: true,
    schema: identificacionFiscalSchema,
  })
  assert.deepEqual(fake.llamadas.deletes, ['file-test'])
  const datosEsperados = {
    ...salida,
    proveedorExtraido: {
      cuit: salida.proveedorExtraido.cuit,
      razonSocial: salida.proveedorExtraido.razonSocial,
      cuitObservado: identificacionFiscal.cuitObservado,
    },
  }
  assert.deepEqual(result, {
    datos: datosEsperados,
    proveedor: 'OPENAI_DOBLE_LECTURA',
    modelo: 'modelo-efectivo',
    responseId: 'resp-test',
    identificacionFiscalResponseId: 'resp-fiscal-test',
    identificacionFiscalAplicada: true,
  })
})

test('lectura fiscal focalizada reemplaza únicamente proveedorExtraido cuando el CUIT es válido', async () => {
  const datos = structuredClone(salida)
  datos.proveedorExtraido = { cuit: '30514521696', razonSocial: 'Lectura completa incorrecta' }
  const fake = crearClienteFake({
    id: 'resp-documento',
    status: 'completed',
    model: 'modelo-efectivo',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(datos) }] }],
  })
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: () => fake.cliente,
  })
  const resultado = await extractor({ pdf: Readable.from('pdf') })
  assert.deepEqual(resultado.datos.proveedorExtraido, {
    cuit: '30715770810',
    razonSocial: salida.proveedorExtraido.razonSocial,
    cuitObservado: identificacionFiscal.cuitObservado,
  })
  assert.equal(resultado.identificacionFiscalAplicada, true)
})

test('adapter conserva tributos documentales sin traducirlos ni calcularlos', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /denominación exacta del proveedor/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /conservá literalmente ITC y REG ITC/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No reinterpretes ITC como ICL/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /IDC o Impuesto al Dióxido de Carbono/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Impuesto Interno.*literalmente/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /incluso cuando su importe visible sea cero/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Importe total de otras percepciones/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /importe es ilegible no crees la entrada/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No combines ITC e IDC/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no calcules Impuesto Interno/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no sustituyas un total impreso por una suma calculada/)
  assert.doesNotMatch(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /interpretá ITC como ICL/)
})

test('prompt instruye que proveedorExtraido es el emisor y exige advertencia ante duda', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /proveedorExtraido representa al emisor\/vendedor del comprobante/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /nunca al cliente\/receptor\/comprador/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /cuitObservado es el CUIT tal como está impreso/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /usá null y registrá una advertencia/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no inventes ni completes un valor dudoso/)
})

test('prompt v2 separa evidencia, interpretación y proyección sin inventar valores', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Primero conservá lo observado y después interpretá/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /estructuraColumnasEconomicas/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /valoresEconomicosObservados/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /encabezado es evidencia, no autoridad semántica/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Nunca clasifiques una columna sólo porque se llame PRECIO/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /INFERIDA_DOCUMENTO/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /AMBIGUA con semantica null/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Una celda vacía debe estar presente/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /valorObservado conserva el texto visible/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /valorDecimal contiene el decimal canónico/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /S\/CARGO.*no lo conviertas en cero/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No lo calcules como importeTotalLinea dividido cantidad/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /nunca para fabricar importes faltantes/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no distribuyas tributos globales/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /0\.006 no debe corregirse/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /SEMANTICA_ECONOMICA_AMBIGUA/)
})

test('prompt instruye estructuraColumnasDetalle para todas las columnas del detalle', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /estructuraColumnasDetalle/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /económica y no económica/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /CODIGO, CANTIDAD, DESCRIPCION o UNIDAD/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /No agregues acá clasificacionSemantica ni fundamento/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Una columna impresa pero vacía y una serie vertical de valores sin título son dos columnas distintas/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /Conservá la columna sin título con encabezadoObservado null/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /no alcanza para decidirla automáticamente/)
})

test('adapter acepta evidencia v2 sintética, ambigüedad y celda vacía', async () => {
  const ambiguo = await crearAmbiguoV2Sintetico()
  const fake = crearClienteFake({
    id: 'resp-ambiguo',
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(ambiguo) }] }],
  })
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: () => fake.cliente,
  })
  const resultado = await extractor({ pdf: Readable.from('pdf') })

  assert.equal(resultado.datos.estructuraColumnasEconomicas[0].clasificacionSemantica, 'AMBIGUA')
  assert.equal(resultado.datos.estructuraColumnasEconomicas[0].semantica, null)
  assert.deepEqual(resultado.datos.lineas[0].extraido.valoresEconomicosObservados[0], {
    ordenColumna: 4,
    valorObservado: 'S/CARGO',
    valorDecimal: null,
  })
  assert.equal(salida.lineas[1].extraido.valoresEconomicosObservados[1].valorDecimal, null)
  assert.equal(salida.lineas[2].extraido.cantidad, '0.006')
})

test('adapter rechaza salida v2 que viola integridad sin repararla', async (t) => {
  const casos = [
    ['contradicción evidencia/proyección', (datos) => {
      datos.lineas[0].extraido.valoresEconomicosObservados[0].valorDecimal = '999.99'
    }],
    ['celda faltante', (datos) => {
      datos.lineas[0].extraido.valoresEconomicosObservados.pop()
    }],
  ]
  for (const [nombre, mutar] of casos) {
    await t.test(nombre, async () => {
      const datos = structuredClone(salida)
      mutar(datos)
      const fake = crearClienteFake({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(datos) }] }],
      })
      const extractor = crearExtractorDocumentoCompras({
        obtenerConfig: () => config,
        crearCliente: () => fake.cliente,
      })
      await assert.rejects(
        extractor({ pdf: Readable.from('pdf') }),
        (error) => error.code === 'OPENAI_INVALID_OUTPUT' && error.status === 502,
      )
      assert.deepEqual(fake.llamadas.deletes, ['file-test'])
    })
  }
})

test('adapter detecta refusal, incomplete, salida vacía y JSON inválido', async (t) => {
  const casos = [
    ['OPENAI_REFUSAL', {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }],
    }],
    ['OPENAI_INCOMPLETE', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }],
    ['OPENAI_EMPTY_OUTPUT', { status: 'completed', output: [] }],
    ['OPENAI_INVALID_JSON', {
      status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: 'no-json' }] }],
    }],
  ]

  for (const [code, response] of casos) {
    await t.test(code, async () => {
      const fake = crearClienteFake(response)
      const extractor = crearExtractorDocumentoCompras({
        obtenerConfig: () => config,
        crearCliente: () => fake.cliente,
      })
      await assert.rejects(
        extractor({ pdf: Readable.from('pdf') }),
        (error) => error instanceof ExtractorDocumentoComprasError && error.code === code,
      )
      assert.deepEqual(fake.llamadas.deletes, ['file-test'])
    })
  }
})

test('adapter rechaza configuración ausente sin crear cliente ni exponer secretos', async () => {
  let creoCliente = false
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => ({ ...config, apiKey: null }),
    crearCliente: () => { creoCliente = true },
  })
  await assert.rejects(
    extractor({ pdf: Readable.from('pdf') }),
    (error) => error.code === 'OPENAI_NOT_CONFIGURED'
      && error.status === 503
      && !error.message.includes('clave'),
  )
  assert.equal(creoCliente, false)
})

test('adapter traduce auth, rate limit, timeout y red a errores públicos seguros', async (t) => {
  const casos = [
    [{ status: 401 }, 'OPENAI_AUTH_ERROR', 503],
    [{ status: 429 }, 'OPENAI_RATE_LIMIT', 503],
    [{ name: 'APIConnectionTimeoutError' }, 'OPENAI_TIMEOUT', 504],
    [new Error('payload interno secreto'), 'OPENAI_ERROR', 502],
  ]
  for (const [sdkError, code, status] of casos) {
    await t.test(code, async () => {
      const fake = crearClienteFake(null, { responseError: sdkError })
      const extractor = crearExtractorDocumentoCompras({
        obtenerConfig: () => config,
        crearCliente: () => fake.cliente,
      })
      await assert.rejects(extractor({ pdf: Readable.from('pdf') }), (error) =>
        error.code === code
        && error.status === status
        && !error.message.includes('secreto'))
      assert.deepEqual(fake.llamadas.deletes, ['file-test'])
    })
  }
})

test('cuitObservado — segunda lectura segura persiste literal, cuit y razonSocial', async () => {
  const datos = structuredClone(salida)
  datos.proveedorExtraido = { cuit: null, razonSocial: null, cuitObservado: null }
  const fake = crearClienteFake({
    id: 'resp-cuit',
    status: 'completed',
    model: 'modelo-efectivo',
    output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(datos) }] }],
  })
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: () => fake.cliente,
  })
  const resultado = await extractor({ pdf: Readable.from('pdf') })
  assert.deepEqual(resultado.datos.proveedorExtraido, {
    cuit: '30715770810',
    razonSocial: identificacionFiscal.razonSocial,
    cuitObservado: '30-71577081-0',
  })
  assert.equal(resultado.identificacionFiscalAplicada, true)
  assert.equal(resultado.proveedor, 'OPENAI_DOBLE_LECTURA')
})

test('cuitObservado — segunda lectura no segura no altera proveedorExtraido', async () => {
  const fake = crearClienteFake(
    {
      id: 'resp-inseguro',
      status: 'completed',
      model: 'modelo-efectivo',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(salida) }] }],
    },
    { responseError: null },
  )
  const identificacionInsegura = { razonSocial: 'X', cuitObservado: '20-11111111-1', cuitNormalizado: '20111111111', lecturaSegura: false }
  const clienteInseguro = {
    ...fake.cliente,
    responses: {
      create: async (args) => {
        if (args.text?.format?.name === 'identificacion_fiscal_emisor') {
          return {
            id: 'resp-fiscal-inseguro',
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(identificacionInsegura) }] }],
          }
        }
        return {
          id: 'resp-doc-inseguro',
          status: 'completed',
          model: 'modelo-efectivo',
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(salida) }] }],
        }
      },
    },
  }
  const extractor = crearExtractorDocumentoCompras({
    obtenerConfig: () => config,
    crearCliente: () => clienteInseguro,
  })
  const resultado = await extractor({ pdf: Readable.from('pdf') })
  assert.deepEqual(resultado.datos.proveedorExtraido, salida.proveedorExtraido)
  assert.equal(resultado.identificacionFiscalAplicada, false)
  assert.equal(resultado.proveedor, 'OPENAI')
})

test('cuitObservado — prompt menciona cuitObservado como literal impreso', () => {
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /cuitObservado/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /CUIT tal como está impreso/)
  assert.match(INSTRUCCIONES_EXTRACCION_DOCUMENTO, /11 dígitos consecutivos/)
})
