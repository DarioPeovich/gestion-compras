import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  casoPresentacion,
  datosDelComprobante,
  filasTributos,
  formatearDecimal,
  resumenImportes,
} from '../src/components/comprobantes/detalle/detalleComprobante.js'
import { obtenerComprobante, obtenerPdfComprobante } from '../src/services/comprobantesService.js'

const base = {
  id: 1, tipo: 'Factura Compra A', tipo_codigo: 'FacCmp_A', fiscal: true, punto_venta: 2, numero_comprobante: 5,
  proveedor: { razon_social: 'ACME', cuit: null }, fecha: '2026-09-15', fecha_vto: null, periodo_fiscal: null,
  registrado_el: '2026-09-16T12:00:00.000Z', operador: null, observaciones: null,
  importes: { subtotal: '100.000000', neto_gravado: null, neto_no_gravado: null, neto_exento: null, iva_total: null, total: '121', saldo: '121' },
  items: [], iva: [], tributos: [],
}
const item = { id: 1, codigo: 'A-1', descripcion: 'Tornillo', cantidad: '2.000000', precio_costo: '50.000004', importe: '100', alicuota_iva: '21', iva: '21', icl: '0', idc: '0', imp_interno: '0' }
const conArticulos = { ...base, items: [item], iva: [{ id: 1, alicuota: '21', base: '100', importe: '21' }], tributos: [{ id: 1, codigo: 7, nombre: null, clase: 'Percepción', base: null, importe: '3' }], observaciones: 'Entrega parcial' }
const interna = { ...base, tipo: 'ND Interna Compra', tipo_codigo: 'NDInt_Cmp', fiscal: false, observaciones: 'Diferencia de precio' }

test('casos de presentación', () => {
  assert.equal(casoPresentacion(conArticulos), 'articulos')
  assert.equal(casoPresentacion(base), 'simplificado')
  assert.equal(casoPresentacion({ ...base, tipo_codigo: 'NCCmp_A' }), 'simplificado')
  assert.equal(casoPresentacion(interna), 'ajuste')
  assert.equal(casoPresentacion({ ...base, tipo_codigo: 'NDCmp_A' }), 'ajuste')
})

test('importes sin pérdida de precisión; los ausentes se omiten sin volverse cero', () => {
  assert.equal(formatearDecimal('123456789012.345678'), '123.456.789.012,345678')
  assert.equal(formatearDecimal('1500.000000'), '1.500,00')
  assert.equal(formatearDecimal('2.500000', 0), '2,5')
  assert.equal(formatearDecimal('-3'), '-3,00')
  assert.deepEqual(resumenImportes(base).map(([e]) => e), ['Subtotal', 'Total', 'Saldo'])
  assert.deepEqual(resumenImportes(interna).map(([e]) => e), ['Total'])
  assert.deepEqual(datosDelComprobante(base).map(([e]) => e), ['Fecha de emisión', 'Fecha de registración'])
})

const tributo = (id, nombre, importe, extra = {}) => ({ id, codigo: id, nombre, clase: null, base: null, importe, ...extra })
const impuestos = [
  tributo(8, 'ICL', '62523'), tributo(9, 'IDC', '33.21'), tributo(5, null, '10'),
  tributo(4, 'Impuesto interno', '62556.21', { base: '1000' }),
]

test('ICL e IDC quedan como desglose del impuesto interno, con sus importes y bases', () => {
  assert.deepEqual(filasTributos(impuestos).map((f) => [f.etiqueta, f.importe, f.base, f.desglose]), [
    ['Tributo sin descripción (código 5)', '10', null, false],
    ['Impuesto interno', '62556.21', '1000', false],
    ['ICL · desglose', '62523', null, true],
    ['IDC · desglose', '33.21', null, true],
  ])
})

