import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { consultaLaboratorioIaHabilitada, preciosLaboratorioIa } from '../src/config/laboratorioIaConfig.js'
import {
  ESQUEMA_RESPUESTA_LABORATORIO_IA,
  validarRespuestaLaboratorioIa,
} from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { construirEntradaLaboratorioIa, maestroDesdeFicha } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { verificarInterpretacionLaboratorioIa } from '../src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { crearGuardaConcurrenciaIA } from '../src/services/iaContextualOperacion.js'
import { crearEjecucionesLaboratorioIaStore } from '../src/services/laboratorioIaEjecucionesStore.js'
import {
  INSTRUCCIONES_LABORATORIO_IA,
  crearLaboratorioIaInterpretacionService,
  estimarCostoUsd,
} from '../src/services/laboratorioIaInterpretacionService.js'
import { DOCUMENTO_ID, contextoFactura, fichaWinDev, matchingFactura, pdfFactura, respuestaCorrecta } from './helpers/laboratorioIaFactura.mjs'

// Laboratorio IA — Etapa 2: contrato, entrada, verificador y consulta con respuestas SIMULADAS.
// Ninguna llamada real a OpenAI ni a WinDev.

const fichas = () => new Map(matchingFactura().filter(({ articuloId }) => articuloId != null).map(({ articuloId }) => [articuloId, fichaWinDev(articuloId)]))
const entradaFactura = (matching = matchingFactura()) => construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching, fichas: fichas() })
const verificar = (respuesta, entrada = entradaFactura()) => verificarInterpretacionLaboratorioIa({ entrada, respuesta })
const resultados = (verificacion, codigo, numeroLinea = null) => (numeroLinea == null
  ? verificacion.global
  : verificacion.renglones.find((renglon) => renglon.numeroLinea === numeroLinea).comprobaciones)
  .filter((item) => item.codigo === codigo).map(({ resultado }) => resultado)

// ── 2.1 Contrato y entrada ──

test('contrato: esquema estricto (todo objeto cierra y exige sus propiedades) y versionado', () => {
  const revisar = (nodo, ruta) => {
    if (nodo?.type === 'object') {
      assert.equal(nodo.additionalProperties, false, ruta)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort(), ruta)
      for (const [clave, hijo] of Object.entries(nodo.properties)) revisar(hijo, `${ruta}.${clave}`)
    }
    if (nodo?.items) revisar(nodo.items, `${ruta}[]`)
  }
  revisar(ESQUEMA_RESPUESTA_LABORATORIO_IA, '$')
  assert.deepEqual(ESQUEMA_RESPUESTA_LABORATORIO_IA.properties.version.enum, ['LABORATORIO_IA_INTEGRAL_3'])
  // Una respuesta INTEGRAL_2 (ejecuciones guardadas) se sigue validando con su propio esquema.
  assert.deepEqual(validarRespuestaLaboratorioIa(respuestaCorrecta()), { valida: true, errores: [] })
  const conNumero = respuestaCorrecta()
  conNumero.renglones[1].netoLinea.valor = 10408.7
  assert.equal(validarRespuestaLaboratorioIa(conNumero).valida, false, 'los importes son texto decimal')
  const conExtra = { ...respuestaCorrecta(), comentario: 'x' }
  assert.equal(validarRespuestaLaboratorioIa(conExtra).valida, false)
})

