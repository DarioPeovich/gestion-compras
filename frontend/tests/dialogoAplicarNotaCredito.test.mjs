import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// El diálogo real, montado con react-dom sobre un DOM mínimo, contra un servidor simulado que respeta el contrato del backend: la identidad
// guardada devuelve su resultado y unos saldos revisados que ya no rigen se rechazan.
const documento = instalarDom()
let vite, act, createElement, createRoot, Dialogo, Seccion

before(async () => {
  const { createServer } = await import('vite')
  ;({ act, createElement } = await import('react'))
  ;({ createRoot } = await import('react-dom/client'))
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  Dialogo = (await vite.ssrLoadModule('/src/components/comprobantes/aplicaciones/DialogoAplicarNotaCredito.jsx')).default
  Seccion = (await vite.ssrLoadModule('/src/components/comprobantes/aplicaciones/AplicacionesNotaCredito.jsx')).default
})
after(async () => { await vite?.close() })

const identificacion = (tipo, codigo, numero) => ({ tipo, tipo_codigo: codigo, punto_venta: 1, numero_comprobante: numero })

// `seGuarda` indica si el primer envío llega a guardarse antes de perderse la conexión.
const servidorSimulado = ({ seGuarda }) => {
  const estado = { disponible: '100.000000', saldo: '60.005001', aplicaciones: [], envios: [], resultados: new Map() }
  const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
  globalThis.fetch = async (_url, opciones = {}) => {
    if (opciones.method !== 'POST') {
      return json({
        ok: true, puedeOperar: true,
        nota: { id: 3, proveedor: 'ACME', ...identificacion('Nota Crédito Interna Compra', 'NCInt_Cmp', 3), fecha: '2026-03-10', disponible: estado.disponible },
        facturas: Number(estado.saldo) > 0 ? [{ id: 11, ...identificacion('Factura Compra A', 'FacCmp_A', 11), fecha: '2026-03-05', saldo: estado.saldo }] : [],
        aplicaciones: estado.aplicaciones.map((a) => ({ ...a, destino: { id: 11, ...identificacion('Factura Compra A', 'FacCmp_A', 11) } })),
      })
    }
    estado.envios.push(opciones.body)
    const pedido = JSON.parse(opciones.body)
    const primero = estado.envios.length === 1
    if (primero && !seGuarda) {
      estado.saldo = '40.000000' // Otro acto cambió la factura y el envío nunca llegó.
      throw new TypeError('conexión perdida')
    }
    const previo = estado.resultados.get(pedido.operacionId)
    if (previo) return previo.cuerpo === opciones.body ? json(previo.resultado, 201) : json({ ok: false, code: 'OPERACION_REUTILIZADA' }, 409)
    if (Number(pedido.saldoNota) !== Number(estado.disponible) || Number(pedido.saldoFactura) !== Number(estado.saldo)) {
      return json({ ok: false, code: 'SALDOS_CAMBIARON' }, 409)
    }
    estado.disponible = (Number(estado.disponible) - Number(pedido.importe)).toFixed(6)
    estado.saldo = (Number(estado.saldo) - Number(pedido.importe)).toFixed(6)
    const aplicacion = { id: estado.aplicaciones.length + 1, importe: pedido.importe, fecha: pedido.fecha, operador: 'Prueba, Ana', revertible: true }
    estado.aplicaciones.push(aplicacion)
    const resultado = { ok: true, aplicacion, nota: { id: 3, disponible: estado.disponible }, factura: { id: 11, saldo: estado.saldo } }
    estado.resultados.set(pedido.operacionId, { cuerpo: opciones.body, resultado })
    if (primero) throw new TypeError('respuesta perdida')
    return json(resultado, 201)
  }
  return estado
}

const montar = async (Componente, props) => {
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  await act(async () => { raiz.render(createElement(Componente, props)) })
  return { contenedor, desmontar: () => act(async () => { raiz.unmount() }) }
}
const pulsar = (nodo) => act(async () => { propiedades(nodo).onClick() })
const elegirFactura = (contenedor) => act(async () => { propiedades(buscar(contenedor, 'input').find((i) => propiedades(i).type === 'radio')).onChange() })

