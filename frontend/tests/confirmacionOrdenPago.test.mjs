import assert from 'node:assert/strict'
import test, { after, before, beforeEach } from 'node:test'
import { fileURLToPath } from 'node:url'

import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// Segundo paso, confirmación y recuperación sobre la pantalla real, contra un servidor simulado con estado.
const documento = instalarDom()
const almacen = new Map()
let sinEspacio = false
Object.defineProperty(globalThis, 'sessionStorage', {
  configurable: true,
  value: {
    getItem: (k) => almacen.get(k) ?? null,
    setItem: (k, v) => { if (sinEspacio) throw new Error('cuota'); almacen.set(k, String(v)) },
    removeItem: (k) => { almacen.delete(k) },
  },
})
const CLAVE = 'ses.ordenPago.pendiente'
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
beforeEach(() => { almacen.clear(); sinEspacio = false })

const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const F1 = 'Factura Compra A 00001-00000001'
const FACTURA = { tipo: 'FACTURA', id: 1, comprobante: 'FacCmp_A 0001-00000001', descripcion: 'Factura Compra A', fecha: '2026-03-10', total: '300.000000', saldo: '300.000000' }
const NOTA = { tipo: 'NOTA_CREDITO', id: 4, comprobante: 'NCCmp_A 0001-00000004', descripcion: 'Nota Crédito Compra A', fecha: '2026-03-10', total: '300.000000', saldo: '300.000000' }
const NC = 'Nota Crédito Compra A 00001-00000004'
const cuenta = (cuentaId, nombre, medios, tesoreriaId = 1, saldo = '1000.00') => ({ cuentaId, tesoreriaId, tesoreriaNombre: `Tesorería ${tesoreriaId}`, nombre, tipo: medios[0] === 'EFECTIVO' ? 'CAJA' : 'BANCO', saldo, medios })
const CUENTAS = [cuenta(10, 'Caja Central', ['EFECTIVO']), cuenta(20, 'Banco Uno', ['TRANSFERENCIA']), cuenta(21, 'Banco Dos', ['TRANSFERENCIA']), cuenta(22, 'Banco sin medios', []), cuenta(23, 'Banco sin apertura', ['TRANSFERENCIA'], 1, null)]

