import assert from 'node:assert/strict'
import test, { after, before, beforeEach } from 'node:test'
import { fileURLToPath } from 'node:url'

import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// Anulación y reversión desde los detalles reales (documento 14, sección 29.7), contra un servidor simulado con estado.
const documento = instalarDom()
const almacen = new Map()
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => { almacen.set(k, String(v)) }, removeItem: (k) => { almacen.delete(k) } },
})
const UUID = '11111111-2222-4333-8444-555555555555'
let vite, act, createElement, createRoot, router, DetallePago, DetalleActo

before(async () => {
  const { createServer } = await import('vite')
  ;({ act, createElement } = await import('react'))
  ;({ createRoot } = await import('react-dom/client'))
  router = await import('react-router-dom')
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  DetallePago = (await vite.ssrLoadModule('/src/components/comprobantes/detalle/DetallePago.jsx')).default
  DetalleActo = (await vite.ssrLoadModule('/src/components/comprobantes/detalle/DetalleActo.jsx')).default
})
after(async () => { await vite?.close() })
beforeEach(() => { almacen.clear() })

const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const FACTURA = { origen: 'comprobante', id: 1, tipo: 'Factura Compra A', tipo_codigo: 'FacCmp_A', punto_venta: 1, numero_comprobante: 1 }
const NOTA = { ...FACTURA, id: 4, tipo: 'Nota Crédito Compra A', tipo_codigo: 'NCCmp_A', numero_comprobante: 4 }
const documentos = [{ lado: 'debito', documento: FACTURA, importe: '300' }, { lado: 'credito', documento: NOTA, importe: '100' }]
const pago = (extra = {}) => ({
  id: 9, anticipo: false, confirmacionId: null, estado: 'EJECUTADA', punto_venta: 1, numero_comprobante: 7, fecha: '2026-03-10',
  registrado_el: '2026-03-10T12:00:00.000Z', operador: 'ana', proveedor: { razon_social: 'ACME', cuit: '30-1' }, tesoreria: 'Central',
  importe: '200', disponible: null, observaciones: null, medios: [], aplicaciones: [], movimientos: [], anulacion: null,
  accion: { bloqueo: null, restituciones: { documentos, cuentas: [{ cuenta: 'Caja', importe: '80' }, { cuenta: 'Banco', importe: '120' }] } },
  ...extra,
})
const acto = (extra = {}) => ({
  id: UUID, proveedor: { razon_social: 'ACME', cuit: '30-1' }, fecha: '2026-03-15', estado: 'VIGENTE', importe: '42', aplicaciones: [],
  accion: { bloqueo: null, restituciones: { documentos, cuentas: [] } }, ...extra,
})

