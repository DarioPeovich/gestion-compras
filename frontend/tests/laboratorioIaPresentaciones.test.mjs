import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after } from 'node:test'

import {
  construirDecision, estadoPresentacion, invalidadasPorLinea, registrosPorLinea, unidadesDesdeTexto,
} from '../src/components/laboratorioIa/laboratorioIaPresentaciones.js'

// Laboratorio IA — confirmación de presentación UNIDAD / PACK en el matching. Respuestas simuladas, sin servidor real.

const DOC = '11111111-1111-4111-8111-111111111111'
const registro = (extra = {}) => ({
  numeroLinea: 2, articuloSesId: 7703, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6, estado: 'CONFIRMADO', confirmadoEn: '2026-10-30T12:00:00.000Z', ...extra,
})

let servidorRender = null
let promesaRender = null

const obtenerRenderPresentacion = () => {
  promesaRender ??= (async () => {
    const { fileURLToPath } = await import('node:url')
    const { createServer } = await import('vite')
    const { default: React } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { default: react } = await import('@vitejs/plugin-react')
    servidorRender = await createServer({
      root: fileURLToPath(new URL('../', import.meta.url)),
      configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
      server: { middlewareMode: true, hmr: false, watch: null },
      plugins: [react()],
      resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
      ssr: { external: true },
      optimizeDeps: { noDiscovery: true, include: [] },
    })
    const { default: PresentacionRenglon } = await servidorRender.ssrLoadModule('/src/components/laboratorioIa/PresentacionRenglon.jsx')
    return { React, renderToStaticMarkup, PresentacionRenglon }
  })()
  return promesaRender
}

after(async () => {
  if (servidorRender != null) await servidorRender.close()
})

test('unidades por pack: sólo enteros positivos', () => {
  assert.equal(unidadesDesdeTexto('6'), 6)
  assert.equal(unidadesDesdeTexto(' 12 '), 12)
  for (const invalido of ['', '0', '-6', '1.5', '1,5', 'seis', '6x', null, undefined, '9007199254740993']) assert.equal(unidadesDesdeTexto(invalido), null, String(invalido))
})

test('decisión: UNIDAD y PACK válidos; PACK sin cantidad válida, sin verificar o sin artículo se rechazan', () => {
  assert.deepEqual(construirDecision({ articuloId: 7703, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesTexto: '', confirmar: true }).cuerpo,
    { articuloSesId: 7703, confirmado: true, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesPorPack: null })
  assert.deepEqual(construirDecision({ articuloId: 7703, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesTexto: '12', confirmar: true }).cuerpo,
    { articuloSesId: 7703, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 12 })
  // Las unidades escritas se descartan si se elige UNIDAD: no viajan.
  assert.equal(construirDecision({ articuloId: 7703, matchingCorrecto: true, modoFacturacion: 'UNIDAD', unidadesTexto: '6', confirmar: true }).cuerpo.unidadesPorPack, null)
  for (const unidadesTexto of ['', '0', '-1', '2.5', 'x']) {
    assert.ok(construirDecision({ articuloId: 7703, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesTexto, confirmar: true }).error, `PACK ${unidadesTexto}`)
  }
  assert.match(construirDecision({ articuloId: 7703, matchingCorrecto: false, modoFacturacion: 'UNIDAD', confirmar: true }).error, /verificar/)
  assert.match(construirDecision({ articuloId: 7703, matchingCorrecto: true, modoFacturacion: null, confirmar: true }).error, /UNIDAD o PACK/)
  assert.match(construirDecision({ articuloId: null, matchingCorrecto: true, modoFacturacion: 'UNIDAD', confirmar: true }).error, /no tiene artículo SES/)
  // Un borrador parcial es válido mientras no tenga valores inválidos.
  assert.equal(construirDecision({ articuloId: 7703, matchingCorrecto: false, modoFacturacion: 'PACK', unidadesTexto: '', confirmar: false }).cuerpo.confirmado, false)
  assert.ok(construirDecision({ articuloId: 7703, matchingCorrecto: false, modoFacturacion: 'PACK', unidadesTexto: '0', confirmar: false }).error)
})

