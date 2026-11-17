import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import { obtenerMotorOcr, obtenerReintentosOcrLiviano } from '../src/config/openaiDocumentosConfig.js'
import { construirEntradaLaboratorioIa } from '../src/domain/laboratorioIa/entradaInterpretacionIntegral.js'
import { adaptarOcrLivianoADocumentoV2 } from '../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js'
import {
  HUELLA_ESQUEMA_OCR_LIVIANO, HUELLA_INSTRUCCIONES_OCR_LIVIANO, INSTRUCCIONES_OCR_LIVIANO, construirSolicitudOcrLiviano, decimalSeguro,
  estimarCostoUsd, extraerUso, validarEstructuraOcrLiviano,
} from '../src/domain/ocrLiviano/contratoOcrLiviano.js'
import { ExtractorDocumentoComprasError } from '../src/services/extractorDocumentoCompras.js'
import { PROVEEDOR_OCR_LIVIANO, crearExtractorDocumentoComprasLiviano } from '../src/services/extractorDocumentoComprasLiviano.js'
import { MOTORES_OCR, crearExtractorSegunMotor } from '../src/services/extractorDocumentoComprasSegunMotor.js'
import { crearDocumentosComprasService } from '../src/services/documentosComprasService.js'
import { construirEvidenciaIntegral } from '../src/services/interpretacionIntegralFacturaService.js'
import { estadoSalidaDocumentoCompras } from '../src/services/listoParaRegistrarDocumentoComprasService.js'
import { resolverDatosDocumentoCompras } from '../src/services/resolucionDocumentoComprasService.js'
import { crearRevisionDocumentoComprasService } from '../src/services/revisionDocumentoComprasService.js'
import { identificacionDocumentoOcr } from '../src/utils/identificacionDocumentoOcr.js'
import { validarDocumentoComprasOcrInicial } from '../src/utils/documentoComprasValidator.js'

// Integración del OCR liviano (OCR_LIVIANO_2, Terra Low) en el circuito operativo. Sin llamadas a OpenAI, sin bases de datos reales y
// sin escribir fuera de dobles de prueba.

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const USUARIO_ID = '22222222-2222-4222-8222-222222222222'
const DOCUMENTO_ID = '33333333-3333-4333-8333-333333333333'
const FECHA = new Date('2026-11-16T12:00:00Z')
const celda = (valor, valorDecimal = null) => ({ valor, valorDecimal })
const celdas = (...valores) => valores.map((valor, i) => ({ orden: i + 1, ...valor }))
const concepto = (orden, etiqueta, valor, clase, alicuota = null) => ({ orden, etiqueta, valor, valorDecimal: valor == null ? null : valor, clase, alicuota })

// Comprobante sintético con la forma real de OCR_LIVIANO_2: 4 columnas, 3 renglones (uno con celdas vacías y otro con decimales) y pie.
const liviano = (extra = {}) => ({
  version: 'OCR_LIVIANO_2',
  proveedor: { razonSocial: 'Proveedor de Prueba S.A.', cuit: '30-71577081-0' },
  comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: '0002', numero: '00086372', fechaEmision: '08/09/2026', moneda: null },
  columnas: [
    { orden: 1, encabezado: 'CODIGO', grupo: null }, { orden: 2, encabezado: 'DESCRIPCION', grupo: null },
    { orden: 3, encabezado: 'CANTIDAD', grupo: null }, { orden: 4, encabezado: 'IMPORTE', grupo: null },
  ],
  renglones: [
    { numeroLinea: 1, tipoLinea: 'ARTICULO', codigo: '0012', descripcion: 'AGUA BIDON 6.500 CC', unidad: null, cantidad: celda('4,00', '4.00'),
      celdas: celdas(celda('0012'), celda('AGUA BIDON 6.500 CC'), celda('4,00', '4.00'), celda('10.368,68', '10368.68')) },
    { numeroLinea: 2, tipoLinea: 'ARTICULO', codigo: null, descripcion: 'GASEOSA 2.25 L', unidad: 'UN', cantidad: celda('0.018', '0.018'),
      celdas: celdas(celda(null), celda('GASEOSA 2.25 L'), celda('0.018', '0.018'), celda(null)) },
    { numeroLinea: 3, tipoLinea: 'CONCEPTO', codigo: null, descripcion: 'FLETE', unidad: null, cantidad: celda(null),
      celdas: celdas(celda(null), celda('FLETE'), celda(null), celda('1234.50', '1234.50')) },
  ],
  pie: { conceptos: [
    concepto(1, 'SUBTOTAL', '255057.15', 'SUBTOTAL'),
    concepto(2, 'I.V.A. 21.00 %', '53562.00', 'IVA', '21.00 %'),
    concepto(3, 'SUBTOTAL', '0.00', 'SUBTOTAL'),
    concepto(4, 'I.V.A.10.50 %', '0.00', 'IVA', '10.50 %'),
    concepto(5, 'TOTAL', '308619.15', 'TOTAL'),
  ] },
  advertencias: [{ ambito: 'RENGLON', referencia: 'renglón 2', descripcion: 'El código no se lee con certeza.' }],
  ...extra,
})