test('entrada: observado separado de lo conocido por SES, sin aprendizaje, costos ni IDs internos', () => {
  const entrada = entradaFactura()
  assert.equal(entrada.version, 'LABORATORIO_IA_ENTRADA_1')
  assert.deepEqual(Object.keys(entrada).sort(), ['conocidoPorSes', 'observadoEnDocumento', 'version'])
  const { observadoEnDocumento, conocidoPorSes } = entrada
  assert.deepEqual(observadoEnDocumento.columnas.map(({ encabezadoImpreso }) => encabezadoImpreso),
    ['Codigo', 'DESCRIPCION', 'BULT', 'UxB', 'UND', 'PRECIO', 'IVA', 'DTO', 'IMP INT', 'TOTAL'])
  assert.equal(observadoEnDocumento.renglones[1].codigoImpreso, '10111276')
  assert.deepEqual(observadoEnDocumento.pie.apariciones.map(({ orden }) => orden), [1, 2, 3, 4, 5, 6], 'el pie conserva su orden')
  assert.deepEqual(conocidoPorSes.articulosPorRenglon[0], { numeroLinea: 1, articuloSesId: null, origenAsociacion: null, maestro: null })
  assert.deepEqual(conocidoPorSes.articulosPorRenglon[1].maestro, {
    procedencia: 'MAESTRO_SES', disponible: true, descripcion: 'ARTICULO 7703', rubro: 'Minimercado', subrubro: 'Cigarrillos',
    esCombustible: false, alicuotaIva: '21', unidadesPorPackVenta: null, unidadesPorPackCompra: null, relacionConProveedor: true,
    codigoProveedorEnMaestro: '10111276',
  })
  const json = JSON.stringify(entrada)
  for (const prohibido of ['999999.99', '888888.88', '777777.77', '666666.66', 'utilidad', 'fecha_ultima_compra', 'precio_costo',
    'resolucionEconomica', 'resolucionCantidad', DOCUMENTO_ID, 'Proveedor Local', '"id":7']) {
    assert.equal(json.includes(prohibido), false, prohibido)
  }
  assert.deepEqual(maestroDesdeFicha(null), { procedencia: 'MAESTRO_SES', disponible: false })
  assert.equal(maestroDesdeFicha({ alicuota_iva: null }).alicuotaIva, null, 'desconocido no es cero')
  assert.equal(maestroDesdeFicha({ alicuota_iva: 0 }).alicuotaIva, '0')
})

test('entrada: usa el matching corregido localmente e identifica su origen', () => {
  const matching = matchingFactura().map((item) => (item.numeroLinea === 2 ? { numeroLinea: 2, articuloId: 9999 } : item.numeroLinea === 3 ? { numeroLinea: 3, articuloId: null } : item))
  const { conocidoPorSes } = construirEntradaLaboratorioIa({ contexto: contextoFactura(), matching, fichas: new Map() })
  assert.deepEqual(conocidoPorSes.articulosPorRenglon.slice(1, 4).map(({ articuloSesId, origenAsociacion, maestro }) => [articuloSesId, origenAsociacion, maestro?.disponible ?? null]),
    [[9999, 'CORRECCION_OPERADOR', false], [null, null, null], [7693, 'DOCUMENTO', false]])
})

test('instrucciones: orden lógico, sin fórmulas por proveedor, sin inventar ni distribuir el pie', () => {
  for (const regla of ['Cantidad SES', 'Precio de costo unitario SES', 'NO_DETERMINABLE', 'Nunca uses 0', 'no se distribuyen',
    'No ajustes importes', 'No hay una fórmula única', 'prevalece la factura']) {
    assert.match(INSTRUCCIONES_LABORATORIO_IA, new RegExp(regla), regla)
  }
  assert.doesNotMatch(INSTRUCCIONES_LABORATORIO_IA, /BAI|WINEROD|Baidist|perfil aprendido/i)
})

// ── 2.3 Verificador ──

test('verificador: interpretación coherente → sin discrepancias, con redondeos explicados', () => {
  const verificacion = verificar(respuestaCorrecta())
  assert.equal(verificacion.estado, 'SIN_DISCREPANCIAS', JSON.stringify(verificacion.global.filter(({ resultado }) => resultado === 'DISCREPANCIA')))
  assert.deepEqual(resultados(verificacion, 'NETO_DESDE_COSTO', 2), ['OK'])
  assert.deepEqual(resultados(verificacion, 'PRECIO_DOCUMENTAL', 2), ['OK'], 'precio impreso = neto + impuesto interno incluido')
  assert.deepEqual(resultados(verificacion, 'SUMA_NETO'), ['REDONDEO'])
  assert.deepEqual(resultados(verificacion, 'SUMA_IMPUESTO_INTERNO'), ['REDONDEO'])
  assert.deepEqual(resultados(verificacion, 'TOTAL'), ['REDONDEO'])
  const total = verificacion.global.find(({ codigo }) => codigo === 'TOTAL')
  assert.deepEqual([total.esperado, total.informado], ['280667.880000', '280667.750000'], 'informa la diferencia; no la corrige')
})

