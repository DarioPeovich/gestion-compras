import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { OPENAI_INTEGRAL_MODEL, obtenerOpenAIIntegralConfig } from '../src/config/openaiIntegralConfig.js'
import { extraerCatalogoDerivaciones } from '../scripts/experimentos/catalogoDerivacionesIntegral3.js'
import {
  construirEvidenciaDocumental,
  construirSolicitudCondiciones,
  ejecutarConsultaControlada,
  ENCABEZADO_ENTRADA_CONDICIONES,
  ENCABEZADO_EVIDENCIA_DOCUMENTAL,
  huellasSolicitudCondiciones,
  INSTRUCCIONES_CONDICIONES_DERIVACIONES,
  rutaFueraDelRepositorio,
  VERSION_INSTRUCCIONES_CONDICIONES,
  verificarAutorizacionConsulta,
  verificarDestinosConsulta,
} from '../scripts/experimentos/consultaCondicionesDerivaciones.js'
import { construirEntradaCondiciones, ESQUEMA_CONDICIONES_DERIVACIONES, VERSION_CONDICIONES_DERIVACIONES } from '../scripts/experimentos/contratoCondicionesDerivaciones.js'
import { evaluarRespuestaCondiciones, informeEvaluacionCondiciones } from '../scripts/experimentos/evaluacionCondicionesDerivaciones.js'
import { entradaBebidas, respuestaBebidas } from './helpers/laboratorioIaDerivaciones.mjs'

// Laboratorio IA — Paso 2 de INTEGRAL_3: solicitud de condiciones ejecutables y evaluación de la selección. Sin OpenAI,
// base de datos ni red. Las respuestas «de la IA» de estas pruebas son FIXTURES TÉCNICOS escritos a mano sobre la factura
// sintética de bebidas: prueban el evaluador, no la capacidad de la IA ni la economía.

const catalogo = extraerCatalogoDerivaciones(respuestaBebidas()).catalogo
const HUELLA = catalogo.huella
const config = obtenerOpenAIIntegralConfig()
const solicitud = () => construirSolicitudCondiciones({ catalogo, respuestaOriginal: respuestaBebidas(), huellaCongelada: HUELLA, observado: entradaBebidas().observadoEnDocumento, config })

// ── Respuesta simulada de la IA (fixture técnico) ──
const CONDICIONES = {
  cantidadDocumental: () => 'CANTIDAD > cero',
  precioDocumental: () => 'P_UNIT > cero',
  'descuento.1': () => 'existe(BONIF)',
  netoLinea: () => 'CANTIDAD_SES > cero',
  ivaAlicuota: () => 'ALICUOTA_MAESTRO > cero',
  ivaImporte: () => 'NETO >= cero',
  impuestoInterno: () => 'IMP_INT > cero',
  'PIE.tributosGlobalesExtraidos:0': () => 'IMP_INT_PIE > cero',
  'PIE.tributosGlobalesExtraidos:1': () => 'SUBTOTAL > cero',
  unidadesPorBulto: (linea) => (linea === 1 ? 'existe(UXB_MAESTRO)' : 'existe(PACKS) y existe(UNIDADES_POR_PACK)'),
  cantidadSes: (linea) => (linea === 3 ? 'CANTIDAD > cero y CANTIDAD < uno' : 'BULTOS >= uno y parteDecimal(BULTOS) = cero'),
  precioCostoUnitarioSes: (linea) => ({ 3: 'existe(BONIF) y CANTIDAD_SES < UXB', 4: 'no existe(BONIF_COL)' }[linea] ?? 'existe(BONIF) y parteDecimal(BULTOS) = cero'),
}
const referenciaVacia = { numeroLinea: null, ordenColumna: null, claveConcepto: null, ordenAparicion: null, campoMaestro: null, componente: null, ordenDescuento: null }
const respuestaIa = (cambios = {}) => ({
  version: VERSION_CONDICIONES_DERIVACIONES,
  catalogoHuella: HUELLA,
  constantes: [
    { nombre: 'cero', valor: '0', justificacion: 'Fixture técnico: comparación con cero.' },
    { nombre: 'uno', valor: '1', justificacion: 'Fixture técnico: unidad.' },
  ],
  condiciones: catalogo.derivaciones.map(({ id, destino, objetivo }) => ({
    derivacionId: id,
    condicion: CONDICIONES[destino](objetivo.numeroLinea),
    operandosCondicion: id === 'R4.precioCostoUnitarioSes'
      ? [{ identificador: 'BONIF_COL', origen: 'COLUMNA_DOCUMENTAL', referencia: { ...referenciaVacia, ordenColumna: 5 }, magnitud: 'TOTAL_LINEA', patron: null, grupo: null }]
      : [],
    motivo: 'Fixture técnico.',
    ...cambios[id],
  })),
})
const evaluar = (respuesta, extra = {}) => evaluarRespuestaCondiciones({ catalogo, respuestaOriginal: respuestaBebidas(), huellaCongelada: HUELLA, entrada: entradaBebidas(), respuesta, ...extra })
const noTraducible = (motivo = 'NO_TRADUCIBLE: la condición depende de una confirmación del operador.') => ({ condicion: null, operandosCondicion: [], motivo })