// ───────── selección del motor ─────────
test('el OCR liviano (Terra Low) es el predeterminado y SES_OCR_MOTOR=ACTUAL selecciona explícitamente GPT-5.6 Sol', () => {
  const anterior = process.env.SES_OCR_MOTOR
  try {
    delete process.env.SES_OCR_MOTOR
    assert.equal(obtenerMotorOcr(), 'LIVIANO_TERRA')
    process.env.SES_OCR_MOTOR = '  ACTUAL '
    assert.equal(obtenerMotorOcr(), 'ACTUAL')
    process.env.SES_OCR_MOTOR = 'LIVIANO_TERRA'
    assert.equal(obtenerMotorOcr(), 'LIVIANO_TERRA')
    process.env.SES_OCR_MOTOR = ''
    assert.equal(obtenerMotorOcr(), 'LIVIANO_TERRA')
  } finally {
    if (anterior === undefined) delete process.env.SES_OCR_MOTOR; else process.env.SES_OCR_MOTOR = anterior
  }
  assert.deepEqual({ ...MOTORES_OCR }, { ACTUAL: 'ACTUAL', LIVIANO_TERRA: 'LIVIANO_TERRA' })
})

test('se ejecuta exactamente un motor por documento: sin ejecutar ambos y sin respaldo automático ante un error', async () => {
  const llamadas = []
  const actual = async (argumentos) => { llamadas.push(['actual', argumentos]); return { motor: 'actual' } }
  const livianoFalla = async () => { llamadas.push(['liviano']); throw new ExtractorDocumentoComprasError('OPENAI_ERROR', 'falló', 502) }
  const liviano = async (argumentos) => { llamadas.push(['liviano', argumentos]); return { motor: 'liviano' } }
  const pdf = Readable.from('x')

  assert.deepEqual(await crearExtractorSegunMotor({ obtenerMotor: () => 'ACTUAL', actual, liviano })({ pdf }), { motor: 'actual' })
  assert.deepEqual(llamadas.map(([quien]) => quien), ['actual'])
  llamadas.length = 0
  assert.deepEqual(await crearExtractorSegunMotor({ obtenerMotor: () => 'LIVIANO_TERRA', actual, liviano })({ pdf }), { motor: 'liviano' })
  assert.deepEqual(llamadas.map(([quien]) => quien), ['liviano'])
  llamadas.length = 0
  await assert.rejects(crearExtractorSegunMotor({ obtenerMotor: () => 'LIVIANO_TERRA', actual, liviano: livianoFalla })({ pdf }), (e) => e.code === 'OPENAI_ERROR')
  assert.deepEqual(llamadas.map(([quien]) => quien), ['liviano'], 'GPT-5.6 Sol no se ejecuta como respaldo automático')
  llamadas.length = 0
  await assert.rejects(
    crearExtractorSegunMotor({ obtenerMotor: () => 'terra', actual, liviano })({ pdf }),
    (e) => e instanceof ExtractorDocumentoComprasError && e.code === 'OCR_MOTOR_INVALIDO' && e.status === 503,
    'un valor desconocido no se reemplaza en silencio por el predeterminado',
  )
  assert.deepEqual(llamadas, [])
})

test('reintentos del OCR liviano: configurables a 0 para pruebas; sin definir o inválido rige el valor habitual (2)', () => {
  const anterior = process.env.SES_OCR_LIVIANO_MAX_REINTENTOS
  try {
    delete process.env.SES_OCR_LIVIANO_MAX_REINTENTOS
    assert.equal(obtenerReintentosOcrLiviano(), 2)
    process.env.SES_OCR_LIVIANO_MAX_REINTENTOS = ' 0 '
    assert.equal(obtenerReintentosOcrLiviano(), 0)
    process.env.SES_OCR_LIVIANO_MAX_REINTENTOS = '1'
    assert.equal(obtenerReintentosOcrLiviano(), 1)
    for (const invalido of ['', '3', '-1', 'abc', '0.5']) {
      process.env.SES_OCR_LIVIANO_MAX_REINTENTOS = invalido
      assert.equal(obtenerReintentosOcrLiviano(), 2, invalido)
    }
  } finally {
    if (anterior === undefined) delete process.env.SES_OCR_LIVIANO_MAX_REINTENTOS; else process.env.SES_OCR_LIVIANO_MAX_REINTENTOS = anterior
  }
})