test('verificador: valores no determinables → comprobaciones no verificables, nunca cero', () => {
  const respuesta = respuestaCorrecta()
  respuesta.renglones[2].precioCostoUnitarioSes = { estado: 'NO_DETERMINABLE', valor: null, calculo: null }
  respuesta.renglones[2].netoLinea = { estado: 'NO_DETERMINABLE', valor: null, calculo: null }
  const verificacion = verificar(respuesta)
  assert.equal(verificacion.estado, 'PARCIAL')
  assert.deepEqual(resultados(verificacion, 'NETO_DESDE_COSTO', 3), ['NO_VERIFICABLE'])
  assert.deepEqual(resultados(verificacion, 'SUMA_NETO'), ['NO_VERIFICABLE'])
  assert.deepEqual(resultados(verificacion, 'TOTAL'), ['NO_VERIFICABLE'])
})

test('verificador: inconsistencias → discrepancias, sin corregir la respuesta', () => {
  const respuesta = respuestaCorrecta()
  respuesta.renglones[1].netoLinea.valor = '10500.00' // no es Cantidad SES × costo
  respuesta.renglones[2].ivaImporte.valor = '9999.00' // no es el 21 % del neto
  respuesta.renglones[3].articuloSesId = 1 // otro artículo que el enviado por SES
  respuesta.renglones[4].icl = { estado: 'DETERMINADO', valor: null, calculo: null } // determinado sin valor
  respuesta.pie.conceptos[2].importe = '1.00' // importe distinto del impreso
  respuesta.conciliacion.sumaNetoRenglones = '1.00' // aritmética declarada errónea
  const copia = structuredClone(respuesta)
  const verificacion = verificar(respuesta)
  assert.deepEqual(respuesta, copia, 'la respuesta de la IA no se modifica')
  assert.equal(verificacion.estado, 'CON_DISCREPANCIAS')
  assert.deepEqual(resultados(verificacion, 'NETO_DESDE_COSTO', 2), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'IVA', 3), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'ARTICULO_SES', 4), ['DISCREPANCIA'])
  assert.deepEqual(resultados(verificacion, 'CONTRATO_COMPONENTE', 5), ['DISCREPANCIA'])
  assert.ok(resultados(verificacion, 'PIE_CONCEPTO').includes('DISCREPANCIA'))
  assert.ok(resultados(verificacion, 'CONCILIACION_IA').includes('DISCREPANCIA'))
})

test('verificador: descuentos, percepciones globales, renglones omitidos y contraste con el maestro', () => {
  // Precio con descuento del 10 % en columna: neto = cantidad × precio × 0,9.
  const conDescuento = respuestaCorrecta()
  const renglon = conDescuento.renglones[0]
  renglon.descuentos = [{ descripcion: 'DTO', tipo: 'PORCENTAJE', valor: '10', origen: 'COLUMNA', numeroLineaOrigen: null, ordenColumna: 8 }]
  assert.deepEqual(resultados(verificar(conDescuento), 'PRECIO_DOCUMENTAL', 1), ['DISCREPANCIA'], 'el descuento no fue aplicado al neto')
  renglon.netoLinea.valor = '1873.48'
  renglon.precioCostoUnitarioSes.valor = '1873.48'
  assert.deepEqual(resultados(verificar(conDescuento), 'PRECIO_DOCUMENTAL', 1), ['REDONDEO'])

  // Una percepción global no distribuida integra el total por su importe impreso.
  const entrada = entradaFactura()
  entrada.observadoEnDocumento.pie.conceptos[0].importe = '100.00'
  entrada.observadoEnDocumento.pie.apariciones[1].valorNumerico = '100.00'
  entrada.observadoEnDocumento.pie.totales.total = '280767.88'
  const conPercepcion = respuestaCorrecta()
  conPercepcion.pie.conceptos[0].importe = '100.00'
  conPercepcion.pie.apariciones[1].importe = '100.00'
  assert.deepEqual(resultados(verificar(conPercepcion, entrada), 'TOTAL'), ['REDONDEO'])

  const omitido = respuestaCorrecta()
  omitido.renglones.pop()
  omitido.renglones[1].ivaAlicuota.valor = '10.5'
  omitido.renglones[1].ivaImporte.valor = '1092.91'
  omitido.renglones[2].icl = { estado: 'DETERMINADO', valor: '5.00', calculo: 'x' }
  const verificacion = verificar(omitido)
  assert.deepEqual(resultados(verificacion, 'RENGLON_OMITIDO'), ['ADVERTENCIA'])
  assert.deepEqual(resultados(verificacion, 'MAESTRO_IVA', 2), ['ADVERTENCIA'])
  assert.deepEqual(resultados(verificacion, 'MAESTRO_COMBUSTIBLE', 3), ['ADVERTENCIA'])
})

