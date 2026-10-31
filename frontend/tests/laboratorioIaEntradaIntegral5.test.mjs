import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { obtenerEntradaIntegral5Laboratorio } from '../src/services/laboratorioIaService.js'

// Laboratorio IA — Paso 2.1 en la pantalla: estado de preparación y JSON de LABORATORIO_IA_ENTRADA_2 (respuestas simuladas).

const DOC = '11111111-1111-4111-8111-111111111111'
const ENTRADA = { version: 'LABORATORIO_IA_ENTRADA_2', confirmadoPorOperador: { renglones: [{ numeroLinea: 2, articuloSesId: 7703, modoFacturacion: 'PACK', unidadesPorPackConfirmadas: 6 }] } }

test('cliente: un GET sin cuerpo (nada del navegador interviene) y validación de la respuesta', async () => {
  const anterior = globalThis.fetch
  const solicitudes = []
  const responder = (cuerpo, status = 200) => async (url, opciones = {}) => {
    solicitudes.push([String(url).replace(/^.*\/api/, ''), opciones.method ?? 'GET', opciones.body ?? null])
    return new Response(JSON.stringify(cuerpo), { status })
  }
  try {
    globalThis.fetch = responder({ ok: true, version: 'LABORATORIO_IA_ENTRADA_2', preparada: true, entrada: ENTRADA, requeridos: 5, confirmados: 5, problemas: [], advertencias: [] })
    const lista = await obtenerEntradaIntegral5Laboratorio(DOC)
    assert.deepEqual([lista.preparada, lista.entrada, lista.requeridos, lista.confirmados], [true, ENTRADA, 5, 5])
    assert.deepEqual(solicitudes, [[`/laboratorio-ia/documentos/${DOC}/entrada-integral-5`, 'GET', null]])

    globalThis.fetch = responder({ ok: true, preparada: false, entrada: ENTRADA, requeridos: 5, confirmados: 4, problemas: [{ numeroLinea: 3, codigo: 'MATCHING_PENDIENTE', mensaje: 'x' }] })
    const noLista = await obtenerEntradaIntegral5Laboratorio(DOC)
    assert.equal(noLista.entrada, null, 'una entrada no preparada nunca se muestra, aunque el servidor la enviara')
    assert.equal(noLista.problemas.length, 1)
    assert.deepEqual(noLista.advertencias, [])

    globalThis.fetch = responder({ ok: true, preparada: true, entrada: null, problemas: [] })
    await assert.rejects(obtenerEntradaIntegral5Laboratorio(DOC), /no es válida/)
    globalThis.fetch = responder({ ok: true, preparada: 'si' })
    await assert.rejects(obtenerEntradaIntegral5Laboratorio(DOC), /no es válida/)
    globalThis.fetch = responder({ ok: false, error: 'El laboratorio sólo interpreta documentos con OCR V2' }, 422)
    await assert.rejects(obtenerEntradaIntegral5Laboratorio(DOC), /OCR V2/)
  } finally {
    globalThis.fetch = anterior
  }
})

