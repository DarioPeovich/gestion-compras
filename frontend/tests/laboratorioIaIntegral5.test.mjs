import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  AVISO_VERIFICACION_SES, casosDeRenglon, comparacionDe, derivacionPorId, esVisorIntegral5, etiquetaComparacion, etiquetaDestino, referenciaDeDerivacion, resumenGlobal, varianteDeEstado,
} from '../src/components/laboratorioIa/laboratorioIaIntegral5.js'
import { obtenerEjecucionLaboratorio } from '../src/services/laboratorioIaService.js'

// Laboratorio IA — Etapa 2.3 en la pantalla: detalle de una ejecución INTEGRAL_5. La evaluación que se muestra es la que produce el
// evaluador existente del servidor sobre fixtures sintéticos existentes (sin IA ni red); acá sólo se comprueba cómo se presenta.

const DOC = '11111111-1111-4111-8111-111111111111'
const SOPORTE_INTEGRAL_5 = { visualizacion: false, visualizacionIntegral5: true, derivaciones: false, reverificacion: false, decisiones: false, aprendizaje: false, validacionEstructural: true }
const contratoIntegral5 = (validacionEstructural = { valida: true, errores: [] }) => ({
  version: 'LABORATORIO_IA_INTEGRAL_5', nombre: 'INTEGRAL_5', estado: 'EXPERIMENTAL', origen: 'RESPUESTA', soporte: SOPORTE_INTEGRAL_5, validacionEstructural,
})
const decodificar = (html) => html.replaceAll('&#x27;', "'").replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>')

const cargarVista = async () => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  const servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  const { default: ResultadoIntegral5 } = await servidor.ssrLoadModule('/src/components/laboratorioIa/ResultadoIntegral5.jsx')
  const { evaluarEjecucionIntegral5 } = await import('../../backend/src/services/laboratorioIaEvaluacionEconomicaService.js')
  const fixtures = await import('../../backend/tests/helpers/laboratorioIaIntegral5Sintetica.mjs')
  const renderizar = async ({ entrada = fixtures.entradaSintetica(), respuesta = fixtures.respuestaSintetica(), validacion = { valida: true, errores: [] } } = {}) => {
    const evaluacionEconomica = await evaluarEjecucionIntegral5({ entrada, respuesta, validacion })
    const resultado = { entrada, respuesta, contrato: contratoIntegral5(validacion), evaluacionEconomica }
    return { html: decodificar(renderToStaticMarkup(React.createElement(ResultadoIntegral5, { resultado }))), evaluacionEconomica, resultado }
  }
  return { renderizar, fixtures, cerrar: () => servidor.close() }
}

test('ayudas: ubican derivaciones por identificador sin reconstruirlas y rotulan estados', () => {
  assert.deepEqual(referenciaDeDerivacion('R3.cantidadFisica'), { numeroLinea: 3, claveConcepto: null, componente: 'cantidadFisica', ordenDescuento: null })
  assert.deepEqual(referenciaDeDerivacion('R10.descuento.2'), { numeroLinea: 10, claveConcepto: null, componente: 'descuento', ordenDescuento: 2 })
  assert.deepEqual(referenciaDeDerivacion('PIE.tributosGlobalesExtraidos:0'), { numeroLinea: null, claveConcepto: 'tributosGlobalesExtraidos:0', componente: null, ordenDescuento: null })
  assert.equal(referenciaDeDerivacion('cualquier cosa'), null)
  const respuesta = {
    renglones: [{ numeroLinea: 3, derivaciones: [{ componente: 'cantidadFisica', formula: 'q' }, { componente: 'descuento', ordenDescuento: 2, formula: 'd2' }, { componente: 'descuento', ordenDescuento: 1, formula: 'd1' }] }],
    pie: { derivaciones: [{ claveConcepto: 'tributosGlobalesExtraidos:0', formula: 'p' }] },
  }
  assert.equal(derivacionPorId(respuesta, 'R3.cantidadFisica').formula, 'q')
  assert.equal(derivacionPorId(respuesta, 'R3.descuento.1').formula, 'd1')
  assert.equal(derivacionPorId(respuesta, 'R3.descuento.2').formula, 'd2')
  assert.equal(derivacionPorId(respuesta, 'PIE.tributosGlobalesExtraidos:0').formula, 'p')
  assert.equal(derivacionPorId(respuesta, 'R9.cantidadFisica'), null)
  assert.equal(derivacionPorId(null, 'R3.cantidadFisica'), null)
  assert.equal(esVisorIntegral5(contratoIntegral5()), true)
  for (const contrato of [null, {}, { soporte: { visualizacion: true } }, { soporte: { visualizacionIntegral5: 'true' } }]) assert.equal(esVisorIntegral5(contrato), false)
  assert.deepEqual(['APLICADA', 'EXACTO', 'PENDIENTE', 'CONTRADICCION', 'DIFERENCIA', 'POR_REDONDEO', 'PRECISION_INTERMEDIA', 'NO_COMPARABLE', 'XYZ'].map(varianteDeEstado),
    ['success', 'success', 'warning', 'danger', 'danger', 'info', 'success', 'warning', 'default'])
  // El redondeo admitido no se presenta como discrepancia.
  assert.deepEqual(['EXACTO', 'PRECISION_INTERMEDIA', 'POR_REDONDEO', 'DIFERENCIA', 'NO_COMPARABLE'].map(etiquetaComparacion),
    ['Coincide', 'Coincide (precisión intermedia)', 'Redondeo admitido', 'Discrepancia', 'No comparable'])
  assert.equal(etiquetaDestino('cantidadFisica'), 'Cantidad física')
  assert.equal(etiquetaDestino('descuento.2'), 'Descuento 2')
  assert.equal(AVISO_VERIFICACION_SES, 'Verificación SES; pendiente de confirmación del operador')
})