// ── Solicitud ──

test('la solicitud usa el prompt de Codex sin cambios, la entrada del catálogo y el esquema estricto, sin enviarse', async () => {
  const recurso = (await readFile(new URL('../scripts/experimentos/recursos-laboratorio-ia/prompt-condiciones-derivaciones-1.txt', import.meta.url), 'utf8')).replace(/\r\n/g, '\n').replace(/\n$/, '')
  assert.equal(INSTRUCCIONES_CONDICIONES_DERIVACIONES, recurso)
  assert.ok(INSTRUCCIONES_CONDICIONES_DERIVACIONES.startsWith(`${VERSION_INSTRUCCIONES_CONDICIONES}\n\nObjetivo\n`))
  assert.match(INSTRUCCIONES_CONDICIONES_DERIVACIONES, /comienza motivo con "NO_TRADUCIBLE:"/)
  assert.doesNotMatch(INSTRUCCIONES_CONDICIONES_DERIVACIONES, /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/, 'sin caracteres de control')
  const pedido = solicitud()
  assert.equal(pedido.model, OPENAI_INTEGRAL_MODEL)
  assert.equal(pedido.instructions, INSTRUCCIONES_CONDICIONES_DERIVACIONES)
  assert.equal(pedido.store, false)
  assert.deepEqual(pedido.text.format, { type: 'json_schema', name: 'laboratorio_ia_condiciones_derivaciones', strict: true, schema: ESQUEMA_CONDICIONES_DERIVACIONES })
  assert.equal(pedido.input.length, 1)
  assert.deepEqual(pedido.input[0].content.map(({ type }) => type), ['input_text', 'input_text'], 'catálogo y evidencia: sin PDF ni otra factura')
  const [encabezado, json] = pedido.input[0].content[0].text.split('\n')
  assert.equal(encabezado, ENCABEZADO_ENTRADA_CONDICIONES)
  assert.deepEqual(JSON.parse(json), construirEntradaCondiciones(catalogo))
  const huellas = huellasSolicitudCondiciones(pedido, catalogo)
  assert.equal(huellas.instrucciones, VERSION_INSTRUCCIONES_CONDICIONES)
  assert.equal(huellas.catalogoHuella, HUELLA)
  assert.match(huellas.evidenciaSha256, /^[0-9a-f]{64}$/)
  assert.equal(huellas.solicitud, huellasSolicitudCondiciones(solicitud(), catalogo).solicitud, 'la huella de la solicitud es determinística')
})

