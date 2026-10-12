import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  sugerirInterpretacionIntegral,
  validarBorradorIntegral,
  verificarInterpretacionIntegral,
} from '../src/services/documentosComprasService.js'

// 4.3c–4.3d — Cliente de reverificación, cableado sin red automática y render del editor del
// borrador. El flujo con la verificación real del backend está en
// backend/tests/borradorIntegralReview.test.mjs.

const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const respuestaJson = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), {
  status, headers: { 'Content-Type': 'application/json' },
})
const DOC = '44444444-4444-4444-8444-444444444444'
const borrador = () => ({
  version: 1,
  documentoId: DOC,
  huellaInsumos: 'a'.repeat(64),
  decisiones: {
    estado: 'RESUELTO', requiereOperador: false, ambiguedades: [{ ambito: 'PIE' }], columnas: [], cantidad: {}, renglones: [], reglas: {},
    pie: { conceptos: [], apariciones: [] },
  },
  correccionesOperador: { tributosLocales: [], pieConceptos: [], pieApariciones: [] },
  pendientesCorregibles: [
    { tipo: 'TRIBUTO_LOCAL', tributoLogico: 'C_TX_A', clavesConcepto: ['tributosGlobalesExtraidos:0'], aparicionesVinculadas: [] },
    {
      tipo: 'PIE_CONCEPTO', claveConcepto: 'tributosGlobalesExtraidos:5', codigo: 'PIE_ESTRUCTURAL_DUPLICADO',
      decisionIA: { clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL' }, aparicionesVinculadas: [],
    },
  ],
})
const parcial = (extra = {}) => ({
  ok: true, estado: 'PARCIAL', aplicable: false, requiereOperador: true, propuesta: { confirmada: false },
  clasificacionRenglones: [], interpretacionPieObservado: null, propuestasEconomicas: [], conciliacionEconomica: null,
  obligacionesPendientes: [{ ambito: 'PIE', codigo: 'TRIBUTO_SIN_CORRESPONDENCIA_LOCAL', mensaje: 'm', renglones: [] }],
  bloqueos: [{ codigo: 'TRIBUTO_SIN_CORRESPONDENCIA_LOCAL', mensaje: 'm', renglones: [] }],
  advertencias: [], metadatos: null, borrador: borrador(), ...extra,
})

test('el cliente de reverificación usa sólo su endpoint y valida contrato y borrador', async () => {
  const pedidos = []
  await conFetch(async (url, opciones) => {
    pedidos.push({ url: String(url), metodo: opciones.method })
    return respuestaJson(parcial())
  }, async () => {
    const resultado = await verificarInterpretacionIntegral(DOC, { proveedorId: 7 })
    assert.equal(Object.hasOwn(resultado, 'ok'), false)
    assert.equal(Object.hasOwn(resultado, 'metadatos'), false)
    assert.equal(resultado.borrador.pendientesCorregibles.length, 2)
  })
  assert.deepEqual(pedidos.map((p) => [p.metodo, p.url.replace(/^.*\/api/, '')]),
    [['POST', `/documentos-compras/${DOC}/verificar-interpretacion-integral`]])
  const malformadas = [
    parcial({ borrador: { ...borrador(), decisiones: { ...borrador().decisiones, controles: [] } } }),
    parcial({ borrador: { ...borrador(), decisiones: { ...borrador().decisiones, ambiguedades: [{ ambito: 'PIE', descripcion: 'texto' }] } } }),
    parcial({ borrador: { ...borrador(), huellaInsumos: 'x' } }),
    parcial({ borrador: { ...borrador(), pendientesCorregibles: [{ tipo: 'OTRO' }] } }),
    parcial({ respuestaCruda: {} }),
    parcial({ metadatos: { modelo: 'm' } }),
    { ...parcial(), estado: 'APLICABLE_INTEGRAL', aplicable: true, requiereOperador: false, bloqueos: [], obligacionesPendientes: [] },
  ]
  for (const cuerpo of malformadas) {
    await conFetch(async () => respuestaJson(cuerpo), async () => {
      await assert.rejects(verificarInterpretacionIntegral(DOC, {}), /no es válida/, JSON.stringify(Object.keys(cuerpo)))
    })
  }
  // La sugerencia también rechaza un borrador inválido.
  await conFetch(async () => respuestaJson(parcial({ metadatos: { modelo: 'm' }, borrador: { ...borrador(), version: 2 } })), async () => {
    await assert.rejects(sugerirInterpretacionIntegral(DOC, {}), /no es válida/)
  })
  assert.equal(validarBorradorIntegral(borrador()), true)
})

test('cableado: la reverificación sólo ocurre por clic y nunca vuelve a pedir la sugerencia', async () => {
  const leer = (ruta) => readFile(new URL(`../src/components/documentos/${ruta}`, import.meta.url), 'utf8')
  const hook = await leer('useSugerenciaIntegral.js')
  assert.equal(hook.match(/verificarInterpretacionIntegral\(/g)?.length, 1)
  assert.equal(hook.match(/sugerirInterpretacionIntegral\(/g)?.length, 1)
  assert.match(hook, /const reverificar = useCallback\(async \(\) => \{[\s\S]*verificarInterpretacionIntegral\(documento, construirPayloadReverificacionIntegral\(actual\)\)/)
  // Los efectos del hook no llaman a la red: sólo invalidan por obsolescencia.
  for (const efecto of hook.match(/useEffect\(\(\) => \{[\s\S]*?\}, \[[^\]]*\]\)/g) ?? []) {
    assert.doesNotMatch(efecto, /verificarInterpretacionIntegral|sugerirInterpretacionIntegral|iniciar\(|reverificar\(/)
  }
  const panel = await leer('SESInterpretacionIntegralIA.jsx')
  assert.match(panel, /\{!sugerencia && !diagnostico && !borrador && \(/, 'con un borrador no se ofrece otra inferencia')
  const editor = await leer('SESBorradorIntegral.jsx')
  assert.match(editor, /Esta acción no vuelve a consultar a la IA/)
  for (const fuente of [hook, panel, editor, await leer('borradorIntegralEstado.js')]) {
    assert.doesNotMatch(fuente, /trafigura|razonamiento|reasoning|confidence|respuestaCruda/i)
  }
})

test('render del panel: editor del borrador, PARCIAL sin borrador y NO_APLICABLE', async () => {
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
    const { default: Panel } = await servidor.ssrLoadModule('/src/components/documentos/SESInterpretacionIntegralIA.jsx')
    const acciones = {
      onAnalizar() {}, onAplicar() {}, onDescartar() {}, onCerrarDiagnostico() {},
      onReverificar() {}, onCambiarTributoLocal() {}, onCambiarConcepto() {}, onCambiarAparicion() {},
    }
    const interfaz = { solicitando: false, error: null, obsoleta: false, diagnostico: null }
    const datos = { lineas: [], estructuraColumnasDetalle: [], conceptosPieObservados: [] }
    const resultado = {
      ...parcial(), borrador: undefined,
      conciliacionEconomica: {
        estado: 'CONCILIADA',
        tributosPie: {
          conceptos: [], tributosPieResueltos: '229.000000', residuoSinTributosLinea: '19.000000', residuoConTributosLinea: '19.000000',
          diferencia: '210.000000', tolerancia: '0.060000', concilia: false,
        },
      },
    }
    const borradorEstado = {
      documentoId: DOC, claveInsumos: 'k', borrador: borrador(),
      referencias: {
        tributos: [borrador().pendientesCorregibles[0]],
        conceptos: [borrador().pendientesCorregibles[1]],
        apariciones: [],
      },
      correcciones: { tributosLocales: [], pieConceptos: [], pieApariciones: [] },
      resultado,
      error: null,
    }
    const render = (props) => renderToStaticMarkup(React.createElement(Panel, {
      datos, puedeAnalizar: true, interfaz, sugerencia: null, errorAplicar: null, ...acciones,
      tributos: [{ tributosSubTablaID: 31, tributoNombre: 'Tributo sintético', tributoNombreAbrev: 'TS' }],
      roles: [{ tributosRolesID: 2, nombre: 'Rol sintético' }],
      ...props,
    }))
    const conBorrador = render({ borrador: borradorEstado })
    assert.match(conBorrador, /La IA propuso una interpretación/)
    assert.match(conBorrador, /SES encontró decisiones que requieren revisión/)
    assert.match(conBorrador, /C_TX_A/)
    assert.match(conBorrador, /Tributo para C_TX_A/)
    assert.match(conBorrador, /Rol para C_TX_A/)
    assert.match(conBorrador, /la IA lo clasificó como.*Estructural — IVA/)
    assert.match(conBorrador, /Volver a verificar con SES/)
    assert.match(conBorrador, /Esta acción no vuelve a consultar a la IA/)
    assert.match(conBorrador, /Descartar propuesta/)
    assert.match(conBorrador, /Diferencia: \$ 210/)
    assert.doesNotMatch(conBorrador, /Analizar factura con IA/)
    assert.doesNotMatch(conBorrador, /Apariciones del pie a revisar/, 'sin PIE_APARICION no hay editor de apariciones')
    assert.doesNotMatch(conBorrador, /<option value="[^"]+" selected/, 'ningún tributo, rol ni clasificación preseleccionados')
    // PARCIAL sin borrador y NO_APLICABLE: diagnóstico anterior, sin editor.
    const sinBorrador = render({ interfaz: { ...interfaz, diagnostico: { ...parcial(), borrador: undefined } } })
    assert.match(sinBorrador, /Propuesta parcial/)
    assert.doesNotMatch(sinBorrador, /Volver a verificar con SES/)
    const noAplicable = render({ interfaz: { ...interfaz, diagnostico: { ...parcial(), estado: 'NO_APLICABLE', propuesta: null, borrador: undefined } } })
    assert.match(noAplicable, /No aplicable/)
    assert.doesNotMatch(noAplicable, /Volver a verificar con SES/)
  } finally {
    await servidor.close()
  }
})