// ───────── contrato y solicitud ─────────
test('el prompt y el esquema de OCR_LIVIANO_2 quedan congelados por huella y la solicitud es una única inferencia con Terra Low', () => {
  assert.equal(HUELLA_INSTRUCCIONES_OCR_LIVIANO, '14e62a6219bb2b9de999e6d2c6a08f5316ea9bd0b552a1d58d1b74c6aee5a54e')
  assert.equal(HUELLA_ESQUEMA_OCR_LIVIANO, '41047f043869468397e783e5f3227e62d1e4d13c4ab3bac0a41c231c17648d1d')
  const solicitud = construirSolicitudOcrLiviano({ bytes: Buffer.from('%PDF-1.4 sintético') })
  assert.equal(solicitud.model, 'gpt-6.1-terra')
  assert.deepEqual(solicitud.reasoning, { effort: 'low' })
  assert.equal(solicitud.store, false)
  assert.equal(solicitud.text.format.strict, true)
  assert.equal(solicitud.instructions, INSTRUCCIONES_OCR_LIVIANO)
  assert.equal(solicitud.input.length, 1)
  assert.equal(solicitud.input[0].content[0].type, 'input_file')
  assert.throws(() => construirSolicitudOcrLiviano({ bytes: Buffer.from('no es un pdf') }), /no es un PDF/)
  assert.doesNotMatch(INSTRUCCIONES_OCR_LIVIANO, /Lincoln|Rojo|Trafigura|Baidist|Nanni|Mayorista|Giuseppe/i, 'sin reglas por proveedor')
})

test('costo y tokens: estimado con la tarifa configurada, nunca cero sin tarifa', () => {
  const tokens = extraerUso({ input_tokens: 4774, output_tokens: 4197, output_tokens_details: { reasoning_tokens: 59 }, input_tokens_details: { cached_tokens: 1994 }, total_tokens: 8971 })
  assert.deepEqual(tokens, { entrada: 4774, salida: 4197, razonamiento: 59, cache: 1994, total: 8971 })
  assert.equal(estimarCostoUsd(tokens, { entrada: 1, salida: 5 }), 0.025759)
  assert.equal(estimarCostoUsd(tokens, null), null)
  assert.equal(estimarCostoUsd(extraerUso(undefined), { entrada: 1, salida: 5 }), null)
})

// ───────── adaptador: compatibilidad con el circuito existente ─────────
test('el JSON liviano se adapta a un compras_documento_v2 válido para el circuito (resoluciones iniciales pendientes)', () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.equal(datos.schemaVersion, 'compras_documento_v2')
  assert.deepEqual(datos.proveedorResuelto, { estado: 'PENDIENTE', proveedorId: null })
  assert.deepEqual(datos.lineas.map((l) => l.resolucionArticulo.estado), ['PENDIENTE', 'PENDIENTE', 'NO_APLICA'])
  assert.equal(datos.encabezado.puntoVenta, 2)
  assert.equal(datos.encabezado.numero, 86372)
  assert.equal(datos.encabezado.fechaEmision, '2026-09-08')
  assert.equal(datos.encabezado.moneda, null, 'sin moneda de tres letras no se inventa una')
  assert.equal(datos.estructuraColumnasDetalle.length, 4)
  assert.deepEqual(datos.estructuraColumnasEconomicas, [], 'las semánticas económicas no las decide el OCR')
  assert.ok(datos.lineas.every((l) => l.extraido.valoresColumnasDetalleObservados.length === 4), 'una celda por columna, incluidas las vacías')
  assert.deepEqual(datos.lineas[1].extraido.valoresColumnasDetalleObservados.map((c) => c.valorObservado), [null, 'GASEOSA 2.25 L', '0.018', null])
  assert.equal(datos.lineas[0].extraido.codigoProveedor, '0012', 'el código conserva sus ceros')
  assert.equal(datos.lineas[0].extraido.valoresColumnasDetalleObservados[0].valorDecimal, null, 'un código nunca lleva decimal')
  for (const campo of ['precioUnitarioLista', 'descuentoPorcentaje', 'descuentoImporte', 'precioUnitarioFinal', 'netoLinea', 'importeTotalLinea', 'ivaAlicuota', 'ivaImporte']) {
    assert.equal(datos.lineas[0].extraido[campo], null, `${campo} no lo interpreta el OCR`)
  }
})