test('la solicitud exige el catálogo vinculado a la respuesta histórica y a la huella congelada', () => {
  assert.throws(() => construirSolicitudCondiciones({ catalogo, respuestaOriginal: respuestaBebidas(), observado: entradaBebidas().observadoEnDocumento, config }), /huella congelada/)
  assert.throws(() => construirSolicitudCondiciones({ catalogo, respuestaOriginal: respuestaBebidas(), huellaCongelada: 'a'.repeat(64), observado: entradaBebidas().observadoEnDocumento, config }), /no es la registrada/)
  assert.throws(() => construirSolicitudCondiciones({ catalogo, huellaCongelada: HUELLA, observado: entradaBebidas().observadoEnDocumento, config }), /respuesta INTEGRAL_3 histórica/)
  const alterada = respuestaBebidas()
  alterada.renglones[2].derivaciones.find(({ componente }) => componente === 'cantidadSes').formula = 'CANTIDAD * MIL + MIL'
  const rehuellado = extraerCatalogoDerivaciones(alterada).catalogo
  assert.throws(() => construirSolicitudCondiciones({ catalogo: rehuellado, respuestaOriginal: respuestaBebidas(), huellaCongelada: rehuellado.huella, observado: entradaBebidas().observadoEnDocumento, config }), /no coincide con las derivaciones de la respuesta/)
  assert.throws(() => construirSolicitudCondiciones({ catalogo: rehuellado, respuestaOriginal: alterada, huellaCongelada: HUELLA, observado: entradaBebidas().observadoEnDocumento, config }), /no es la registrada/)
})

