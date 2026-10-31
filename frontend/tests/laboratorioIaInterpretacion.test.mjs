import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { respuestaCorrecta } from '../../backend/tests/helpers/laboratorioIaFactura.mjs'
import { verificarInterpretacionLaboratorioIa } from '../../backend/src/domain/laboratorioIa/verificadorInterpretacionIntegral.js'
import { K, entradaPieFiscal, respuestaPieFiscal, respuestaPieFiscalAnterior } from '../../backend/tests/helpers/laboratorioIaPieFiscal.mjs'
import { datosMaestrosDesdeFicha } from '../src/components/laboratorioIa/laboratorioIaEstado.js'
import {
  ETIQUETAS_ESTADO_DERIVACION,
  ETIQUETAS_REUTILIZACION,
  MODOS_PIE,
  aceptarRenglon,
  aceptarValor,
  corregirValor,
  decisionDe,
  derivacionesDeRenglon,
  descartarDecision,
  etiquetaObjetivo,
  etiquetaSinDerivacion,
  firmaMatching,
  importesDifieren,
  lecturaDePie,
  matchingParaConsulta,
  normalizarDecimalOperador,
  peorResultado,
  referenciaOperando,
  resumenDecisiones,
  resumenDerivaciones,
} from '../src/components/laboratorioIa/laboratorioIaInterpretacion.js'
import { interpretarIntegral, obtenerEntradaIntegral } from '../src/services/laboratorioIaService.js'

// Laboratorio IA — Etapa 2 (frontend): matching enviado, decisiones locales del operador y cliente.
// Respuestas simuladas; ninguna llamada real.

const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const matching = [
  { numeroLinea: 1, resolucionArticulo: { estado: 'NO_APLICA', articuloId: null } },
  { numeroLinea: 2, resolucionArticulo: { estado: 'RESUELTO', articuloId: 7703, codigoSes: '7703', descripcionSes: 'A' } },
  { numeroLinea: 3, resolucionArticulo: { estado: 'PENDIENTE', articuloId: null } },
]

test('matching enviado: el del documento más las correcciones locales', () => {
  const correcciones = { 3: { articuloId: 900, codigoSes: '900', descripcionSes: 'B' }, 2: { articuloId: 901, codigoSes: '901', descripcionSes: 'C' } }
  assert.deepEqual(matchingParaConsulta(matching, {}), [{ numeroLinea: 1, articuloId: null }, { numeroLinea: 2, articuloId: 7703 }, { numeroLinea: 3, articuloId: null }])
  const corregido = matchingParaConsulta(matching, correcciones)
  assert.deepEqual(corregido.map(({ articuloId }) => articuloId), [null, 901, 900])
  assert.notEqual(firmaMatching(corregido), firmaMatching(matchingParaConsulta(matching, {})), 'un cambio de matching invalida la firma')
})

test('decisiones: aceptar, corregir, deshacer y aceptar el renglón sin pisar correcciones', () => {
  const [, renglon] = respuestaCorrecta().renglones
  let decisiones = {}
  decisiones = aceptarValor(decisiones, renglon, 'netoLinea')
  assert.deepEqual(decisionDe(decisiones, 2, 'netoLinea'), { estado: 'ACEPTADO', valor: '10408.70', estadoComponente: 'DETERMINADO' })
  decisiones = corregirValor(decisiones, 2, 'precioCostoUnitarioSes', ' 1040,874 ')
  assert.deepEqual(decisionDe(decisiones, 2, 'precioCostoUnitarioSes'), { estado: 'CORREGIDO', valor: '1040.874', estadoComponente: 'DETERMINADO' })
  assert.equal(corregirValor(decisiones, 2, 'icl', 'abc'), decisiones, 'un valor inválido no se registra')
  decisiones = aceptarRenglon(decisiones, renglon)
  assert.equal(decisionDe(decisiones, 2, 'precioCostoUnitarioSes').estado, 'CORREGIDO')
  assert.deepEqual(decisionDe(decisiones, 2, 'icl'), { estado: 'ACEPTADO', valor: null, estadoComponente: 'NO_APLICA' })
  decisiones = descartarDecision(decisiones, 2, 'netoLinea')
  assert.equal(decisionDe(decisiones, 2, 'netoLinea'), null)
  assert.deepEqual(resumenDecisiones(respuestaCorrecta(), decisiones), { aceptados: 6, corregidos: 1, pendientes: 41 })
  assert.equal(renglon.precioCostoUnitarioSes.valor, '1040.87', 'la respuesta de la IA no cambia')
  assert.deepEqual([normalizarDecimalOperador('-3,5'), normalizarDecimalOperador('1.000,00'), normalizarDecimalOperador('')], ['-3.5', null, null])
})

