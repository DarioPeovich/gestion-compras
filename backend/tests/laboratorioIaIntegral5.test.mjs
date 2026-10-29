import test from 'node:test'
import assert from 'node:assert/strict'

import { VERSIONES_LABORATORIO_IA } from '../src/services/laboratorioIaInterpretacionService.js'
import { convertirASes, convertirRenglonesASes } from '../scripts/experimentos/conversionSesIntegral5.js'
import { ESQUEMA_RESPUESTA_INTEGRAL_4, INSTRUCCIONES_INTEGRAL_4 } from '../scripts/experimentos/contratoIntegral4LaboratorioIa.js'
import {
  construirEntradaIntegral5, construirSolicitudIntegral5, ESQUEMA_RESPUESTA_INTEGRAL_5, huellasSolicitudIntegral5,
  INSTRUCCIONES_INTEGRAL_5, REEMPLAZOS_PROMPT_INTEGRAL_5, RESPONSABILIDADES_INTEGRAL_5, solicitudRevisableIntegral5, validarRespuestaIntegral5,
  VERSION_ENTRADA_INTEGRAL_5, VERSION_RESPUESTA_INTEGRAL_5,
} from '../scripts/experimentos/contratoIntegral5LaboratorioIa.js'
import { extraerEntradaEnviada, verificarConfirmaciones, verificarEntradaConservada, verificarSinSalidasIntegral4 } from '../scripts/experimentos/preparacionIntegral5.js'

// Laboratorio IA — INTEGRAL_5: contrato, entrada y comprobaciones previas. Sin OpenAI, base de datos ni red. Los datos son
// FIXTURES técnicos: prueban la conexión y las validaciones, no la economía de ninguna factura.

const HASH_EJECUCION = 'b'.repeat(64)
const registro = {
  ejecucionId: 'ejec-1',
  documento: { id: 'doc-1', pdf: { sha256: 'a'.repeat(64) }, comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 4, numero: 1 }, proveedorImpreso: { razonSocial: 'Proveedor' } },
  pdfEnviado: { sha256: 'a'.repeat(64), tamanoBytes: 10 },
  entrada: {
    version: 'LABORATORIO_IA_ENTRADA_1',
    observadoEnDocumento: { renglones: [
      { numeroLinea: 1, codigoImpreso: '001', descripcionImpresa: 'GASEOSA', cantidadImpresa: '1.000' },
      { numeroLinea: 2, codigoImpreso: '002', descripcionImpresa: 'AGUA', cantidadImpresa: '2.000' },
    ] },
    conocidoPorSes: { articulosPorRenglon: [
      { numeroLinea: 1, articuloSesId: 526, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { disponible: true, descripcion: 'GASEOSA SES', unidadesPorPackVenta: '1', unidadesPorPackCompra: null } },
      { numeroLinea: 2, articuloSesId: 522, origenAsociacion: 'CORRECCION_OPERADOR', maestro: { disponible: true, descripcion: 'AGUA SES', unidadesPorPackVenta: null, unidadesPorPackCompra: null } },
    ] },
  },
}
const confirmacion = (numeroLinea, codigoImpreso, articuloSesId, modoFacturacion, unidadesPorPack) => ({
  documentoId: 'doc-1', numeroLinea, codigoImpreso, articuloSesId, matchingCorrecto: true, modoFacturacion, unidadesPorPack, estado: 'CONFIRMADO', confirmadoEn: '2026-10-29T12:00:00.000Z',
})
const guardado = () => ({
  version: 'matching_presentaciones_integral_5_v1',
  documento: { documentoId: 'doc-1', pdfSha256: 'a'.repeat(64), ejecucionSha256: HASH_EJECUCION },
  renglones: [confirmacion(1, '001', 526, 'PACK', 6), confirmacion(2, '002', 522, 'UNIDAD', null)],
})
const errores = (cambio) => {
  const g = guardado()
  cambio?.(g)
  return verificarConfirmaciones({ registro, guardado: g, sha256Ejecucion: HASH_EJECUCION }).errores
}

// Genera una instancia que usa todos los campos del esquema (arreglos de un elemento, primer valor de cada enumerado).
const instanciar = (esquema) => {
  if (esquema.enum) return esquema.enum[0]
  const tipos = [].concat(esquema.type)
  if (tipos.includes('object')) return Object.fromEntries(Object.entries(esquema.properties).map(([clave, hijo]) => [clave, instanciar(hijo)]))
  if (tipos.includes('array')) return [instanciar(esquema.items)]
  if (tipos.includes('integer')) return 1
  if (tipos.includes('boolean')) return true
  if (esquema.pattern) return '1'
  return 'x'
}