// `responder` reemplaza la respuesta de la anulación; `registra` anula como el backend y devuelve el resultado guardado al repetir.
const crearServidor = (datos) => {
  const servidor = { sesion: { id: 'u1', empresaId: 'e1', sesionId: 's1' }, datos, envios: [], resultados: new Map(), responder: null }
  servidor.registra = (ruta, texto) => {
    const { operacionId, motivo } = JSON.parse(texto)
    if (!servidor.resultados.has(operacionId)) {
      const conjunta = ruta.match(/confirmaciones\/([^/]+)\//)?.[1]
      const conOrden = Boolean(servidor.datos.medios)
      servidor.resultados.set(operacionId, {
        ok: true, operacionId, saldos: [],
        ...(conjunta ? { anulacion: { confirmacionId: conjunta, documentos: [] } } : {}),
        ...(conOrden ? { ordenPago: { id: servidor.datos.id, estado: 'ANULADA' } } : {}),
      })
      servidor.datos = conOrden
        ? { ...servidor.datos, estado: 'ANULADA', accion: null, anulacion: { tipo: 'REGISTRO_ERRONEO', fecha: '2026-03-20', motivo, usuario: 'ana' } }
        : { ...servidor.datos, estado: 'REVERTIDO', accion: null }
    }
    return json(servidor.resultados.get(operacionId), 201)
  }
  servidor.fetch = async (url, opciones = {}) => {
    const ruta = String(url).split('/api')[1]
    if (ruta === '/auth/me') return json({ usuario: servidor.sesion })
    if (ruta.startsWith('/comprobantes/pagos/') || ruta.startsWith('/comprobantes/actos/')) {
      const { sesionId, empresaId, id: usuarioId } = servidor.sesion
      return json({ ok: true, data: { ...servidor.datos, alcance: { sesionId, empresaId, usuarioId } } })
    }
    if (ruta.startsWith('/ordenes-pago/') && opciones.method === 'POST') {
      servidor.envios.push({ ruta, cuerpo: opciones.body, alcance: opciones.headers.get('x-ses-alcance-confirmacion') })
      return (servidor.responder ?? servidor.registra)(ruta, opciones.body)
    }
    throw new Error(`ruta inesperada ${ruta}`)
  }
  return servidor
}
const conServidor = async (servidor, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = servidor.fetch
  try {
    await prueba()
  } finally {
    globalThis.fetch = anterior
  }
}

const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const montar = async (Pagina, ruta) => {
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  await act(async () => {
    raiz.render(createElement(router.MemoryRouter, { initialEntries: [ruta] },
      createElement(router.Routes, null, createElement(router.Route, { path: '/:tipo/:id', element: createElement(Pagina) }))))
  })
  await esperar()
  return { contenedor, desmontar: () => act(async () => { raiz.unmount() }) }
}
const pulsar = async (nodo) => {
  assert.ok(nodo, 'no está el control')
  assert.ok(!propiedades(nodo).disabled, `deshabilitado: ${nodo.textContent}`)
  await act(async () => { await propiedades(nodo).onClick() })
  await esperar()
}
const campo = (c, etiqueta) => [...buscar(c, 'input'), ...buscar(c, 'select')].find((n) => propiedades(n)['aria-label'] === etiqueta)
const escribir = (c, etiqueta, value) => act(async () => {
  const nodo = campo(c, etiqueta)
  assert.ok(nodo, `no está ${etiqueta}`)
  const nativo = Object.assign(nodo, { value, selectionStart: value.length, selectionEnd: value.length })
  propiedades(nodo).onChange({ target: nativo, currentTarget: nativo, nativeEvent: {}, persist() {} })
})
const dialogo = (c) => buscar(c, 'div').find((d) => propiedades(d)?.role === 'dialog')
const completar = async (c, accion, causa) => {
  await pulsar(boton(c, accion))
  if (causa) await escribir(c, 'Causa', causa)
  await escribir(c, 'Motivo', ' cargada por error ')
}

test('orden: exige causa y motivo, resume las variaciones y al confirmarse recarga el detalle anulado', async () => {
  const servidor = crearServidor(pago())
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar(DetallePago, '/pagos/9')
    await pulsar(boton(contenedor, 'Anular orden'))
    const texto = dialogo(contenedor).textContent
    for (const esperado of ['ACME', '+$ 300,00 al saldo pendiente', '+$ 100,00 al crédito disponible', 'Cuenta Caja: +$ 80,00', 'Cuenta Banco: +$ 120,00']) {
      assert.ok(texto.replace(/\u00a0/g, ' ').includes(esperado), esperado)
    }
    assert.ok(!texto.includes('confirmación completa'))
    assert.deepEqual(buscar(campo(contenedor, 'Causa'), 'option').map((o) => o.textContent), ['Elegir…', 'Devolución recibida', 'Registro erróneo'])
    await escribir(contenedor, 'Motivo', 'cargada por error')
    assert.ok(propiedades(boton(contenedor, 'Confirmar')).disabled, 'falta la causa')
    await escribir(contenedor, 'Causa', 'REGISTRO_ERRONEO')
    await pulsar(boton(contenedor, 'Confirmar'))

    const [{ ruta, cuerpo, alcance }] = servidor.envios
    assert.equal(ruta, '/ordenes-pago/9/anulacion')
    const { operacionId, fecha, ...resto } = JSON.parse(cuerpo)
    assert.match(operacionId, /^[0-9a-f-]{36}$/)
    assert.match(fecha, /^\d{4}-\d{2}-\d{2}$/)
    assert.deepEqual(resto, { motivo: 'cargada por error', tipo: 'REGISTRO_ERRONEO' })
    assert.equal(alcance, JSON.stringify(['s1', 'e1', 'u1']))
    assert.equal(almacen.size, 0)
    assert.equal(boton(contenedor, 'Anular orden'), undefined)
    assert.ok(contenedor.textContent.includes('Anulada') && contenedor.textContent.includes('cargada por error'))
    await desmontar()
  })
})

