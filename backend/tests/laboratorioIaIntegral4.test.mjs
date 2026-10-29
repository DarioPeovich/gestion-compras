import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { obtenerOpenAIIntegralConfig } from '../src/config/openaiIntegralConfig.js'
import { ESQUEMA_RESPUESTA_LABORATORIO_IA, validarRespuestaLaboratorioIa } from '../src/domain/laboratorioIa/contratoInterpretacionIntegral.js'
import { contenidoConsultaLaboratorioIa, INSTRUCCIONES_LABORATORIO_IA, VERSIONES_LABORATORIO_IA } from '../src/services/laboratorioIaInterpretacionService.js'
import { evaluarAmbito } from '../scripts/experimentos/adaptadorCondicionesDerivaciones.js'
import { extraerCatalogoDerivaciones } from '../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import { ejecutarCondicionesJs, prepararCondicionesJs } from '../scripts/experimentos/condicionesJsLaboratorioIa.js'
import {
  construirSolicitudIntegral4,
  ESQUEMA_RESPUESTA_INTEGRAL_4,
  huellasSolicitudIntegral4,
  INSTRUCCIONES_INTEGRAL_4,
  proyectarAIntegral3,
  solicitudRevisableIntegral4,
  validarRespuestaIntegral4,
  VERSION_RESPUESTA_INTEGRAL_4,
} from '../scripts/experimentos/contratoIntegral4LaboratorioIa.js'
import { evaluarRespuestaIntegral4, informeIntegral4 } from '../scripts/experimentos/evaluacionIntegral4LaboratorioIa.js'
import { entradaBebidas, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'

// Laboratorio IA — experimento INTEGRAL_4: fórmulas y condiciones JavaScript en la misma inferencia. Sin OpenAI, base de
// datos ni red. Las condiciones de estas pruebas son FIXTURES TÉCNICOS sobre la factura sintética de bebidas: prueban la
// conexión, la ejecución y la evaluación; no la capacidad de la IA ni la economía.

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex')
const referencia = (datos = {}) => ({ numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null, textoImpreso: null, ...datos })
const dato = (identificador, origen, datos, tipo) => ({ identificador, origen, referencia: referencia(datos), tipo, descripcion: 'fixture técnico' })
const columna = (identificador, ordenColumna, tipo = 'NUMERO') => dato(identificador, 'COLUMNA_DOCUMENTAL', { ordenColumna }, tipo)
const descripcion = dato('d', 'DESCRIPCION_DOCUMENTAL', {}, 'TEXTO')

// Condición técnica por destino y renglón de origen: [expresión, datos].
const CONDICIONES = {
  cantidadDocumental: () => ['q !== null && q > 0', [columna('q', 2)]],
  unidadesPorBulto: (linea) => ({
    1: ['u !== null && d !== null && !/\\d+X\\d+/.test(d)', [dato('u', 'DATO_MAESTRO_SES', { campoMaestro: 'unidadesPorPackCompra' }, 'NUMERO'), descripcion]],
    2: ['d !== null && /(^|\\s)1X6(\\s|$)/.test(d)', [descripcion]],
  }[linea] ?? ['d !== null && /(^|\\s)4X6(\\s|$)/.test(d)', [descripcion]]),
  cantidadSes: (linea) => (linea === 3 ? ['q !== null && q > 0 && q < 1', [columna('q', 2)]] : ['q !== null && q >= 1 && Number.isInteger(q)', [columna('q', 2)]]),
  precioDocumental: () => ['p !== null', [columna('p', 4)]],
  'descuento.1': () => ['b !== null', [columna('b', 5)]],
  precioCostoUnitarioSes: (linea) => ({ 3: ['b !== null && q < 1', [columna('b', 5), columna('q', 2)]], 4: ['b === null', [columna('b', 5)]] }[linea]
    ?? ['b !== null && Number.isInteger(q)', [columna('b', 5), columna('q', 2)]]),
  netoLinea: () => ['cs !== null && cs > 0', [dato('cs', 'VALOR_DERIVADO', { componente: 'cantidadSes' }, 'NUMERO')]],
  ivaAlicuota: () => ['a !== null', [dato('a', 'DATO_MAESTRO_SES', { campoMaestro: 'alicuotaIva' }, 'NUMERO')]],
  ivaImporte: () => ['n !== null', [dato('n', 'VALOR_DERIVADO', { componente: 'netoLinea' }, 'NUMERO')]],
  impuestoInterno: () => ['i !== null && i > 0', [columna('i', 6)]],
  pie: (clave) => (clave.endsWith(':0') ? ['t !== null', [dato('t', 'CONCEPTO_PIE', { claveConcepto: clave }, 'NUMERO')]] : ['s !== null && s > 0', [dato('s', 'APARICION_PIE', { ordenAparicion: 1 }, 'NUMERO')]]),
}
// Respuesta INTEGRAL_4 de fixture: la de bebidas con la condición de cada derivación; `cambios` reemplaza alguna por id.
const respuestaIntegral4 = (cambios = {}) => {
  const respuesta = respuestaBebidas()
  respuesta.version = VERSION_RESPUESTA_INTEGRAL_4
  const completar = (derivacion, id, [condicionJs, datosCondicion]) => Object.assign(derivacion, {
    condicionJs, datosCondicion, explicacionCondicionJs: 'Fixture técnico.', ...cambios[id],
  })
  for (const renglon of respuesta.renglones) {
    for (const derivacion of renglon.derivaciones) {
      const destino = derivacion.componente === 'descuento' ? `descuento.${derivacion.ordenDescuento}` : derivacion.componente
      const id = derivacion.componente === 'descuento' ? `R${renglon.numeroLinea}.descuento.${derivacion.ordenDescuento}` : `R${renglon.numeroLinea}.${derivacion.componente}`
      completar(derivacion, id, CONDICIONES[destino](renglon.numeroLinea))
    }
  }
  for (const derivacion of respuesta.pie.derivaciones) completar(derivacion, `PIE.${derivacion.claveConcepto}`, CONDICIONES.pie(derivacion.claveConcepto))
  return respuesta
}
const pdf = { nombre: 'factura.pdf', sha256: 'f'.repeat(64), tamanoBytes: 9, paginas: 1, bytes: Buffer.from('%PDF-1.4\n') }

// ── Experimento original intacto ──

test('el prompt PROMPT_5 y el contrato INTEGRAL_3 originales siguen intactos', () => {
  assert.equal(sha256(INSTRUCCIONES_LABORATORIO_IA), '1d37b493345066c0b1cd9a698dbc07541460462557bf4d5fbd0c53bee925c0b7')
  assert.equal(sha256(JSON.stringify(ESQUEMA_RESPUESTA_LABORATORIO_IA)), 'eb2819cb3617c286ff44e85fb963bba2dd8ab722272faa0cc82417fa98cbdfc6')
  assert.equal(VERSIONES_LABORATORIO_IA.instrucciones, 'LABORATORIO_IA_PROMPT_5')
  assert.equal(VERSIONES_LABORATORIO_IA.respuesta, 'LABORATORIO_IA_INTEGRAL_3')
  assert.equal(validarRespuestaLaboratorioIa(respuestaBebidas()).valida, true)
})

// ── Prompt, contrato y solicitud ──

test('PROMPT_6 es el PROMPT_5 completo más la sección de condiciones JavaScript, sin ejemplos de la factura', async () => {
  const ampliacion = (await readFile(new URL('../scripts/experimentos/recursos-laboratorio-ia/prompt-integral-4-condiciones-js.txt', import.meta.url), 'utf8')).replace(/\r\n/g, '\n').replace(/\n$/, '')
  assert.equal(INSTRUCCIONES_INTEGRAL_4, `${INSTRUCCIONES_LABORATORIO_IA}\n\n${ampliacion}`)
  for (const campo of ['condicionJs', 'datosCondicion', 'explicacionCondicionJs', 'NUMERO', 'TEXTO']) assert.ok(ampliacion.includes(campo), campo)
  assert.doesNotMatch(ampliacion, /lincoln|pepsi|brahma|\dX\d|X6|X12|0\.018|1\.000|bultos\.unidades/i, 'sin ejemplos, fórmulas ni condiciones de la factura')
  assert.doesNotMatch(ampliacion, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
})

test('INTEGRAL_4 es INTEGRAL_3 más los campos de la condición, y su proyección es la respuesta INTEGRAL_3 original', () => {
  const respuesta = respuestaIntegral4()
  assert.deepEqual(validarRespuestaIntegral4(respuesta), { valida: true, errores: [] })
  const proyectada = proyectarAIntegral3(respuesta)
  assert.deepEqual(proyectada, respuestaBebidas(), 'la proyección no cambia nada más que la versión y los campos nuevos')
  assert.equal(validarRespuestaLaboratorioIa(proyectada).valida, true)
  // El esquema nuevo exige los tres campos en cada derivación y no admite otros orígenes de datos.
  const sinCampo = respuestaIntegral4()
  delete sinCampo.renglones[0].derivaciones[0].condicionJs
  assert.equal(validarRespuestaIntegral4(sinCampo).valida, false)
  const otroOrigen = respuestaIntegral4({ 'R1.cantidadDocumental': { datosCondicion: [dato('k', 'CONSTANTE', {}, 'NUMERO')] } })
  assert.equal(validarRespuestaIntegral4(otroOrigen).valida, false)
  assert.equal(validarRespuestaIntegral4(respuestaBebidas()).valida, false, 'una respuesta INTEGRAL_3 no es INTEGRAL_4')
  // Fuera de las derivaciones, el esquema es el original.
  const sinDerivaciones = (esquema) => {
    const copia = structuredClone(esquema)
    delete copia.properties.version
    delete copia.properties.renglones.items.properties.derivaciones
    delete copia.properties.pie.properties.derivaciones
    return copia
  }
  assert.deepEqual(sinDerivaciones(ESQUEMA_RESPUESTA_INTEGRAL_4), sinDerivaciones(ESQUEMA_RESPUESTA_LABORATORIO_IA))
})

test('la solicitud repite la del experimento original (PDF, entrada y configuración) salvo instrucciones y esquema', () => {
  const config = obtenerOpenAIIntegralConfig()
  const solicitud = construirSolicitudIntegral4({ entrada: entradaBebidas(), pdf, config })
  assert.deepEqual(solicitud.input[0].content, contenidoConsultaLaboratorioIa({ entrada: entradaBebidas(), pdf }))
  assert.deepEqual([solicitud.model, solicitud.reasoning.effort, solicitud.max_output_tokens, solicitud.store], [config.model, config.reasoningEffort, config.maxOutputTokens, false])
  assert.deepEqual([solicitud.model, solicitud.reasoning.effort, solicitud.max_output_tokens], ['gpt-6-astra', 'xhigh', 60_000], 'la configuración del experimento original')
  assert.equal(solicitud.instructions, INSTRUCCIONES_INTEGRAL_4)
  assert.deepEqual(solicitud.text.format, { type: 'json_schema', name: 'laboratorio_ia_interpretacion_integral', strict: true, schema: ESQUEMA_RESPUESTA_INTEGRAL_4 })
  assert.ok(!JSON.stringify(solicitud.input).includes('"derivaciones"'), 'la IA no recibe fórmulas previas')
  const revisable = solicitudRevisableIntegral4(solicitud, pdf)
  assert.match(revisable.input[0].content[0].file_data, /^\[PDF en base64: 9 bytes, sha256 f{64}\]$/)
  assert.ok(solicitud.input[0].content[0].file_data.startsWith('data:application/pdf;base64,'), 'la solicitud real lleva el PDF')
  const huellas = huellasSolicitudIntegral4(solicitud, pdf)
  assert.equal(huellas.solicitud, huellasSolicitudIntegral4(construirSolicitudIntegral4({ entrada: entradaBebidas(), pdf, config }), pdf).solicitud)
  const otraConfig = construirSolicitudIntegral4({ entrada: entradaBebidas(), pdf, config: { ...config, maxOutputTokens: 120_000 } })
  assert.notEqual(huellasSolicitudIntegral4(otraConfig, pdf).solicitud, huellas.solicitud, 'el límite de salida integra la huella')
})

// ── Ejecución de JavaScript ──

test('el ejecutor evalúa expresiones JavaScript en un proceso aparte, con límite de tiempo y sin acceso al entorno', () => {
  const resultado = Object.fromEntries(ejecutarCondicionesJs([
    { clave: 'verdadera', expresion: 'q > 0 && q < 1 && /\\b\\d+X\\d+\\b/.test(d)', datos: { q: 0.018, d: 'GASEOSA 4X6 354CC' } },
    { clave: 'falsa', expresion: 'q !== null && q >= 1', datos: { q: null } },
    { clave: 'noBooleana', expresion: 'q + 1', datos: { q: 1 } },
    { clave: 'lanza', expresion: 'd.length > 0', datos: { d: null } },
    { clave: 'bucle', expresion: '(() => { while (true) {} })()', datos: {} },
    { clave: 'eval', expresion: 'eval("true")', datos: {} },
    { clave: 'function', expresion: 'new Function("return true")()', datos: {} },
    { clave: 'entorno', expresion: 'typeof process === "undefined" && typeof require === "undefined" && Object.keys(globalThis).join() === "q"', datos: { q: 1 } },
  ]).map(({ clave, estado, error }) => [clave, error ? `${estado} ${error.split(':')[0]}` : estado]))
  assert.deepEqual(resultado, {
    verdadera: 'VERDADERA', falsa: 'FALSA', noBooleana: 'ERROR NO_BOOLEANO', lanza: 'ERROR TypeError', bucle: 'ERROR TIEMPO_AGOTADO',
    eval: 'ERROR EvalError', function: 'ERROR EvalError', entorno: 'VERDADERA',
  })
  assert.deepEqual(ejecutarCondicionesJs([]), [])
})

test('la preparación rechaza condiciones mal formadas y conserva las abstenciones con su explicación', () => {
  const catalogo = extraerCatalogoDerivaciones(respuestaBebidas()).catalogo
  const preparado = prepararCondicionesJs({
    catalogo,
    respuesta: respuestaIntegral4({
      'R1.precioDocumental': { condicionJs: 'p !== null; true' },
      'R2.precioDocumental': { condicionJs: 'p !== (', datosCondicion: [columna('p', 4)] },
      'R3.precioDocumental': { datosCondicion: [columna('p', 4), columna('p', 5)] },
      'R4.precioDocumental': { datosCondicion: [columna('mi-dato', 4)] },
      'R1.cantidadDocumental': { datosCondicion: [dato('q', 'DESCRIPCION_DOCUMENTAL', {}, 'NUMERO')] },
      'R2.cantidadDocumental': { datosCondicion: [dato('q', 'VALOR_DERIVADO', { componente: 'cantidadDocumental' }, 'NUMERO')] },
      'R3.cantidadDocumental': { condicionJs: null, datosCondicion: [], explicacionCondicionJs: 'La notación de la cantidad no tiene una leyenda que la confirme.' },
      'R4.cantidadDocumental': { condicionJs: null, datosCondicion: [], explicacionCondicionJs: '  ' },
    }),
  })
  const errores = (id) => preparado.validacion.rechazadas.filter(({ derivacionId }) => derivacionId === id).flatMap((item) => item.errores).join(' | ')
  assert.match(errores('R1.precioDocumental'), /no es una expresión JavaScript válida/, 'una sentencia no es una única expresión')
  assert.match(errores('R2.precioDocumental'), /no es una expresión JavaScript válida/)
  assert.match(errores('R3.precioDocumental'), /el dato «p» está repetido/)
  assert.match(errores('R4.precioDocumental'), /no es un identificador JavaScript/)
  assert.match(errores('R1.cantidadDocumental'), /un dato de la descripción es TEXTO/)
  assert.match(errores('R2.cantidadDocumental'), /no puede depender del valor que la propia derivación obtiene/)
  assert.match(errores('R4.cantidadDocumental'), /condición null lleva datosCondicion vacío y su explicación/)
  assert.deepEqual(preparado.abstenciones, [{ derivacionId: 'R3.cantidadDocumental', explicacion: 'La notación de la cantidad no tiene una leyenda que la confirme.' }])
  assert.ok(preparado.validacion.condiciones.has('R1.netoLinea'))
  assert.equal(preparado.validacion.condiciones.size, catalogo.total - 8)
})

// ── Verificación de fórmulas y condiciones ──

test('con condiciones correctas, cada renglón selecciona su fórmula y reproduce sus valores; se informan conciliación y matemática', () => {
  const respuesta = respuestaIntegral4()
  const copia = structuredClone(respuesta)
  const evaluacion = evaluarRespuestaIntegral4({ entrada: entradaBebidas(), respuesta })
  assert.equal(evaluacion.evaluada, true)
  const total = evaluacion.catalogo.total
  assert.equal(evaluacion.seleccion.SELECCION_CORRECTA, total, JSON.stringify(evaluacion.casos.filter(({ clasificacion }) => !['SELECCION_CORRECTA', 'SIN_APLICACION_CORRECTA'].includes(clasificacion)), null, 1))
  assert.equal(evaluacion.seleccion.valoresReproducidos, total)
  assert.deepEqual([evaluacion.seleccion.CONTRADICCION, evaluacion.seleccion.PENDIENTE, evaluacion.seleccion.APLICACION_INDEBIDA, evaluacion.seleccion.SIN_APLICACION_CORRECTA], [0, 0, 0, 3])
  assert.deepEqual([evaluacion.condiciones.ejecutables, evaluacion.condiciones.rechazadas.length, evaluacion.condiciones.sinCondicion.length], [total, 0, 0])
  assert.equal(evaluacion.condiciones.evaluaciones.ERROR, undefined)
  assert.ok(evaluacion.condiciones.evaluaciones.VERDADERA > 0 && evaluacion.condiciones.evaluaciones.FALSA > 0)
  // Conciliación documental y diferencias matemáticas: las de los módulos originales sobre la proyección.
  assert.ok(['SIN_DISCREPANCIAS', 'PARCIAL', 'CON_DISCREPANCIAS'].includes(evaluacion.conciliacion.estado))
  assert.equal(evaluacion.matematica.resumen.evaluadas, total)
  assert.deepEqual(evaluacion.matematica.noExactas, [])
  // Lo razonado junto a lo ejecutado.
  const r3 = evaluacion.condiciones.detalle.find(({ derivacionId }) => derivacionId === 'R3.cantidadSes')
  assert.equal(r3.condicionJs, 'q !== null && q > 0 && q < 1')
  assert.equal(r3.narrativas.length, 3)
  assert.deepEqual(respuesta, copia)
  assert.equal(evaluacion.entradasIntactas, true)
  assert.match(informeIntegral4(evaluacion), /SELECCION_CORRECTA: \d+/)
})

test('registra contradicciones, condiciones con error y ausencia de fórmula aplicable sin resolverlas', () => {
  const evaluacion = evaluarRespuestaIntegral4({
    entrada: entradaBebidas(),
    respuesta: respuestaIntegral4({
      // Demasiado amplia: verdadera también donde corresponden bultos completos → dos fórmulas distintas aplicables.
      'R3.cantidadSes': { condicionJs: 'q !== null && q > 0' },
      // Lanza un error: no evaluable, nunca verdadera.
      'R1.ivaAlicuota': { condicionJs: 'a.toFixed(0) === "21"', datosCondicion: [dato('a', 'DESCRIPCION_DOCUMENTAL', {}, 'TEXTO')] },
      'R2.ivaAlicuota': { condicionJs: 'null' },
      'R3.ivaAlicuota': { condicionJs: null, datosCondicion: [], explicacionCondicionJs: 'Sin evidencia de la alícuota en el documento.' },
      'R4.ivaAlicuota': { condicionJs: null, datosCondicion: [], explicacionCondicionJs: 'Sin evidencia de la alícuota en el documento.' },
    }),
  })
  const caso = (ambito, destino) => evaluacion.casos.find((item) => item.ambito === ambito && item.destino === destino)
  assert.equal(caso('R1', 'cantidadSes').clasificacion, 'CONTRADICCION')
  assert.match(caso('R1', 'cantidadSes').motivo, /varias alternativas distintas/)
  assert.equal(caso('R3', 'cantidadSes').clasificacion, 'SELECCION_CORRECTA')
  assert.equal(caso('R1', 'ivaAlicuota').clasificacion, 'PENDIENTE')
  assert.equal(caso('R1', 'ivaAlicuota').condiciones['R1.ivaAlicuota'], 'ERROR')
  assert.equal(caso('R1', 'ivaAlicuota').condiciones['R2.ivaAlicuota'], 'ERROR', 'null no es un booleano')
  assert.ok(evaluacion.condiciones.errores.some(({ error }) => /NO_BOOLEANO/.test(error)))
  assert.ok(evaluacion.condiciones.errores.some(({ error }) => /TypeError/.test(error)))
  assert.deepEqual(evaluacion.condiciones.sinCondicion.map(({ derivacionId }) => derivacionId), ['R3.ivaAlicuota', 'R4.ivaAlicuota'])
  assert.ok(evaluacion.seleccion.CONTRADICCION > 0 && evaluacion.seleccion.PENDIENTE > 0)
  assert.match(informeIntegral4(evaluacion), /CONTRADICCION/)
})

test('una condición JavaScript distingue X6 de 4X6 leyendo el texto impreso', () => {
  const catalogo = extraerCatalogoDerivaciones(respuestaBebidas()).catalogo
  const preparado = prepararCondicionesJs({
    catalogo,
    respuesta: respuestaIntegral4({
      'R1.unidadesPorBulto': { condicionJs: 'd !== null && /(^|[^\\d])X\\d+/.test(d) && !/\\d+X\\d+/.test(d)', datosCondicion: [descripcion] },
      'R4.unidadesPorBulto': { condicionJs: 'd !== null && /(^|\\s)4X6(\\s|$)/.test(d)', datosCondicion: [descripcion] },
    }),
  })
  const entrada = entradaBebidas()
  const primero = entrada.observadoEnDocumento.renglones[0]
  primero.descripcionImpresa = 'AGUA MINERAL PET X6 500CC'
  primero.celdas.find(({ ordenColumna }) => ordenColumna === 3).valorImpreso = primero.descripcionImpresa
  const evaluar = (numeroLinea) => evaluarAmbito({ preparado, entrada, ambito: { numeroLinea } }).destinos.find(({ destino }) => destino === 'unidadesPorBulto')
  const simple = evaluar(1)
  assert.deepEqual([simple.estado, simple.derivacionId, simple.valor], ['APLICADA', 'R1.unidadesPorBulto', '6'])
  assert.deepEqual(simple.lecturasCondicion, { d: 'AGUA MINERAL PET X6 500CC' })
  const compuesta = evaluar(4)
  assert.deepEqual([compuesta.estado, compuesta.valor], ['APLICADA', '24'])
  assert.equal(compuesta.condiciones['R1.unidadesPorBulto'], 'FALSA')
})

test('los módulos del experimento no contienen reglas de proveedores ni consultan a la IA fuera del script autorizado', async () => {
  for (const archivo of ['contratoIntegral4LaboratorioIa.js', 'condicionesJsLaboratorioIa.js', 'ejecutorCondicionesJs.mjs', 'evaluacionIntegral4LaboratorioIa.js', 'evaluarIntegral4LaboratorioIa.mjs', 'consultarIntegral4LaboratorioIa.mjs']) {
    const codigo = (await readFile(new URL(`../scripts/experimentos/${archivo}`, import.meta.url), 'utf8')).replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(codigo, /lincoln|pepsi|brahma|4X6|X12/i, archivo)
    assert.doesNotMatch(codigo, /responses\.create\(/, `${archivo}: la única llamada está en ejecutarConsultaControlada`)
  }
  const script = await readFile(new URL('../scripts/experimentos/consultarIntegral4LaboratorioIa.mjs', import.meta.url), 'utf8')
  assert.ok(script.indexOf('if (autorizacion.ejecutar)') < script.indexOf('ejecutarConsultaControlada({'))
  assert.ok(script.indexOf('verificarDestinosConsulta(') < script.indexOf('leerPdf()'), 'las rutas se comprueban antes de leer el PDF o llamar')
  // Tiempos de espera propios del experimento (2700 s y 2760 s); la configuración integral compartida no cambia.
  assert.match(script, /const TIMEOUT_SDK_INTEGRAL_4_MS = 2_700_000/)
  assert.match(script, /const TIMEOUT_TRANSPORTE_INTEGRAL_4_MS = 2_760_000/)
  assert.match(script, /timeoutMs: TIMEOUT_SDK_INTEGRAL_4_MS,\s+transporteTimeoutMs: TIMEOUT_TRANSPORTE_INTEGRAL_4_MS,/)
  assert.match(script, /crearClienteOpenAIContextual\(\{ apiKey: config\.apiKey, timeoutMs: config\.timeoutMs, transporteTimeoutMs: config\.transporteTimeoutMs \}\)/)
  const configuracion = obtenerOpenAIIntegralConfig()
  assert.deepEqual([configuracion.timeoutMs, configuracion.transporteTimeoutMs, configuracion.maxOutputTokens], [900_000, 960_000, 60_000])
})