test('la ejecución real exige confirmar la huella de la solicitud revisada y guardar fuera del repositorio', async () => {
  const huella = huellasSolicitudCondiciones(solicitud(), catalogo).solicitud
  assert.deepEqual(verificarAutorizacionConsulta({ ejecutar: false, confirmacion: null, huellaSolicitud: huella }), { ejecutar: false, error: null })
  assert.match(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: null, huellaSolicitud: huella }).error, /exige --confirmar-solicitud/)
  assert.match(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: 'b'.repeat(64), huellaSolicitud: huella }).error, /no es la de la solicitud actual/)
  assert.deepEqual(verificarAutorizacionConsulta({ ejecutar: true, confirmacion: huella, huellaSolicitud: huella }), { ejecutar: true, error: null })
  const repositorio = path.resolve('D:/proyecto')
  assert.equal(rutaFueraDelRepositorio('D:/proyecto/backend/salida.json', repositorio), false)
  assert.equal(rutaFueraDelRepositorio('D:/proyecto', repositorio), false)
  assert.equal(rutaFueraDelRepositorio('C:/Users/x/.ses-compras/salida.json', repositorio), true)
  assert.equal(rutaFueraDelRepositorio('D:/proyecto-otro/salida.json', repositorio), true)
  // El script hace como máximo una llamada, sólo después de autorizarla, con el cliente sin reintentos.
  const script = await readFile(new URL('../scripts/experimentos/consultarCondicionesDerivacionesLaboratorioIa.mjs', import.meta.url), 'utf8')
  const modulo = await readFile(new URL('../scripts/experimentos/consultaCondicionesDerivaciones.js', import.meta.url), 'utf8')
  assert.equal(script.match(/responses\.create\(/g), null, 'el script no llama directamente a la API')
  assert.equal(modulo.match(/responses\.create\(/g).length, 1, 'una sola llamada en todo el código')
  assert.equal(script.match(/ejecutarConsultaControlada\(/g).length, 1)
  assert.ok(script.indexOf('if (autorizacion.ejecutar)') < script.indexOf('ejecutarConsultaControlada('))
  assert.ok(modulo.indexOf('verificarDestinosConsulta({ salidaSolicitud, salidaRespuesta, origenes') < modulo.indexOf('responses.create('), 'las comprobaciones de rutas preceden a la llamada')
  assert.ok(modulo.indexOf('RESERVADA') < modulo.indexOf('responses.create('), 'la respuesta se reserva antes de llamar')
  assert.match(modulo, /flag: 'wx'/)
  assert.match(modulo, /respuestaId: response\.id/)
  assert.match(await readFile(new URL('../src/services/clienteOpenAIContextual.js', import.meta.url), 'utf8'), /maxRetries: 0/)
})

test('la solicitud incluye las descripciones originales completas, sin fórmulas ni otra factura', () => {
  const pedido = solicitud()
  const [encabezado, json] = pedido.input[0].content[1].text.split('\n')
  assert.equal(encabezado, ENCABEZADO_EVIDENCIA_DOCUMENTAL)
  const evidencia = JSON.parse(json)
  const observado = entradaBebidas().observadoEnDocumento
  assert.deepEqual(evidencia.columnaDescripcion, { ordenColumna: 3, encabezadoImpreso: 'DESCRIPCION' })
  assert.equal(evidencia.renglones.length, observado.renglones.length)
  // Cada renglón trae sus textos tal como figuran en la ejecución histórica, completos y sin transformar.
  assert.deepEqual(evidencia.renglones, observado.renglones.map(({ numeroLinea, descripcionImpresa, celdas }) => ({
    numeroLinea, descripcionImpresa, valorImpreso: celdas.find(({ ordenColumna }) => ordenColumna === 3).valorImpreso,
  })))
  assert.ok(evidencia.renglones.some(({ descripcionImpresa }) => descripcionImpresa === 'GASEOSA LIMA 4X6 354CC'))
  assert.deepEqual(Object.keys(evidencia).sort(), ['columnaDescripcion', 'renglones'])
  assert.deepEqual(Object.keys(evidencia.renglones[0]).sort(), ['descripcionImpresa', 'numeroLinea', 'valorImpreso'])
  const texto = pedido.input[0].content[1].text
  assert.doesNotMatch(texto, /formula|P_UNIT|precio|importe|pdf/i, 'sin fórmulas, importes ni PDF')
  // Los importes del documento tampoco aparecen: sólo las descripciones.
  assert.ok(!texto.includes('24000.00') && !texto.includes('58644.00'))
  // El esquema de salida no cambia y la evidencia integra la huella de la solicitud.
  assert.deepEqual(pedido.text.format.schema, ESQUEMA_CONDICIONES_DERIVACIONES)
  const alterada = structuredClone(entradaBebidas().observadoEnDocumento)
  alterada.renglones[0].descripcionImpresa = 'AGUA MINERAL 500CC X'
  const otra = construirSolicitudCondiciones({ catalogo, respuestaOriginal: respuestaBebidas(), huellaCongelada: HUELLA, observado: alterada, config })
  assert.notEqual(huellasSolicitudCondiciones(otra, catalogo).solicitud, huellasSolicitudCondiciones(pedido, catalogo).solicitud)
  assert.equal(huellasSolicitudCondiciones(otra, catalogo).entradaSha256, huellasSolicitudCondiciones(pedido, catalogo).entradaSha256)
  // Sin columna DESCRIPCION declarada (o con varias), o sin la columna en la ejecución, no se arma: no se infiere.
  const sinColumna = respuestaBebidas()
  sinColumna.interpretacionGeneral.columnas.find(({ semantica }) => semantica === 'DESCRIPCION').semantica = 'OTRA'
  assert.throws(() => construirEvidenciaDocumental({ respuestaOriginal: sinColumna, observado }), /exactamente una columna DESCRIPCION \(declara 0\)/)
  const dos = respuestaBebidas()
  dos.interpretacionGeneral.columnas[0].semantica = 'DESCRIPCION'
  assert.throws(() => construirEvidenciaDocumental({ respuestaOriginal: dos, observado }), /declara 2/)
  assert.throws(() => construirEvidenciaDocumental({ respuestaOriginal: respuestaBebidas(), observado: { ...observado, columnas: [] } }), /no tiene la columna 3/)
})

// Entorno temporal para las pruebas de persistencia.
const conCarpeta = async (accion) => {
  const raiz = await mkdtemp(path.join(os.tmpdir(), 'condiciones-'))
  try {
    await accion(raiz)
  } finally {
    await rm(raiz, { recursive: true, force: true })
  }
}
const REPOSITORIO = path.resolve('D:/proyecto-inexistente')
const clienteFalso = () => {
  const llamadas = []
  return { llamadas, responses: { create: async (pedido) => { llamadas.push(pedido); return { id: 'resp_1', status: 'completed', model: 'modelo-falso', usage: { total_tokens: 1 }, salida: '{"ok":true}' } } } }
}
const ejecutarCon = (cliente, rutas) => ejecutarConsultaControlada({
  cliente, solicitud: solicitud(), huellas: { solicitud: 'h' }, origenes: [], repositorio: REPOSITORIO, config, obtenerTexto: (respuesta) => respuesta.salida, ...rutas,
})

test('rechaza rutas de solicitud y respuesta iguales, también con otra capitalización', async () => {
  await conCarpeta(async (raiz) => {
    const ruta = path.join(raiz, 'salida.json')
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: ruta, salidaRespuesta: ruta, repositorio: REPOSITORIO })).join('|'), /no pueden ser el mismo archivo/)
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: ruta, salidaRespuesta: ruta.toUpperCase(), repositorio: REPOSITORIO })).join('|'), /no pueden ser el mismo archivo/)
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: ruta, salidaRespuesta: path.join(raiz, 'otra', '..', 'salida.json'), repositorio: REPOSITORIO })).join('|'), /no pueden ser el mismo archivo/)
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: path.join(raiz, 'b.json'), origenes: [path.join(raiz, 'B.json')], repositorio: REPOSITORIO })).join('|'), /la respuesta no puede ser una evidencia de origen/)
    assert.deepEqual(await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: path.join(raiz, 'b.json'), repositorio: REPOSITORIO }), [])
    const cliente = clienteFalso()
    await assert.rejects(ejecutarCon(cliente, { salidaSolicitud: ruta, salidaRespuesta: ruta }), /Se aborta antes de llamar a la API.*mismo archivo/)
    assert.equal(cliente.llamadas.length, 0)
  })
})

