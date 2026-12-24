import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import { criteriosIniciales } from '../src/components/comprobantes/listado/listadoComprobantes.js'
import { criteriosRemitosRecordados, recordarCriteriosRemitos } from '../src/components/comprobantes/remitos/criteriosRemitos.js'
import { nombreDeposito } from '../src/services/remitosService.js'

const HOY = new Date(2026, 8, 20)
let servidor
let pintar
let Resultado
let Datos
let Filtros
let Pestanas

before(async () => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router-dom')
  servidor = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  const cargar = async (ruta) => servidor.ssrLoadModule(`/src/components/comprobantes/${ruta}`)
  Resultado = (await cargar('remitos/ResultadoRemitos.jsx')).default
  Datos = (await cargar('remitos/DatosRemito.jsx')).default
  Filtros = (await cargar('listado/ListadoComprobantesVista.jsx')).FiltrosComprobantes
  Pestanas = (await cargar('PestanasComprobantes.jsx')).default
  pintar = (componente, props, ruta) => renderToStaticMarkup(ruta
    ? createElement(MemoryRouter, { initialEntries: [ruta] }, createElement(componente, props))
    : createElement(componente, props))
})
after(async () => { await servidor?.close() })

const remito = {
  id: 5, punto_venta: 1, numero_remito: 456, fecha: '2026-09-15', registrado_el: '2026-09-15T12:00:00.000Z', operador: null,
  deposito_id: 3, observaciones: null, proveedor: { razon_social: 'ACME', cuit: null },
  items: [{ id: 1, codigo: 'A-1', descripcion: 'Artículo', cantidad: '2.500' }],
}

test('listado: sólo Emisión, Número, Proveedor y Ver', () => {
  const html = pintar(Resultado, {
    consulta: { filas: [{ id: 5, fecha: '2026-09-15', punto_venta: 1, numero_remito: 456, proveedor: 'ACME' }], paginacion: { pagina: 1, por_pagina: 10, total: 1, total_paginas: 1 } },
    criterios: criteriosIniciales(HOY),
  })
  assert.equal(html.split('<th').length - 1 - 1, 4) // cuatro columnas, además de <thead>
  assert.match(html, /15\/09\/2026[\s\S]*00001-00000456[\s\S]*ACME/)
  assert.match(html, /aria-label="Ver remito 00001-00000456"/)
  assert.match(html, /de 1 remitos/)
  assert.doesNotMatch(html, /Total|Depósito|\$/)
  assert.match(pintar(Resultado, { consulta: { filas: [] }, criterios: criteriosIniciales(HOY) }), /No se encontraron remitos\./)
})

test('filtros sin Tipo y criterios propios de la pestaña por usuario y empresa', () => {
  const html = pintar(Filtros, { filtros: criteriosIniciales(HOY).filtros })
  for (const etiqueta of ['Período de emisión', 'Proveedor', 'Número']) assert.match(html, new RegExp(`aria-label="${etiqueta}"`))
  assert.doesNotMatch(html, /aria-label="Tipo"/)
  recordarCriteriosRemitos('e:u', { ...criteriosIniciales(HOY), pagina: 3, orden: 'numero' })
  assert.equal(criteriosRemitosRecordados('e:u').pagina, 3)
  assert.equal(criteriosRemitosRecordados('otra:u', HOY).pagina, 1)
})

test('consulta: datos registrados, sin importes; depósito sin nombre informa el número', () => {
  const html = pintar(Datos, { remito, deposito: null })
  for (const texto of ['ACME', '00001-00000456', '15/09/2026', 'Sin dato', 'Depósito N.º 3', 'A-1', 'Artículo', '2,5', 'Sin observaciones.']) {
    assert.ok(html.includes(texto), texto)
  }
  assert.doesNotMatch(html, /\$/)
  assert.match(pintar(Datos, { remito, deposito: 'Central' }), />Central</)
})

test('nombre del depósito: actual si es único; null si Gestión Ventas no responde', async () => {
  const anterior = globalThis.fetch
  const responder = (depositos) => async (url) => new Response(JSON.stringify({
    ok: true, data: String(url).endsWith('/sucursales') ? [{ sucursalesID: 1 }, { sucursalesID: 2 }] : depositos[String(url).at(-1)],
  }))
  try {
    globalThis.fetch = responder({ 1: [{ id: 3, nombre: 'Central' }], 2: [{ id: 4, nombre: 'Anexo' }] })
    assert.equal(await nombreDeposito(3), 'Central')
    assert.equal(await nombreDeposito(9), null)
    globalThis.fetch = responder({ 1: [{ id: 3, nombre: 'Central' }], 2: [{ id: 3, nombre: 'Anexo' }] })
    assert.equal(await nombreDeposito(3), null)
    globalThis.fetch = async () => { throw new Error('sin red') }
    assert.equal(await nombreDeposito(3), null)
  } finally {
    globalThis.fetch = anterior
  }
})

test('pestañas como rutas: Facturas y notas inicial y regreso a Remitos', async () => {
  const activa = (ruta) => /aria-current="page"[^>]*>([^<]+)</.exec(pintar(Pestanas, {}, ruta))?.[1]
  assert.equal(activa('/comprobantes'), 'Facturas y notas')
  assert.equal(activa('/comprobantes/remitos'), 'Remitos')
  const leer = (ruta) => readFile(new URL(ruta, import.meta.url), 'utf8')
  const router = await leer('../src/router/AppRouter.jsx')
  assert.match(router, /path="\/comprobantes\/remitos"[\s\S]{0,120}<ComprobantesPage remitos \/>/)
  assert.match(router, /path="\/comprobantes\/remitos\/:id"[\s\S]{0,120}<DetalleRemito \/>/)
  assert.match(await leer('../src/components/comprobantes/remitos/DetalleRemito.jsx'), /navigate\('\/comprobantes\/remitos'\)/)
})