test('pie fiscal con varios subtotales: el neto queda sin resolver, el IVA no se suma y ningún null pasa a cero', () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  assert.equal(datos.totalesExtraidos.netoGravado, null)
  assert.equal(datos.totalesExtraidos.iva, null)
  assert.equal(datos.totalesExtraidos.total, '308619.15')
  assert.deepEqual(datos.ivaExtraido, [{ alicuota: '21.00', baseImponible: null, importe: '53562.00' }, { alicuota: '10.50', baseImponible: null, importe: '0.00' }])
  assert.deepEqual(datos.totalesExtraidos.tributosTotalesExtraidos, [])
  assert.equal(datos.totalesExtraidos.netoNoGravado, null)
  assert.equal(datos.totalesExtraidos.exento, null)
  assert.deepEqual(datos.conceptosPieObservados.map((c) => [c.etiquetaObservada, c.valorObservado, c.semantica]), [
    ['SUBTOTAL', '255057.15', null], ['I.V.A. 21.00 %', '53562.00', null], ['SUBTOTAL', '0.00', null], ['I.V.A.10.50 %', '0.00', null], ['TOTAL', '308619.15', null],
  ], 'la evidencia literal del pie se conserva completa y en orden, sin semántica asignada')
  assert.ok(datos.advertencias.some((a) => a.campo === 'totalesExtraidos.netoGravado' && /2 subtotales/.test(a.mensaje)))
  const sinTotal = liviano(); sinTotal.pie.conceptos = sinTotal.pie.conceptos.filter((c) => c.clase !== 'TOTAL')
  assert.equal(adaptarOcrLivianoADocumentoV2(sinTotal).totalesExtraidos.total, null, 'sin total impreso no se inventa uno')
})

test('pie con candidatos únicos: neto, IVA, total e impuestos se toman tal como están impresos', () => {
  const documento = liviano()
  documento.pie.conceptos = [
    concepto(1, 'Art:', '18', 'INFORMATIVO'), concepto(2, 'SUBTOTAL', '133881.88', 'SUBTOTAL'), concepto(3, 'IMP INTERNOS', '9555.09', 'IMPUESTO_INTERNO'),
    concepto(4, 'IVA INSCRIPTO', '28115.20', 'IVA'), concepto(5, 'PER.ING.BRU.BSAS', '0.00', 'PERCEPCION'), concepto(6, 'PER. 5329', '4016.46', 'PERCEPCION'),
    concepto(7, 'TOTAL', '175568.63', 'TOTAL'),
  ]
  documento.pie.conceptos[0].valorDecimal = null
  const datos = adaptarOcrLivianoADocumentoV2(documento)
  assert.deepEqual(datos.totalesExtraidos, {
    netoGravado: '133881.88', netoNoGravado: null, exento: null, iva: '28115.20', total: '175568.63',
    tributosTotalesExtraidos: [
      { codigoObservado: null, descripcionObservada: 'IMP INTERNOS', importe: '9555.09' },
      { codigoObservado: null, descripcionObservada: 'PER.ING.BRU.BSAS', importe: '0.00' },
      { codigoObservado: null, descripcionObservada: 'PER. 5329', importe: '4016.46' },
    ],
  })
  assert.deepEqual(datos.ivaExtraido, [{ alicuota: null, baseImponible: null, importe: '28115.20' }])
  assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
})

test('valores dudosos: un decimal incoherente con lo impreso se descarta con advertencia y el literal se conserva', () => {
  const documento = liviano()
  documento.renglones[0].cantidad.valorDecimal = '45.00'
  documento.renglones[0].celdas[3].valorDecimal = '036.68'
  const datos = adaptarOcrLivianoADocumentoV2(documento)
  assert.equal(datos.lineas[0].extraido.cantidad, null)
  assert.equal(datos.lineas[0].extraido.valoresColumnasDetalleObservados[3].valorDecimal, null)
  assert.equal(datos.lineas[0].extraido.valoresColumnasDetalleObservados[3].valorObservado, '10.368,68')
  assert.equal(datos.advertencias.filter((a) => a.codigo === 'VALOR_INCOMPLETO').length, 2)
  assert.equal(decimalSeguro('4,00', '4.00'), true)
  assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
})

test('las advertencias del OCR se conservan; las de lectura dudosa usan el código CAMPO_ILEGIBLE', () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  assert.ok(datos.advertencias.some((a) => a.codigo === 'CAMPO_ILEGIBLE' && a.campo === 'renglón 2' && /no se lee/.test(a.mensaje)))
})

// ───────── CUIT del emisor ─────────
test('CUIT: se conserva el literal y los 11 dígitos; sin 11 dígitos queda null con advertencia', () => {
  const ok = adaptarOcrLivianoADocumentoV2(liviano())
  assert.deepEqual(ok.proveedorExtraido, { cuit: '30715770810', razonSocial: 'Proveedor de Prueba S.A.', cuitObservado: '30-71577081-0' })
  const incompleto = adaptarOcrLivianoADocumentoV2(liviano({ proveedor: { razonSocial: null, cuit: '30-5000' } }))
  assert.equal(incompleto.proveedorExtraido.cuit, null)
  assert.ok(incompleto.advertencias.some((a) => a.campo === 'proveedorExtraido.cuit'))
  const ausente = adaptarOcrLivianoADocumentoV2(liviano({ proveedor: { razonSocial: 'X', cuit: null } }))
  assert.equal(ausente.proveedorExtraido.cuit, null)
  assert.equal(ausente.proveedorExtraido.cuitObservado, null)
})

