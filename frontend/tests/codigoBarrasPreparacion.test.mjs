import assert from 'node:assert/strict'
import test, { after } from 'node:test'

import {
  ESTADOS_FILA, codigoBarrasDeFicha, crearIncorporadorCodigoBarras, motivoProcesarDeshabilitado, vistaCodigoBarras,
} from '../src/components/facturasIa/preparacionFacturaEstado.js'
import { documentoIdDePeticion } from '../src/services/reservaDocumentoService.js'
import { incorporarCodigoBarrasOperativo } from '../src/services/matchingOperativoService.js'

// Código de barras faltante en Preparación. Sin red ni escrituras: servidor simulado y render estático.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const fila = (extra = {}) => ({ numeroLinea: 1, estado: ESTADOS_FILA.GUARDADO, articuloId: 500, esConcepto: false, candidatos: [], ...extra })

test('muestra el código existente; el campo sólo con el renglón Guardado y sin código; nada si no se conoce', () => {
  assert.deepEqual(vistaCodigoBarras(fila(), { codBarras: '779' }), { tipo: 'CODIGO', codigo: '779' })
  assert.deepEqual(vistaCodigoBarras(fila({ estado: ESTADOS_FILA.GUARDANDO }), { codBarras: '779' }), { tipo: 'CODIGO', codigo: '779' })
  assert.deepEqual(vistaCodigoBarras(fila(), { codBarras: '' }), { tipo: 'CAMPO' })
  for (const estado of Object.values(ESTADOS_FILA).filter((e) => e !== ESTADOS_FILA.GUARDADO)) {
    assert.equal(vistaCodigoBarras(fila({ estado }), { codBarras: '' }), null, estado)
  }
  for (const articulo of [undefined, { cargando: true }, { error: 'x' }, { codBarras: undefined }]) assert.equal(vistaCodigoBarras(fila(), articulo), null)
  assert.equal(vistaCodigoBarras(fila({ articuloId: null }), { codBarras: '' }), null)
  assert.deepEqual([codigoBarrasDeFicha({ cod_barras: ' 779 ' }), codigoBarrasDeFicha({ cod_barras: '' }), codigoBarrasDeFicha({})], ['779', '', undefined])
})

const armar = ({ resultado, enFicha = '' } = {}) => {
  const envios = []
  const cambios = []
  const guardar = crearIncorporadorCodigoBarras({
    incorporar: async (solicitud) => { envios.push(solicitud); if (resultado instanceof Error) throw resultado; return resultado },
    releerCodigo: async () => { if (enFicha instanceof Error) throw enFicha; return enFicha },
    alCambiar: (articuloId, estado, codBarras) => cambios.push({ articuloId, ...estado, codBarras }),
  })
  return { guardar, envios, cambios, ultimo: () => cambios.at(-1) }
}

test('éxito: un solo envío por artículo aunque se repita (doble Enter o dos renglones) y el código queda informado para el artículo', async () => {
  const t = armar({ resultado: { estado: 'INCORPORADO' } })
  const [primero, segundo] = await Promise.all([t.guardar(500, ' 779 '), t.guardar(500, '779')])
  assert.deepEqual([primero, segundo], [true, false])
  assert.deepEqual(t.envios, [{ articuloId: 500, codigoBarras: '779' }])
  assert.deepEqual(t.ultimo(), { articuloId: 500, guardando: false, error: '', codBarras: '779' })
})

test('vacío o más de 15 caracteres: se informa y no se envía ni se recorta', async () => {
  const t = armar()
  for (const codigo of ['', '   ', '1234567890123456']) assert.equal(await t.guardar(500, codigo), false)
  assert.equal(t.envios.length, 0)
  assert.match(t.ultimo().error, /15 caracteres/)
})

test('duplicado: informa el artículo propietario y el campo sigue disponible', async () => {
  const t = armar({ resultado: { estado: 'CONFLICTO', error: 'Código de barras asignado a otro artículo', propietario: { articuloId: 8286, descripcion: 'ACEITE' } } })
  assert.equal(await t.guardar(500, '779'), false)
  assert.deepEqual(t.ultimo(), { articuloId: 500, guardando: false, error: 'Código de barras asignado a otro artículo: ACEITE · SES 8286', codBarras: undefined })
})