test('vigencia: la confirmación se invalida si cambia el artículo SES y no se deduce de nada más', () => {
  const vigente = estadoPresentacion(registro(), 7703)
  assert.deepEqual([vigente.estado, vigente.modoFacturacion, vigente.unidadesPorPack, vigente.advertencia], ['CONFIRMADO', 'PACK', 6, null])
  const cambiado = estadoPresentacion(registro(), 7705)
  assert.deepEqual([cambiado.estado, cambiado.modoFacturacion, cambiado.unidadesPorPack, cambiado.matchingCorrecto], ['PENDIENTE', null, null, false])
  assert.match(cambiado.advertencia, /cambió/)
  assert.equal(estadoPresentacion(registro(), null).estado, 'PENDIENTE', 'sin artículo no hay confirmación')
  assert.equal(estadoPresentacion(null, 7703).estado, 'PENDIENTE')
  assert.equal(estadoPresentacion(null, 7703).advertencia, null)
  assert.equal(estadoPresentacion(registro({ estado: 'PENDIENTE' }), 7703).estado, 'PENDIENTE', 'un borrador no cuenta como confirmada')
  assert.deepEqual(registrosPorLinea([registro(), registro({ numeroLinea: 3 })]).constructor, Object)
  assert.deepEqual(Object.keys(registrosPorLinea([registro(), registro({ numeroLinea: 3 })])), ['2', '3'])
})

test('cliente: GET para recuperar y PUT por renglón a las rutas del laboratorio; sin otras escrituras', async () => {
  const { guardarPresentacionLaboratorio, obtenerPresentacionesLaboratorio } = await import('../src/services/laboratorioIaService.js')
  const anterior = globalThis.fetch
  const solicitudes = []
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push([String(url).replace(/^.*\/api/, ''), opciones.method ?? 'GET', opciones.body ?? null])
      if ((opciones.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ ok: true, documento: { documentoId: DOC }, renglones: [registro()] }), { status: 200 })
      return new Response(JSON.stringify({ ok: true, registro: registro({ numeroLinea: 3 }), renglon: {} }), { status: 200 })
    }
    assert.deepEqual((await obtenerPresentacionesLaboratorio(DOC)).renglones, [registro()])
    const cuerpo = { articuloSesId: 7703, confirmado: true, matchingCorrecto: true, modoFacturacion: 'PACK', unidadesPorPack: 6 }
    assert.equal((await guardarPresentacionLaboratorio(DOC, 3, cuerpo)).numeroLinea, 3)
    assert.deepEqual(solicitudes, [
      [`/laboratorio-ia/documentos/${DOC}/presentaciones`, 'GET', null],
      [`/laboratorio-ia/documentos/${DOC}/presentaciones/3`, 'PUT', JSON.stringify(cuerpo)],
    ])
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'Un renglón PACK necesita unidades por pack mayores que cero' }), { status: 400 })
    await assert.rejects(guardarPresentacionLaboratorio(DOC, 3, cuerpo), /necesita unidades/)
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, renglones: 'no' }), { status: 200 })
    await assert.rejects(obtenerPresentacionesLaboratorio(DOC), /no es válida/)
  } finally {
    globalThis.fetch = anterior
  }
})

test('pantalla: el botón «Nueva Consulta IA» y la interpretación no se tocaron; la presentación no usa datos de Review ni del maestro como confirmación', async () => {
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const [pagina, componente, helpers] = await Promise.all([
    leer('../src/components/laboratorioIa/LaboratorioIaPage.jsx'),
    leer('../src/components/laboratorioIa/PresentacionRenglon.jsx'),
    leer('../src/components/laboratorioIa/laboratorioIaPresentaciones.js'),
  ])
  // Etapa 2.4: la sección D recibe la firma de las confirmaciones (no el matching como autoridad de la consulta).
  assert.match(pagina, /<InterpretacionIntegralIa\s+documentoId=\{documentoId\}\s+documento=\{contexto\.documento\}\s+matching=\{contexto\.matching\}\s+correcciones=\{correcciones\}\s+firmaConfirmaciones=\{firmaConfirmaciones\(presentaciones\.estado\)\}\s+confirmacionesPendientes=/s)
  assert.doesNotMatch(pagina, /obtenerRevision|confirmarRevision|interpretarEtapaIA|method:/)
  // PackVenta / PackCompra sólo se muestran; ningún valor inicial del formulario sale del maestro ni de la descripción.
  assert.match(componente, /Referencia del maestro SES \(no confirma nada\)/)
  // El código (sin comentarios) no lee datos maestros ni descripciones.
  assert.doesNotMatch(helpers.replace(/\/\/.*$/gm, ''), /packVenta|packCompra|descripcion/i)
  assert.doesNotMatch(componente, /useState\([^)]*(packVenta|packCompra|descripcion)/i)
})