const dbMatching = ({ proveedores = [{ id: 42 }], mappingDescripcion = null, articulo = null } = {}) => ({
  $queryRaw: async () => proveedores,
  compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null },
  compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => mappingDescripcion },
  compras_articulos_cache: { findUnique: async () => articulo },
})

test('matching existente: CUIT válido resuelve el proveedor y el mapeo aprendido resuelve el artículo; CUIT inválido no asigna proveedor', async () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  // El renglón 2 no tiene código: se resuelve por descripción aprendida (mecanismo existente, sin cambios).
  const resuelto = await resolverDatosDocumentoCompras({
    db: dbMatching({ mappingDescripcion: { hfsql_articulos_id: 777 }, articulo: { hfsql_articulos_id: 777, descripcion: 'GASEOSA SES' } }), datos,
  })
  assert.equal(resuelto.proveedorId, 42)
  assert.equal(resuelto.datos.proveedorResuelto.estado, 'RESUELTO')
  assert.equal(resuelto.datos.lineas[1].resolucionArticulo.articuloId, 777)
  assert.equal(resuelto.datos.lineas[1].resolucionArticulo.origenMatch, 'DESCRIPCION_APRENDIDA')
  assert.equal(resuelto.datos.lineas[2].resolucionArticulo.estado, 'NO_APLICA')

  // CUIT de Ingresos Brutos de Lincoln (dígito verificador inválido): no se acepta silenciosamente un proveedor.
  const invalido = adaptarOcrLivianoADocumentoV2(liviano({ proveedor: { razonSocial: 'Lincoln Refrescos', cuit: '30-35837538-8' } }))
  const sinProveedor = await resolverDatosDocumentoCompras({ db: dbMatching(), datos: invalido })
  assert.equal(sinProveedor.proveedorId, null)
  assert.equal(sinProveedor.datos.proveedorResuelto.estado, 'PENDIENTE')
})

test('el resto del circuito consume el documento adaptado: listado, estado de salida, Laboratorio 2 y Review', async () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  assert.deepEqual(identificacionDocumentoOcr(datos), { categoria: 'FACTURA', letra: 'A', razonSocial: 'Proveedor de Prueba S.A.', puntoVenta: 2, numero: 86372 })
  const salida = estadoSalidaDocumentoCompras({ jsonSchemaVersion: 'compras_documento_v2', datos })
  assert.equal(salida.listoParaRegistrar, false, 'un OCR sin economía nunca queda listo para registrar sin la revisión del operador')

  // Entrada de Laboratorio 2: evidencia observada con renglones, celdas (incluidas las vacías) y pie en orden.
  const evidencia = construirEvidenciaIntegral(datos).evidenciaDocumental
  const contexto = {
    documento: { comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 2, numero: 86372, fechaEmision: '2026-09-08', moneda: null }, proveedor: { razonSocialImpresa: 'Proveedor de Prueba S.A.', cuitImpreso: '30-71577081-0' } },
    evidencia,
    matching: datos.lineas.map((l) => ({ numeroLinea: l.numeroLinea, codigoProveedor: l.extraido.codigoProveedor, resolucionArticulo: { articuloId: null } })),
  }
  const entrada = construirEntradaLaboratorioIa({ contexto, matching: contexto.matching.map(({ numeroLinea }) => ({ numeroLinea, articuloId: null })) })
  assert.equal(entrada.observadoEnDocumento.renglones.length, 3)
  assert.deepEqual(entrada.observadoEnDocumento.renglones[1].celdas.map((c) => c.valorImpreso), [null, 'GASEOSA 2.25 L', '0.018', null])
  assert.equal(entrada.observadoEnDocumento.pie.totales.total, '308619.15')
  assert.equal(entrada.observadoEnDocumento.pie.totales.netoGravado, null, 'el neto no se asigna con dos subtotales')
  assert.equal(entrada.observadoEnDocumento.pie.iva.length, 2)
  assert.deepEqual(entrada.observadoEnDocumento.pie.apariciones.map((a) => a.etiquetaImpresa), ['SUBTOTAL', 'I.V.A. 21.00 %', 'SUBTOTAL', 'I.V.A.10.50 %', 'TOTAL'])
  assert.deepEqual(entrada.observadoEnDocumento.columnas.map((c) => c.encabezadoImpreso), ['CODIGO', 'DESCRIPCION', 'CANTIDAD', 'IMPORTE'])

  // Review (lectura): el servicio existente procesa el documento adaptado sin cambios.
  const documento = { id: DOCUMENTO_ID, estado: 'PENDIENTE', pdf_nombre_original: null, pdf_page_count: 1, datos_json: datos, json_schema_version: 'compras_documento_v2', updated_at: FECHA }
  const db = {
    compras_documentos: { findUnique: async () => documento },
    compras_comprobantes_tipo: { findMany: async () => [{ id: 1, descripcion: 'Factura A', descrip_abrev: 'FacCmp_A', letra: 'A', cbte_fiscal: true }] },
    compras_proveedores: { findFirst: async () => null },
    compras_articulos_mapeo_codigo_proveedor: { findFirst: async () => null },
    compras_articulos_mapeo_descripcion_proveedor: { findFirst: async () => null },
    compras_articulos_cache: { findUnique: async () => null, findMany: async () => [] },
    compras_interpretacion_economica_proveedor: { findMany: async () => [] },
    $queryRaw: async () => [],
  }
  const revision = await crearRevisionDocumentoComprasService({ cargarTiposIva: async () => [] }).obtenerRevision({ db, id: DOCUMENTO_ID })
  assert.equal(revision.datos.lineas.length, 3)
  assert.equal(revision.datos.estructuraColumnasDetalle.length, 4)
})