test('cliente: la ejecución conserva la evaluación económica que informa el servidor; sin ella queda null', async () => {
  const anterior = globalThis.fetch
  try {
    const base = { ok: true, ejecucionId: 'e1', estadoEjecucion: 'COMPLETADA', creadaEn: 'x', entrada: {}, ejecucion: null, validacion: { valida: true, errores: [] }, respuesta: {}, contrato: contratoIntegral5() }
    globalThis.fetch = async () => new Response(JSON.stringify({ ...base, evaluacionEconomica: { evaluada: true, casos: [] } }), { status: 200 })
    assert.deepEqual((await obtenerEjecucionLaboratorio(DOC, 'e1')).evaluacionEconomica, { evaluada: true, casos: [] })
    globalThis.fetch = async () => new Response(JSON.stringify(base), { status: 200 })
    assert.equal((await obtenerEjecucionLaboratorio(DOC, 'e1')).evaluacionEconomica, null)
  } finally {
    globalThis.fetch = anterior
  }
})

test('vista: aviso de verificación, resumen global y detalle por renglón con evidencia, artículo SES, presentación y valores de la IA', async () => {
  const { renderizar, cerrar } = await cargarVista()
  try {
    const { html, evaluacionEconomica } = await renderizar()
    assert.match(html, /Verificación SES; pendiente de confirmación del operador/)
    // Resumen global.
    for (const rotulo of ['Validación estructural', 'Ejecución de fórmulas', 'Condiciones', 'Selección', 'Declarado por la IA vs calculado por SES', 'Conciliación documental y fiscal', 'Conversión por PackVenta y conciliación en magnitudes SES']) {
      assert.ok(html.includes(`<strong>${rotulo}:</strong>`), rotulo)
    }
    assert.match(html, /9 evaluadas · 9 exactas · 0 con diferencia · 0 no reproducibles/)
    assert.match(html, /9 declaradas · 9 ejecutables/)
    assert.match(html, /9 correctas · 0 contradicciones · 0 pendientes/)
    assert.match(html, /Coincide 9/)
    assert.match(html, /3 de 3 renglones convertidos · PackVenta null tratado como 1 en 1/)
    // Un renglón por cada renglón del documento, con su evidencia, artículo y presentación confirmada.
    for (const numero of [1, 2, 3]) assert.ok(html.includes(`data-renglon="${numero}"`), `renglón ${numero}`)
    assert.match(html, /Renglón 1 · ARTICULO SINTETICO 1 · SES 101 \(ART 1\) · PACK ×6/)
    assert.match(html, /Renglón 3 · ARTICULO SINTETICO 3 · SES 103 \(ART 3\) · UNIDAD/)
    assert.match(html, /Evidencia documental/)
    assert.match(html, /CODIGO: A1 · CANTIDAD: 2 · DESCRIPCION: ARTICULO SINTETICO 1 · PRECIO: 60.00 · TOTAL: 120.00/)
    assert.match(html, /Artículo SES y presentación confirmada/)
    assert.match(html, /PackVenta del maestro Desconocido · Presentación PACK, 6 unidades por pack \(confirmada por el operador\)/)
    assert.match(html, /<h5 class="font-semibold">Valores declarados por la IA<\/h5>/)
    assert.match(html, /Cantidad física: <span class="font-mono">12<\/span> \(DETERMINADO\)/)
    assert.equal(evaluacionEconomica.evaluada, true)
  } finally { await cerrar() }
})