test('verificación: el resultado más grave de un renglón', () => {
  assert.equal(peorResultado([{ resultado: 'OK' }, { resultado: 'REDONDEO' }]), 'REDONDEO')
  assert.equal(peorResultado([{ resultado: 'OK' }, { resultado: 'DISCREPANCIA' }, { resultado: 'NO_VERIFICABLE' }]), 'DISCREPANCIA')
  assert.equal(peorResultado([]), null)
})

test('datos maestros: el subrubro de la ficha de WinDev (sub_rubro)', () => {
  assert.equal(datosMaestrosDesdeFicha({ rubro: 'Minimercado', sub_rubro: 'Cigarrillos' }).subrubro, 'Cigarrillos')
})

test('cliente: la vista previa envía el matching histórico; la consulta (Etapa 2.4) se envía SIN matching ni presentaciones', async () => {
  const anterior = globalThis.fetch
  const solicitudes = []
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push({ url: String(url).replace(/^.*\/api/, ''), metodo: opciones.method, cuerpo: JSON.parse(opciones.body) })
      return new Response(JSON.stringify(String(url).endsWith('/entrada-integral')
        ? { ok: true, entrada: { version: 'LABORATORIO_IA_ENTRADA_1' } }
        : { ok: true, entrada: {}, ejecucion: { modelo: 'm' }, validacion: { valida: true, errores: [] }, respuesta: {}, verificacion: null }), { status: 200 })
    }
    const consulta = [{ numeroLinea: 2, articuloId: 7703 }]
    assert.deepEqual(await obtenerEntradaIntegral(DOC, consulta), { version: 'LABORATORIO_IA_ENTRADA_1' })
    assert.equal((await interpretarIntegral(DOC)).ejecucion.modelo, 'm')
    assert.deepEqual(solicitudes, [
      { url: `/laboratorio-ia/documentos/${DOC}/entrada-integral`, metodo: 'POST', cuerpo: { matching: consulta } },
      { url: `/laboratorio-ia/documentos/${DOC}/interpretacion-integral`, metodo: 'POST', cuerpo: {} },
    ])
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'La consulta a la IA del laboratorio no está habilitada en el servidor' }), { status: 403 })
    await assert.rejects(interpretarIntegral(DOC), /no está habilitada/)
  } finally {
    globalThis.fetch = anterior
  }
  const componente = await readFile(new URL('../src/components/laboratorioIa/InterpretacionIntegralIa.jsx', import.meta.url), 'utf8')
  // Sólo un botón dispara la consulta, tras confirmación. El único efecto lista las ejecuciones guardadas:
  // nunca consulta a la IA al montar ni al cambiar el matching.
  const efectos = componente.split('useEffect(').slice(1).map((resto) => resto.split('}, [')[0])
  assert.equal(efectos.length, 1)
  assert.match(efectos[0], /listarEjecucionesLaboratorio/)
  assert.doesNotMatch(efectos[0], /interpretarIntegral|obtenerEntradaIntegral/)
  // La llamada a la IA vive sólo en el coordinador (una por confirmación) y el componente la pide únicamente al confirmar el diálogo.
  assert.equal([...componente.matchAll(/interpretarIntegral\(/g)].length, 0)
  assert.equal([...componente.matchAll(/consultaIA\.confirmar\(/g)].length, 1)
  const coordinador = await readFile(new URL('../src/components/laboratorioIa/consultaIntegral5.js', import.meta.url), 'utf8')
  assert.equal([...coordinador.matchAll(/api\.interpretar\(/g)].length, 1)
  assert.match(componente, /onConfirm=\{\(\) => void ejecutar\(\)\}/)
  // La sección D anuncia la entrada multimodal y la lista identifica la modalidad de cada ejecución.
  assert.match(componente, /<strong>PDF original<\/strong> \+ <strong>entrada INTEGRAL_5<\/strong>/)
  assert.match(componente, /ejecucion\.modalidadEntrada \?\? 'Sólo JSON'/)
  assert.doesNotMatch(componente, /confirmarRevision|obtenerRevision|evaluarEconomiaRevision|interpretarEtapaIA/)
})

test('ejecuciones guardadas: listar y abrir son GET; las decisiones se guardan con PUT en la ejecución', async () => {
  const { guardarDecisionesLaboratorio, listarEjecucionesLaboratorio, obtenerEjecucionLaboratorio } = await import('../src/services/laboratorioIaService.js')
  const anterior = globalThis.fetch
  const solicitudes = []
  const EJECUCION = '33333333-3333-4333-8333-333333333333'
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push([String(url).replace(/^.*\/api/, ''), opciones.method ?? 'GET', opciones.body ? JSON.parse(opciones.body) : null])
      const cuerpo = String(url).endsWith('/ejecuciones')
        ? { ok: true, ejecuciones: [{ ejecucionId: EJECUCION, estado: 'COMPLETADA' }] }
        : { ok: true, ejecucionId: EJECUCION, estadoEjecucion: 'REVISADA', creadaEn: 'x', modalidadEntrada: 'PDF_JSON', pdfEnviado: { sha256: 'f'.repeat(64), paginas: 1 }, entrada: {}, ejecucion: {}, validacion: { valida: true, errores: [] }, respuesta: {}, verificacion: null, decisiones: { 2: {} } }
      return new Response(JSON.stringify(cuerpo), { status: 200 })
    }
    assert.equal((await listarEjecucionesLaboratorio(DOC))[0].ejecucionId, EJECUCION)
    const guardada = await obtenerEjecucionLaboratorio(DOC, EJECUCION)
    assert.deepEqual(guardada.decisiones, { 2: {} })
    assert.deepEqual([guardada.modalidadEntrada, guardada.pdfEnviado.paginas], ['PDF_JSON', 1], 'cada ejecución identifica su modalidad')
    const decisiones = { 2: { netoLinea: { estado: 'ACEPTADO', valor: '1', estadoComponente: 'DETERMINADO' } } }
    assert.equal((await guardarDecisionesLaboratorio(DOC, EJECUCION, decisiones)).estadoEjecucion, 'REVISADA')
    assert.deepEqual(solicitudes, [
      [`/laboratorio-ia/documentos/${DOC}/ejecuciones`, 'GET', null],
      [`/laboratorio-ia/documentos/${DOC}/ejecuciones/${EJECUCION}`, 'GET', null],
      [`/laboratorio-ia/documentos/${DOC}/ejecuciones/${EJECUCION}/decisiones`, 'PUT', { decisiones }],
    ])
  } finally {
    globalThis.fetch = anterior
  }
})