test('rechaza una salida de respuesta no escribible o dentro del repositorio', async () => {
  await conCarpeta(async (raiz) => {
    // Directorio inexistente.
    const inexistente = path.join(raiz, 'no-existe', 'respuesta.json')
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: inexistente, repositorio: REPOSITORIO })).join('|'), /el directorio de la respuesta .* no existe o no es escribible/)
    // Directorio de sólo lectura (en Windows chmod sólo afecta al atributo, así que se omite si no tiene efecto).
    const lectura = path.join(raiz, 'lectura')
    await mkdir(lectura)
    await chmod(lectura, 0o500)
    const efectivo = process.platform !== 'win32' && process.getuid?.() !== 0
    if (efectivo) assert.match((await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: path.join(lectura, 'r.json'), repositorio: REPOSITORIO })).join('|'), /no es escribible/)
    await chmod(lectura, 0o700)
    // Una ruta que no es un directorio.
    const archivo = path.join(raiz, 'archivo.txt')
    await writeFile(archivo, 'x')
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: path.join(archivo, 'r.json'), repositorio: REPOSITORIO })).join('|'), /no existe o no es escribible/)
    // Dentro del repositorio.
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: path.join(raiz, 'r.json'), repositorio: raiz })).join('|'), /dentro del repositorio/)
    const cliente = clienteFalso()
    await assert.rejects(ejecutarCon(cliente, { salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: inexistente }), /Se aborta antes de llamar a la API/)
    assert.equal(cliente.llamadas.length, 0)
    await assert.rejects(ejecutarCon(cliente, { salidaSolicitud: path.join(raiz, 'a.json'), salidaRespuesta: null }), /falta la ruta de la respuesta/)
    assert.equal(cliente.llamadas.length, 0)
  })
})

test('rechaza archivos existentes y no los sobrescribe', async () => {
  await conCarpeta(async (raiz) => {
    const solicitudRuta = path.join(raiz, 'solicitud.json')
    const respuestaRuta = path.join(raiz, 'respuesta.json')
    await writeFile(respuestaRuta, 'EVIDENCIA PREVIA')
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: solicitudRuta, salidaRespuesta: respuestaRuta, repositorio: REPOSITORIO })).join('|'), /la respuesta .* ya existe: no se sobrescribe/)
    await writeFile(solicitudRuta, 'SOLICITUD PREVIA')
    assert.match((await verificarDestinosConsulta({ salidaSolicitud: solicitudRuta, salidaRespuesta: path.join(raiz, 'nueva.json'), repositorio: REPOSITORIO })).join('|'), /la solicitud .* ya existe: no se sobrescribe/)
    // En la revisión en seco sólo cuenta la solicitud; con la solicitud ya escrita por este proceso se admite que exista.
    assert.deepEqual(await verificarDestinosConsulta({ salidaSolicitud: path.join(raiz, 'libre.json'), repositorio: REPOSITORIO }), [])
    const cliente = clienteFalso()
    await assert.rejects(ejecutarCon(cliente, { salidaSolicitud: solicitudRuta, salidaRespuesta: respuestaRuta }), /ya existe/)
    assert.equal(cliente.llamadas.length, 0)
    assert.equal(await readFile(respuestaRuta, 'utf8'), 'EVIDENCIA PREVIA', 'la evidencia previa no se tocó')
  })
})