// Servidor con la sesión vigente y las operaciones registradas. `alConfirmar` reemplaza la respuesta; `registra` guarda como el backend.
const crearServidor = ({ cuentas = CUENTAS } = {}) => {
  const servidor = { sesion: { id: 'u1', empresaId: 'e1', sesionId: 's1' }, cuentas, ordenes: new Map(), pedidos: [], alConfirmar: null }
  servidor.registra = (texto) => {
    const cuerpo = JSON.parse(texto)
    if (!servidor.ordenes.has(cuerpo.operacionId)) {
      const medios = (cuerpo.medios ?? []).map((m, i) => ({ id: i + 1, referencia: null, ...m }))
      const importe = medios.reduce((t, m) => t + Number(m.importe), 0).toFixed(2)
      servidor.ordenes.set(cuerpo.operacionId, {
        ok: true, operacionId: cuerpo.operacionId,
        confirmacion: { id: cuerpo.operacionId, documentos: [...cuerpo.debitos, ...cuerpo.creditos].map((d) => ({ tipo: d.tipo, id: d.id, saldo: (Number(d.saldo) - Number(d.importe)).toFixed(6) })) },
        ...(medios.length ? { ordenPago: { id: 1, numero: '0001-00000007', importe, medios } } : {}),
        saldos: [...new Set(medios.map((m) => m.cuentaId))].map((cuentaId) => ({ cuentaId, saldo: '500.00' })),
      })
    }
    return json(servidor.ordenes.get(cuerpo.operacionId), 201)
  }
  servidor.fetch = async (url, opciones = {}) => {
    const ruta = String(url).split('/api')[1]
    servidor.pedidos.push({ ruta, cuerpo: opciones.body, alcance: opciones.headers?.get('x-ses-alcance-confirmacion') })
    if (ruta === '/auth/me') return json({ usuario: servidor.sesion })
    if (ruta.startsWith('/proveedores/buscar')) return json({ data: [{ id: 7, razon_social: 'ACME', cuit: '30-1' }] })
    if (ruta.startsWith('/ordenes-pago/confirmaciones/pendientes')) return json({ ok: true, debitos: [FACTURA], creditos: [NOTA] })
    if (ruta === '/movimientos-tesoreria/saldos') return json({ ok: true, cuentas: servidor.cuentas })
    if (ruta === '/ordenes-pago/confirmaciones/preparacion') {
      const cuerpo = JSON.parse(opciones.body)
      const fila = (f) => ({ ...f, fecha: '2026-03-10', saldo: '300.000000', saldoResultante: String(300 - Number(f.importe)) })
      const suma = (filas) => filas.reduce((t, f) => t + Number(f.importe), 0)
      return json({ ok: true, preparacion: {
        proveedorId: 7, debitos: cuerpo.debitos.map(fila), creditos: cuerpo.creditos.map(fila), cruces: [], fechaMinima: '2026-03-10',
        totalDebitos: suma(cuerpo.debitos).toFixed(6), totalCreditos: suma(cuerpo.creditos).toFixed(6), neto: (suma(cuerpo.debitos) - suma(cuerpo.creditos)).toFixed(2),
      } })
    }
    if (ruta === '/ordenes-pago/confirmaciones') return (servidor.alConfirmar ?? servidor.registra)(opciones.body)
    throw new Error(`ruta inesperada ${ruta}`)
  }
  servidor.confirmaciones = () => servidor.pedidos.filter((p) => p.ruta === '/ordenes-pago/confirmaciones').map((p) => p.cuerpo)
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

const esperar = (ms = 0) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const montar = async () => {
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  await act(async () => { raiz.render(createElement(Pagina)) })
  await esperar(5)
  return { contenedor, desmontar: () => act(async () => { raiz.unmount() }) }
}
const pulsar = async (nodo) => {
  assert.ok(nodo, 'no está el control')
  assert.ok(!propiedades(nodo).disabled, `deshabilitado: ${nodo.textContent}`)
  await act(async () => { await propiedades(nodo).onClick() })
  await esperar(5)
}
const porEtiqueta = (c, etiqueta) => [...buscar(c, 'input'), ...buscar(c, 'select'), ...buscar(c, 'button')].find((n) => propiedades(n)['aria-label'] === etiqueta)
const cambiar = (campo, value = '') => act(async () => {
  assert.ok(campo, 'no está el campo')
  const nativo = Object.assign(campo, { value, selectionStart: value.length, selectionEnd: value.length })
  propiedades(campo).onChange({ target: nativo, currentTarget: nativo, nativeEvent: {}, persist() {} })
})
const escribir = (c, etiqueta, valor) => cambiar(porEtiqueta(c, etiqueta), valor)
const deshabilitado = (c, texto) => Boolean(propiedades(boton(c, texto)).disabled)
const dialogo = (c) => buscar(c, 'div').find((d) => propiedades(d)?.role === 'dialog')
const opcionesDe = (c, etiqueta) => buscar(porEtiqueta(c, etiqueta), 'option').map((o) => o.textContent)

// Llega al segundo paso con la factura de $300 y, si se pide, el crédito por el importe indicado.
const alSegundoPaso = async (contenedor, credito) => {
  const campo = buscar(contenedor, 'input').find((n) => propiedades(n).placeholder === 'Buscar por razón social o CUIT')
  await cambiar(campo, 'AC')
  await esperar(450)
  await pulsar(buscar(contenedor, 'button').find((b) => b.textContent.startsWith('ACME')))
  await cambiar(porEtiqueta(contenedor, `Seleccionar ${F1}`))
  if (credito) {
    await cambiar(porEtiqueta(contenedor, `Seleccionar ${NC}`))
    await escribir(contenedor, `Importe de ${NC}`, credito)
  }
  await pulsar(boton(contenedor, 'Revisar selección'))
}
const agregar = async (c, medio, cuentaId, importe, referencia) => {
  await pulsar(boton(c, 'Agregar medio de pago'))
  await escribir(c, 'Medio', medio)
  if (cuentaId) await escribir(c, 'Cuenta', String(cuentaId))
  await escribir(c, 'Importe del medio', importe)
  if (referencia) await escribir(c, 'Referencia', referencia)
  await pulsar(boton(dialogo(c), 'Agregar'))
}
const registrar = async (c) => {
  await pulsar(boton(c, 'Revisar y registrar'))
  await pulsar(boton(dialogo(c), 'Confirmar registro'))
}

test('efectivo y transferencia: filtros de cuentas, referencia obligatoria, edición, faltante y exceso, confirmación y resultado', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    assert.match(contenedor.textContent, /Ver distribución y saldos resultantes.*Tesorería: Tesorería 1/)
    assert.equal(porEtiqueta(contenedor, 'Tesorería'), undefined)
    assert.match(contenedor.textContent, /Falta cubrir\$ 300,00/)
    assert.equal(deshabilitado(contenedor, 'Revisar y registrar'), true)

    await pulsar(boton(contenedor, 'Agregar medio de pago'))
    assert.deepEqual(opcionesDe(contenedor, 'Medio'), ['Seleccione un medio', 'Efectivo', 'Transferencia'])
    await escribir(contenedor, 'Medio', 'TRANSFERENCIA')
    assert.deepEqual(opcionesDe(contenedor, 'Cuenta'), ['Seleccione una cuenta', 'Banco Uno', 'Banco Dos'])
    await escribir(contenedor, 'Cuenta', '20')
    await escribir(contenedor, 'Importe del medio', '250')
    assert.equal(deshabilitado(dialogo(contenedor), 'Agregar'), true)
    await escribir(contenedor, 'Referencia', 'TR-1')
    await pulsar(boton(dialogo(contenedor), 'Agregar'))
    await agregar(contenedor, 'EFECTIVO', null, '100')
    assert.match(contenedor.textContent, /Exceso\$ 50,00/)
    assert.equal(deshabilitado(contenedor, 'Revisar y registrar'), true)

    await pulsar(porEtiqueta(contenedor, 'Editar línea 2'))
    await escribir(contenedor, 'Importe del medio', '50')
    await pulsar(boton(dialogo(contenedor), 'Guardar'))
    assert.match(contenedor.textContent, /Diferencia\$ 0,00/)
    await agregar(contenedor, 'EFECTIVO', null, '1')
    await pulsar(porEtiqueta(contenedor, 'Quitar línea 3'))

    // Volver conserva la selección y los medios; hay que preparar de nuevo.
    await pulsar(boton(contenedor, 'Volver a comprobantes'))
    assert.equal(propiedades(porEtiqueta(contenedor, `Seleccionar ${F1}`)).checked, true)
    await pulsar(boton(contenedor, 'Revisar selección'))
    assert.match(contenedor.textContent, /Banco UnoTR-1/)

    await pulsar(boton(contenedor, 'Revisar y registrar'))
    assert.match(dialogo(contenedor).textContent, /ACME.*Tesorería 1.*Banco Uno.*TR-1.*Importe: \$ 300,00.*ya deben haberse realizado/)
    await pulsar(boton(dialogo(contenedor), 'Confirmar registro'))

    const [cuerpo] = servidor.confirmaciones().map((c) => JSON.parse(c))
    assert.match(cuerpo.operacionId, /^[0-9a-f-]{36}$/)
    assert.deepEqual({ ...cuerpo, operacionId: null, fecha: null }, {
      operacionId: null, fecha: null, proveedorId: 7, debitos: [{ tipo: 'FACTURA', id: 1, importe: '300', saldo: '300.000000' }], creditos: [], tesoreriaId: 1,
      medios: [{ medio: 'TRANSFERENCIA', cuentaId: 20, importe: '250', referencia: 'TR-1' }, { medio: 'EFECTIVO', cuentaId: 10, importe: '50' }],
    })
    assert.match(contenedor.textContent, /Orden de Pago registradaACMENúmero 0001-00000007 · \$ 300,00.*Saldos resultantes.*Caja Central: \$ 500,00/)
    assert.equal(almacen.has(CLAVE), false)
    await pulsar(boton(contenedor, 'Nueva Orden de Pago'))
    assert.match(contenedor.textContent, /Busque un proveedor/)
    await desmontar()
  })
})