test('el esquema de INTEGRAL_5 deriva del de INTEGRAL_4 sin alterarlo y separa lo físico de lo SES', () => {
  const texto = JSON.stringify(ESQUEMA_RESPUESTA_INTEGRAL_5)
  for (const campo of ['cantidadSes', 'precioCostoUnitarioSes', 'CANTIDAD_SES', 'UNITARIO_SES']) assert.ok(!texto.includes(`"${campo}"`), `no debe contener ${campo}`)
  for (const campo of ['cantidadFisica', 'costoUnitarioFisico', 'CANTIDAD_FISICA', 'UNITARIO_FISICO']) assert.ok(texto.includes(`"${campo}"`), `debe contener ${campo}`)
  assert.deepEqual(ESQUEMA_RESPUESTA_INTEGRAL_5.properties.version.enum, [VERSION_RESPUESTA_INTEGRAL_5])
  // INTEGRAL_4 intacto: conserva sus campos y su versión.
  const anterior = JSON.stringify(ESQUEMA_RESPUESTA_INTEGRAL_4)
  assert.ok(anterior.includes('"cantidadSes"') && anterior.includes('LABORATORIO_IA_INTEGRAL_4') && !anterior.includes('PRESENTACION_CONFIRMADA'))
  // Los orígenes de los descuentos no ganan el origen nuevo.
  const descuentos = ESQUEMA_RESPUESTA_INTEGRAL_5.properties.renglones.items.properties.descuentos.items.properties.origen.enum
  assert.ok(!descuentos.includes('PRESENTACION_CONFIRMADA'))
  // Compatible con Structured Outputs estricto: todo objeto cierra sus propiedades y las exige todas.
  const revisar = (nodo, ruta = '') => {
    if (nodo == null || typeof nodo !== 'object') return
    if (nodo.properties) {
      assert.equal(nodo.additionalProperties, false, ruta)
      assert.deepEqual([...nodo.required].sort(), Object.keys(nodo.properties).sort(), ruta)
    }
    Object.entries(nodo).forEach(([clave, hijo]) => revisar(hijo, `${ruta}/${clave}`))
  }
  revisar(ESQUEMA_RESPUESTA_INTEGRAL_5)
})

test('la presentación confirmada es un origen y una referencia válidos y una respuesta completa valida', () => {
  const instancia = instanciar(ESQUEMA_RESPUESTA_INTEGRAL_5)
  assert.deepEqual(validarRespuestaIntegral5(instancia).errores, [])
  const operando = instancia.renglones[0].derivaciones[0].operandos[0]
  operando.origen = 'PRESENTACION_CONFIRMADA'
  operando.referencia.campoPresentacion = 'unidadesPorPackConfirmadas'
  const dato = instancia.renglones[0].derivaciones[0].datosCondicion[0]
  dato.origen = 'PRESENTACION_CONFIRMADA'
  dato.referencia.campoPresentacion = 'modoFacturacion'
  assert.equal(validarRespuestaIntegral5(instancia).valida, true)
  operando.referencia.campoPresentacion = 'unidadesPorPack'
  assert.equal(validarRespuestaIntegral5(instancia).valida, false)
  assert.equal(validarRespuestaIntegral5({ ...instanciar(ESQUEMA_RESPUESTA_INTEGRAL_5), version: 'LABORATORIO_IA_INTEGRAL_4' }).valida, false)
})

