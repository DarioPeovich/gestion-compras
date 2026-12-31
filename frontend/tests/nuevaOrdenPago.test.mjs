import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// La pantalla real, montada con react-dom sobre un DOM mínimo, contra un servidor simulado con el contrato de pendientes y preparación.
const documento = instalarDom()
let vite, act, createElement, createRoot, Pagina

before(async () => {
  const { createServer } = await import('vite')
  ;({ act, createElement } = await import('react'))
  ;({ createRoot } = await import('react-dom/client'))
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  Pagina = (await vite.ssrLoadModule('/src/components/pagos/NuevaOrdenPagoPage.jsx')).default
})
after(async () => { await vite?.close() })

const doc = (tipo, id, comprobante, descripcion, saldo, total = saldo) => ({ tipo, id, comprobante, descripcion, fecha: '2026-03-10', total, saldo })
const FAC1 = doc('FACTURA', 1, 'FacCmp_A 0001-00000001', 'Factura Compra A', '80000.000000')
const FAC2 = doc('FACTURA', 2, 'FacCmp_A 0001-00000002', 'Factura Compra A', '70000.000000')
const NDEB = doc('NOTA_DEBITO', 3, 'NDCmp_A 0001-00000003', 'Nota Débito Compra A', '100.005001')
const NCRE = doc('NOTA_CREDITO', 4, 'NCCmp_A 0001-00000004', 'Nota Crédito Compra A', '100000.000000')
const ANTI = doc('ANTICIPO', 9, 'OrdPago 0003-00000009', 'Anticipo', '500.00')
const F1 = 'Factura Compra A 00001-00000001', F2 = 'Factura Compra A 00001-00000002', ND = 'Nota Débito Compra A 00001-00000003'
const NC = 'Nota Crédito Compra A 00001-00000004', AN = 'Anticipo 0003-00000009'

const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const PROVEEDORES = [{ id: 7, razon_social: 'ACME', cuit: '30-1' }, { id: 8, razon_social: 'OTRO', cuit: '30-2' }]

// Respuesta de preparación con el formato del backend; la distribución es la que el caso indique.
const preparada = (cuerpo, cruces, neto, documentos) => {
  const fila = (f) => {
    const saldo = documentos.find((d) => d.tipo === f.tipo && d.id === f.id).saldo
    return { ...f, fecha: '2026-03-10', saldo, saldoResultante: String(Number(saldo) - Number(f.importe)) }
  }
  const suma = (filas) => String(filas.reduce((t, f) => t + Number(f.importe), 0))
  return { ok: true, preparacion: { proveedorId: cuerpo.proveedorId, debitos: cuerpo.debitos.map(fila), creditos: cuerpo.creditos.map(fila), cruces, totalDebitos: suma(cuerpo.debitos), totalCreditos: suma(cuerpo.creditos), neto } }
}

const conServidor = async ({ pendientes, preparar }, prueba) => {
  const anterior = globalThis.fetch
  const pedidos = []
  globalThis.fetch = async (url, opciones = {}) => {
    const pedido = { metodo: opciones.method ?? 'GET', ruta: String(url).split('/api')[1], cuerpo: opciones.body && JSON.parse(opciones.body) }
    pedidos.push(pedido)
    if (pedido.ruta === '/auth/me') return json({ usuario: { id: 'u1', empresaId: 'e1', sesionId: 's1' } })
    if (pedido.ruta === '/movimientos-tesoreria/saldos') return json({ ok: true, cuentas: [] })
    if (pedido.ruta.startsWith('/proveedores/buscar')) return json({ data: PROVEEDORES })
    if (pedido.ruta.startsWith('/ordenes-pago/confirmaciones/pendientes')) return pendientes(Number(pedido.ruta.split('=')[1]))
    if (pedido.ruta === '/ordenes-pago/confirmaciones/preparacion') return preparar(pedido.cuerpo)
    throw new Error(`ruta inesperada ${pedido.metodo} ${pedido.ruta}`)
  }
  try {
    await prueba(pedidos)
    // La selección sólo consulta y prepara: nunca confirma ni anula.
    for (const { metodo, ruta } of pedidos) {
      assert.ok(metodo === 'GET' || ruta === '/ordenes-pago/confirmaciones/preparacion', `${metodo} ${ruta}`)
    }
  } finally {
    globalThis.fetch = anterior
  }
}
const preparado = (pedidos) => pedidos.filter((p) => p.ruta.endsWith('/preparacion')).at(-1).cuerpo
const lista = (debitos, creditos) => () => json({ ok: true, debitos, creditos })

