import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// Composición de saldos actuales (documento 14, sección 30) sobre la pantalla real y un servidor simulado.
const documento = instalarDom()
let vite, act, createElement, createRoot, router, Pagina, useVolver

before(async () => {
  const { createServer } = await import('vite')
  ;({ act, createElement } = await import('react'))
  ;({ createRoot } = await import('react-dom/client'))
  router = await import('react-router-dom')
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  Pagina = (await vite.ssrLoadModule('/src/components/cuentaCorriente/CuentaCorrientePage.jsx')).default
  useVolver = (await vite.ssrLoadModule('/src/components/comprobantes/detalle/useVolver.js')).default
})
after(async () => { await vite?.close() })

const fila = (id, extra = {}) => ({
  origen: 'comprobante', id, detalle: true, tipo: 'Factura Compra A', tipo_codigo: 'FacCmp_A', punto_venta: 1, numero_comprobante: id,
  fecha: '2026-03-10', importeOriginal: '100.000000', debe: '1.000000', haber: '0.000000', saldo: `${id}.000000`, ...extra,
})
const composicion = (extra = {}) => ({
  proveedor: { id: 7, razon_social: 'ACME', cuit: '30-1', activo: false },
  filas: [
    fila(1, { debe: '0.005001', saldo: '0.005001' }),
    fila(9, { origen: 'pago', detalle: false, tipo: 'Pago anterior', tipo_codigo: 'OrdPago', punto_venta: null, numero_comprobante: null, debe: '0.000000', haber: '3.000000' }),
    ...Array.from({ length: 28 }, (_, i) => fila(i + 2)),
  ],
  saldoComposicion: '29.000000', saldoGeneral: '29.000000', diferencia: '0.000000', coinciden: true, ...extra,
})

const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const crearServidor = (datos = composicion()) => {
  const servidor = { datos, pedidos: [] }
  servidor.fetch = async (url) => {
    const ruta = String(url).split('/api')[1]
    servidor.pedidos.push(ruta)
    if (ruta.startsWith('/proveedores/cuenta-corriente/buscar')) return json({ ok: true, data: [{ id: 7, razon_social: 'ACME', cuit: '30-1', activo: false }] })
    if (ruta === '/proveedores/7/cuenta-corriente/composicion') return json({ ok: true, data: servidor.datos })
    throw new Error(`ruta inesperada ${ruta}`)
  }
  return servidor
}

const esperar = (ms = 5) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const texto = (nodo) => nodo.textContent.replace(/\u00a0/g, ' ')
const pulsar = async (nodo) => {
  assert.ok(nodo, 'no está el control')
  assert.ok(!propiedades(nodo).disabled, `deshabilitado: ${nodo.textContent}`)
  await act(async () => { await propiedades(nodo).onClick() })
  await esperar()
}

// El detalle simulado vuelve con el mismo mecanismo que los detalles reales.
function Detalle() {
  const { volver, rotulo, abrir } = useVolver()
  return createElement('div', null,
    createElement('button', { onClick: () => abrir('/comprobantes/pagos/3') }, 'Relacionado'),
    createElement('button', { onClick: volver }, rotulo ?? 'Volver al listado'))
}
let ubicacion
function Ubicacion() {
  ubicacion = router.useLocation()
  return null
}
const conPantalla = async (servidor, ruta, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = servidor.fetch
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  const camino = (path, element) => createElement(router.Route, { path, element })
  try {
    await act(async () => {
      raiz.render(createElement(router.MemoryRouter, { initialEntries: [ruta] },
        createElement(Ubicacion),
        createElement(router.Routes, null,
          camino('/proveedores/cuenta-corriente', createElement(Pagina)),
          camino('/comprobantes/:id', createElement(Detalle)),
          camino('/comprobantes/pagos/:id', createElement(Detalle)))))
    })
    await esperar()
    await prueba(contenedor)
  } finally {
    await act(async () => { raiz.unmount() })
    globalThis.fetch = anterior
  }
}
const filas = (c) => buscar(c, 'tbody')[0].childNodes

test('buscar en el maestro local, elegir un inactivo y ver columnas, residuo y pago sin detalle', async () => {
  const servidor = crearServidor()
  await conPantalla(servidor, '/proveedores/cuenta-corriente', async (c) => {
    assert.ok(propiedades(boton(c, 'Actualizar')).disabled)
    const campo = buscar(c, 'input')[0]
    await act(async () => { propiedades(campo).onChange({ target: { value: 'AC' } }) })
    await esperar(350)
    await pulsar(buscar(c, 'button').find((b) => b.textContent.startsWith('ACME')))
    assert.equal(ubicacion.search, '?proveedor=7')
    assert.deepEqual(buscar(c, 'th').map((t) => t.textContent), ['Fecha', 'Comprobante', 'Importe original', 'Debe', 'Haber', 'Saldo acumulado'])
    assert.ok(texto(c).includes('Inactivo') && texto(c).includes('$ 0,005001'))
    const historico = filas(c)[1]
    assert.ok(texto(historico).includes('Pago anterior (registro 9)'))
    assert.equal(buscar(historico, 'button').length, 0, 'sin enlace ficticio')
    assert.ok(texto(c).includes('Saldo general actual: $ 29,00'))
    assert.ok(!servidor.pedidos.some((p) => p.includes('/sync') || p.startsWith('/proveedores/buscar')))

    const consultas = () => servidor.pedidos.filter((p) => p.endsWith('/composicion')).length
    const antes = consultas()
    await pulsar(boton(c, 'Actualizar'))
    assert.equal(consultas(), antes + 1)
  })
})

test('el acumulado continúa entre páginas y el detalle vuelve al mismo proveedor y página', async () => {
  await conPantalla(crearServidor(), '/proveedores/cuenta-corriente?proveedor=7', async (c) => {
    assert.equal(filas(c).length, 25)
    await pulsar(boton(c, 'Siguiente'))
    assert.equal(ubicacion.search, '?proveedor=7&pagina=2')
    // La segunda página muestra el acumulado calculado sobre todo el resultado.
    assert.equal(filas(c).length, 5)
    assert.ok(texto(filas(c)[4]).endsWith('$ 29,00'))
    await pulsar(buscar(filas(c)[0], 'button')[0])
    assert.equal(ubicacion.pathname, '/comprobantes/25')
    await pulsar(boton(c, 'Relacionado'))
    await pulsar(boton(c, 'Volver a Cuenta Corriente'))
    assert.equal(ubicacion.pathname + ubicacion.search, '/proveedores/cuenta-corriente?proveedor=7&pagina=2')
    assert.equal(filas(c).length, 5)
  })
})

test('una discrepancia muestra ambos saldos y la diferencia exacta; un proveedor sin saldos lo informa', async () => {
  const alterada = composicion({ saldoComposicion: '29.000001', saldoGeneral: '29.000000', diferencia: '-0.000001', coinciden: false })
  await conPantalla(crearServidor(alterada), '/proveedores/cuenta-corriente?proveedor=7', async (c) => {
    for (const esperado of ['no concilia', 'Saldo de la composición: $ 29,000001', 'Saldo general: $ 29,00', '$ -0,000001']) {
      assert.ok(texto(c).includes(esperado), esperado)
    }
  })
  const vacia = composicion({ filas: [], saldoComposicion: '0.000000', saldoGeneral: '0.000000' })
  await conPantalla(crearServidor(vacia), '/proveedores/cuenta-corriente?proveedor=7', async (c) => {
    assert.ok(texto(c).includes('no tiene deuda pendiente ni crédito disponible'))
    assert.equal(buscar(c, 'table').length, 0)
  })
})