// ───────── extractor liviano (cliente simulado) ─────────
const respuesta = (json, extra = {}) => ({
  id: 'resp_1', status: 'completed', model: 'gpt-6.1-terra-2026-11', reasoning: { effort: 'low' }, _request_id: 'req_abc123',
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(json) }] }],
  usage: { input_tokens: 4774, output_tokens: 4197, output_tokens_details: { reasoning_tokens: 59 }, input_tokens_details: { cached_tokens: 1994 }, total_tokens: 8971 },
  ...extra,
})
const crearExtractor = ({ create, apiKey = 'clave-de-prueba', logs = [] } = {}) => {
  const llamadas = []
  const extractor = crearExtractorDocumentoComprasLiviano({
    obtenerConfig: () => ({ apiKey, model: 'gpt-5.6', timeoutMs: 120_000 }),
    crearCliente: () => ({ responses: { create: async (solicitud) => { llamadas.push(solicitud); return create(solicitud) } } }),
    precios: () => ({ entrada: 1, salida: 5 }),
    reloj: (() => { let t = 1_000; return () => { t += 16_000; return t } })(),
    logger: { info: (linea) => logs.push(JSON.parse(linea)) },
  })
  return { extractor, llamadas, logs }
}
const pdfSintetico = () => Readable.from([Buffer.from('%PDF-1.4 sintético')])

test('el extractor liviano devuelve el mismo contrato que el actual, hace UNA llamada con Terra Low y registra tokens, duración y costo', async () => {
  const { extractor, llamadas, logs } = crearExtractor({ create: async () => respuesta(liviano()) })
  const resultado = await extractor({ pdf: pdfSintetico() })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].model, 'gpt-6.1-terra')
  assert.equal(resultado.proveedor, PROVEEDOR_OCR_LIVIANO)
  assert.equal(resultado.modelo, 'gpt-6.1-terra-2026-11')
  assert.equal(resultado.responseId, 'resp_1')
  assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos: resultado.datos, jsonSchemaVersion: 'compras_documento_v2' }))
  assert.deepEqual(resultado.metricas.tokens, { entrada: 4774, salida: 4197, razonamiento: 59, cache: 1994, total: 8971 })
  assert.equal(resultado.metricas.duracionMs, 16_000)
  assert.equal(resultado.metricas.costoEstimadoUsd, 0.025759)
  assert.equal(resultado.metricas.costoFacturadoUsd, null)
  assert.equal(resultado.metricas.contrato, 'OCR_LIVIANO_2')
  assert.equal(logs.length, 1)
  assert.equal(logs[0].evento, 'ocr_documento')
  assert.equal(logs[0].motor, 'LIVIANO_TERRA')
  assert.equal(logs[0].costoEstimadoUsd, 0.025759)
  assert.equal(logs[0].huellaInstrucciones, HUELLA_INSTRUCCIONES_OCR_LIVIANO)
  assert.ok(!JSON.stringify(logs).includes('clave-de-prueba'), 'el registro no incluye credenciales')
  assert.ok(!JSON.stringify(logs).includes('Proveedor de Prueba'), 'el registro no incluye datos del documento')
})