test('vista: fórmulas y condiciones originales, fórmula seleccionada y alternativas descartadas', async () => {
  const { renderizar, cerrar } = await cargarVista()
  try {
    const { html } = await renderizar()
    // Texto original de la IA, sin reescribir (la fórmula de PACK de R1 y su condición).
    assert.match(html, /Fórmula: <code>q \* u<\/code>/)
    assert.match(html, /<code>m === 'PACK' &amp;&amp; u !== null &amp;&amp; u &gt; 0<\/code>|<code>m === 'PACK' && u !== null && u > 0<\/code>/)
    assert.match(html, /Fórmula seleccionada <code>R1.cantidadFisica<\/code>/)
    assert.match(html, /Datos de la condición/)
    assert.match(html, /<code>m<\/code> · PRESENTACION_CONFIRMADA|<code>m<\/code> · DATO_MAESTRO_SES/)
    // Alternativas descartadas: en R1 la fórmula por unidad (R3) tiene la condición FALSA.
    assert.match(html, /Alternativa <code>R3.cantidadFisica<\/code>: condición/)
    assert.match(html, /\(descartada\)/)
    assert.match(html, /Fórmula aplicada y alternativas \(3\)/)
  } finally { await cerrar() }
})

test('vista: valores declarados, calculados por SES y magnitudes SES (post conversión) se rotulan por separado, con la regla de PackVenta', async () => {
  const { renderizar, cerrar, fixtures } = await cargarVista()
  try {
    const filas = [[1, 'PACK', 6, '2', '60.00', '120.00', null], [2, 'PACK', 12, '1', '144.00', '144.00', '6'], [3, 'UNIDAD', null, '5', '3.50', '17.50', '1']]
    const { html } = await renderizar({ entrada: fixtures.entradaSintetica(filas), respuesta: fixtures.respuestaSintetica(undefined, filas) })
    assert.match(html, /Conversión por PackVenta a magnitudes SES/)
    assert.match(html, /Valores físicos calculados por SES \(antes de convertir\): cantidad física 12 · costo unitario físico 10/)
    assert.match(html, /PackVenta del maestro Desconocido → efectivo 1 \(null tratado como 1, regla de SES\)/)
    assert.match(html, /PackVenta del maestro 6 → efectivo 6/)
    assert.match(html, /Magnitudes SES \(después de aplicar PackVenta\): cantidad SES <span class="font-mono">2<\/span>[\s\S]*?costo unitario SES <span class="font-mono">72<\/span>/, 'R2: 12 físicas / 6 = 2 en SES; 12 × 6 = 72')
    assert.match(html, /Conciliación en magnitudes SES \(cantidad SES × costo SES contra el neto informado por la IA\): [\s\S]*?CONCILIA[\s\S]*?recalculado 120 · informado 120 · diferencia 0/)
    // «magnitud SES» queda reservada para lo posterior a la conversión; los importes declarados no se rotulan como magnitudes físicas.
    assert.doesNotMatch(html, /magnitudes físicas\)|Calculado por SES \(magnitudes|Resultado SES|Valor IA/)
    assert.match(html, /Calculado por SES \(fórmulas de la IA\)<\/th><th class="px-2">Declarado por la IA/)
    const antesDeConvertir = html.slice(0, html.indexOf('Conversión por PackVenta a magnitudes SES'))
    assert.doesNotMatch(antesDeConvertir.replace(/Conversión por PackVenta y conciliación en magnitudes SES/, ''), /magnitudes? SES|cantidad SES|costo SES/, 'antes de la conversión no se habla de magnitudes SES')
  } finally { await cerrar() }
})