// ── 2.2 Consulta (simulada) ──

const fetchFichas = (llamadas = []) => async (url) => {
  llamadas.push(url)
  const articuloId = Number(String(url).split('/').pop())
  return { ok: true, json: async () => [fichaWinDev(articuloId)] }
}
const dbSoloLectura = (llamadas = []) => ({
  compras_proveedores: {
    findUnique: async (argumentos) => { llamadas.push(argumentos); return { hfsql_proveedores_id: 555 } },
  },
})
const contextoService = { obtenerContexto: async () => contextoFactura(), leerPdfOriginal: async () => pdfFactura() }
const clienteSimulado = ({ respuesta = respuestaCorrecta(), error = null, solicitudes = [] } = {}) => () => ({
  responses: {
    create: async (solicitud) => {
      solicitudes.push(solicitud)
      if (error) throw error
      return {
        status: 'completed', model: 'gpt-6-astra', _request_id: 'req_x',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(respuesta) }] }],
        usage: { input_tokens: 3000, output_tokens: 9000, total_tokens: 12000, output_tokens_details: { reasoning_tokens: 7000 } },
      }
    },
  },
  cerrar: async () => {},
})
const almacenTemporal = () => {
  const directorio = mkdtempSync(join(tmpdir(), 'lab-ia-'))
  return crearEjecucionesLaboratorioIaStore({ obtenerDirectorio: () => directorio })
}
const servicioCon = (opciones = {}) => crearLaboratorioIaInterpretacionService({
  contextoService,
  obtenerConfig: () => ({ apiKey: 'sk-test', model: 'gpt-6-astra', reasoningEffort: 'xhigh', maxOutputTokens: 60000, timeoutMs: 1000, transporteTimeoutMs: 2000 }),
  fetchImpl: fetchFichas(),
  guardaIA: crearGuardaConcurrenciaIA({ obtenerMaximo: () => 2 }),
  registrarIA: () => {},
  consultaHabilitada: () => true,
  precios: () => null,
  // Archivos de ejecución en un directorio temporal propio de cada servicio.
  ejecuciones: almacenTemporal(),
  ...opciones,
})
const parametros = (cuerpo = { matching: matchingFactura() }) => ({
  db: dbSoloLectura(), id: DOCUMENTO_ID, cuerpo, windevApiUrl: 'http://windev.test/base', empresaId: '55555555-5555-4555-8555-555555555555', usuarioId: 'usuario',
})

test('consulta deshabilitada: 403 sin leer fichas ni llamar a la IA; preparar la entrada no consulta', async () => {
  const solicitudes = []
  const fichasLeidas = []
  const servicio = servicioCon({ consultaHabilitada: () => false, crearCliente: clienteSimulado({ solicitudes }), fetchImpl: fetchFichas(fichasLeidas) })
  await assert.rejects(servicio.interpretarIntegral3(parametros()), { status: 403 })
  assert.deepEqual([solicitudes.length, fichasLeidas.length], [0, 0])
  const { entrada } = await servicio.prepararEntrada(parametros())
  assert.equal(entrada.version, 'LABORATORIO_IA_ENTRADA_1')
  assert.equal(solicitudes.length, 0)
  assert.equal(fichasLeidas.length, 5, 'una lectura de ficha por artículo')
  assert.match(fichasLeidas[0], /^http:\/\/windev\.test\/base\/apicompras\/articulos\/por-id\/555\/7703$/)
  assert.equal(consultaLaboratorioIaHabilitada({}), false)
  // Etapa 6: la bandera de consulta sólo produce efectos con el laboratorio habilitado, y nunca en producción.
  const banderas = { SES_LABORATORIO_IA_HABILITADO: 'true', SES_LABORATORIO_IA_CONSULTA_HABILITADA: 'true' }
  assert.equal(consultaLaboratorioIaHabilitada(banderas), true)
  assert.equal(consultaLaboratorioIaHabilitada({ SES_LABORATORIO_IA_CONSULTA_HABILITADA: 'true' }), false)
  assert.equal(consultaLaboratorioIaHabilitada({ ...banderas, NODE_ENV: 'production' }), false)
})