test('fallas del extractor liviano: sin clave, estado incompleto, JSON o estructura inválidos y errores del proveedor, sin reintento ni respaldo', async () => {
  await assert.rejects(crearExtractor({ create: async () => respuesta(liviano()), apiKey: null }).extractor({ pdf: pdfSintetico() }), (e) => e.code === 'OPENAI_NOT_CONFIGURED' && e.status === 503)
  const incompleta = crearExtractor({ create: async () => ({ status: 'incomplete', output: [] }) })
  await assert.rejects(incompleta.extractor({ pdf: pdfSintetico() }), (e) => e.code === 'OPENAI_INCOMPLETE')
  assert.equal(incompleta.llamadas.length, 1, 'sin reintentos')
  const jsonInvalido = crearExtractor({ create: async () => respuesta(liviano(), { output: [{ type: 'message', content: [{ type: 'output_text', text: '{"version":' }] }] }) })
  await assert.rejects(jsonInvalido.extractor({ pdf: pdfSintetico() }), (e) => e.code === 'OPENAI_INVALID_JSON')
  const sinCelda = liviano(); sinCelda.renglones[0].celdas.pop()
  const { extractor, logs } = crearExtractor({ create: async () => respuesta(sinCelda) })
  await assert.rejects(extractor({ pdf: pdfSintetico() }), (e) => e.code === 'OPENAI_INVALID_OUTPUT', 'una celda perdida invalida la extracción: no se guarda evidencia incompleta')
  assert.ok(logs.some((l) => l.resultado === 'estructura_invalida'))
  const proveedor = crearExtractor({ create: async () => { throw Object.assign(new Error('x'), { status: 429 }) } })
  await assert.rejects(proveedor.extractor({ pdf: pdfSintetico() }), (e) => e.code === 'OPENAI_RATE_LIMIT')
  await assert.rejects(crearExtractor({ create: async () => respuesta(liviano()) }).extractor({ pdf: Readable.from([Buffer.from('no es un pdf')]) }), (e) => e.code === 'OCR_DOCUMENTO_NO_PDF' && e.status === 422)
  const grande = Readable.from([Buffer.alloc(16 * 1024 * 1024), Buffer.alloc(16 * 1024 * 1024)])
  await assert.rejects(crearExtractor({ create: async () => respuesta(liviano()) }).extractor({ pdf: grande }), (e) => e.code === 'OCR_DOCUMENTO_DEMASIADO_GRANDE' && e.status === 413)
})

test('validación estructural: orden, celdas por columna y pie en orden; un decimal dudoso no invalida', () => {
  assert.equal(validarEstructuraOcrLiviano(liviano()).ok, true)
  const sinRenglon = liviano(); sinRenglon.renglones.splice(1, 1)
  assert.equal(validarEstructuraOcrLiviano(sinRenglon).ok, false)
  const pieDesordenado = liviano(); pieDesordenado.pie.conceptos[2].orden = 9
  assert.equal(validarEstructuraOcrLiviano(pieDesordenado).ok, false)
  const decimalDudoso = liviano(); decimalDudoso.renglones[0].cantidad.valorDecimal = '45.00'
  assert.equal(validarEstructuraOcrLiviano(decimalDudoso).ok, true)
  assert.equal(validarEstructuraOcrLiviano({ ...liviano(), version: 'OCR_LIVIANO_1' }).ok, false)
})

// ───────── servicio de documentos con el motor liviano ─────────
const crearDbExtraccion = () => {
  let actual = { id: DOCUMENTO_ID, estado: 'PENDIENTE', pdf_storage_key: 'documentos/2026/11/x.pdf', datos_json: null, json_schema_version: null, ocr_fecha: null, ocr_proveedor: null, ocr_modelo: null, proveedor_id: null }
  return {
    get actual() { return actual },
    compras_documentos: {
      findUnique: async () => actual,
      updateMany: async ({ data }) => { actual = { ...actual, ...data }; return { count: 1 } },
    },
  }
}
const procesar = async (json) => {
  const { extractor } = crearExtractor({ create: async () => respuesta(json) })
  const db = crearDbExtraccion()
  const servicio = crearDocumentosComprasService({
    crearStorage: () => ({ openReadStream: async () => pdfSintetico() }),
    extraerDocumentoCompras: extractor,
    ahora: () => FECHA,
  })
  const resultado = await servicio.extraerPendiente({ db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID })
  return { resultado, db }
}