test('pantalla: render de la presentación — referencia del maestro, advertencia por cambio de artículo, sin artículo', async () => {
  const { React, renderToStaticMarkup, PresentacionRenglon } = await obtenerRenderPresentacion()
  const render = (props) => renderToStaticMarkup(React.createElement(PresentacionRenglon, { numeroLinea: 2, onGuardar: async () => {}, ...props }))
  const maestro = { datos: { packVenta: 24, packCompra: null } }

  const confirmada = render({ articuloId: 7703, maestro, registro: registro() })
  assert.match(confirmada, /Confirmada/)
  assert.match(confirmada, /pack_cantidad 24 · pack_compra Desconocido/)
  assert.match(confirmada, /value="6"/, 'unidades por pack de lo confirmado, no del maestro')
  assert.doesNotMatch(confirmada, /cambió desde la última confirmación/)

  const invalidada = render({ articuloId: 7705, maestro, registro: registro() })
  assert.match(invalidada, /Pendiente/)
  assert.match(invalidada, /El artículo SES cambió desde la última confirmación/)
  assert.doesNotMatch(invalidada, /value="6"/)

  const sinGuardar = render({ articuloId: 7703, maestro: { datos: { packVenta: 24, packCompra: 6 } }, registro: null })
  assert.match(sinGuardar, /Pendiente/)
  assert.doesNotMatch(sinGuardar, /value="24"|value="6"/, 'el maestro no completa la presentación')
  assert.doesNotMatch(sinGuardar, /type="radio"[^>]*checked/, 'ninguna modalidad preseleccionada')

  assert.doesNotMatch(render({ articuloId: null, maestro: null, registro: null }), /Confirmar|radio/)
})

test('vigencia por evidencia: una confirmación sin huella o con evidencia cambiada no vale, aunque el artículo sea el mismo', () => {
  const vigente = estadoPresentacion(registro({ vigencia: { vigente: true, motivo: null } }), 7703)
  assert.equal(vigente.estado, 'CONFIRMADO')
  const cambiada = estadoPresentacion(registro({ vigencia: { vigente: false, motivo: 'EVIDENCIA_CAMBIADA' } }), 7703)
  assert.deepEqual([cambiada.estado, cambiada.modoFacturacion, cambiada.unidadesPorPack], ['PENDIENTE', null, null])
  assert.match(cambiada.advertencia, /evidencia documental del renglón cambió/)
  const anterior = estadoPresentacion(registro({ vigencia: { vigente: false, motivo: 'SIN_HUELLA_DE_EVIDENCIA' } }), 7703)
  assert.equal(anterior.estado, 'PENDIENTE')
  assert.match(anterior.advertencia, /anterior al control de la evidencia/)
  assert.equal(estadoPresentacion(registro({ vigencia: { vigente: false, motivo: 'OTRO' } }), 7703).estado, 'PENDIENTE')
})

test('historial: las confirmaciones invalidadas se agrupan por línea y no cuentan como vigentes', () => {
  const historial = [
    registro({ numeroLinea: 2, invalidadaEn: '2026-10-30T12:00:01.000Z' }),
    registro({ numeroLinea: 3, invalidadaEn: '2026-10-30T12:00:02.000Z' }),
    registro({ numeroLinea: 2, articuloSesId: 7705, invalidadaEn: '2026-10-30T12:00:03.000Z' }),
  ]
  const porLinea = invalidadasPorLinea(historial)
  assert.deepEqual(Object.keys(porLinea), ['2', '3'])
  assert.deepEqual(porLinea[2].map((item) => item.articuloSesId), [7703, 7705])
  assert.deepEqual(invalidadasPorLinea(undefined), {})
  // Secuencia A → B → A: el servidor ya no devuelve la confirmación en los registros; sin registro el renglón está pendiente.
  assert.equal(estadoPresentacion(null, 7703).estado, 'PENDIENTE')
})

test('cliente: el cambio de artículo viaja por POST y las invalidadas llegan con las presentaciones', async () => {
  const { obtenerPresentacionesLaboratorio, registrarCambioArticuloLaboratorio } = await import('../src/services/laboratorioIaService.js')
  const anterior = globalThis.fetch
  const solicitudes = []
  try {
    globalThis.fetch = async (url, opciones = {}) => {
      solicitudes.push([String(url).replace(/^.*\/api/, ''), opciones.method ?? 'GET', opciones.body ?? null])
      if ((opciones.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ ok: true, renglones: [], invalidadas: [registro({ invalidadaEn: 'x' })] }), { status: 200 })
      return new Response(JSON.stringify({ ok: true, invalidada: true, invalidadas: [registro({ invalidadaEn: 'x' })] }), { status: 200 })
    }
    assert.equal((await obtenerPresentacionesLaboratorio(DOC)).invalidadas.length, 1)
    assert.deepEqual(await registrarCambioArticuloLaboratorio(DOC, 2, 7705), { invalidada: true, invalidadas: [registro({ invalidadaEn: 'x' })] })
    await registrarCambioArticuloLaboratorio(DOC, 2, null)
    assert.deepEqual(solicitudes.slice(1), [
      [`/laboratorio-ia/documentos/${DOC}/presentaciones/2/cambio-articulo`, 'POST', JSON.stringify({ articuloSesId: 7705 })],
      [`/laboratorio-ia/documentos/${DOC}/presentaciones/2/cambio-articulo`, 'POST', JSON.stringify({ articuloSesId: null })],
    ])
    globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, renglones: [] }), { status: 200 })
    assert.deepEqual((await obtenerPresentacionesLaboratorio(DOC)).invalidadas, [], 'sin historial en la respuesta: lista vacía')
  } finally {
    globalThis.fetch = anterior
  }
})