test('vista: coincidencias, discrepancias, pendientes y contradicciones se diferencian', async () => {
  const { renderizar, cerrar, fixtures } = await cargarVista()
  try {
    const coherente = (await renderizar()).html
    assert.match(coherente, />Coincide</)
    for (const rotulo of ['Discrepancia', 'Redondeo admitido', 'CONTRADICCION', 'PENDIENTE']) assert.doesNotMatch(coherente, new RegExp(`>${rotulo}<`), rotulo)

    const discrepancia = (await renderizar({ respuesta: fixtures.respuestaSintetica((r) => { r.renglones[0].cantidadFisica = fixtures.componente('99') }) })).html
    assert.match(discrepancia, />Discrepancia</)
    assert.match(discrepancia, /dif\. -87 \(tolerancia 0\.5\)/)
    assert.match(discrepancia, /discrepancias: R1 cantidadFisica/)
    assert.match(discrepancia, /<span class="font-mono">99<\/span> \(DETERMINADO\)/, 'el valor declarado por la IA no se reemplaza')

    const solapada = fixtures.respuestaSintetica((r) => {
      const cantidad = r.renglones[2].derivaciones[0]
      cantidad.condicionJs = 'q !== null'
      cantidad.datosCondicion = [fixtures.dato('q', 'COLUMNA_DOCUMENTAL', { ordenColumna: 2 }, 'NUMERO')]
    })
    const contradiccion = (await renderizar({ respuesta: solapada })).html
    assert.match(contradiccion, />CONTRADICCION</)
    assert.match(contradiccion, /2 contradicciones/)
    assert.match(contradiccion, /Ninguna fórmula quedó seleccionada \(CONTRADICCION\)/)

    const sinPresentacion = fixtures.entradaSintetica()
    sinPresentacion.confirmadoPorOperador.renglones[0] = { numeroLinea: 1, articuloSesId: 101, modoFacturacion: null, unidadesPorPackConfirmadas: null }
    const pendiente = (await renderizar({ entrada: sinPresentacion })).html
    assert.match(pendiente, />PENDIENTE</)
    assert.match(pendiente, /NO_CONVERTIBLE/)
    assert.match(pendiente, /Ninguna fórmula quedó seleccionada \(PENDIENTE\)/)
  } finally { await cerrar() }
})

test('vista: comprobaciones documentales por renglón y resultado cuando no hay evaluación', async () => {
  const { renderizar, cerrar, fixtures } = await cargarVista()
  try {
    const { html } = await renderizar()
    assert.match(html, /Comprobaciones documentales \(\d+\)/)
    assert.match(html, /<strong>NETO_DESDE_COSTO<\/strong>: Neto de línea = Cantidad SES × precio de costo unitario SES/)
    const invalida = await renderizar({ respuesta: fixtures.respuestaSintetica((r) => { r.renglones[0].numeroLinea = 'uno' }), validacion: { valida: false, errores: ['/renglones/0/numeroLinea must be integer'] } })
    assert.match(invalida.html, /La respuesta no cumple la estructura del contrato INTEGRAL_5: no se ejecuta ninguna fórmula\./)
    assert.match(invalida.html, /\/renglones\/0\/numeroLinea must be integer/)
    assert.doesNotMatch(invalida.html, /data-renglon=/, 'sin evaluación no se muestran resultados')
    assert.match(invalida.html, /Verificación SES; pendiente de confirmación del operador/)
  } finally { await cerrar() }
})