const montar = async () => {
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  await act(async () => { raiz.render(createElement(Pagina)) })
  return { contenedor, desmontar: () => act(async () => { raiz.unmount() }) }
}
const pulsar = (nodo) => act(async () => { await propiedades(nodo).onClick() })
const porEtiqueta = (contenedor, etiqueta) => buscar(contenedor, 'input').find((n) => propiedades(n)['aria-label'] === etiqueta)
const nativoCon = (campo, value) => Object.assign(campo, { value, selectionStart: value.length, selectionEnd: value.length })
const cambiar = (campo, value = '') => act(async () => {
  const nativo = nativoCon(campo, value)
  propiedades(campo).onChange({ target: nativo, currentTarget: nativo, nativeEvent: {}, persist() {} })
})
const marcar = (contenedor, nombre) => cambiar(porEtiqueta(contenedor, `Seleccionar ${nombre}`))
const escribir = (contenedor, nombre, valor) => cambiar(porEtiqueta(contenedor, `Importe de ${nombre}`), valor)
const importe = (contenedor, nombre) => propiedades(porEtiqueta(contenedor, `Importe de ${nombre}`)).value
const marcada = (contenedor, nombre) => propiedades(porEtiqueta(contenedor, `Seleccionar ${nombre}`)).checked
const cabecera = (contenedor) => porEtiqueta(contenedor, 'Seleccionar todos los débitos')
const estadoCabecera = (contenedor) => [propiedades(cabecera(contenedor)).checked, cabecera(contenedor).indeterminate]
const revisarBoton = (contenedor) => boton(contenedor, 'Revisar selección')

const elegirProveedor = async (contenedor, nombre) => {
  const campo = buscar(contenedor, 'input').find((n) => propiedades(n).placeholder === 'Buscar por razón social o CUIT')
  await cambiar(campo, nombre.slice(0, 2))
  await act(async () => { await new Promise((r) => setTimeout(r, 450)) })
  await pulsar(buscar(contenedor, 'button').find((b) => b.textContent.startsWith(nombre)))
}

test('checkbox del encabezado: ninguno, algunos y todos; conserva los importes editados y no toca los créditos', async () => {
  await conServidor({ pendientes: lista([FAC1, FAC2], [NCRE, ANTI]) }, async () => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    assert.match(contenedor.textContent, /Sin informar/)
    assert.doesNotMatch(contenedor.textContent, /FacCmp_|NCCmp_|OrdPago 0/)
    assert.deepEqual(estadoCabecera(contenedor), [false, false])
    assert.equal(porEtiqueta(contenedor, 'Seleccionar todos los créditos'), undefined)
    assert.equal(revisarBoton(contenedor).hasAttribute('disabled'), true)

    await marcar(contenedor, F1)
    assert.equal(importe(contenedor, F1), '80.000')
    await escribir(contenedor, F1, '1234,5')
    await marcar(contenedor, NC)
    assert.deepEqual(estadoCabecera(contenedor), [false, true])

    await cambiar(cabecera(contenedor))
    assert.deepEqual(estadoCabecera(contenedor), [true, false])
    assert.deepEqual([importe(contenedor, F1), importe(contenedor, F2)], ['1.234,5', '70.000'])

    await cambiar(cabecera(contenedor))
    assert.deepEqual(estadoCabecera(contenedor), [false, false])
    assert.deepEqual([marcada(contenedor, F1), marcada(contenedor, F2), marcada(contenedor, NC), marcada(contenedor, AN)], [false, false, true, false])
    assert.match(contenedor.textContent, /Débitos seleccionados\$ 0,00Créditos a aplicar\$ 100\.000,00Importe a pagar—/)
    assert.match(contenedor.textContent, /reduzca los créditos en \$ 100\.000,00/)
    assert.equal(revisarBoton(contenedor).hasAttribute('disabled'), true)

    await cambiar(cabecera(contenedor))
    assert.equal(importe(contenedor, F1), '1.234,5')
    await desmontar()
  })
})