test('neto cero: aplica créditos sin consultar cuentas ni enviar Tesorería o medios', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor, '300')
    assert.equal(boton(contenedor, 'Agregar medio de pago'), undefined)
    await pulsar(boton(contenedor, 'Aplicar créditos'))
    assert.match(dialogo(contenedor).textContent, /ACME.*Importe a cancelar con créditos: \$ 300,00.*No se emitirá una Orden de Pago ni se registrarán movimientos de Tesorería/)
    await pulsar(boton(dialogo(contenedor), 'Cancelar'))
    assert.equal(servidor.confirmaciones().length, 0)
    await pulsar(boton(contenedor, 'Aplicar créditos'))
    await pulsar(boton(dialogo(contenedor), 'Confirmar aplicación'))
    const cuerpo = JSON.parse(servidor.confirmaciones()[0])
    assert.deepEqual(Object.keys(cuerpo).sort(), ['creditos', 'debitos', 'fecha', 'operacionId', 'proveedorId'])
    assert.equal(servidor.pedidos.some((p) => p.ruta.startsWith('/movimientos-tesoreria')), false)
    assert.match(contenedor.textContent, /Créditos aplicados/)
    assert.doesNotMatch(contenedor.textContent, /Número/)
    await desmontar()
  })
})

test('saldos cambiados: informa, exige preparar otra vez, conserva los importes y usa otra identidad', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'EFECTIVO', null, '300')
    servidor.alConfirmar = () => json({ ok: false, code: 'SALDOS_CAMBIARON', error: 'x', cambios: [{ tipo: 'FACTURA', id: 1, saldo: '299.000000' }] }, 409)
    await registrar(contenedor)
    assert.match(contenedor.textContent, new RegExp(`Los saldos cambiaron.*${F1}: \\$ 299,00.*prepárela de nuevo`))
    assert.equal(deshabilitado(contenedor, 'Revisar y registrar'), true)
    assert.equal(almacen.has(CLAVE), false)

    await pulsar(boton(contenedor, 'Volver a comprobantes'))
    assert.equal(propiedades(porEtiqueta(contenedor, `Importe de ${F1}`)).value, '300')
    assert.equal(buscar(contenedor, 'tr').filter((f) => f.hasAttribute('data-senalada')).length, 1)
    await escribir(contenedor, `Importe de ${F1}`, '299')
    await pulsar(boton(contenedor, 'Revisar selección'))
    await pulsar(porEtiqueta(contenedor, 'Editar línea 1'))
    await escribir(contenedor, 'Importe del medio', '299')
    await pulsar(boton(dialogo(contenedor), 'Guardar'))
    servidor.alConfirmar = null
    await registrar(contenedor)
    const [primero, segundo] = servidor.confirmaciones().map((c) => JSON.parse(c))
    assert.notEqual(primero.operacionId, segundo.operacionId)
    assert.equal(servidor.confirmaciones().length, 2)
    await desmontar()
  })
})