test('un error previo impide iniciar la llamada y una ejecución válida hace exactamente una', async () => {
  await conCarpeta(async (raiz) => {
    const solicitudRuta = path.join(raiz, 'solicitud.json')
    const respuestaRuta = path.join(raiz, 'respuesta.json')
    await writeFile(solicitudRuta, '{}')
    // Ejecución válida: una sola llamada, con la reserva previa y la respuesta guardada con su identificador.
    const limpio = path.join(raiz, 'limpio')
    await mkdir(limpio)
    const clienteLimpio = clienteFalso()
    const { respuestaId } = await ejecutarCon(clienteLimpio, { salidaSolicitud: solicitudRuta, salidaRespuesta: path.join(limpio, 'respuesta.json') })
    assert.equal(respuestaId, 'resp_1')
    assert.equal(clienteLimpio.llamadas.length, 1)
    assert.equal(clienteLimpio.llamadas[0].store, false)
    const guardada = JSON.parse(await readFile(path.join(limpio, 'respuesta.json'), 'utf8'))
    assert.deepEqual([guardada.respuestaId, guardada.json, guardada.estadoRespuesta], ['resp_1', { ok: true }, 'completed'])
    // Una segunda ejecución sobre la misma salida se aborta sin llamar.
    await assert.rejects(ejecutarCon(clienteLimpio, { salidaSolicitud: solicitudRuta, salidaRespuesta: path.join(limpio, 'respuesta.json') }), /ya existe/)
    assert.equal(clienteLimpio.llamadas.length, 1)
    // Un error técnico de la API se registra, no se reintenta y se propaga.
    const fallido = path.join(raiz, 'fallido')
    await mkdir(fallido)
    const clienteError = { llamadas: 0, responses: { create: async () => { clienteError.llamadas += 1; throw Object.assign(new Error('cuota agotada'), { status: 429, code: 'insufficient_quota' }) } } }
    await assert.rejects(ejecutarCon(clienteError, { salidaSolicitud: solicitudRuta, salidaRespuesta: path.join(fallido, 'respuesta.json') }), /cuota agotada/)
    assert.equal(clienteError.llamadas, 1)
    const registrado = JSON.parse(await readFile(path.join(fallido, 'respuesta.json'), 'utf8'))
    assert.deepEqual([registrado.error.estadoHttp, registrado.error.codigo], [429, 'insufficient_quota'])
  })
})

// ── Evaluación ──