test('$150.000 en débitos y $100.000 en créditos: $50.000 a pagar; volver conserva la selección y se prepara de nuevo', async () => {
  const cruces = [
    { origen: 'NOTA_CREDITO', origenId: 4, debitoTipo: 'FACTURA', debitoId: 1, importe: '80000.000000' },
    { origen: 'NOTA_CREDITO', origenId: 4, debitoTipo: 'FACTURA', debitoId: 2, importe: '20000.000000' },
    { origen: 'ORDEN_PAGO', origenId: null, debitoTipo: 'FACTURA', debitoId: 2, importe: '50000.00' },
  ]
  await conServidor({ pendientes: lista([FAC1, FAC2], [NCRE]), preparar: (c) => json(preparada(c, cruces, '50000.00', [FAC1, FAC2, NCRE])) }, async (pedidos) => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    await cambiar(cabecera(contenedor))
    await marcar(contenedor, NC)
    assert.match(contenedor.textContent, /Débitos seleccionados\$ 150\.000,00Créditos a aplicar\$ 100\.000,00Importe a pagar\$ 50\.000,00/)

    await pulsar(revisarBoton(contenedor))
    assert.deepEqual(preparado(pedidos), {
      proveedorId: 7,
      debitos: [{ tipo: 'FACTURA', id: 1, importe: '80000' }, { tipo: 'FACTURA', id: 2, importe: '70000' }],
      creditos: [{ tipo: 'NOTA_CREDITO', id: 4, importe: '100000' }],
    })
    assert.match(contenedor.textContent, /Todavía no se registró ninguna operación/)
    assert.match(contenedor.textContent, new RegExp(`Importe a pagar${F2}\\$ 50\\.000,00`))
    assert.doesNotMatch(contenedor.textContent, /Los créditos cubren/)

    await pulsar(boton(contenedor, 'Volver a comprobantes'))
    assert.deepEqual([marcada(contenedor, F1), marcada(contenedor, NC), importe(contenedor, F2)], [true, true, '70.000'])

    await escribir(contenedor, F2, '60000')
    assert.match(contenedor.textContent, /Importe a pagar\$ 40\.000,00/)
    await pulsar(revisarBoton(contenedor))
    assert.equal(preparado(pedidos).debitos[1].importe, '60000')
    assert.equal(pedidos.filter((p) => p.metodo === 'POST').length, 2)
    await desmontar()
  })
})

test('neto cero con varios créditos parciales: permite revisar e indica que los créditos cubren el importe', async () => {
  const cruces = [
    { origen: 'NOTA_CREDITO', origenId: 4, debitoTipo: 'FACTURA', debitoId: 1, importe: '700.250000' },
    { origen: 'ANTICIPO', origenId: 9, debitoTipo: 'FACTURA', debitoId: 2, importe: '299.75' },
  ]
  await conServidor({ pendientes: lista([FAC1, FAC2], [NCRE, ANTI]), preparar: (c) => json(preparada(c, cruces, '0.00', [FAC1, FAC2, NCRE, ANTI])) }, async (pedidos) => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    for (const [nombre, valor] of [[F1, '700,25'], [F2, '299,75'], [NC, '700,25'], [AN, '299,75']]) {
      await marcar(contenedor, nombre)
      await escribir(contenedor, nombre, valor)
    }
    assert.match(contenedor.textContent, /Importe a pagar\$ 0,00/)
    await pulsar(revisarBoton(contenedor))
    assert.deepEqual(preparado(pedidos).creditos, [{ tipo: 'NOTA_CREDITO', id: 4, importe: '700.25' }, { tipo: 'ANTICIPO', id: 9, importe: '299.75' }])
    assert.match(contenedor.textContent, /Los créditos cubren el importe seleccionado/)
    await desmontar()
  })
})

test('precisión y saldo: se explica y señala la fila sin redondear ni perder lo ingresado', async () => {
  let respuesta
  await conServidor({ pendientes: lista([NDEB], [ANTI]), preparar: () => respuesta() }, async (pedidos) => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    await marcar(contenedor, ND)
    assert.equal(importe(contenedor, ND), '100,005001')

    // Más decimales que los admitidos: el valor queda como se escribió y no se puede continuar.
    await marcar(contenedor, AN)
    await escribir(contenedor, AN, '10,005')
    assert.equal(importe(contenedor, AN), '10,005')
    assert.match(contenedor.textContent, /El importe admite hasta 2 decimales/)
    await escribir(contenedor, ND, '100,0050011')
    assert.match(contenedor.textContent, /El importe admite hasta 6 decimales/)
    assert.equal(revisarBoton(contenedor).hasAttribute('disabled'), true)

    await escribir(contenedor, ND, '100,005001')
    await escribir(contenedor, AN, '10')
    respuesta = () => json({ ok: false, code: 'DISTRIBUCION_NO_REPRESENTABLE', error: 'x', neto: '90.005001' }, 409)
    await pulsar(revisarBoton(contenedor))
    assert.equal(preparado(pedidos).debitos[0].importe, '100.005001')
    assert.match(contenedor.textContent, /El importe a pagar \(\$ 90,005001\) no se puede expresar en centavos/)
    assert.deepEqual([importe(contenedor, ND), importe(contenedor, AN)], ['100,005001', '10'])

    respuesta = () => json({ ok: false, code: 'DISTRIBUCION_NO_REPRESENTABLE', error: 'x', origen: 'ANTICIPO', origenId: 9, debitoId: 3, importe: '0.005001' }, 409)
    await pulsar(revisarBoton(contenedor))
    const senaladas = () => buscar(contenedor, 'tr').filter((f) => f.hasAttribute('data-senalada'))
    assert.equal(senaladas().length, 2)

    respuesta = () => json({ ok: false, code: 'IMPORTE_EXCEDE_SALDO', error: 'x', tipo: 'ANTICIPO', id: 9, saldo: '5.00' }, 409)
    await pulsar(revisarBoton(contenedor))
    assert.equal(senaladas().length, 1)
    assert.match(senaladas()[0].textContent, /Anticipo 0003-00000009.*\$ 5,00.*Supera el saldo disponible/)
    assert.equal(importe(contenedor, AN), '10')
    assert.equal(revisarBoton(contenedor).hasAttribute('disabled'), true)
    await desmontar()
  })
})