test('los prompts y el contrato históricos no cambian y el de INTEGRAL_5 los contiene', () => {
  assert.equal(VERSIONES_LABORATORIO_IA.instruccionesSha256, '1d37b493345066c0b1cd9a698dbc07541460462557bf4d5fbd0c53bee925c0b7')
  assert.equal(VERSIONES_LABORATORIO_IA.esquemaSha256, 'eb2819cb3617c286ff44e85fb963bba2dd8ab722272faa0cc82417fa98cbdfc6')
  // El prompt de INTEGRAL_5 parte del de INTEGRAL_4 con frases reemplazadas por texto exacto, sin contradicciones.
  assert.equal(REEMPLAZOS_PROMPT_INTEGRAL_5.length, 4)
  for (const [antes, despues] of REEMPLAZOS_PROMPT_INTEGRAL_5) {
    assert.equal(INSTRUCCIONES_INTEGRAL_4.split(antes).length, 2, antes)
    assert.ok(INSTRUCCIONES_INTEGRAL_5.includes(despues) && !INSTRUCCIONES_INTEGRAL_5.includes(antes))
  }
  assert.ok(!/cantidadSes|precioCostoUnitarioSes|Cantidad SES|unidad SES/.test(INSTRUCCIONES_INTEGRAL_5), 'no quedan frases de cantidad o precio SES')
  assert.ok(INSTRUCCIONES_INTEGRAL_5.includes('Condiciones de aplicación ejecutables (JavaScript)'), 'conserva la sección de condiciones de INTEGRAL_4')
  assert.ok(INSTRUCCIONES_INTEGRAL_5.includes('Interpretás integralmente una factura de compra argentina'), 'conserva el enfoque económico original')
  for (const clave of ['cantidadFisica', 'costoUnitarioFisico', 'PRESENTACION_CONFIRMADA', 'unidadesPorPackConfirmadas', 'unidadesPorPackVenta', 'unidadesPorPackCompra']) assert.ok(INSTRUCCIONES_INTEGRAL_5.includes(clave), clave)
  // El prompt no trae fórmulas ni números de una factura: la presentación es dato, no ejemplo.
  assert.ok(!/\bX\s?(6|12)\b/i.test(INSTRUCCIONES_INTEGRAL_5.slice(INSTRUCCIONES_INTEGRAL_4.length)))
})

test('las responsabilidades de la IA y de SES están separadas', () => {
  assert.ok(RESPONSABILIDADES_INTEGRAL_5.ia.length === 5 && RESPONSABILIDADES_INTEGRAL_5.ses.length === 6)
  assert.ok(RESPONSABILIDADES_INTEGRAL_5.ses.some((texto) => texto.includes('unidadesPorPackVenta')))
  assert.ok(!RESPONSABILIDADES_INTEGRAL_5.ia.some((texto) => texto.includes('unidadesPorPackVenta')))
  assert.ok(Object.isFrozen(RESPONSABILIDADES_INTEGRAL_5))
})

test('la entrada agrega sólo las presentaciones confirmadas y no muta la original', () => {
  const original = structuredClone(registro.entrada)
  const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: 'doc-1', confirmaciones: guardado().renglones })
  assert.deepEqual(registro.entrada, original)
  assert.equal(entrada.version, VERSION_ENTRADA_INTEGRAL_5)
  assert.deepEqual(entrada.confirmadoPorOperador.renglones, [
    { numeroLinea: 1, articuloSesId: 526, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 6 },
    { numeroLinea: 2, articuloSesId: 522, modoFacturacion: 'UNIDAD', unidadesPorPackConfirmadas: null },
  ])
  assert.deepEqual(verificarEntradaConservada({ entradaIntegral5: entrada, entradaIntegral4: original }), [])
  const alterada = structuredClone(entrada)
  alterada.conocidoPorSes.articulosPorRenglon[0].articuloSesId = 1
  assert.match(verificarEntradaConservada({ entradaIntegral5: alterada, entradaIntegral4: original })[0], /conocidoPorSes/)
})

test('verificación de las confirmaciones contra los renglones y artículos del experimento', () => {
  assert.deepEqual(errores(), [])
  assert.match(errores((g) => g.renglones.pop())[0], /Renglón 2: sin confirmación/)
  assert.match(errores((g) => { g.renglones[0].articuloSesId = 999 }).join(), /artículo SES no coincide/)
  assert.match(errores((g) => { g.renglones[0].codigoImpreso = '999' }).join(), /código impreso/)
  assert.match(errores((g) => { g.renglones[0].unidadesPorPack = null }).join(), /sin unidades por pack/)
  assert.match(errores((g) => { g.renglones[1].unidadesPorPack = 3 }).join(), /UNIDAD con unidades/)
  assert.match(errores((g) => { g.renglones[0].estado = 'PENDIENTE' }).join(), /no está confirmado/)
  assert.match(errores((g) => { g.renglones[0].matchingCorrecto = false }).join(), /matching no fue confirmado/)
  assert.match(errores((g) => g.renglones.push(confirmacion(7, '007', 1, 'UNIDAD', null))).join(), /no existe en el documento/)
  assert.match(errores((g) => g.renglones.push(g.renglones[0])).join(), /repetidos/)
  assert.match(errores((g) => { g.documento.documentoId = 'otro' }).join(), /otro documento/)
  assert.match(errores((g) => { g.documento.ejecucionSha256 = 'c'.repeat(64) }).join(), /otra ejecución/)
})

