import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { validarEntradaRenglon } from '../../backend/scripts/experimentos/matchingPresentacionesIntegral5.js'
import {
  articuloDesdeCandidato, borradorPackDesdeRegistro, construirGuardadoLabo2, etiquetaPack, packCanonicoLabo2,
} from '../src/components/labo2/labo2Estado.js'
import { consultarLabo2, evaluarEjecucionLabo2, listarEjecucionesLabo2, obtenerFuenteHidratacionLabo2, prepararLabo2 } from '../src/services/laboratorio2Service.js'

// Laboratorio 2 (frontend): acceso desde Documentos de Compras, matching + Pack Compra por renglón y llamadas al servidor.
// Sin red real ni IA.

const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')

test('acceso: el botón habitual de la bandeja usa rutaRegistroDocumento; las rutas históricas siguen declaradas', async () => {
  const pagina = await leer('../src/components/documentos/DocumentosComprasPage.jsx')
  assert.match(pagina, /import \{ resolverRutaDocumento \} from '\.\.\/labo2\/rutaRegistroDocumento\.js'/)
  assert.equal((pagina.match(/continuarDocumento\(documento\)/g) ?? []).length, 1, 'un único botón «Continuar»')
  assert.match(pagina, />Datos extraídos</)
  assert.doesNotMatch(pagina, /Listo para registrar|Pendiente de completar en ingreso|Registrar en Compras|Completar ingreso/)
  // Review V2 es una alternativa voluntaria; el ingreso nunca se abre salteando la resolución.
  assert.doesNotMatch(pagina, /navigate\(`\/documentos-compras\/\$\{documento\.id\}\/ingresar`\)/)
  for (const existente of ['\'Continuar\'', 'Ver\\b', 'Eliminar', 'Laboratorio IA']) assert.match(pagina, new RegExp(existente))
  const router = await leer('../src/router/AppRouter.jsx')
  assert.match(router, /path="\/documentos-compras\/:documentoId\/labo-2"/)
  assert.match(router, /<Labo2Page \/>/)
  assert.match(router, /path="\/documentos-compras\/:documentoId\/labo-2\/review"/)
  assert.match(router, /path="\/documentos-compras\/:documentoId\/labo-2\/ingreso"/)
  // La URL directa del Ingreso experimental no abre la pantalla: redirige al Review (componente histórico conservado, sin ruta).
  assert.match(router, /<RedirigirIngresoLabo2 \/>/)
  assert.doesNotMatch(router, /<IngresoLabo2ComprobantePage \/>/)
  assert.match(router, /path="\/documentos-compras\/:documentoId\/laboratorio-ia"/)
  assert.match(router, /path="\/documentos-compras\/:documentoId\/revisar"/, 'el Wizard V2 sigue disponible')
})

test('la pantalla compila con sus dependencias reales (carga del módulo con Vite SSR)', async () => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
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
    const { default: Labo2Page } = await servidor.ssrLoadModule('/src/components/labo2/Labo2Page.jsx')
    assert.equal(typeof Labo2Page, 'function')
  } finally {
    await servidor.close()
  }
})