test('saldo negativo en dos bancos: se acepta cada cuenta y se reenvía la misma operación', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'TRANSFERENCIA', 20, '200', 'A')
    await agregar(contenedor, 'TRANSFERENCIA', 21, '100', 'B')
    servidor.alConfirmar = () => json({ ok: false, code: 'CONFIRMAR_SALDO_NEGATIVO', error: 'x', cuentas: [{ cuentaId: 20, saldoResultante: '-10.00' }, { cuentaId: 21, saldoResultante: '-20.00' }] }, 409)
    await registrar(contenedor)
    assert.match(dialogo(contenedor).textContent, /Banco Uno quedará con saldo \$ -10,00.*Banco Dos quedará con saldo/)
    await cambiar(porEtiqueta(contenedor, 'Aceptar Banco Uno'))
    assert.equal(deshabilitado(dialogo(contenedor), 'Registrar con saldo negativo'), true)
    await cambiar(porEtiqueta(contenedor, 'Aceptar Banco Dos'))
    servidor.alConfirmar = null
    await pulsar(boton(dialogo(contenedor), 'Registrar con saldo negativo'))
    const [primero, segundo] = servidor.confirmaciones().map((c) => JSON.parse(c))
    assert.deepEqual(segundo, { ...primero, confirmarSaldosNegativos: [20, 21] })
    assert.match(contenedor.textContent, /Orden de Pago registrada/)
    await desmontar()
  })
})