test('vista: sin controles de confirmación y sin el visor económico de INTEGRAL_3', async () => {
  const { renderizar, cerrar } = await cargarVista()
  try {
    const { html } = await renderizar()
    assert.doesNotMatch(html, /<button|<input|<select|<textarea|type="checkbox"|type="radio"/i)
    assert.doesNotMatch(html, /Confirmar|Aceptar|Corregir|Guardar|Reverificar/)
    const fuente = (await readFile(new URL('../src/components/laboratorioIa/ResultadoIntegral5.jsx', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '')
    assert.doesNotMatch(fuente, /ResultadoInterpretacion|laboratorioIaInterpretacion|onClick|onChange|method:|fetch\(|eval\(|new Function/)
  } finally { await cerrar() }
})

test('resumen y comparaciones se leen de lo que informó el servidor, sin recalcular', async () => {
  const { renderizar, cerrar, fixtures } = await cargarVista()
  try {
    const { evaluacionEconomica } = await renderizar({ respuesta: fixtures.respuestaSintetica((r) => { r.renglones[0].cantidadFisica = fixtures.componente('99') }) })
    const resumen = resumenGlobal(evaluacionEconomica, { valida: true, errores: [] })
    assert.deepEqual(resumen.comparaciones, { DIFERENCIA: 1, EXACTO: 8 })
    assert.deepEqual(resumen.discrepancias.map(({ ambito, destino }) => `${ambito}.${destino}`), ['R1.cantidadFisica'])
    assert.equal(resumen.conversion.convertidos, 3)
    assert.equal(casosDeRenglon(evaluacionEconomica, 1).length, 3)
    assert.equal(comparacionDe(evaluacionEconomica, casosDeRenglon(evaluacionEconomica, 1)[0]).resultado, 'DIFERENCIA')
  } finally { await cerrar() }
})

test('vista: redondeo admitido (100 / 6 declarado como 16.67) no se presenta como discrepancia', async () => {
  const { renderizar, cerrar, fixtures } = await cargarVista()
  try {
    const dividida = fixtures.respuestaSintetica((r) => {
      const cantidad = r.renglones[2].derivaciones[0]
      cantidad.formula = 'a / b'
      cantidad.operandos = [fixtures.operando('a', 'CONSTANTE', {}, 'FACTOR', '100'), fixtures.operando('b', 'CONSTANTE', {}, 'FACTOR', '6')]
      r.renglones[2].cantidadFisica = fixtures.componente('16.67')
    })
    const { html, evaluacionEconomica } = await renderizar({ respuesta: dividida })
    assert.equal(comparacionDe(evaluacionEconomica, casosDeRenglon(evaluacionEconomica, 3)[0]).resultado, 'POR_REDONDEO')
    assert.match(html, />Redondeo admitido</)
    assert.match(html, /redondeo admitido: R3 cantidadFisica/)
    assert.doesNotMatch(html, />Discrepancia</)
    assert.doesNotMatch(html, /discrepancias: /)
    const resumen = resumenGlobal(evaluacionEconomica, { valida: true, errores: [] })
    assert.deepEqual([resumen.discrepancias.length, resumen.redondeos.length], [0, 1])
  } finally { await cerrar() }
})

test('vista: el pie muestra fórmula original, condicionJs, datos, alternativas, resultado ejecutado, valor de la IA y la comparación', async () => {
  const { renderizar, cerrar } = await cargarVista()
  try {
    const { entradaConPie, respuestaConPie } = await import('../../backend/tests/helpers/laboratorioIaIntegral5Pie.mjs')
    const { html, evaluacionEconomica } = await renderizar({ entrada: entradaConPie(), respuesta: respuestaConPie() })
    const pie = html.slice(html.indexOf('data-pie'))
    assert.match(pie, /Pie del documento \(2 destinos\)/)
    for (const clave of ['tributosGlobalesExtraidos:0', 'tributosGlobalesExtraidos:1']) {
      assert.ok(pie.includes('data-destino="PIE.PIE.' + clave + '"') || pie.includes('PIE.' + clave), clave)
      assert.match(pie, new RegExp('Fórmula seleccionada <code>PIE\\.' + clave + '</code>'))
    }
    // Fórmulas originales de la IA, sin reescribir.
    assert.match(pie, /Fórmula: <code>IMP_INT_PIE<\/code>/)
    assert.match(pie, /Fórmula: <code>redondear\(SUBTOTAL \* ALICUOTA \/ CIEN, 2\)<\/code>/)
    // Condiciones originales y sus datos.
    assert.match(pie, /Condición \(<code>condicionJs<\/code>\): <code>c !== null<\/code>/)
    assert.match(pie, /Condición \(<code>condicionJs<\/code>\): <code>s !== null<\/code>/)
    assert.match(pie, /Datos de la condición/)
    assert.match(pie, /<code>c<\/code> · CONCEPTO_PIE/)
    assert.match(pie, /<code>s<\/code> · APARICION_PIE/)
    // Operandos, resultado ejecutado, valor declarado por la IA y la comparación.
    assert.match(pie, /<code>SUBTOTAL<\/code> · APARICION_PIE · IMPORTE_PIE = 281\.50/)
    const casos = evaluacionEconomica.casos.filter(({ ambito }) => ambito === 'PIE')
    assert.deepEqual(casos.map(({ valor, valorDeclaradoIa }) => [valor, valorDeclaradoIa]), [['2100', '2100.00'], ['28.15', '28.15']])
    assert.match(pie, /<span class="font-mono">2100<\/span>|<td class="px-2 py-1 font-mono">2100<\/td>/)
    assert.match(pie, /<td class="px-2 py-1 font-mono">28\.15<\/td>/)
    assert.match(pie, />Coincide</)
    assert.match(pie, /Calculado por SES \(fórmulas de la IA\)/)
    assert.match(pie, /Fórmula aplicada y alternativas \(1\)/)
  } finally { await cerrar() }
})

test('vista: comparación por redondeo admitido en el pie', async () => {
  const { renderizar, cerrar } = await cargarVista()
  try {
    const { entradaConPie, respuestaConPie } = await import('../../backend/tests/helpers/laboratorioIaIntegral5Pie.mjs')
    // La IA declara 28.2 para la percepción que la fórmula da como 28.15: dentro de media unidad del último decimal declarado.
    const { html } = await renderizar({ entrada: entradaConPie(), respuesta: respuestaConPie({ percepcionDeclarada: '28.2' }) })
    const pie = html.slice(html.indexOf('data-pie'))
    assert.match(pie, />Redondeo admitido</)
    assert.match(pie, />Coincide</)
    assert.doesNotMatch(pie, />Discrepancia</)
  } finally { await cerrar() }
})