test('ninguna salida de INTEGRAL_4 puede llegar a la solicitud', () => {
  const config = { model: 'm', reasoningEffort: 'xhigh', maxOutputTokens: 1 }
  const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: 'doc-1', confirmaciones: guardado().renglones })
  const pdf = { sha256: 'a'.repeat(64), tamanoBytes: 10, bytes: Buffer.alloc(0) }
  const solicitud = solicitudRevisableIntegral5(construirSolicitudIntegral5({ entrada, pdf, config }), pdf)
  const salidas4 = (condicion) => ({ renglones: [{ numeroLinea: 1, derivaciones: [{ formula: 'q * c * 100 / divisor', condicionJs: condicion, explicacionCondicionJs: '', motivo: '' }], netoLinea: { calculo: null }, calculos: [] }], pie: { derivaciones: [] } })
  assert.deepEqual(verificarSinSalidasIntegral4({ solicitud, respuestaIntegral4: salidas4('d !== null && /\\bX\\s*\\d+\\b/i.test(d)') }), [])
  // Si una condición de INTEGRAL_4 se hubiera filtrado a la entrada, se detecta.
  const sucia = structuredClone(solicitud)
  sucia.input[0].content.find(({ type }) => type === 'input_text').text += '\nd !== null && /\\bX\\s*\\d+\\b/i.test(d)'
  assert.match(verificarSinSalidasIntegral4({ solicitud: sucia, respuestaIntegral4: salidas4('d !== null && /\\bX\\s*\\d+\\b/i.test(d)') })[0], /presente en la solicitud/)
  // Una clave de salida de la IA dentro de la entrada también se detecta.
  const conClave = structuredClone(solicitud)
  const texto = conClave.input[0].content.find(({ type }) => type === 'input_text')
  texto.text = texto.text.replace('"confirmadoPorOperador"', '"derivaciones":[],"confirmadoPorOperador"')
  assert.match(verificarSinSalidasIntegral4({ solicitud: conClave, respuestaIntegral4: salidas4('x') })[0], /claves de salidas/)
  // La entrada se puede recuperar de la solicitud (así se compara con la de INTEGRAL_4).
  const original = { solicitud: { input: [{ content: [{ type: 'input_text', text: `JSON de la factura:\n${JSON.stringify(registro.entrada)}` }] }] } }
  assert.deepEqual(extraerEntradaEnviada(original), registro.entrada)
})

test('la solicitud tiene el PDF reemplazado por su huella y huellas estables', () => {
  const config = { model: 'm', reasoningEffort: 'xhigh', maxOutputTokens: 128000 }
  const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: 'doc-1', confirmaciones: guardado().renglones })
  const pdf = { sha256: 'a'.repeat(64), tamanoBytes: 10, bytes: Buffer.from('pdf') }
  const solicitud = construirSolicitudIntegral5({ entrada, pdf, config })
  assert.equal(solicitud.store, false)
  assert.equal(solicitud.text.format.strict, true)
  assert.equal(solicitud.max_output_tokens, 128000)
  const revisable = solicitudRevisableIntegral5(solicitud, pdf)
  assert.match(revisable.input[0].content[0].file_data, /^\[PDF en base64: 10 bytes, sha256 a{64}\]$/)
  assert.match(solicitud.input[0].content[0].file_data, /^data:application\/pdf;base64,/)
  assert.equal(huellasSolicitudIntegral5(solicitud, pdf).solicitud, huellasSolicitudIntegral5(solicitud, pdf).solicitud)
  assert.notEqual(huellasSolicitudIntegral5(solicitud, pdf).solicitud, huellasSolicitudIntegral5({ ...solicitud, max_output_tokens: 1 }, pdf).solicitud)
})