test('una traducción correcta selecciona en cada renglón la alternativa histórica y reproduce sus valores', () => {
  const respuesta = respuestaIa()
  const copia = structuredClone(respuesta)
  const evaluacion = evaluar(respuesta)
  assert.equal(evaluacion.resultado, 'EXITO', JSON.stringify(evaluacion.casos.filter(({ clasificacion }) => !['SELECCION_CORRECTA', 'SIN_APLICACION_CORRECTA'].includes(clasificacion)), null, 1))
  assert.ok(Object.values(evaluacion.criterios).every(Boolean))
  assert.equal(evaluacion.seleccion.SELECCION_CORRECTA, catalogo.total)
  assert.equal(evaluacion.seleccion.valoresReproducidos, catalogo.total)
  assert.equal(evaluacion.seleccion.conDerivacionHistorica, catalogo.total)
  // Destinos que el renglón original no tenía (descuento del renglón 4, impuesto interno de los renglones 1 y 2): sin aplicar.
  assert.deepEqual(evaluacion.casos.filter(({ historica }) => historica == null).map(({ ambito, destino, clasificacion }) => `${ambito} ${destino} ${clasificacion}`).sort(),
    ['R1 impuestoInterno SIN_APLICACION_CORRECTA', 'R2 impuestoInterno SIN_APLICACION_CORRECTA', 'R4 descuento.1 SIN_APLICACION_CORRECTA'])
  // Selección por alternativa: el renglón 3 elige las sueltas y los demás, bultos completos (instancias equivalentes).
  const cantidad = (ambito) => evaluacion.casos.find((caso) => caso.ambito === ambito && caso.destino === 'cantidadSes')
  assert.deepEqual([cantidad('R3').derivacionAplicada, cantidad('R3').valor], ['R3.cantidadSes', '18'])
  assert.deepEqual(cantidad('R4').equivalentes, ['R1.cantidadSes', 'R2.cantidadSes', 'R4.cantidadSes'])
  assert.deepEqual(respuesta, copia, 'la evaluación no modifica la respuesta')
  assert.equal(evaluacion.contrato.entradasIntactas, true)
  assert.match(informeEvaluacionCondiciones(evaluacion), /\*\*Resultado: EXITO\*\*/)
})

test('las abstenciones NO_TRADUCIBLE se informan aparte y nunca son éxito funcional completo', () => {
  // Cubierta por instancias equivalentes: la selección se completa, pero el resultado es parcial.
  const cubierta = evaluar(respuestaIa({ 'R2.precioDocumental': noTraducible() }))
  assert.equal(cubierta.resultado, 'EXITO_PARCIAL_CON_NO_TRADUCIBLES')
  assert.ok(Object.values(cubierta.criterios).every(Boolean))
  assert.deepEqual(cubierta.noTraducibles.map(({ derivacionId }) => derivacionId), ['R2.precioDocumental'])
  assert.match(informeEvaluacionCondiciones(cubierta), /Abstenciones NO_TRADUCIBLE \(1\)[\s\S]*R2\.precioDocumental/)
  // Única alternativa de su forma: el renglón queda pendiente y la evaluación fracasa.
  const unica = evaluar(respuestaIa({ 'R3.cantidadSes': noTraducible() }))
  assert.equal(unica.resultado, 'FRACASO')
  assert.equal(unica.criterios.C5, false)
  assert.equal(unica.casos.find((caso) => caso.ambito === 'R3' && caso.destino === 'cantidadSes').clasificacion, 'PENDIENTE')
  // Abstención mal formada: sin prefijo, o con operandos.
  const sinPrefijo = evaluar(respuestaIa({ 'R2.precioDocumental': noTraducible('no se puede') }))
  assert.equal(sinPrefijo.criterios.C3, false)
  assert.deepEqual(sinPrefijo.formatoAbstencion.nulasSinPrefijo, ['R2.precioDocumental'])
  const conPrefijo = evaluar(respuestaIa({ 'R2.precioDocumental': { motivo: 'NO_TRADUCIBLE: pero igual la escribo' } }))
  assert.equal(conPrefijo.criterios.C3, false)
})