test('Pack Compra por renglón: Unidades = 1, Pack exige unidades positivas y nada se propone ni se deduce', () => {
  assert.equal(construirGuardadoLabo2({ articuloId: 7, modo: '', unidades: '' }).error, 'Elegí Unidades o Pack')
  assert.match(construirGuardadoLabo2({ articuloId: 7, modo: 'PACK', unidades: '' }).error, /unidades por pack/)
  for (const invalido of ['0', '-6', 'abc', '1.1234567']) assert.ok(construirGuardadoLabo2({ articuloId: 7, modo: 'PACK', unidades: invalido }).error, invalido)
  assert.equal(construirGuardadoLabo2({ articuloId: null, modo: 'UNIDADES' }).error, 'El renglón no tiene artículo SES')
  const unidades = construirGuardadoLabo2({ articuloId: 7, modo: 'UNIDADES', unidades: '' }).cuerpo
  const pack = construirGuardadoLabo2({ articuloId: 7, modo: 'PACK', unidades: '6' }).cuerpo
  assert.equal(unidades.packCompraConfirmadoRevision, '1.000000')
  assert.equal(pack.packCompraConfirmadoRevision, '6.000000')
  assert.equal(construirGuardadoLabo2({ articuloId: 7, modo: 'PACK', unidades: '1,5' }).cuerpo.packCompraConfirmadoRevision, '1.500000')
  // Borrador: el modo documental UNIDAD / PACK queda desconocido (lo interpreta la IA) y el validador del laboratorio lo acepta.
  for (const cuerpo of [unidades, pack]) {
    assert.deepEqual([cuerpo.confirmado, cuerpo.modoFacturacion, cuerpo.unidadesPorPack, cuerpo.matchingCorrecto, cuerpo.origen], [false, null, null, true, 'REVISION'])
    assert.ok(validarEntradaRenglon(cuerpo, { matching: { articuloSesId: 7 } }).valor)
  }
  assert.equal(packCanonicoLabo2(null), null)
})

test('recuperación: lo guardado para el mismo artículo repone el control; otro artículo no', () => {
  const registro = { articuloSesId: 7, packCompraConfirmadoRevision: '6.000000' }
  assert.deepEqual(borradorPackDesdeRegistro(registro, 7), { modo: 'PACK', unidades: '6' })
  assert.deepEqual(borradorPackDesdeRegistro({ ...registro, packCompraConfirmadoRevision: '1.000000' }, 7), { modo: 'UNIDADES', unidades: '' })
  assert.deepEqual(borradorPackDesdeRegistro(registro, 8), { modo: '', unidades: '' })
  assert.deepEqual(borradorPackDesdeRegistro(null, 7), { modo: '', unidades: '' })
  assert.deepEqual([etiquetaPack('6.000000'), etiquetaPack('1.000000'), etiquetaPack(null)], ['Pack ×6', 'Unidades (1)', null])
})

test('servicio: la consulta es un POST vacío al Laboratorio 2 y no admite datos del navegador', async () => {
  const llamadas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    llamadas.push([String(url), opciones.method ?? 'GET', opciones.body ?? null])
    const cuerpo = String(url).endsWith('/entrada') ? { ok: true, preparada: false, problemas: [] }
      : String(url).endsWith('/hidratacion-compacta') ? { ok: true, caso: 'Lincoln', entrada: {}, respuesta: {} }
      : String(url).endsWith('/consulta') ? { ok: true, ejecucionId: 'e1', estado: 'COMPLETADA' }
        : String(url).includes('/evaluacion') ? { ok: true, ejecucion: { ejecucionId: 'e1', evaluacionOperador: { resultado: 'PARCIAL' } } }
          : { ok: true, ejecuciones: [] }
    return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await prepararLabo2('doc-1')
    await obtenerFuenteHidratacionLabo2('doc-1')
    await consultarLabo2('doc-1')
    await listarEjecucionesLabo2('doc-1')
    await evaluarEjecucionLabo2('doc-1', 'e1', { resultado: 'PARCIAL' })
  } finally {
    globalThis.fetch = anterior
  }
  const rutas = llamadas.map(([url, metodo]) => `${metodo} ${url.replace(/^.*\/api/, '')}`)
  assert.deepEqual(rutas, [
    'GET /laboratorio-2/documentos/doc-1/entrada',
    'GET /laboratorio-2/documentos/doc-1/hidratacion-compacta',
    'POST /laboratorio-2/documentos/doc-1/consulta',
    'GET /laboratorio-2/documentos/doc-1/ejecuciones',
    'PUT /laboratorio-2/documentos/doc-1/ejecuciones/e1/evaluacion',
  ])
  assert.equal(llamadas[2][2], '{}', 'la consulta no envía matching ni presentaciones')
})