test('cambiar de proveedor reinicia la selección y descarta la respuesta tardía del anterior', async () => {
  let soltar
  let lento = false
  const pendientes = (id) => {
    if (id === 8) return json({ ok: true, debitos: [FAC2], creditos: [] })
    if (!lento) return json({ ok: true, debitos: [FAC1], creditos: [] })
    return new Promise((r) => { soltar = () => r(json({ ok: true, debitos: [FAC1], creditos: [] })) })
  }
  await conServidor({ pendientes, preparar: () => new Promise((r) => { soltar = () => r(json({ ok: false, code: 'DOCUMENTO_NO_ELEGIBLE', error: 'x', tipo: 'FACTURA', id: 1 }, 409)) }) }, async () => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    await marcar(contenedor, F1)
    // Preparación en curso del proveedor anterior.
    await act(async () => { propiedades(revisarBoton(contenedor)).onClick() })
    await elegirProveedor(contenedor, 'OTRO')
    await act(async () => { soltar() })
    assert.equal(marcada(contenedor, F2), false)
    assert.doesNotMatch(contenedor.textContent, /ya no está disponible|Preparando/)
    assert.match(contenedor.textContent, /no tiene créditos disponibles/)

    // Consulta de pendientes del proveedor anterior que llega después.
    lento = true
    await elegirProveedor(contenedor, 'ACME')
    assert.match(contenedor.textContent, /Cargando comprobantes/)
    await elegirProveedor(contenedor, 'OTRO')
    await act(async () => { soltar() })
    assert.ok(porEtiqueta(contenedor, `Seleccionar ${F2}`))
    assert.equal(porEtiqueta(contenedor, `Seleccionar ${F1}`), undefined)
    await desmontar()
  })
})

test('carga con error y reintento, y proveedor sin comprobantes', async () => {
  let intentos = 0
  const pendientes = () => (++intentos === 1 ? json({ ok: false, error: 'No tiene permiso para confeccionar órdenes', code: 'SIN_PERMISO' }, 403) : json({ ok: true, debitos: [], creditos: [] }))
  await conServidor({ pendientes }, async () => {
    const { contenedor, desmontar } = await montar()
    assert.match(contenedor.textContent, /Busque un proveedor/)
    await elegirProveedor(contenedor, 'ACME')
    assert.match(contenedor.textContent, /No tiene permiso para confeccionar/)
    await pulsar(boton(contenedor, 'Reintentar'))
    assert.match(contenedor.textContent, /no tiene débitos pendientes.*no tiene créditos disponibles/)
    assert.equal(revisarBoton(contenedor).hasAttribute('disabled'), true)
    await desmontar()
  })
})

test('vencimiento de los débitos: muestra el registrado y «Sin informar» cuando es nulo', async () => {
  await conServidor({ pendientes: lista([{ ...FAC1, vencimiento: '2026-04-09' }, { ...FAC2, vencimiento: null }], []) }, async () => {
    const { contenedor, desmontar } = await montar()
    await elegirProveedor(contenedor, 'ACME')
    const celda = (nombre) => buscar(buscar(contenedor, 'tr').find((f) => f.textContent.includes(nombre)), 'td')[3].textContent
    assert.deepEqual([celda(F1), celda(F2)], ['09/04/2026', 'Sin informar'])
    await desmontar()
  })
})

test('el menú y la ruta ofrecen Pagos → Nueva Orden de Pago', async () => {
  const leer = (ruta) => readFile(new URL(`../src/${ruta}`, import.meta.url), 'utf8')
  assert.match(await leer('components/ui/layout/SESLayout.jsx'), /label: "Pagos"[^\n]*label: "Nueva Orden de Pago", to: "\/pagos\/nueva-orden"/)
  assert.match(await leer('router/AppRouter.jsx'), /path="\/pagos\/nueva-orden"[\s\S]{0,120}<NuevaOrdenPagoPage \/>/)
})