test('el cliente conserva el análisis de derivaciones al interpretar, abrir y guardar decisiones', async () => {
  const { guardarDecisionesLaboratorio, obtenerEjecucionLaboratorio } = await import('../src/services/laboratorioIaService.js')
  const anterior = globalThis.fetch
  const EJECUCION = '44444444-4444-4444-8444-444444444444'
  const derivaciones = {
    version: 'LABORATORIO_IA_DERIVACIONES_1',
    resumen: { derivaciones: 1, completas: 1, conObservaciones: 0, noDeterminadas: 0, requierenInterpretacionHumana: 0, reutilizablesSegunIa: 0, valoresSinDerivacion: 0 },
    renglones: [{ numeroLinea: 10, derivaciones: [{ objetivo: { componente: 'cantidadSes' }, tipo: 'FORMULA', formula: 'q', analisis: { estado: 'COMPLETA' } }], sinDerivacion: [] }],
    pie: { derivaciones: [], sinDerivacion: [] },
  }
  let conDerivaciones = true
  const base = { ok: true, ejecucionId: EJECUCION, estadoEjecucion: 'COMPLETADA', entrada: {}, ejecucion: {}, validacion: { valida: true, errores: [] }, respuesta: { version: 'LABORATORIO_IA_INTEGRAL_3' }, verificacion: null }
  try {
    globalThis.fetch = async () => new Response(JSON.stringify(conDerivaciones ? { ...base, derivaciones } : base), { status: 200 })
    assert.deepEqual((await interpretarIntegral(DOC, [])).derivaciones, derivaciones)
    assert.deepEqual((await obtenerEjecucionLaboratorio(DOC, EJECUCION)).derivaciones, derivaciones)
    assert.deepEqual((await guardarDecisionesLaboratorio(DOC, EJECUCION, {})).derivaciones, derivaciones)
    assert.equal(derivacionesDeRenglon((await obtenerEjecucionLaboratorio(DOC, EJECUCION)).derivaciones, 10).derivaciones[0].formula, 'q')
    // Ejecución histórica (contratos 1 y 2): el servidor no envía análisis.
    conDerivaciones = false
    assert.equal((await obtenerEjecucionLaboratorio(DOC, EJECUCION)).derivaciones, null)
  } finally {
    globalThis.fetch = anterior
  }
})