test('sin fila principal los componentes quedan visibles y no se crea un impuesto interno', () => {
  const filas = filasTributos(impuestos.slice(0, 3))
  assert.deepEqual(filas.map((f) => [f.etiqueta, f.importe, f.desglose]), [
    ['ICL', '62523', false], ['IDC', '33.21', false], ['Tributo sin descripción (código 5)', '10', false],
  ])
})

test('el período fiscal se oculta en las notas internas y se conserva en las facturas', () => {
  const etiquetas = (c) => datosDelComprobante({ ...c, periodo_fiscal: '12/2026' }).map(([e]) => e)
  for (const codigo of ['NDInt_Cmp', 'NCInt_Cmp']) assert.ok(!etiquetas({ ...interna, tipo_codigo: codigo }).includes('Período fiscal'), codigo)
  assert.ok(etiquetas(base).includes('Período fiscal'))
})

test('el servicio pide el comprobante por ID y distingue el no disponible', async () => {
  const anterior = globalThis.fetch
  const pedidos = []
  const responder = (cuerpo, status) => async (url) => { pedidos.push(String(url)); return new Response(JSON.stringify(cuerpo), { status }) }
  try {
    globalThis.fetch = responder({ ok: true, data: base }, 200)
    assert.equal((await obtenerComprobante('1')).id, 1)
    assert.ok(pedidos[0].endsWith('/comprobantes/1'))
    globalThis.fetch = responder({ ok: false, error: 'El comprobante no está disponible.' }, 404)
    await assert.rejects(obtenerComprobante('2'), { status: 404 })
  } finally {
    globalThis.fetch = anterior
  }
})

let servidor
let pintar
let Vista
let Listado
let Panel

before(async () => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  servidor = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  Vista = await servidor.ssrLoadModule('/src/components/comprobantes/detalle/DetalleComprobanteVista.jsx')
  Listado = await servidor.ssrLoadModule('/src/components/comprobantes/listado/ListadoComprobantesVista.jsx')
  Panel = (await servidor.ssrLoadModule('/src/components/facturasIa/DocumentoFacturaPanel.jsx')).default
  pintar = (componente, props) => renderToStaticMarkup(createElement(componente, props))
})
after(async () => { await servidor?.close() })

const datos = (comprobante) => pintar(Vista.DatosRegistrados, { comprobante })

test('con artículos: tabla, detalle fiscal, resumen y observaciones', () => {
  const html = datos(conArticulos)
  for (const texto of ['Proveedor', 'Sin dato', 'A-1', 'Tornillo', '$ 50,000004', 'IVA por alícuota', 'Percepción · Tributo sin descripción (código 7)', 'Observaciones', 'Entrega parcial']) {
    assert.ok(html.includes(texto), texto)
  }
  assert.doesNotMatch(html, />ICL<|>IDC<|Imp\. interno|Vencimiento|Registrado por/)
})

test('el detalle fiscal indenta el desglose debajo del impuesto interno', () => {
  const html = datos({ ...base, tributos: impuestos })
  assert.match(html, />Impuesto interno<[\s\S]*\$ 62\.556,21[\s\S]*pl-8[^>]*>ICL · desglose<[\s\S]*\$ 62\.523,00[\s\S]*pl-8[^>]*>IDC · desglose<[\s\S]*\$ 33,21/)
})

test('simplificado: aclara que no hay detalle de artículos', () => {
  const html = datos({ ...base, iva: conArticulos.iva })
  assert.match(html, /no tiene detalle de artículos registrado/)
  assert.match(html, /Detalle fiscal/)
  assert.doesNotMatch(html, /Costo unitario/)
})

test('nota interna: motivo e importe una sola vez, sin tabla ni campos fiscales', () => {
  const html = datos(interna)
  assert.equal(html.split('Diferencia de precio').length, 2)
  assert.match(html, /Importe: \$ 121,00/)
  assert.doesNotMatch(html, /<table|Observaciones|Detalle fiscal|Subtotal|Saldo/)
})