test('aislamiento: la pantalla y su servicio no tocan registro, stock, precios ni escritura HFSQL', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  const servicio = await leer('../src/services/laboratorio2Service.js')
  for (const fuente of [pantalla, servicio]) {
    assert.doesNotMatch(fuente, /comprobantesService|actualizar-articulos-stock|stock\/actualizar|registrarComprobante|confirmarRevision/)
  }
  // Sólo lectura de artículos (WinDev); el guardado experimental pasa por el Laboratorio IA.
  assert.match(pantalla, /articulosService\.buscarPorId/)
  assert.doesNotMatch(pantalla, /articulosService\.(crear|actualizar|guardar|eliminar)/)
})

// ───────── Selector manual de modelo y razonamiento ─────────
const preparada = {
  modelosDisponibles: [
    { modelo: 'gpt-6-astra', niveles: ['low', 'medium', 'high'], verificados: ['low', 'medium'] },
    { modelo: 'gpt-5.6-sol', niveles: ['low', 'medium', 'high'], verificados: ['high'] },
    { modelo: 'gpt-6-luna', niveles: ['low', 'medium', 'high'], verificados: [] },
    { modelo: 'gpt-6.1-terra', niveles: ['low', 'medium', 'high'], verificados: [] },
  ],
  seleccionPredeterminada: { modelo: 'gpt-6-astra', razonamiento: 'low' },
}

test('selector: sin elección rige gpt-6-astra + low; cambiar el modelo conserva un nivel válido o vuelve al primero', async () => {
  const { nivelesDe, seleccionDe } = await import('../src/components/labo2/labo2Estado.js')
  assert.equal(seleccionDe(null, null, null), null, 'sin catálogo no hay selección')
  assert.deepEqual(seleccionDe(preparada, null, null), { modelo: 'gpt-6-astra', razonamiento: 'low' })
  assert.deepEqual(seleccionDe(preparada, 'gpt-5.6-sol', 'high'), { modelo: 'gpt-5.6-sol', razonamiento: 'high' })
  assert.deepEqual(seleccionDe(preparada, 'gpt-6-luna', null), { modelo: 'gpt-6-luna', razonamiento: 'low' })
  assert.deepEqual(seleccionDe(preparada, 'gpt-6.1-terra', 'medium'), { modelo: 'gpt-6.1-terra', razonamiento: 'medium' })
  // Una elección que no está en el catálogo no se ofrece ni se envía.
  assert.deepEqual(seleccionDe(preparada, 'gpt-4o', 'xhigh'), { modelo: 'gpt-6-astra', razonamiento: 'low' })
  assert.deepEqual(seleccionDe(preparada, 'gpt-6-astra', 'xhigh'), { modelo: 'gpt-6-astra', razonamiento: 'low' })
  assert.deepEqual(nivelesDe(preparada, 'gpt-5.6-sol'), [{ nivel: 'low', verificado: false }, { nivel: 'medium', verificado: false }, { nivel: 'high', verificado: true }])
  assert.deepEqual(nivelesDe(preparada, 'desconocido'), [])
})