test('consulta: una sola llamada estricta, sin almacenamiento, con PDF y JSON; métricas, validación y verificación', async () => {
  const solicitudes = []
  const servicio = servicioCon({ crearCliente: clienteSimulado({ solicitudes }), precios: () => ({ entrada: 2, salida: 8 }) })
  const resultado = await servicio.interpretarIntegral3(parametros())
  assert.equal(solicitudes.length, 1)
  const [solicitud] = solicitudes
  assert.deepEqual([solicitud.store, solicitud.text.format.strict, solicitud.text.format.type, solicitud.model], [false, true, 'json_schema', 'gpt-6-astra'])
  assert.equal(solicitud.max_output_tokens, 60000, 'el camino histórico INTEGRAL_3 conserva la configuración compartida')
  assert.deepEqual(solicitud.input[0].content.map(({ type }) => type), ['input_file', 'input_text'], 'PDF original + JSON')
  assert.equal(solicitud.instructions, INSTRUCCIONES_LABORATORIO_IA)
  assert.deepEqual(resultado.ejecucion, {
    modelo: 'gpt-6-astra', razonamiento: 'xhigh', duracionMs: resultado.ejecucion.duracionMs,
    tokens: { entrada: 3000, salida: 9000, razonamiento: 7000, total: 12000 }, costoEstimadoUsd: 0.078,
  })
  assert.deepEqual(resultado.validacion, { valida: true, errores: [] })
  assert.equal(resultado.verificacion.estado, 'SIN_DISCREPANCIAS')
  assert.equal(resultado.entrada.version, 'LABORATORIO_IA_ENTRADA_1')
})

test('consulta: respuesta fuera de contrato → se informa sin verificar; un error del proveedor no se reintenta', async () => {
  const invalida = servicioCon({ crearCliente: clienteSimulado({ respuesta: { estado: 'COMPLETA' } }) })
  const resultado = await invalida.interpretarIntegral3(parametros())
  assert.equal(resultado.validacion.valida, false)
  assert.equal(resultado.verificacion, null)

  const solicitudes = []
  const conError = servicioCon({ crearCliente: clienteSimulado({ error: Object.assign(new Error('x'), { status: 500 }), solicitudes }) })
  await assert.rejects(conError.interpretarIntegral3(parametros()), { name: 'IAContextualPublicaError', code: 'IA_NO_DISPONIBLE' })
  assert.equal(solicitudes.length, 1, 'sin reintentos')

  const sinClave = servicioCon({ obtenerConfig: () => ({ apiKey: null }) })
  await assert.rejects(sinClave.interpretarIntegral3(parametros()), { code: 'IA_NO_DISPONIBLE' })
})

test('consulta: matching inválido o documento sin OCR V2 → rechazo antes de consultar', async () => {
  const solicitudes = []
  const servicio = servicioCon({ crearCliente: clienteSimulado({ solicitudes }) })
  for (const cuerpo of [{}, { matching: [{ numeroLinea: 99, articuloId: null }] }, { matching: [{ numeroLinea: 1, articuloId: 0 }] },
    { matching: [{ numeroLinea: 1, articuloId: null }, { numeroLinea: 1, articuloId: null }] }, { matching: [{ numeroLinea: 1, articuloId: null, extra: 1 }] }]) {
    await assert.rejects(servicio.interpretarIntegral3(parametros(cuerpo)), { status: 400 })
  }
  const sinOcr = servicioCon({
    crearCliente: clienteSimulado({ solicitudes }),
    contextoService: { ...contextoService, obtenerContexto: async () => ({ ...contextoFactura(), ocrV2: false }) },
  })
  await assert.rejects(sinOcr.interpretarIntegral3(parametros()), { status: 422 })
  assert.equal(solicitudes.length, 0)
})

test('costo estimado: sólo con precios configurados', () => {
  assert.equal(preciosLaboratorioIa({}), null)
  assert.deepEqual(preciosLaboratorioIa({ SES_LABORATORIO_IA_USD_MILLON_TOKENS_ENTRADA: '2', SES_LABORATORIO_IA_USD_MILLON_TOKENS_SALIDA: '8' }), { entrada: 2, salida: 8 })
  assert.equal(estimarCostoUsd({ entrada: 1_000_000, salida: 0 }, null), null)
  assert.equal(estimarCostoUsd({ entrada: null, salida: 10 }, { entrada: 1, salida: 1 }), null)
})