test('carga, no disponible y error', () => {
  const estado = (consulta) => pintar(Vista.EstadoDetalle, { consulta })
  assert.match(estado({ cargando: true }), /Cargando comprobante…/)
  assert.match(estado({ error: true, noDisponible: true }), /El comprobante no está disponible\./)
  assert.match(estado({ error: true }), /No se pudo consultar el comprobante\./)
})

test('el listado ofrece Ver y el detalle vuelve a /comprobantes', async () => {
  const html = pintar(Listado.ResultadoComprobantes, {
    consulta: { filas: [{ ...base, proveedor: 'ACME', total: '121' }], paginacion: { pagina: 1, por_pagina: 10, total: 1, total_paginas: 1 } },
    criterios: { orden: 'registracion', direccion: 'desc', porPagina: 10 },
  })
  assert.match(html, /aria-label="Ver Factura Compra A 00002-00000005"/)
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  assert.match(await leer('../src/router/AppRouter.jsx'), /path="\/comprobantes\/:id"[\s\S]{0,120}<DetalleComprobante \/>/)
  assert.match(await leer('../src/components/comprobantes/detalle/DetalleComprobante.jsx'), /useVolver\(\)/)
  // Sin otra pantalla de origen, el regreso sigue siendo al listado.
  assert.match(await leer('../src/components/comprobantes/detalle/useVolver.js'), /state\?\.volverA \?\? '\/comprobantes'/)
})

const registrados = { proveedor: 'ACME', comprobante: 'Factura Compra A 00002-00000005', contenido: 'contenido registrado' }
const panel = (pdf, extra = { registrados }) => pintar(Panel, { pdf, onAmpliar: () => {}, ...extra })

test('con documento: pestañas, datos como vista inicial y el visor montado sin mostrarse', () => {
  const html = panel({ cargando: false, blobUrl: 'blob:x', error: '' })
  assert.match(html, /aria-selected="true"[^>]*>Datos registrados</)
  assert.match(html, /aria-selected="false"[^>]*>Documento original</)
  assert.match(html, /contenido registrado/)
  assert.match(html, /invisible[^>]*aria-label="Documento original"><iframe[^>]*src="blob:x"/)
  assert.doesNotMatch(html, /Datos extraídos/)
})

test('un error del PDF no quita los datos y deshabilita Ampliar', () => {
  const html = panel({ cargando: false, blobUrl: null, error: 'No se pudo abrir el documento original.' })
  assert.match(html, /contenido registrado/)
  assert.match(html, /No se pudo abrir el documento original\./)
  assert.match(html, /<button[^>]*disabled=""[\s\S]*?<\/svg> Ampliar/)
})

test('el panel del circuito de factura conserva sus pestañas', () => {
  const html = panel({ cargando: true, blobUrl: null, error: '' }, {})
  assert.match(html, />Datos extraídos</)
  assert.doesNotMatch(html, /Datos registrados/)
})

test('PDF por comprobante, sin usar la ruta del circuito OCR; sin documento no hay pestañas', async () => {
  const anterior = globalThis.fetch
  const pedidos = []
  try {
    globalThis.fetch = async (url) => { pedidos.push(String(url)); return new Response('%PDF', { status: 200 }) }
    assert.equal(await (await obtenerPdfComprobante(7)).text(), '%PDF')
    assert.ok(pedidos[0].endsWith('/comprobantes/7/pdf'))
    globalThis.fetch = async () => new Response('{"error":"detalle interno"}', { status: 500 })
    await assert.rejects(obtenerPdfComprobante(7), { message: 'No se pudo abrir el documento original.' })
  } finally {
    globalThis.fetch = anterior
  }
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const detalle = await leer('../src/components/comprobantes/detalle/DetalleComprobante.jsx')
  assert.match(detalle, /tiene_documento\s*\? <DocumentoRegistrado[^\n]*\n\s*: <DatosRegistrados/)
  const documento = await leer('../src/components/comprobantes/detalle/DocumentoRegistrado.jsx')
  assert.doesNotMatch(documento, /documentos-compras|documentosComprasService/)
})