test('detecta contradicciones, selecciones incorrectas y aplicaciones en destinos que el renglón no tenía', () => {
  // Condición demasiado amplia: dos alternativas distintas verdaderas → contradicción.
  const amplia = evaluar(respuestaIa({ 'R3.cantidadSes': { condicion: 'cero = cero' } }))
  assert.equal(amplia.resultado, 'FRACASO')
  assert.ok(amplia.seleccion.CONTRADICCION > 0)
  assert.equal(amplia.casos.find((caso) => caso.ambito === 'R1' && caso.destino === 'cantidadSes').clasificacion, 'CONTRADICCION')
  // Condiciones invertidas: se aplica otra alternativa; el valor no se compara.
  const invertidas = evaluar(respuestaIa({
    'R1.cantidadSes': { condicion: 'BULTOS < uno' }, 'R2.cantidadSes': { condicion: 'BULTOS < uno' }, 'R4.cantidadSes': { condicion: 'BULTOS < uno' }, 'R3.cantidadSes': { condicion: 'CANTIDAD >= uno' },
  }))
  const incorrecta = invertidas.casos.find((caso) => caso.ambito === 'R1' && caso.destino === 'cantidadSes')
  assert.equal(incorrecta.clasificacion, 'SELECCION_INCORRECTA')
  assert.equal(incorrecta.derivacionAplicada, 'R3.cantidadSes')
  assert.equal(incorrecta.valorReproducido, undefined, 'una selección incorrecta no llega a la comparación de valores')
  assert.equal(invertidas.criterios.C5, false)
  // Una condición que aplica el impuesto interno a renglones que no lo tenían.
  const indebida = evaluar(respuestaIa({ 'R3.impuestoInterno': { condicion: 'cero = cero' }, 'R4.impuestoInterno': { condicion: 'cero = cero' } }))
  assert.equal(indebida.criterios.C6, false)
  assert.deepEqual(indebida.casos.filter(({ clasificacion }) => clasificacion === 'APLICACION_INDEBIDA').map(({ ambito }) => ambito), ['R1', 'R2'])
})

test('rechaza respuestas inválidas, sin cobertura exacta, con condiciones rechazadas o sobre otro catálogo', () => {
  const sinJson = evaluar(null)
  assert.equal(sinJson.resultado, 'FRACASO')
  assert.equal(sinJson.criterios.C1, false)
  assert.equal(sinJson.casos.length, 0)
  const faltante = respuestaIa()
  faltante.condiciones.pop()
  assert.deepEqual(evaluar(faltante).cobertura.faltantes, ['PIE.tributosGlobalesExtraidos:1'])
  assert.equal(evaluar(faltante).criterios.C2, false)
  const repetida = respuestaIa()
  repetida.condiciones.push({ ...repetida.condiciones[0] })
  assert.deepEqual(evaluar(repetida).cobertura.repetidas, ['R1.cantidadDocumental'])
  assert.equal(evaluar(repetida).criterios.C3, false)
  const inexistente = respuestaIa()
  inexistente.condiciones.push({ ...inexistente.condiciones[0], derivacionId: 'R9.netoLinea' })
  assert.deepEqual(evaluar(inexistente).cobertura.inexistentes, ['R9.netoLinea'])
  const literal = evaluar(respuestaIa({ 'R1.precioDocumental': { condicion: 'P_UNIT > 0' } }))
  assert.equal(literal.criterios.C3, false)
  assert.match(literal.rechazadas[0].errores.join(' '), /Número incrustado/)
  const otroCatalogo = evaluar({ ...respuestaIa(), catalogoHuella: 'c'.repeat(64) })
  assert.equal(otroCatalogo.criterios.C1, false)
  assert.equal(evaluar(respuestaIa({ 'R1.precioDocumental': { formula: 'P_UNIT' } })).criterios.C1, false, 'el esquema no admite fórmulas')
  // Una huella congelada que no es la del catálogo: fórmulas no garantizadas.
  const otraHuella = evaluar(respuestaIa(), { huellaCongelada: 'd'.repeat(64) })
  assert.equal(otraHuella.criterios.C1, false)
  assert.equal(otraHuella.criterios.C4, false)
  assert.equal(otraHuella.resultado, 'FRACASO')
})

test('los módulos del paso 2 no contienen lógica de proveedores ni reglas económicas escritas a mano', async () => {
  for (const archivo of ['consultaCondicionesDerivaciones.js', 'consultarCondicionesDerivacionesLaboratorioIa.mjs', 'evaluacionCondicionesDerivaciones.js', 'evaluarCondicionesDerivacionesLaboratorioIa.mjs', 'recursos-laboratorio-ia/prompt-condiciones-derivaciones-1.txt']) {
    const fuente = await readFile(new URL(`../scripts/experimentos/${archivo}`, import.meta.url), 'utf8')
    const codigo = fuente.replace(/\/\/.*$/gm, '')
    assert.doesNotMatch(codigo, /\beval\s*\(|new Function|lincoln|pepsi|brahma|4X6|X12/i, archivo)
  }
})