test('acción por tipo: conjunta, anticipo libre o bloqueado, sólo lectura y neto cero sin causa', async () => {
  const detalle = async (Pagina, datos, prueba) => {
    const servidor = crearServidor(datos)
    await conServidor(servidor, async () => {
      const { contenedor, desmontar } = await montar(Pagina, '/x/9')
      await prueba(contenedor, servidor)
      await desmontar()
    })
  }
  await detalle(DetallePago, pago({ confirmacionId: UUID }), async (c, servidor) => {
    await completar(c, 'Anular orden', 'DEVOLUCION_RECIBIDA')
    assert.ok(dialogo(c).textContent.includes('Se anula la confirmación completa'))
    await pulsar(boton(c, 'Confirmar'))
    assert.equal(servidor.envios[0].ruta, `/ordenes-pago/confirmaciones/${UUID}/anulacion`)
    assert.equal(boton(c, 'Anular orden'), undefined)
  })
  const anticipo = { anticipo: true, disponible: '150' }
  await detalle(DetallePago, pago({ ...anticipo, accion: { bloqueo: null, restituciones: { documentos: [], cuentas: [{ cuenta: 'Caja', importe: '150' }] } } }), async (c) => {
    await pulsar(boton(c, 'Anular anticipo'))
    assert.ok(dialogo(c).textContent.includes('No se modifican facturas'))
  })
  const aplicacion = { id: 3, fecha: '2026-03-12', importe: '60', credito: null, debito: FACTURA, operador: 'ana', reversion: null, acto: { tipo: 'aplicacion', id: UUID } }
  await detalle(DetallePago, pago({ ...anticipo, aplicaciones: [aplicacion], accion: { bloqueo: 'El anticipo tiene aplicaciones vigentes.', restituciones: { documentos: [], cuentas: [] } } }), async (c) => {
    assert.equal(boton(c, 'Anular anticipo'), undefined)
    assert.ok(c.textContent.includes('Anular anticipo: El anticipo tiene aplicaciones vigentes.'))
    assert.ok(boton(c, 'Ver aplicación'), 'conserva el enlace al acto de origen')
  })
  await detalle(DetallePago, pago({ accion: null }), async (c) => { assert.equal(boton(c, 'Anular orden'), undefined) })
  await detalle(DetalleActo, acto({ accion: null }), async (c) => { assert.equal(boton(c, 'Revertir aplicación de créditos'), undefined) })
  await detalle(DetalleActo, acto(), async (c, servidor) => {
    await completar(c, 'Revertir aplicación de créditos')
    assert.equal(campo(c, 'Causa'), undefined)
    assert.ok(dialogo(c).textContent.includes('sin movimientos de Tesorería'))
    await pulsar(boton(c, 'Confirmar'))
    assert.equal(servidor.envios[0].ruta, `/ordenes-pago/confirmaciones/${UUID}/anulacion`)
    assert.deepEqual(Object.keys(JSON.parse(servidor.envios[0].cuerpo)).sort(), ['fecha', 'motivo', 'operacionId'])
    assert.ok(c.textContent.includes('Revertida'))
    assert.equal(boton(c, 'Revertir aplicación de créditos'), undefined)
  })
})

test('respuesta perdida: se bloquea, sobrevive a la recarga y reenvía el mismo pedido hasta resolverlo', async () => {
  const servidor = crearServidor(pago())
  await conServidor(servidor, async () => {
    // El servidor registra y la respuesta no llega.
    servidor.responder = (ruta, cuerpo) => { servidor.registra(ruta, cuerpo); throw new Error('sin red') }
    const primera = await montar(DetallePago, '/pagos/9')
    await completar(primera.contenedor, 'Anular orden', 'REGISTRO_ERRONEO')
    await pulsar(boton(primera.contenedor, 'Confirmar'))
    assert.ok(primera.contenedor.textContent.includes('Todavía no pudimos confirmar'))
    assert.equal(boton(primera.contenedor, 'Anular orden'), undefined)
    await primera.desmontar()

    // Recarga: el detalle ya figura anulado, pero el pedido sigue pendiente. Una respuesta de otro pedido o de otro acto no lo resuelve.
    const { contenedor, desmontar } = await montar(DetallePago, '/pagos/9')
    const original = JSON.parse(servidor.envios[0].cuerpo).operacionId
    for (const ajena of [
      { operacionId: UUID, ordenPago: { id: 9, estado: 'ANULADA' } },
      { operacionId: original, ordenPago: { id: 10, estado: 'ANULADA' } },
      { operacionId: original },
    ]) {
      servidor.responder = () => json({ ok: true, saldos: [], ...ajena }, 201)
      await pulsar(boton(contenedor, 'Reintentar registro'))
      assert.ok(contenedor.textContent.includes('Todavía no pudimos confirmar'))
      assert.equal(almacen.size, 1)
    }
    // Un rechazo de permisos al reintentar tampoco prueba que no se registró.
    servidor.responder = () => json({ ok: false, code: 'SIN_PERMISO', error: 'sin permiso' }, 403)
    await pulsar(boton(contenedor, 'Reintentar registro'))
    assert.equal(almacen.size, 1)

    servidor.responder = null
    await pulsar(boton(contenedor, 'Reintentar registro'))
    assert.equal(new Set(servidor.envios.map((e) => e.cuerpo)).size, 1)
    assert.equal(servidor.resultados.size, 1)
    assert.equal(almacen.size, 0)
    assert.ok(contenedor.textContent.includes('Anulada') && !contenedor.textContent.includes('Todavía no pudimos'))
    await desmontar()
  })
})