test('respuesta perdida: reintentar reenvía el pedido original, recupera su resultado y queda una sola aplicación', async () => {
  const anterior = globalThis.fetch
  const servidor = servidorSimulado({ seGuarda: true })
  let guardadas = 0, cerradas = 0
  try {
    const { contenedor, desmontar } = await montar(Dialogo, { notaId: 3, onCerrar: () => {}, onAplicada: () => { cerradas++ }, onGuardada: () => { guardadas++ } })
    assert.match(contenedor.textContent, /Nota Crédito Interna Compra 0001-00000003/)
    assert.match(contenedor.textContent, /Factura Compra A 00001-00000011/)
    assert.doesNotMatch(contenedor.textContent, /FacCmp_|NCInt_|NCCmp_/)
    await elegirFactura(contenedor)
    await pulsar(boton(contenedor, 'Confirmar aplicación'))

    // El servidor ya cambió los saldos, pero el diálogo no los recarga ni deja modificar el pedido.
    assert.equal(servidor.disponible, '39.994999')
    assert.match(contenedor.textContent, /No se pudo saber si la aplicación se guardó/)
    assert.match(contenedor.textContent, /Crédito disponible \$ 100,00/)
    assert.ok(buscar(contenedor, 'input').every((i) => propiedades(i).disabled))

    await pulsar(boton(contenedor, 'Reintentar'))
    assert.equal(servidor.envios.length, 2)
    assert.equal(servidor.envios[1], servidor.envios[0])
    assert.deepEqual(
      (({ saldoNota, saldoFactura, importe }) => ({ saldoNota, saldoFactura, importe }))(JSON.parse(servidor.envios[1])),
      { saldoNota: '100.000000', saldoFactura: '60.005001', importe: '60.005001' },
    )
    assert.equal(servidor.aplicaciones.length, 1)
    assert.match(contenedor.textContent, /La aplicación de \$ 60,005001 a Factura Compra A 00001-00000011 quedó registrada/)
    assert.match(contenedor.textContent, /Crédito disponible\$ 39,994999Saldo de la factura\$ 0,00/)
    assert.deepEqual([guardadas, cerradas], [1, 0])
    await desmontar()

    const historial = await montar(Seccion, { notaId: 3, onAbrirComprobante: () => {} })
    assert.match(historial.contenedor.textContent, /Factura Compra A 00001-00000011/)
    assert.doesNotMatch(historial.contenedor.textContent, /FacCmp_/)
    await historial.desmontar()
  } finally {
    globalThis.fetch = anterior
  }
})

test('si al reintentar los saldos cambiaron, se recargan y la nueva confirmación usa otra identidad', async () => {
  const anterior = globalThis.fetch
  const servidor = servidorSimulado({ seGuarda: false })
  let cerradas = 0
  try {
    const { contenedor, desmontar } = await montar(Dialogo, { notaId: 3, onCerrar: () => {}, onAplicada: () => { cerradas++ } })
    await elegirFactura(contenedor)
    await pulsar(boton(contenedor, 'Confirmar aplicación'))
    await pulsar(boton(contenedor, 'Reintentar'))
    assert.equal(servidor.envios[1], servidor.envios[0])
    assert.match(contenedor.textContent, /Los saldos cambiaron/)
    assert.match(contenedor.textContent, /\$ 40,00/)
    assert.equal(servidor.aplicaciones.length, 0)

    await elegirFactura(contenedor) // Un radio ya marcado no vuelve a emitir cambio en el navegador; acá repropone el máximo vigente.
    await pulsar(boton(contenedor, 'Confirmar aplicación'))
    const [viejo, , nuevo] = servidor.envios.map((e) => JSON.parse(e))
    assert.notEqual(nuevo.operacionId, viejo.operacionId)
    assert.deepEqual([nuevo.importe, nuevo.saldoFactura, servidor.aplicaciones.length, cerradas], ['40', '40.000000', 1, 1])
    await desmontar()
  } finally {
    globalThis.fetch = anterior
  }
})

test('el detalle de la nota conserva crédito, enlaces y reversión habilitada, sin alta directa', async () => {
  const anterior = globalThis.fetch
  const aplicacion = (id, extra) => ({
    id, importe: '10', fecha: '2026-03-12', operador: 'Prueba, Ana', destino: { id: 11, ...identificacion('Factura Compra A', 'FacCmp_A', 11) }, ...extra,
  })
  const abiertos = []
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      ok: true, puedeOperar: true,
      nota: { id: 3, proveedor: 'ACME', ...identificacion('Nota Crédito Interna Compra', 'NCInt_Cmp', 3), fecha: '2026-03-10', disponible: '80.000004' },
      facturas: [{ id: 11, ...identificacion('Factura Compra A', 'FacCmp_A', 11), fecha: '2026-03-05', saldo: '50' }],
      aplicaciones: [
        aplicacion(1, { revertible: true, acto: { tipo: 'aplicacion', id: 'abc' } }),
        aplicacion(2, { revertible: false, acto: { tipo: 'orden', id: 9 } }),
        aplicacion(3, { revertible: false, acto: null, reversion: { fecha: '2026-03-13', motivo: 'mal imputada', operador: 'Prueba, Ana' } }),
      ],
    }), { status: 200 })
    const { contenedor, desmontar } = await montar(Seccion, { notaId: 3, onAbrirComprobante: () => {}, onAbrir: (ruta) => abiertos.push(ruta) })
    assert.doesNotMatch(contenedor.textContent, /Aplicar a factura/)
    for (const texto of ['$ 80,000004', 'Revertida el 13/03/2026 por Prueba, Ana: mal imputada']) assert.ok(contenedor.textContent.includes(texto), texto)
    assert.equal(buscar(contenedor, 'button').filter((b) => b.textContent === 'Revertir').length, 1)
    await pulsar(boton(contenedor, 'Ver aplicación'))
    await pulsar(boton(contenedor, 'Ver orden'))
    assert.deepEqual(abiertos, ['/comprobantes/actos/abc', '/comprobantes/pagos/9'])
    await desmontar()
  } finally {
    globalThis.fetch = anterior
  }
})