test('sobrescritura rechazada: la ficha releída muestra el código que ya tenía', async () => {
  const t = armar({ resultado: { estado: 'RECHAZADO', error: 'El artículo ya tiene código de barras' }, enFicha: '111' })
  assert.equal(await t.guardar(500, '779'), false)
  assert.deepEqual([t.ultimo().error, t.ultimo().codBarras], ['El artículo ya tiene código de barras', '111'])
})

test('resultado incierto: si la ficha ya tiene el código se da por guardado; si no, se informa y se puede repetir', async () => {
  const aplicado = armar({ resultado: { estado: 'INCIERTO', error: 'sin confirmar' }, enFicha: '779' })
  assert.equal(await aplicado.guardar(500, '779'), true)
  assert.equal(aplicado.ultimo().codBarras, '779')
  for (const t of [armar({ resultado: { estado: 'INCIERTO', error: 'sin confirmar' } }), armar({ resultado: new Error('sin red'), enFicha: new Error('sin red') })]) {
    assert.equal(await t.guardar(500, '779'), false)
    assert.ok(t.ultimo().error)
    assert.equal(await t.guardar(500, '779'), false)
    assert.equal(t.envios.length, 2, 'sólo por pedido del operador, una vez cada uno')
  }
})

test('el código de barras no interviene en la habilitación de «Procesar factura»', () => {
  const base = { editable: true, cargado: true, filas: [fila()], preparacion: { datos: { preparada: true } }, procesando: false }
  assert.equal(motivoProcesarDeshabilitado(base), null)
})

test('el cliente usa la ruta de la factura, de modo que la reserva viaja en cabeceras', async () => {
  const vistas = []
  const anterior = globalThis.fetch
  globalThis.fetch = async (url, opciones) => {
    vistas.push([String(url), opciones.method, opciones.body])
    return new Response(JSON.stringify({ ok: true, resultado: { estado: 'INCORPORADO' } }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    assert.deepEqual(await incorporarCodigoBarrasOperativo(DOC, { articuloId: 500, codigoBarras: '779' }), { estado: 'INCORPORADO' })
  } finally { globalThis.fetch = anterior }
  assert.ok(vistas[0][0].endsWith(`/matching-operativo/documentos/${DOC}/codigo-barras`))
  assert.deepEqual([vistas[0][1], JSON.parse(vistas[0][2])], ['POST', { articuloId: 500, codigoBarras: '779' }])
  assert.equal(documentoIdDePeticion(`/matching-operativo/documentos/${DOC}/codigo-barras`), DOC)
})

let servidor = null
after(async () => { if (servidor != null) await servidor.close() })

test('render del renglón: letra pequeña, campo titulado con botón Guardar, bloqueo (también tras procesar) y sin maxLength', async () => {
  const { fileURLToPath } = await import('node:url')
  const { createServer } = await import('vite')
  const { default: React } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { default: react } = await import('@vitejs/plugin-react')
  servidor = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false, envDir: false, appType: 'custom', logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    ssr: { external: true },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  const { default: PreparacionRenglon } = await servidor.ssrLoadModule('/src/components/facturasIa/PreparacionRenglon.jsx')
  const pintar = (codBarras, extra = {}) => renderToStaticMarkup(React.createElement(PreparacionRenglon, {
    fila: fila({ descripcion: 'Queso' }), articulos: { 500: { articuloId: 500, codigoSes: '500', descripcionSes: 'QUESO', codBarras } },
    deshabilitado: false, onGuardarCodigoBarras: () => {}, ...extra,
  }))
  const conCodigo = pintar('779')
  assert.match(conCodigo, /text-\[11px\][^>]*>Código de barras: 779</)
  assert.equal(conCodigo.includes('<input'), false)
  const campo = pintar('')
  assert.match(campo, /<form[\s\S]*Código de barras[\s\S]*<input[\s\S]*type="submit"[\s\S]*Guardar<\/button>/)
  assert.equal(/maxlength|autofocus/i.test(campo), false)
  assert.match(pintar('', { deshabilitado: true }), /<input[^>]*disabled=""/)
  assert.match(pintar('', { estadoCodigoBarras: { guardando: false, error: 'Duplicado' } }), /role="alert">Duplicado</)
})