test('pantalla: renglones pendientes con su motivo, sin JSON; con la entrada lista, «Ver JSON INTEGRAL_5»; «Nueva consulta» intacta', async () => {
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
    const { default: EntradaIntegral5, ResultadoEntradaIntegral5 } = await servidor.ssrLoadModule('/src/components/laboratorioIa/EntradaIntegral5.jsx')
    const render = (resultado, verJson = false) => renderToStaticMarkup(React.createElement(ResultadoEntradaIntegral5, { resultado, verJson, onVerJson() {} }))

    const inicial = renderToStaticMarkup(React.createElement(EntradaIntegral5, { documentoId: DOC }))
    assert.match(inicial, /LABORATORIO_IA_ENTRADA_2/)
    assert.match(inicial, /Consultar entrada INTEGRAL_5/)
    assert.match(inicial, /no consulta a la IA/)
    assert.doesNotMatch(inicial, /Entrada preparada|Entrada no preparada/, 'no consulta nada hasta que el operador lo pide')

    const pendiente = render({
      preparada: false, entrada: null, requeridos: 5, confirmados: 3, advertencias: [],
      problemas: [
        { numeroLinea: 3, codigo: 'MATCHING_PENDIENTE', mensaje: 'El renglón no tiene artículo SES confirmado.' },
        { numeroLinea: 4, codigo: 'CONFIRMACION_INVALIDADA', mensaje: 'La confirmación anterior se invalidó (se cambió el artículo SES): hay que confirmar la presentación de nuevo.' },
      ],
    })
    assert.match(pendiente, /Entrada no preparada/)
    assert.match(pendiente, /3 de 5 renglones con confirmación vigente/)
    assert.match(pendiente, /No se arma una entrada parcial/)
    assert.match(pendiente, /Renglón 3<\/strong> · MATCHING_PENDIENTE: El renglón no tiene artículo SES confirmado/)
    assert.match(pendiente, /Renglón 4<\/strong> · CONFIRMACION_INVALIDADA/)
    assert.doesNotMatch(pendiente, /Ver JSON INTEGRAL_5|<pre/)

    const identidad = render({ preparada: false, entrada: null, requeridos: null, confirmados: 0, advertencias: [], problemas: [{ numeroLinea: null, codigo: 'IDENTIDAD_DOCUMENTAL_INCOMPATIBLE', mensaje: 'Las confirmaciones guardadas pertenecen a otro documento o a otro PDF' }] })
    assert.match(identidad, /Documento<\/strong> · IDENTIDAD_DOCUMENTAL_INCOMPATIBLE/)

    const lista = { preparada: true, entrada: ENTRADA, requeridos: 5, confirmados: 5, problemas: [], advertencias: [{ numeroLinea: 2, codigo: 'MAESTRO_NO_DISPONIBLE', mensaje: 'No se pudieron leer los datos maestros del artículo SES.' }] }
    const cerrada = render(lista)
    assert.match(cerrada, /Entrada preparada/)
    assert.match(cerrada, /Ver JSON INTEGRAL_5/)
    assert.match(cerrada, /Renglón 2: No se pudieron leer los datos maestros/)
    assert.doesNotMatch(cerrada, /<pre/)
    const abierta = render(lista, true)
    assert.match(abierta, /Ocultar JSON INTEGRAL_5/)
    assert.match(abierta, /<pre[^>]*>[\s\S]*LABORATORIO_IA_ENTRADA_2[\s\S]*unidadesPorPackConfirmadas/)
  } finally {
    await servidor.close()
  }
})

test('sección D: el botón «Ver JSON para la IA» y «Nueva consulta a la IA» siguen con la entrada y el contrato activos', async () => {
  const fuente = await readFile(new URL('../src/components/laboratorioIa/InterpretacionIntegralIa.jsx', import.meta.url), 'utf8')
  assert.ok(fuente.includes("import EntradaIntegral5 from './EntradaIntegral5'"))
  assert.ok(fuente.includes('<EntradaIntegral5 documentoId={documentoId} />'))
  // La entrada actual (matching enviado por el navegador) y la consulta real no cambian.
  assert.ok(fuente.includes('setEntrada(await obtenerEntradaIntegral(documentoId, consulta))'))
  assert.ok(fuente.includes('Ver JSON para la IA'))
  assert.ok(fuente.includes('Nueva consulta a la IA'))
  assert.ok(fuente.includes('interpretarIntegral(documentoId, consulta)'))
  assert.doesNotMatch(fuente, /entrada-integral-5|obtenerEntradaIntegral5Laboratorio/, 'la consulta real no usa la entrada INTEGRAL_5')
  const componente = await readFile(new URL('../src/components/laboratorioIa/EntradaIntegral5.jsx', import.meta.url), 'utf8')
  // El único servicio que usa es la lectura de la entrada INTEGRAL_5: no consulta a la IA ni envía o guarda matching o presentaciones.
  const codigo = componente.replace(/^\s*\/\/.*$/gm, '')
  assert.deepEqual([...codigo.matchAll(/import \{ (\w+) \} from '\.\.\/\.\.\/services\//g)].map(([, nombre]) => nombre), ['obtenerEntradaIntegral5Laboratorio'])
  assert.doesNotMatch(codigo, /interpretarIntegral|method:|guardarPresentacion|obtenerEntradaIntegral\b|correcciones/)
})