test('pantalla: informa el cambio de artículo al servidor al corregir y al deshacer, y muestra el historial invalidado', async () => {
  const pagina = await readFile(new URL('../src/components/laboratorioIa/LaboratorioIaPage.jsx', import.meta.url), 'utf8')
  // El matching local sólo cambia cuando el servidor confirmó: se pasa como callback de cambiarArticulo y no se aplica antes.
  assert.ok(pagina.includes('presentaciones.cambiarArticulo(numeroLinea, articulo.articuloId, () => setCorrecciones((actual) => corregirMatchingLocal('))
  assert.ok(pagina.includes('?.articuloId ?? null, () => setCorrecciones((actual) => descartarCorreccionLocal('))
  assert.doesNotMatch(pagina, /onCorregir=\{\(numeroLinea, articulo\) => \{\s*setCorrecciones/)
  // Los controles de matching del renglón se deshabilitan mientras hay una mutación pendiente.
  assert.equal(pagina.split('disabled={linea.bloqueado}').length - 1, 2)
  assert.ok(pagina.includes('corrigiendo === renglon.numeroLinea && !linea.bloqueado'))

  const { React, renderToStaticMarkup, PresentacionRenglon } = await obtenerRenderPresentacion()
  const historial = [registro({ invalidadaEn: '2026-10-30T12:00:01.000Z', motivoInvalidacion: 'ARTICULO_CAMBIADO', articuloSesIdNuevo: 7705 })]
  const html = renderToStaticMarkup(React.createElement(PresentacionRenglon, { numeroLinea: 2, articuloId: 7703, maestro: null, registro: null, invalidadas: historial, onGuardar: async () => {} }))
  assert.match(html, /Confirmaciones invalidadas \(1\)/)
  assert.match(html, /PACK x 6 · artículo 7703 · cambió el artículo/)
  assert.match(html, /Pendiente/, 'volver al artículo original no reactiva la confirmación')
  assert.doesNotMatch(html, /Confirmada/)
  const sinHistorial = renderToStaticMarkup(React.createElement(PresentacionRenglon, { numeroLinea: 2, articuloId: 7703, maestro: null, registro: null, onGuardar: async () => {} }))
  assert.doesNotMatch(sinHistorial, /invalidadas/)
})

test('pantalla: con una mutación pendiente los controles del renglón se deshabilitan; con estado desconocido no se muestra ninguna confirmación', async () => {
  const { React, renderToStaticMarkup, PresentacionRenglon } = await obtenerRenderPresentacion()
  const render = (props) => renderToStaticMarkup(React.createElement(PresentacionRenglon, { numeroLinea: 2, articuloId: 7703, maestro: null, registro: registro({ vigencia: { vigente: true, motivo: null } }), onGuardar() {}, ...props }))

  const libre = render({})
  assert.match(libre, /Confirmada/)
  assert.doesNotMatch(libre, / disabled=""/)

  const ocupado = render({ bloqueado: true })
  assert.match(ocupado, /Sincronizando con el servidor/)
  const deshabilitados = ocupado.match(/ disabled=""/g) ?? []
  assert.ok(deshabilitados.length >= 5, 'casilla, modalidades, unidades y botones')
  assert.match(ocupado, /<button[^>]* disabled=""[^>]*>Confirmar/)

  const desconocido = render({ bloqueado: true, desconocido: true, errorSincronizacion: 'No se pudo verificar el estado real de este renglón con el servidor.' })
  assert.match(desconocido, /Estado desconocido/)
  assert.match(desconocido, /No se pudo verificar el estado real/)
  assert.doesNotMatch(desconocido, /Confirmada|PACK|type="radio"|Guardar borrador/, 'ninguna confirmación se presenta como vigente')
  assert.match(desconocido, /Reintentar/)
})