test('el contexto del detalle se invalida si cambia antes de abrir la anulación o reversión', async () => {
  for (const [Pagina, ruta, datos, accion] of [
    [DetallePago, '/pagos/9', pago, 'Anular orden'],
    [DetalleActo, '/actos/' + UUID, acto, 'Revertir aplicación de créditos'],
  ]) {
    for (const cambio of [{ sesionId: 's2' }, { empresaId: 'e2' }, { id: 'u2' }]) {
      const servidor = crearServidor(datos())
      await conServidor(servidor, async () => {
        const { contenedor, desmontar } = await montar(Pagina, ruta)
        try {
          assert.ok(contenedor.textContent.includes('ACME'))
          servidor.sesion = { ...servidor.sesion, ...cambio }
          servidor.datos = datos({ proveedor: { razon_social: 'Otro proveedor', cuit: '30-2' } })

          await pulsar(boton(contenedor, accion))
          assert.ok(!dialogo(contenedor), 'el detalle anterior no puede abrir el diálogo')
          assert.ok(!boton(contenedor, accion), 'recargar es obligatorio antes de ofrecer la acción')
          assert.ok(!contenedor.textContent.includes('ACME'))
          assert.equal(servidor.envios.length, 0)

          await pulsar(boton(contenedor, 'Recargar detalle'))
          await pulsar(boton(contenedor, accion))
          assert.ok(dialogo(contenedor).textContent.includes('Otro proveedor'))
          assert.equal(servidor.envios.length, 0)
        } finally {
          await desmontar()
        }
      })
    }
  }
})

test('el pedido queda ligado a sesión, empresa y operador; un rechazo del acto se informa y libera', async () => {
  const servidor = crearServidor(acto())
  await conServidor(servidor, async () => {
    servidor.responder = () => { throw new Error('sin red') }
    const primera = await montar(DetalleActo, `/actos/${UUID}`)
    await completar(primera.contenedor, 'Revertir aplicación de créditos')
    await pulsar(boton(primera.contenedor, 'Confirmar'))
    await primera.desmontar()

    for (const otra of [{ sesionId: 's2' }, { empresaId: 'e2' }, { id: 'u2' }]) {
      servidor.sesion = { id: 'u1', empresaId: 'e1', sesionId: 's1', ...otra }
      const { contenedor, desmontar } = await montar(DetalleActo, `/actos/${UUID}`)
      assert.ok(!contenedor.textContent.includes('Todavía no pudimos'), JSON.stringify(otra))
      await desmontar()
    }

    almacen.clear()
    servidor.sesion = { id: 'u1', empresaId: 'e1', sesionId: 's1' }
    servidor.responder = () => json({ ok: false, code: 'FECHA_ANTERIOR', error: 'La fecha no puede ser anterior.' }, 409)
    const { contenedor, desmontar } = await montar(DetalleActo, `/actos/${UUID}`)
    await completar(contenedor, 'Revertir aplicación de créditos')
    await pulsar(boton(contenedor, 'Confirmar'))
    assert.ok(dialogo(contenedor).textContent.includes('La fecha no puede ser anterior.'))
    assert.equal(almacen.size, 0)

    // Cambia el contexto con el diálogo abierto: no se envía.
    const enviados = servidor.envios.length
    servidor.sesion = { id: 'u2', empresaId: 'e1', sesionId: 's3' }
    await pulsar(boton(contenedor, 'Confirmar'))
    assert.equal(servidor.envios.length, enviados)
    assert.ok(contenedor.textContent.includes('Cambió la sesión, la empresa o el operador'))
    assert.ok(!dialogo(contenedor), 'el cambio de contexto cierra el diálogo')
    assert.ok(boton(contenedor, 'Recargar detalle'))
    await desmontar()
  })
})