test('reverificación: POST sin cuerpo útil a la ejecución abierta; sólo por botón, nunca al montar', async () => {
  const { reverificarEjecucionLaboratorio } = await import('../src/services/laboratorioIaService.js')
  const anterior = globalThis.fetch
  const solicitudes = []
  const EJECUCION = '44444444-4444-4444-8444-444444444444'
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push([String(url).replace(/^.*\/api/, ''), opciones.method, JSON.parse(opciones.body)])
      return new Response(JSON.stringify({
        ok: true, ejecucionId: EJECUCION, persistida: false,
        verificacion: { version: 'LABORATORIO_IA_VERIFICACION_2', estado: 'SIN_DISCREPANCIAS', resumen: { ok: 1, redondeo: 0, discrepancias: 0, noVerificables: 0, advertencias: 0 }, global: [], renglones: [] },
        verificacionHistorica: { version: 'LABORATORIO_IA_VERIFICACION_1' },
        comparacion: { historica: { version: 'LABORATORIO_IA_VERIFICACION_1', estado: 'CON_DISCREPANCIAS', resumen: {} }, nueva: { version: 'LABORATORIO_IA_VERIFICACION_2', estado: 'SIN_DISCREPANCIAS', resumen: {} } },
      }), { status: 200 })
    }
    const resultado = await reverificarEjecucionLaboratorio(DOC, EJECUCION)
    assert.deepEqual([resultado.verificacion.version, resultado.comparacion.historica.estado], ['LABORATORIO_IA_VERIFICACION_2', 'CON_DISCREPANCIAS'])
    assert.deepEqual(solicitudes, [[`/laboratorio-ia/documentos/${DOC}/ejecuciones/${EJECUCION}/reverificacion`, 'POST', {}]])
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'La respuesta guardada no cumple el contrato del laboratorio: x' }), { status: 422 })
    await assert.rejects(reverificarEjecucionLaboratorio(DOC, EJECUCION), /no cumple el contrato/)
  } finally {
    globalThis.fetch = anterior
  }
  const componente = await readFile(new URL('../src/components/laboratorioIa/InterpretacionIntegralIa.jsx', import.meta.url), 'utf8')
  const efectos = componente.split('useEffect(').slice(1).map((resto) => resto.split('}, [')[0])
  assert.doesNotMatch(efectos.join('\n'), /reverificar/i, 'abrir una ejecución no la reverifica')
  assert.equal([...componente.matchAll(/reverificarEjecucionLaboratorio\(/g)].length, 1)
  assert.match(componente, /onClick=\{\(\) => void reverificar\(\)\}/)
  assert.match(componente, /Reverificar con SES/)
  // La comparación muestra ambas verificaciones y el detalle puede alternar entre ellas.
  assert.match(componente, /Histórica \(\{historica\?\.version/)
  assert.match(componente, /vistaVerificacion === 'nueva' \? \{ \.\.\.resultado, verificacion: reverificacion\.verificacion \} : resultado/)
})

// ── Pie fiscal: tres capas unidas por identidad ──

const verificar = (respuesta, entrada) => verificarInterpretacionLaboratorioIa({ entrada, respuesta })

test('pie fiscal (contrato vigente): evidencia, interpretación y resultado SES por identidad, sin cruces por posición', () => {
  const entrada = entradaPieFiscal()
  const respuesta = respuestaPieFiscal()
  const pie = lecturaDePie({ respuesta, verificacion: verificar(respuesta, entrada), entrada })
  assert.equal(pie.modo, MODOS_PIE.VERIFICADA)
  assert.equal(pie.apariciones.length, 7)
  assert.equal(pie.conceptos.length, 8)
  // La aparición 5 (orden) y el concepto «otras percepciones» (clave) son líneas distintas que se relacionan por vínculo.
  const aparicion = pie.apariciones.find(({ orden }) => orden === 5)
  assert.deepEqual([aparicion.evidencia.etiquetaImpresa, aparicion.evidencia.importe, aparicion.claveConcepto], ['Importe total de otras percepciones:', '12000.00', K.otrasPercepciones])
  const resumen = pie.conceptos.find(({ claveConcepto }) => claveConcepto === K.otrasPercepciones)
  assert.deepEqual([resumen.evidencia.importe, resumen.tratamiento, resumen.resumeConceptos, resumen.representadoPor], ['12000.00', 'RESUMEN_DE_CONCEPTOS', [K.icl1, K.icl2, K.idc], [5]])
  assert.equal(resumen.resultado, 'OK')
  // El concepto 1 (ICL) no se confunde con la aparición 1 (neto gravado), que tiene otro orden documental.
  const icl = pie.conceptos.find(({ claveConcepto }) => claveConcepto === K.icl1)
  assert.deepEqual([icl.evidencia.importe, icl.importe], ['6000.00', '6000.00'])
  assert.equal(pie.apariciones.find(({ orden }) => orden === 1).evidencia.importe, '100000.00')
})

test('pie fiscal: una diferencia entre la IA y el documento no reemplaza ningún valor y se señala', () => {
  const entrada = entradaPieFiscal()
  const respuesta = respuestaPieFiscal()
  respuesta.pie.conceptos.find(({ claveConcepto }) => claveConcepto === K.percepcion).importe = '3100.00'
  const pie = lecturaDePie({ respuesta, verificacion: verificar(respuesta, entrada), entrada })
  const percepcion = pie.conceptos.find(({ claveConcepto }) => claveConcepto === K.percepcion)
  assert.deepEqual([percepcion.importe, percepcion.evidencia.importe, percepcion.resultado], ['3100.00', '3000.00', 'DISCREPANCIA'])
  assert.equal(importesDifieren(percepcion.importe, percepcion.evidencia.importe), true)
  assert.equal(importesDifieren('3000.00', '3000'), false)
  assert.equal(importesDifieren(null, '3000'), false)
})

test('pie fiscal (contrato anterior) con verificación vigente: vínculos demostrados y sin resolver', () => {
  const entrada = entradaPieFiscal()
  const respuesta = respuestaPieFiscalAnterior()
  const pie = lecturaDePie({ respuesta, verificacion: verificar(respuesta, entrada), entrada })
  assert.equal(pie.modo, MODOS_PIE.VERIFICADA)
  assert.equal(pie.compatibilidad.adaptador, 'LECTURA_PIE_INTEGRAL_1')
  assert.deepEqual(pie.noResueltos.map(({ ordenRespuesta }) => ordenRespuesta), [9, 10, 11])
  assert.equal(pie.vinculos.filter(({ vinculo }) => vinculo === 'SIN_VINCULO').length, 3)
  assert.deepEqual(pie.informacionAdicional.map(({ texto }) => texto), ['Leyenda impresa sólo en el PDF'])
})

test('pie fiscal (contrato anterior) sin verificación vigente: se muestra lo que declaró la IA, sin cruzarlo con el OCR', () => {
  const entrada = entradaPieFiscal()
  const respuesta = respuestaPieFiscalAnterior()
  const pie = lecturaDePie({ respuesta, verificacion: { version: 'LABORATORIO_IA_VERIFICACION_2', global: [], renglones: [] }, entrada })
  assert.equal(pie.modo, MODOS_PIE.ANTERIOR_SIN_LECTURA)
  assert.equal(pie.apariciones.length + pie.conceptos.length, 0)
  assert.equal(pie.items.length, respuesta.pie.conceptos.length)
  // El ítem 1 de la IA es el concepto ICL de 6.000: no se le asigna la etiqueta ni el importe de la aparición 1 del OCR.
  assert.deepEqual([pie.items[0].etiquetaImpresa, pie.items[0].importe], ['ICL — Impuesto a los Combustibles Liquidos', '6000.00'])
  assert.ok(pie.items.every((item) => !('evidencia' in item)))
})

test('pie fiscal (contrato vigente) sin verificación: se une por claveConcepto y orden declarados', () => {
  const entrada = entradaPieFiscal()
  const pie = lecturaDePie({ respuesta: respuestaPieFiscal(), verificacion: null, entrada })
  assert.equal(pie.modo, MODOS_PIE.IDENTIDAD_DECLARADA)
  assert.equal(pie.conceptos.find(({ claveConcepto }) => claveConcepto === K.idc).evidencia.importe, '2000.00')
  assert.equal(pie.apariciones.find(({ orden }) => orden === 7).evidencia.importe, '136000.00')
  assert.ok([...pie.conceptos, ...pie.apariciones].every(({ resultado }) => resultado === null))
})

test('pie fiscal: las referencias parciales del total se muestran como observación, sin resultado SES propio', () => {
  const entrada = entradaPieFiscal()
  const respuesta = respuestaPieFiscal()
  respuesta.pie.apariciones.find(({ orden }) => orden === 7).resumeConceptos = [K.iva, K.percepcion]
  const pie = lecturaDePie({ respuesta, verificacion: verificar(respuesta, entrada), entrada })
  assert.equal(pie.observaciones.length, 1)
  assert.match(pie.observaciones[0].detalle, /control TOTAL/)
  assert.equal(pie.apariciones.find(({ orden }) => orden === 7).resultado, 'OK')
  assert.deepEqual(lecturaDePie({ respuesta, verificacion: null, entrada }).observaciones, [])
})

// ── Derivaciones (contrato INTEGRAL_3) ──

test('derivaciones: etiquetas, referencias de operandos y resumen sin presentar nada como validado', async () => {
  const { analizarDerivacionesLaboratorioIa } = await import('../../backend/src/domain/laboratorioIa/analizadorDerivaciones.js')
  const { entradaBebidas, respuestaBebidas } = await import('../../backend/tests/helpers/laboratorioIaDerivaciones.mjs')
  const analisis = analizarDerivacionesLaboratorioIa({ entrada: entradaBebidas(), respuesta: respuestaBebidas() })
  const renglon = derivacionesDeRenglon(analisis, 3)
  const cantidad = renglon.derivaciones.find(({ objetivo }) => objetivo.componente === 'cantidadSes')
  assert.equal(etiquetaObjetivo(cantidad.objetivo), 'Cantidad SES')
  assert.deepEqual(cantidad.operandos.map(referenciaOperando), ['columna 2', 'constante'])
  assert.equal(etiquetaObjetivo({ componente: 'descuento', ordenDescuento: 1 }), 'Descuento 1')
  assert.equal(etiquetaSinDerivacion('descuento:2'), 'Descuento 2')
  assert.deepEqual(resumenDerivaciones(renglon.derivaciones), { total: 10, completas: 10, conObservaciones: 0, noDeterminadas: 0, requierenInterpretacion: 1 })
  assert.equal(derivacionesDeRenglon(null, 3), null, 'una ejecución sin derivaciones')
  assert.match(ETIQUETAS_ESTADO_DERIVACION.COMPLETA[0], /no ejecutada/)
  assert.match(ETIQUETAS_REUTILIZACION.POTENCIALMENTE_REUTILIZABLE, /hipótesis/)
})

test('derivaciones: render del detalle del renglón y del pie; una ejecución anterior lo indica', async () => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const { analizarDerivacionesLaboratorioIa } = await import('../../backend/src/domain/laboratorioIa/analizadorDerivaciones.js')
  const { entradaBebidas, respuestaBebidas } = await import('../../backend/tests/helpers/laboratorioIaDerivaciones.mjs')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  try {
    const { ResultadoInterpretacion } = await servidor.ssrLoadModule('/src/components/laboratorioIa/InterpretacionIntegralIa.jsx')
    const ejecucion = { modelo: 'modelo', razonamiento: 'alto', duracionMs: 1000, tokens: null, costoEstimadoUsd: null }
    const render = (resultado, abiertoInicial) => renderToStaticMarkup(React.createElement(ResultadoInterpretacion, {
      resultado: { validacion: { valida: true, errores: [] }, ejecucion, ...resultado }, decisiones: {}, onCambiarDecisiones() {}, abiertoInicial,
    }))
    const entrada = entradaBebidas()
    const respuesta = respuestaBebidas()
    const html = render({
      entrada, respuesta,
      verificacion: verificarInterpretacionLaboratorioIa({ entrada, respuesta }),
      derivaciones: analizarDerivacionesLaboratorioIa({ entrada, respuesta }),
    }, 3)
    assert.match(html, /data-resumen-derivaciones/)
    assert.match(html, /CANTIDAD \* MIL/)
    assert.match(html, /Requiere interpretación humana/)
    assert.match(html, /Reutilización no determinada/)
    assert.match(html, /Estructura completa \(no ejecutada\)/)
    assert.match(html, /Supuesto:<\/strong> ninguna leyenda confirma la notación/)
    assert.match(html, /Derivaciones del pie/)
    assert.match(html, /Sólo este documento, según la IA/)
    assert.doesNotMatch(html, /<details[^>]* open/, 'las derivaciones se muestran plegadas')
    // Ejecución del contrato anterior: sin derivaciones, sin sección de derivaciones.
    const anterior = render({ entrada: null, respuesta: respuestaCorrecta(), verificacion: null, derivaciones: null }, 2)
    assert.match(anterior, /usa el contrato LABORATORIO_IA_INTEGRAL_2: no incluye derivaciones/)
    assert.doesNotMatch(anterior, /data-derivaciones|data-resumen-derivaciones/)
  } finally {
    await servidor.close()
  }
})