test('«Procesar» con el motor liviano: se persiste el documento V2, el proveedor y modelo del OCR, y la respuesta trae identificación y métricas', async () => {
  const { resultado, db } = await procesar(liviano())
  assert.equal(db.actual.ocr_proveedor, 'OPENAI_TERRA_LIVIANO')
  assert.equal(db.actual.ocr_modelo, 'gpt-6.1-terra-2026-11')
  assert.equal(db.actual.json_schema_version, 'compras_documento_v2')
  assert.equal(db.actual.proveedor_id, null, 'la extracción no asocia proveedor ni artículos')
  assert.equal(db.actual.pdf_nombre_original, undefined)
  assert.equal(resultado.documento.identificacionOcr.numero, 86372)
  assert.equal(resultado.ocrMetricas.costoEstimadoUsd, 0.025759)
  assert.equal(resultado.datos.lineas.length, 3)
  // Un CUIT con dígito verificador inválido deja la advertencia existente para el operador.
  const invalido = await procesar(liviano({ proveedor: { razonSocial: 'Lincoln Refrescos', cuit: '30-35837538-8' } }))
  assert.ok(invalido.db.actual.datos_json.advertencias.some((a) => /CUIT/.test(a.mensaje) && /validación/.test(a.mensaje)))
})

test('el OCR actual no cambia: sin métricas en la respuesta y sin tocar su extractor', async () => {
  const datos = adaptarOcrLivianoADocumentoV2(liviano())
  const db = crearDbExtraccion()
  const servicio = crearDocumentosComprasService({
    crearStorage: () => ({ openReadStream: async () => pdfSintetico() }),
    extraerDocumentoCompras: async () => ({ datos, proveedor: 'OPENAI_DOBLE_LECTURA', modelo: 'gpt-5.6-sol', responseId: 'r' }),
    ahora: () => FECHA,
  })
  const resultado = await servicio.extraerPendiente({ db, empresaId: EMPRESA_ID, usuarioId: USUARIO_ID, id: DOCUMENTO_ID })
  assert.equal('ocrMetricas' in resultado, false)
  assert.equal(db.actual.ocr_proveedor, 'OPENAI_DOBLE_LECTURA')
})

// ───────── resultados reales guardados del experimento (sólo lectura; se omiten si no están) ─────────
const RAIZ_EXPERIMENTO = path.join(homedir(), '.ses-compras', 'experimentos', 'ocr-liviano-terra')
const cargarExtraccion = async (prefijo) => {
  let carpetas
  try { carpetas = (await readdir(RAIZ_EXPERIMENTO)).filter((nombre) => nombre.startsWith(`${prefijo}-`)).sort().reverse() } catch { return null }
  for (const carpeta of carpetas) {
    try {
      const json = JSON.parse(await readFile(path.join(RAIZ_EXPERIMENTO, carpeta, 'extraccion.json'), 'utf8'))
      if (json.version === 'OCR_LIVIANO_2') return json
    } catch { /* siguiente */ }
  }
  return null
}

for (const [clave, renglones, columnas] of [['lincoln', 11, 7], ['rojo', 18, 8]]) {
  test(`salida real de OCR_LIVIANO_2 (${clave}): el circuito la acepta y conserva renglones, columnas y celdas`, async (t) => {
    const json = await cargarExtraccion(clave)
    if (json == null) { t.skip('no hay una extracción OCR_LIVIANO_2 guardada en este equipo'); return }
    assert.equal(validarEstructuraOcrLiviano(json).ok, true)
    const datos = adaptarOcrLivianoADocumentoV2(json)
    assert.doesNotThrow(() => validarDocumentoComprasOcrInicial({ datos, jsonSchemaVersion: 'compras_documento_v2' }))
    assert.equal(datos.lineas.length, renglones)
    assert.equal(datos.estructuraColumnasDetalle.length, columnas)
    assert.ok(datos.lineas.every((l) => l.extraido.valoresColumnasDetalleObservados.length === columnas))
    assert.equal(datos.totalesExtraidos.total != null, true)
    const resuelto = await resolverDatosDocumentoCompras({ db: dbMatching(), datos })
    assert.equal(resuelto.proveedorId, datos.proveedorExtraido.cuit == null ? null : 42)
    // Ningún código de artículo recibe valor decimal.
    for (const linea of datos.lineas) {
      if (linea.extraido.codigoProveedor != null) assert.equal(linea.extraido.valoresColumnasDetalleObservados[0].valorDecimal, null)
    }
  })
}

test('aislamiento: el código de producción no depende de los scripts experimentales ni escribe en HFSQL', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  for (const ruta of [
    '../src/domain/ocrLiviano/contratoOcrLiviano.js', '../src/domain/ocrLiviano/adaptadorDocumentoComprasV2.js',
    '../src/services/extractorDocumentoComprasLiviano.js', '../src/services/extractorDocumentoComprasSegunMotor.js',
  ]) {
    const fuente = await leer(ruta)
    assert.doesNotMatch(fuente, /scripts\/experimentos/, `${ruta} no importa experimentos`)
    assert.doesNotMatch(fuente, /windev|hfsql|\.\$executeRaw|\.create\(\{|\.update\(\{/i, `${ruta} no escribe en bases de datos`)
  }
})