test('respuesta perdida: tras recargar bloquea, reintenta el mismo cuerpo y recupera una sola orden', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    let { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'EFECTIVO', null, '300')
    servidor.alConfirmar = (texto) => { servidor.registra(texto); throw new TypeError('sin respuesta') }
    await registrar(contenedor)
    assert.match(contenedor.textContent, /Todavía no pudimos confirmar si la operación quedó registrada/)
    const guardado = JSON.parse(almacen.get(CLAVE))
    assert.deepEqual(Object.keys(guardado).sort(), ['alcance', 'cuerpo', 'resumen'])
    assert.doesNotMatch(almacen.get(CLAVE), /token|cookie|password/i)
    await desmontar()

    ;({ contenedor, desmontar } = await montar())
    assert.equal(servidor.confirmaciones().length, 1)
    assert.equal(buscar(contenedor, 'input').length, 0)
    assert.deepEqual(buscar(contenedor, 'button').map((b) => b.textContent), ['Reintentar registro'])

    // Errores que no prueban nada: el pedido sigue pendiente.
    const rechazo = (status, code) => () => json({ ok: false, error: 'No autorizado', ...(code ? { code } : {}) }, status)
    for (const respuesta of [rechazo(403, 'SIN_AUTORIZACION'), rechazo(401), rechazo(500), rechazo(409, 'FRONTEND_INCOMPATIBLE'), () => new Response('<html>', { status: 200 })]) {
      servidor.alConfirmar = respuesta
      await pulsar(boton(contenedor, 'Reintentar registro'))
      assert.match(contenedor.textContent, /Todavía no pudimos confirmar/)
      assert.equal(almacen.has(CLAVE), true)
    }

    servidor.alConfirmar = null
    await pulsar(boton(contenedor, 'Reintentar registro'))
    const enviados = servidor.confirmaciones()
    assert.equal(new Set(enviados).size, 1)
    const cabeceras = servidor.pedidos.filter((p) => p.ruta === '/ordenes-pago/confirmaciones').map((p) => p.alcance)
    assert.deepEqual([...new Set(cabeceras)], [JSON.stringify(['s1', 'e1', 'u1'])])
    assert.equal(servidor.ordenes.size, 1)
    assert.equal([...servidor.ordenes.values()][0].ordenPago.medios.length, 1)
    assert.match(contenedor.textContent, /Orden de Pago registradaACMENúmero 0001-00000007/)
    assert.equal(almacen.has(CLAVE), false)
    await desmontar()
  })
})

test('otra sesión, empresa u operador no recuperan el pedido; sin almacenamiento no se envía', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    let { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'EFECTIVO', null, '300')
    sinEspacio = true
    await registrar(contenedor)
    assert.match(contenedor.textContent, /no permitió guardar el pedido/)
    assert.equal(servidor.confirmaciones().length, 0)
    sinEspacio = false
    servidor.alConfirmar = () => { throw new TypeError('sin respuesta') }
    await registrar(contenedor)
    await desmontar()

    const original = { ...servidor.sesion }
    for (const cambio of [{ sesionId: 's2' }, { empresaId: 'e2' }, { id: 'u2' }]) {
      servidor.sesion = { ...original, ...cambio }
      ;({ contenedor, desmontar } = await montar())
      assert.match(contenedor.textContent, /Busque un proveedor/)
      assert.doesNotMatch(contenedor.textContent, /Todavía no pudimos/)
      await desmontar()
    }

    // La sesión cambia con el pedido a la vista: el reintento no lo envía.
    servidor.sesion = original
    ;({ contenedor, desmontar } = await montar())
    servidor.sesion = { ...original, sesionId: 's3' }
    await pulsar(boton(contenedor, 'Reintentar registro'))
    assert.equal(servidor.confirmaciones().length, 1)
    assert.match(contenedor.textContent, /Busque un proveedor/)
    await desmontar()
  })
})