test('PackVenta: null equivale a 1; 1 y los mayores que 1 convierten; los inválidos no convierten', () => {
  const ok = convertirASes({ cantidadFisica: '12', costoUnitarioFisico: '10.5', unidadesPorPackVenta: '6' })
  assert.deepEqual([ok.cantidadSes.valor, ok.precioCostoUnitarioSes.valor, ok.packVentaEfectivo, ok.packVentaNullComoUno], ['2', '63', '6', false])
  const uno = convertirASes({ cantidadFisica: '6', costoUnitarioFisico: '2.5', unidadesPorPackVenta: 1 })
  assert.deepEqual([uno.cantidadSes.valor, uno.precioCostoUnitarioSes.valor, uno.packVentaEfectivo, uno.packVentaNullComoUno], ['6', '2.5', '1', false])
  // null (y undefined) = PackVenta efectivo 1, informado como regla de SES; el valor informado se conserva como null.
  for (const ausente of [null, undefined]) {
    const r = convertirASes({ cantidadFisica: '6', costoUnitarioFisico: '2.5', unidadesPorPackVenta: ausente })
    assert.deepEqual([r.cantidadSes.valor, r.precioCostoUnitarioSes.valor, r.packVentaEfectivo, r.packVentaNullComoUno, r.unidadesPorPackVenta], ['6', '2.5', '1', true, null])
  }
  assert.equal(convertirASes({ cantidadFisica: '1', costoUnitarioFisico: '1', unidadesPorPackVenta: '3' }).cantidadSes.valor, '0.3333333333333333333333333333')
  assert.equal(convertirASes({ cantidadFisica: '7', costoUnitarioFisico: '1', unidadesPorPackVenta: '2.5' }).cantidadSes.valor, '2.8')
  for (const pack of ['0', '-1', 'abc', '']) {
    const r = convertirASes({ cantidadFisica: '6', costoUnitarioFisico: '2', unidadesPorPackVenta: pack })
    assert.deepEqual([r.cantidadSes.estado, r.cantidadSes.motivo, r.cantidadSes.valor, r.precioCostoUnitarioSes.valor, r.packVentaEfectivo], ['NO_CONVERTIBLE', 'PACK_VENTA_INVALIDO', null, null, null], String(pack))
  }
  const sinValor = convertirASes({ cantidadFisica: null, costoUnitarioFisico: '2', unidadesPorPackVenta: '6' })
  assert.deepEqual([sinValor.cantidadSes.motivo, sinValor.precioCostoUnitarioSes.valor], ['VALOR_FISICO_NO_DISPONIBLE', '12'])
})

test('la regla de PackVenta null no se aplica a PackCompra ni a la presentación confirmada', () => {
  const entrada = structuredClone(registro.entrada)
  entrada.conocidoPorSes.articulosPorRenglon[0].maestro.unidadesPorPackVenta = null
  entrada.conocidoPorSes.articulosPorRenglon[0].maestro.unidadesPorPackCompra = '12'
  const respuesta = { renglones: [{ numeroLinea: 1, cantidadFisica: { estado: 'DETERMINADO', valor: '12' }, costoUnitarioFisico: { estado: 'DETERMINADO', valor: '2' } }] }
  const [r] = convertirRenglonesASes({ entrada, respuesta })
  // PackCompra = 12 no interviene: con PackVenta null se convierte con 1, no con 12.
  assert.deepEqual([r.packVentaEfectivo, r.cantidadSes.valor, r.precioCostoUnitarioSes.valor, r.packVentaNullComoUno], ['1', '12', '2', true])
  // La función sólo recibe PackVenta: no existe un camino para pasarle la presentación confirmada.
  assert.deepEqual(Object.keys(convertirASes({ cantidadFisica: '1', costoUnitarioFisico: '1', unidadesPorPackVenta: null })).sort(),
    ['cantidadSes', 'packVentaEfectivo', 'packVentaNullComoUno', 'precioCostoUnitarioSes', 'unidadesPorPackVenta'])
})

test('convertirRenglonesASes usa el maestro de la entrada, sólo valores determinados y no inventa un maestro', () => {
  const respuesta = { renglones: [
    { numeroLinea: 1, cantidadFisica: { estado: 'DETERMINADO', valor: '6' }, costoUnitarioFisico: { estado: 'DETERMINADO', valor: '2' } },
    { numeroLinea: 2, cantidadFisica: { estado: 'NO_DETERMINABLE', valor: null }, costoUnitarioFisico: { estado: 'DETERMINADO', valor: '2' } },
    { numeroLinea: 9, cantidadFisica: { estado: 'DETERMINADO', valor: '6' }, costoUnitarioFisico: { estado: 'DETERMINADO', valor: '2' } },
  ] }
  const copia = structuredClone(respuesta)
  const [r1, r2, r9] = convertirRenglonesASes({ entrada: registro.entrada, respuesta })
  assert.deepEqual([r1.cantidadSes.valor, r1.precioCostoUnitarioSes.valor, r1.packVentaEfectivo], ['6', '2', '1'])
  assert.deepEqual([r2.cantidadSes.motivo, r2.precioCostoUnitarioSes.valor, r2.packVentaNullComoUno], ['VALOR_FISICO_NO_DISPONIBLE', '2', true])
  assert.deepEqual([r9.cantidadSes.motivo, r9.packVentaNullComoUno], ['MAESTRO_NO_DISPONIBLE', false])
  assert.deepEqual(respuesta, copia)
})
