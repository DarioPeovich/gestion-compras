import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { contratoSoporta, etiquetaContrato } from '../src/components/laboratorioIa/laboratorioIaInterpretacion.js'
import { obtenerEjecucionLaboratorio } from '../src/services/laboratorioIaService.js'

// Laboratorio IA — Etapa 2.2 en la pantalla: reconocer el contrato de cada ejecución guardada (respuestas simuladas).

const DOC = '11111111-1111-4111-8111-111111111111'
const soporteCompleto = { visualizacion: true, derivaciones: true, reverificacion: true, decisiones: true, validacionEstructural: true }
const contrato3 = { version: 'LABORATORIO_IA_INTEGRAL_3', nombre: 'INTEGRAL_3', estado: 'ACTIVO', soporte: soporteCompleto }
const contrato5 = {
  version: 'LABORATORIO_IA_INTEGRAL_5', nombre: 'INTEGRAL_5', estado: 'EXPERIMENTAL', origen: 'RESPUESTA',
  soporte: { visualizacion: false, derivaciones: false, reverificacion: false, decisiones: false, validacionEstructural: true },
  validacionEstructural: { valida: false, errores: ['/renglones/0/numeroLinea must be integer'] },
}

test('etiquetas y capacidades: sin contrato (servidor anterior) se asume el circuito actual', () => {
  assert.equal(etiquetaContrato(contrato3), 'INTEGRAL_3 (vigente)')
  assert.equal(etiquetaContrato({ nombre: 'INTEGRAL_1', version: 'LABORATORIO_IA_INTEGRAL_1', estado: 'HISTORICO' }), 'INTEGRAL_1 (histórico)')
  assert.equal(etiquetaContrato(contrato5), 'INTEGRAL_5 (experimental)')
  assert.equal(etiquetaContrato({ version: 'LABORATORIO_IA_INTEGRAL_9', nombre: null, estado: 'NO_ADMITIDO' }), 'LABORATORIO_IA_INTEGRAL_9 (no admitido)')
  assert.equal(etiquetaContrato({ version: null, estado: 'SIN_VERSION' }), 'Sin versión')
  assert.equal(etiquetaContrato(null), 'Sin versión')
  assert.equal(contratoSoporta(null, 'visualizacion'), true)
  assert.equal(contratoSoporta(contrato3, 'reverificacion'), true)
  assert.equal(contratoSoporta(contrato5, 'visualizacion'), false)
  assert.equal(contratoSoporta(contrato5, 'validacionEstructural'), true)
})

test('cliente: la ejecución conserva el contrato que informa el servidor; sin contrato queda null', async () => {
  const anterior = globalThis.fetch
  try {
    const base = { ok: true, ejecucionId: 'e1', estadoEjecucion: 'COMPLETADA', creadaEn: 'x', entrada: {}, ejecucion: null, validacion: { valida: true, errores: [] }, respuesta: { version: 'LABORATORIO_IA_INTEGRAL_5' } }
    globalThis.fetch = async () => new Response(JSON.stringify({ ...base, contrato: contrato5 }), { status: 200 })
    const conContrato = await obtenerEjecucionLaboratorio(DOC, 'e1')
    assert.deepEqual(conContrato.contrato, contrato5)
    assert.deepEqual(conContrato.respuesta, { version: 'LABORATORIO_IA_INTEGRAL_5' }, 'la respuesta no se modifica')
    globalThis.fetch = async () => new Response(JSON.stringify(base), { status: 200 })
    assert.equal((await obtenerEjecucionLaboratorio(DOC, 'e1')).contrato, null)
  } finally {
    globalThis.fetch = anterior
  }
})

test('pantalla: INTEGRAL_5 muestra el aviso y la validación estructural; no inventa nada', async () => {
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
  try {
    const { AvisoContratoSinVisualizacion } = await servidor.ssrLoadModule('/src/components/laboratorioIa/ContratoEjecucion.jsx')
    const respuesta = { version: 'LABORATORIO_IA_INTEGRAL_5', renglones: [{ numeroLinea: 'uno' }] }
    const invalida = renderToStaticMarkup(React.createElement(AvisoContratoSinVisualizacion, { resultado: { contrato: contrato5, respuesta } }))
    assert.match(invalida, /Contrato INTEGRAL_5 \(experimental\)/)
    assert.match(invalida, /No se interpreta con el contrato vigente \(INTEGRAL_3\)/)
    assert.match(invalida, /Estructura inválida/)
    assert.match(invalida, /\/renglones\/0\/numeroLinea must be integer/)
    assert.match(invalida, /Respuesta original de la IA \(sin modificar\)/)
    assert.match(invalida, /&quot;numeroLinea&quot;: &quot;uno&quot;/, 'la respuesta se muestra tal cual, sin corregir')
    const valida = renderToStaticMarkup(React.createElement(AvisoContratoSinVisualizacion, { resultado: { contrato: { ...contrato5, validacionEstructural: { valida: true, errores: [] } }, respuesta } }))
    assert.match(valida, /Estructura válida/)
    assert.doesNotMatch(valida, /Estructura inválida/)
    const desconocido = renderToStaticMarkup(React.createElement(AvisoContratoSinVisualizacion, { resultado: { contrato: { version: 'LABORATORIO_IA_INTEGRAL_9', nombre: null, estado: 'NO_ADMITIDO', soporte: contrato5.soporte }, respuesta: null } }))
    assert.match(desconocido, /LABORATORIO_IA_INTEGRAL_9 \(no admitido\)/)
    assert.doesNotMatch(desconocido, /<pre/)
  } finally {
    await servidor.close()
  }
})

test('sección D: el visor de INTEGRAL_3 sólo se usa con contratos visualizables; reverificación y consulta actual intactas', async () => {
  const fuente = await readFile(new URL('../src/components/laboratorioIa/InterpretacionIntegralIa.jsx', import.meta.url), 'utf8')
  assert.ok(fuente.includes("{resultado && !contratoSoporta(resultado.contrato, 'visualizacion') && !esVisorIntegral5(resultado.contrato) && ("))
  assert.ok(fuente.includes('{resultado && esVisorIntegral5(resultado.contrato) && <ResultadoIntegral5 resultado={resultado} />}'))
  assert.ok(fuente.includes("{resultado?.ejecucion && resultado.validacion && contratoSoporta(resultado.contrato, 'visualizacion') && ("))
  assert.ok(fuente.includes("resultado.validacion?.valida === true && contratoSoporta(resultado.contrato, 'reverificacion') && ("))
  assert.ok(fuente.includes('<AvisoContratoSinVisualizacion resultado={resultado} />'))
  assert.ok(fuente.includes('Contrato: {etiquetaContrato(resultado.contrato)}.'))
  assert.ok(fuente.includes('<th className="px-3 py-2">Contrato</th>'))
  // La consulta nueva sigue siendo una sola y con el flujo existente (no hay un segundo botón de consulta IA).
  assert.equal(fuente.split('Nueva consulta a la IA').length - 1, 2, 'el botón y el título del diálogo, como antes de la etapa')
  // Etapa 2.4: la consulta pasa por el coordinador (una confirmación = un POST sin datos del navegador).
  assert.ok(fuente.includes('consultaIA.confirmar(firmaConfirmaciones)'))
  assert.doesNotMatch(fuente, /interpretarIntegral5|consultarIntegral5|interpretarIntegral\(documentoId, consulta\)/)
  const aviso = await readFile(new URL('../src/components/laboratorioIa/ContratoEjecucion.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(aviso.replace(/^\s*\/\/.*$/gm, ''), /method:|interpretarIntegral|fetch\(|eval\(|new Function|condicionJs/)
})