test('un pedido preparado o pendiente de aceptar saldo negativo queda ligado a su sesión original', async () => {
  const servidor = crearServidor()
  const original = servidor.sesion
  await conServidor(servidor, async () => {
    let { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'TRANSFERENCIA', 20, '300', 'A')
    servidor.sesion = { ...original, sesionId: 's2' }
    await registrar(contenedor)
    assert.equal(servidor.confirmaciones().length, 0, 'no se envía si cambió la sesión desde la preparación')
    await desmontar()

    servidor.sesion = original
    ;({ contenedor, desmontar } = await montar())
    try {
      await alSegundoPaso(contenedor)
      await agregar(contenedor, 'TRANSFERENCIA', 20, '300', 'A')
      servidor.alConfirmar = () => json({
        ok: false, code: 'CONFIRMAR_SALDO_NEGATIVO', error: 'saldo negativo',
        cuentas: [{ cuentaId: 20, saldoResultante: '-10.00' }],
      }, 409)
      await registrar(contenedor)
      await cambiar(porEtiqueta(contenedor, 'Aceptar Banco Uno'))
      servidor.sesion = { sesionId: 's2', empresaId: 'e2', id: 'u2' }
      servidor.alConfirmar = null
      await pulsar(boton(dialogo(contenedor), 'Registrar con saldo negativo'))
      assert.equal(servidor.confirmaciones().length, 1, 'no se reenvía bajo la nueva identidad')
      assert.equal(servidor.ordenes.size, 0)
      assert.match(contenedor.textContent, /Cambió la sesión/)
    } finally {
      await desmontar()
    }
  })
})

test('un 201 incompleto o de otra operación conserva el pedido hasta recuperar la orden registrada', async () => {
  const servidor = crearServidor()
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    try {
      await alSegundoPaso(contenedor)
      await agregar(contenedor, 'EFECTIVO', null, '300')
      servidor.alConfirmar = async (texto) => {
        const { ordenPago, ...sinOrden } = await servidor.registra(texto).json()
        return json(sinOrden, 201)
      }
      await registrar(contenedor)
      assert.match(contenedor.textContent, /Todavía no pudimos confirmar/)
      assert.doesNotMatch(contenedor.textContent, /Créditos aplicados/)
      const guardado = almacen.get(CLAVE)
      assert.ok(guardado)

      servidor.alConfirmar = async (texto) => {
        const resultado = await servidor.registra(texto).json()
        return json({ ...resultado, confirmacion: { ...resultado.confirmacion, id: 'otra-operacion' } }, 201)
      }
      await pulsar(boton(contenedor, 'Reintentar registro'))
      assert.equal(almacen.get(CLAVE), guardado)
      assert.deepEqual(buscar(contenedor, 'button').map((b) => b.textContent), ['Reintentar registro'])

      servidor.alConfirmar = null
      await pulsar(boton(contenedor, 'Reintentar registro'))
      assert.equal(new Set(servidor.confirmaciones()).size, 1)
      assert.equal(servidor.ordenes.size, 1)
      assert.match(contenedor.textContent, /Orden de Pago registrada/)
      assert.equal(almacen.has(CLAVE), false)
    } finally {
      await desmontar()
    }
  })
})

test('varias Tesorerías: selector, y confirmación antes de quitar las líneas', async () => {
  const servidor = crearServidor({ cuentas: [...CUENTAS, cuenta(30, 'Caja Sucursal', ['EFECTIVO'], 2)] })
  await conServidor(servidor, async () => {
    const { contenedor, desmontar } = await montar()
    await alSegundoPaso(contenedor)
    await agregar(contenedor, 'EFECTIVO', null, '300')
    await escribir(contenedor, 'Tesorería', '2')
    assert.match(dialogo(contenedor).textContent, /Se quitarán los medios/)
    await pulsar(boton(dialogo(contenedor), 'Cancelar'))
    assert.match(contenedor.textContent, /Diferencia\$ 0,00/)
    await escribir(contenedor, 'Tesorería', '2')
    await pulsar(boton(dialogo(contenedor), 'Cambiar y quitar'))
    assert.match(contenedor.textContent, /Falta cubrir\$ 300,00/)
    await pulsar(boton(contenedor, 'Agregar medio de pago'))
    assert.deepEqual(opcionesDe(contenedor, 'Medio'), ['Seleccione un medio', 'Efectivo'])
    await desmontar()
  })
})