test('selector: la consulta envía sólo modelo y razonamiento elegidos; sin selección el cuerpo sigue vacío', async () => {
  const cuerpos = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones = {}) => {
    cuerpos.push(opciones.body ?? null)
    return new Response(JSON.stringify({ ok: true, ejecucionId: 'e1' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    await consultarLabo2('doc-1')
    await consultarLabo2('doc-1', { modelo: 'gpt-6-luna', razonamiento: 'medium', matching: [{ numeroLinea: 1 }] })
  } finally {
    globalThis.fetch = anterior
  }
  assert.deepEqual(cuerpos.map((c) => JSON.parse(c)), [{}, { modelo: 'gpt-6-luna', razonamiento: 'medium' }])
})

test('pantalla: el modelo habitual lo fija el servidor (el operador no elige modelo ni razonamiento) y columnas de comparación', async () => {
  const pantalla = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.doesNotMatch(pantalla, /Modelo de IA|Nivel de razonamiento|data-selector-modelo|modeloElegido|razonamientoElegido|nivelesDe/)
  assert.match(pantalla, /data-modelo-habitual/)
  assert.match(pantalla, /seleccionDe\(preparacion\.datos, null, null\)/)
  assert.match(pantalla, /consultarLabo2\(documentoId, seleccionActual, contextoParaConsulta, interpretacion\)/)
  assert.match(pantalla, /window\.confirm\(`Se hará UNA consulta real a la IA con \$\{seleccionActual\.modelo\} · razonamiento \$\{seleccionActual\.razonamiento\}/)
  for (const columna of ['Modelo', 'Razonamiento', 'Prompt', 'Evaluación', 'Duración', 'Tokens totales', 'Costo estimado (USD)']) assert.ok(pantalla.includes(`'${columna}'`), columna)
  // El costo se rotula como estimado y nunca se muestra cero cuando no hay tarifa.
  assert.match(pantalla, /'sin tarifa'/)
  assert.match(pantalla, /no es el costo facturado/)
})

test('fuzzy: Laboratorio 2 consume el servicio de candidatos existente y no los elige ni confirma solo', async () => {
  const pagina = await leer('../src/components/labo2/Labo2Page.jsx')
  // Reutiliza el endpoint de Review V2 (sin otro algoritmo ni otra ruta).
  assert.ok(pagina.includes("import { obtenerCandidatos, obtenerPdf } from '../../services/documentosComprasService'"))
  assert.ok(pagina.includes('obtenerCandidatos(documentoId, numeroLinea, proveedorId)'))
  // Se muestran junto al buscador manual, que sigue disponible.
  const bloque = pagina.slice(pagina.indexOf('<CandidatosFuzzy\n') === -1 ? pagina.indexOf('<CandidatosFuzzy\r\n') : pagina.indexOf('<CandidatosFuzzy\n'))
  assert.ok(bloque.indexOf('<BuscadorArticulos') > 0)
  // Sólo se elige con un clic explícito: nada llama a onElegir al cargar ni toma el primer candidato.
  const componente = pagina.slice(pagina.indexOf('function CandidatosFuzzy'), pagina.indexOf('function MatchingYPack'))
  assert.doesNotMatch(componente, /candidatos\[0\]|\.at\(0\)/)
  assert.equal(componente.split('onElegir(').length - 1, 1) // un único onClick explícito
  assert.ok(componente.includes('onClick={() => onElegir(articuloDesdeCandidato(candidato))}'))
  // La elección sigue el mecanismo existente (guardado experimental del artículo) y no toca el Pack Compra.
  assert.ok(pagina.includes('onElegir={(seleccionado) => { onCorregir(renglon.numeroLinea, seleccionado); setCorrigiendo(null) }}'))
  assert.doesNotMatch(componente, /guardar|packCompra|Pack/i)
})

test('fuzzy: el candidato se adapta a la forma de una selección manual, sin Pack Compra ni confirmación', () => {
  assert.deepEqual(articuloDesdeCandidato({ articuloId: 501, codigoSes: '501', descripcion: 'QUESO', codBarras: '779' }), { articuloId: 501, codigoSes: '501', descripcionSes: 'QUESO' })
  assert.deepEqual(articuloDesdeCandidato({ articuloId: 7, descripcion: null }), { articuloId: 7, codigoSes: '7', descripcionSes: null })
  for (const invalido of [null, {}, { articuloId: 0 }, { articuloId: 'x' }, { articuloId: -3 }]) assert.equal(articuloDesdeCandidato(invalido), null)
})

test('buscador manual: sigue disponible con el proveedor (o 0 = catálogo general) y el navegador manda el ID local', async () => {
  const pagina = await leer('../src/components/labo2/Labo2Page.jsx')
  assert.match(pagina, /<BuscadorArticulos\s+proveedorId=\{proveedorId \?\? 0\}/)
  const buscador = await leer('../src/components/comprobantes/BuscadorArticulos.jsx')
  // La traducción a HFSQL ocurre en el servidor con el ID local: el navegador nunca envía el ID HFSQL.
  assert.ok(buscador.includes('por-descripcion/${proveedorId}'))
  assert.ok(buscador.includes('por-proveedor/${proveedorId}'))
})
