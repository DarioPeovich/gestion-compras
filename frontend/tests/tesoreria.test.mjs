import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'

import { conSaldoProgresivo, errorDeImporte, saldoRegistrado } from '../src/components/tesoreria/tesoreria.js'
import { boton, buscar, instalarDom, propiedades } from './domMinimo.mjs'

// Pantallas reales de Tesorería montadas con react-dom sobre un DOM mínimo, contra un servidor simulado.
const documento = instalarDom()
let vite, act, createElement, createRoot, Movimientos, Configuracion, Dialogo, Toasts

before(async () => {
  const { createServer } = await import('vite')
  ;({ act, createElement } = await import('react'))
  ;({ createRoot } = await import('react-dom/client'))
  vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'silent',
  })
  const cargar = async (ruta) => (await vite.ssrLoadModule(ruta)).default
  Movimientos = await cargar('/src/components/tesoreria/MovimientosTesoreriaPage.jsx')
  Configuracion = await cargar('/src/components/tesoreria/TesoreriaConfiguracionPage.jsx')
  Dialogo = await cargar('/src/components/tesoreria/DialogoMovimiento.jsx')
  Toasts = await cargar('/src/components/ui/feedback/SESToastProvider.jsx')
})
after(async () => { await vite?.close() })

const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const conServidor = async (responder, prueba) => {
  const anterior = globalThis.fetch
  const pedidos = []
  globalThis.fetch = async (url, opciones = {}) => {
    const pedido = { metodo: opciones.method ?? 'GET', ruta: String(url).split('/api')[1], cuerpo: opciones.body }
    pedidos.push(pedido)
    return responder(pedido)
  }
  try {
    await prueba(pedidos)
  } finally {
    globalThis.fetch = anterior
  }
}
const montar = async (Componente, props = {}) => {
  const contenedor = documento.createElement('div')
  const raiz = createRoot(contenedor)
  await act(async () => { raiz.render(createElement(Toasts, null, createElement(Componente, props))) })
  return { contenedor, desmontar: () => act(async () => { raiz.unmount() }) }
}
const pulsar = (nodo) => act(async () => { await propiedades(nodo).onClick() })
const escribir = (contenedor, etiqueta, valor) => act(async () => {
  const campo = [...buscar(contenedor, 'input'), ...buscar(contenedor, 'select')].find((n) => propiedades(n)['aria-label'] === etiqueta)
  const nativo = Object.assign(campo, { value: valor, selectionStart: valor.length, selectionEnd: valor.length })
  propiedades(campo).onChange({ target: nativo, currentTarget: nativo, nativeEvent: {}, persist() {} })
})
const tarjeta = (contenedor, nombre) => buscar(contenedor, 'button')
  .find((b) => propiedades(b)['aria-pressed'] !== undefined && b.textContent.startsWith(nombre))
const importeDe = (contenedor) => propiedades(buscar(contenedor, 'input').find((n) => propiedades(n)['aria-label'] === 'Importe')).value

const cuenta = (cuentaId, nombre, tipo, saldo, tesoreriaId = 1) => ({ cuentaId, tesoreriaId, tesoreriaNombre: `Tesorería ${tesoreriaId}`, nombre, tipo, saldo })

test('saldo progresivo: exacto, por fecha e identificador sobre todo el historial', () => {
  const mov = (id, fecha, sentido, importe) => ({ id, fecha, sentido, importe })
  const filas = conSaldoProgresivo([
    mov(12, '2026-03-02', 'SALIDA', '0.30'), mov(9, '2026-03-02', 'ENTRADA', '0.20'), mov(3, '2026-03-01', 'ENTRADA', '0.10'),
    mov(10, '2026-03-02', 'ENTRADA', '9999999999999.99'), mov(2, '2026-03-05', 'SALIDA', '9999999999999.99'),
  ])
  assert.deepEqual(filas.map((f) => [f.id, f.saldo]), [[3, '0.10'], [9, '0.30'], [10, '10000000000000.29'], [12, '9999999999999.99'], [2, '0.00']])
})

test('sin apertura no es cero; la caja no admite apertura negativa y los movimientos exigen importe positivo', () => {
  assert.equal(saldoRegistrado(null), 'Sin saldo inicial')
  assert.equal(saldoRegistrado('0.00'), '$ 0,00')
  assert.match(errorDeImporte('apertura', 'CAJA', '-1'), /caja/)
  assert.equal(errorDeImporte('apertura', 'BANCO', '-1'), null)
  assert.equal(errorDeImporte('apertura', 'CAJA', '0'), null)
  for (const importe of ['', '0', '-1', '1.001']) assert.ok(errorDeImporte('egreso', 'BANCO', importe), importe)
})

test('una sola Tesorería sin selector; la tabla muestra lo más reciente primero con su saldo y ofrece las acciones de cada cuenta', async () => {
  const cuentas = [cuenta(1, 'Caja General', 'CAJA', null), cuenta(2, 'Banco', 'BANCO', '0.00')]
  const movimientos = [
    { id: 1, fecha: '2026-03-01', sentido: 'ENTRADA', importe: '0.00', concepto: 'Saldo inicial' },
    { id: 2, fecha: '2026-03-02', sentido: 'ENTRADA', importe: '100.00', concepto: 'Depósito' },
    { id: 3, fecha: '2026-03-02', sentido: 'SALIDA', importe: '100.00', concepto: 'Comisión' },
  ]
  await conServidor(({ ruta }) => (ruta.endsWith('/saldos') ? json({ ok: true, cuentas }) : json({ ok: true, movimientos: ruta.includes('/2/') ? movimientos : [] })), async () => {
    const { contenedor, desmontar } = await montar(Movimientos)
    assert.match(tarjeta(contenedor, 'Caja General').textContent, /^Caja GeneralCajaARSSaldo registradoSin saldo inicial$/)
    assert.match(tarjeta(contenedor, 'Banco').textContent, /^BancoBancoARSSaldo registrado\$ 0,00$/)
    assert.match(contenedor.textContent, /Tesorería 1/)
    assert.equal(buscar(contenedor, 'select').length, 0)
    await pulsar(tarjeta(contenedor, 'Caja General'))
    assert.ok(boton(contenedor, 'Registrar saldo inicial'))
    assert.ok(!boton(contenedor, 'Registrar ingreso'))
    await pulsar(tarjeta(contenedor, 'Banco'))
    assert.ok(boton(contenedor, 'Registrar ingreso') && boton(contenedor, 'Registrar egreso'))
    assert.ok(!boton(contenedor, 'Registrar saldo inicial'))
    assert.match(contenedor.textContent, /Comisión\$ 100,00\$ 0,00.*Depósito\$ 100,00\$ 100,00.*Saldo inicial\$ 0,00\$ 0,00/)
    await desmontar()
  })
})

test('apertura sin respuesta: se puede reintentar aunque la cuenta ya figure abierta, sin duplicarla', async () => {
  const guardadas = new Map()
  let perder = true
  await conServidor(({ metodo, ruta, cuerpo }) => {
    if (metodo !== 'POST') {
      const abierta = guardadas.size > 0
      if (ruta.endsWith('/saldos')) return json({ ok: true, cuentas: [cuenta(2, 'Banco', 'BANCO', abierta ? '-500.00' : null)] })
      return json({ ok: true, movimientos: abierta ? [{ id: 1, fecha: '2026-03-01', sentido: 'SALIDA', importe: '500.00', concepto: 'Saldo inicial' }] : [] })
    }
    const pedido = JSON.parse(cuerpo)
    if (!pedido.confirmarSaldoNegativo) return json({ ok: false, code: 'CONFIRMAR_SALDO_NEGATIVO', error: 'x', saldoResultante: '-500.00' }, 409)
    guardadas.set(pedido.operacionId, cuerpo)
    if (perder) { perder = false; throw new TypeError('respuesta perdida') }
    return json({ ok: true }, 201)
  }, async (pedidos) => {
    const REINTENTAR = 'Reintentar registro del saldo inicial'
    const { contenedor, desmontar } = await montar(Movimientos)
    await pulsar(tarjeta(contenedor, 'Banco'))
    await pulsar(boton(contenedor, 'Registrar saldo inicial'))
    await escribir(contenedor, 'Importe', '-500')
    await pulsar(boton(contenedor, 'Registrar'))
    await pulsar(boton(contenedor, 'Confirmar saldo negativo'))
    await pulsar(boton(contenedor, 'Cerrar'))

    assert.equal(propiedades(tarjeta(contenedor, 'Banco'))['aria-pressed'], true)
    assert.match(tarjeta(contenedor, 'Banco').textContent, /\$ -500,00/)
    assert.ok(boton(contenedor, 'Registrar ingreso'))
    await pulsar(boton(contenedor, REINTENTAR))
    await pulsar(boton(contenedor, 'Reintentar'))

    const envios = pedidos.filter((p) => p.metodo === 'POST').map((p) => p.cuerpo)
    assert.equal(envios.length, 3)
    assert.equal(envios[2], envios[1])
    assert.equal(JSON.parse(envios[2]).confirmarSaldoNegativo, true)
    assert.equal(guardadas.size, 1)
    assert.ok(!boton(contenedor, REINTENTAR))
    assert.equal(propiedades(tarjeta(contenedor, 'Banco'))['aria-pressed'], true)
    assert.match(contenedor.textContent, /Saldo actual: \$ -500,00.*Saldo inicial\$ 500,00\$ -500,00/)
    await desmontar()
  })
})

test('varias Tesorerías: el selector acota las cuentas', async () => {
  const cuentas = [cuenta(1, 'Caja A', 'CAJA', '1.00', 1), cuenta(2, 'Caja B', 'CAJA', '2.00', 2)]
  await conServidor(() => json({ ok: true, cuentas }), async () => {
    const { contenedor, desmontar } = await montar(Movimientos)
    assert.ok(tarjeta(contenedor, 'Caja A') && tarjeta(contenedor, 'Caja B'))
    await escribir(contenedor, 'Tesorería', '2')
    assert.ok(!tarjeta(contenedor, 'Caja A') && tarjeta(contenedor, 'Caja B'))
    await desmontar()
  })
})

test('respuesta perdida: se reenvía el pedido original, también si se cierra y se vuelve a abrir el diálogo', async () => {
  const guardados = new Map()
  let perder = true
  await conServidor(({ metodo, ruta, cuerpo }) => {
    if (metodo !== 'POST') return ruta.endsWith('/saldos') ? json({ ok: true, cuentas: [cuenta(1, 'Caja General', 'CAJA', '10.00')] }) : json({ ok: true, movimientos: [] })
    guardados.set(JSON.parse(cuerpo).operacionId, cuerpo)
    if (perder) { perder = false; throw new TypeError('respuesta perdida') }
    return json({ ok: true }, 201)
  }, async (pedidos) => {
    const { contenedor, desmontar } = await montar(Movimientos)
    await pulsar(tarjeta(contenedor, 'Caja General'))
    await pulsar(boton(contenedor, 'Registrar ingreso'))
    assert.equal(importeDe(contenedor), '')
    await escribir(contenedor, 'Importe', '25,50')
    await escribir(contenedor, 'Concepto', 'Cobro')
    await pulsar(boton(contenedor, 'Registrar'))
    assert.match(contenedor.textContent, /No se pudo saber si se registró/)
    await pulsar(boton(contenedor, 'Cerrar'))
    await pulsar(boton(contenedor, 'Registrar ingreso'))
    await pulsar(boton(contenedor, 'Reintentar'))
    const envios = pedidos.filter((p) => p.metodo === 'POST').map((p) => p.cuerpo)
    assert.equal(envios.length, 2)
    assert.equal(envios[1], envios[0])
    assert.equal(guardados.size, 1)
    assert.deepEqual((({ importe, concepto }) => [importe, concepto])(JSON.parse(envios[0])), ['25.50', 'Cobro'])
    assert.equal(buscar(contenedor, 'input').length, 0)
    assert.match(contenedor.textContent, /Movimiento registrado/)
    await desmontar()
  })
})

test('apertura bancaria negativa: muestra el saldo resultante y confirma con la misma identidad; el rechazo de caja se informa', async () => {
  let guardadas = 0
  await conServidor(({ ruta, cuerpo }) => {
    if (ruta.includes('/egresos')) return json({ ok: false, error: 'La caja no tiene saldo suficiente', code: 'SALDO_INSUFICIENTE' }, 409)
    if (!JSON.parse(cuerpo).confirmarSaldoNegativo) return json({ ok: false, code: 'CONFIRMAR_SALDO_NEGATIVO', error: 'x', saldoResultante: '-500.00' }, 409)
    return json({ ok: true }, 201)
  }, async (pedidos) => {
    const banco = await montar(Dialogo, { tipo: 'apertura', cuenta: cuenta(2, 'Banco', 'BANCO', null), onCerrar() {}, onGuardado: () => { guardadas++ } })
    await escribir(banco.contenedor, 'Importe', '-500')
    await pulsar(boton(banco.contenedor, 'Registrar'))
    assert.match(banco.contenedor.textContent, /quedará con saldo \$ -500,00/)
    assert.equal(guardadas, 0)
    await pulsar(boton(banco.contenedor, 'Confirmar saldo negativo'))
    const [primero, segundo] = pedidos.map((p) => JSON.parse(p.cuerpo))
    assert.deepEqual(segundo, { ...primero, confirmarSaldoNegativo: true })
    assert.equal(guardadas, 1)
    await banco.desmontar()

    const caja = await montar(Dialogo, { tipo: 'egreso', cuenta: cuenta(1, 'Caja', 'CAJA', '10.00'), onCerrar() {}, onGuardado() {} })
    await escribir(caja.contenedor, 'Importe', '50')
    await escribir(caja.contenedor, 'Concepto', 'Retiro')
    await pulsar(boton(caja.contenedor, 'Registrar'))
    assert.match(caja.contenedor.textContent, /La caja no tiene saldo suficiente/)
    await caja.desmontar()
  })
})

test('configuración: responsable, autorización de operador y alta de cuenta bancaria sobre la Tesorería inicial', async () => {
  const tesoreria = {
    id: 1, nombre: 'Tesorería General', responsable_usuario_id: null, operadores: [],
    cuentas: [{ id: 1, nombre: 'Caja General', tipo: 'CAJA', moneda: 'ARS' }],
  }
  const usuarios = [{ id: 'u1', login: 'ana', apellido: 'Paz', nombre: 'Ana', activo: true }, { id: 'u2', login: 'viejo', activo: false }]
  await conServidor(({ metodo, ruta, cuerpo }) => {
    if (ruta === '/usuarios') return json({ ok: true, usuarios })
    if (metodo === 'PUT' && ruta === '/tesorerias/1') tesoreria.responsable_usuario_id = JSON.parse(cuerpo).responsableUsuarioId
    if (metodo === 'PUT' && ruta.includes('/operadores/')) tesoreria.operadores.push({ usuario_id: ruta.split('/').at(-1) })
    if (metodo === 'POST') tesoreria.cuentas.push({ id: 2, moneda: 'ARS', ...JSON.parse(cuerpo) })
    return json({ ok: true, tesorerias: [structuredClone(tesoreria)] })
  }, async (pedidos) => {
    const { contenedor, desmontar } = await montar(Configuracion)
    assert.match(contenedor.textContent, /Tesorería General.*Todavía no hay operadores.*Caja General/)
    assert.doesNotMatch(contenedor.textContent, /viejo/)
    await escribir(contenedor, 'Responsable', 'u1')
    await pulsar(boton(contenedor, 'Guardar responsable'))
    assert.match(contenedor.textContent, /El responsable no está autorizado como operador/)
    await escribir(contenedor, 'Usuario a autorizar', 'u1')
    await pulsar(boton(contenedor, 'Autorizar'))
    assert.ok(boton(contenedor, 'Revocar'))
    await pulsar(boton(contenedor, 'Nueva cuenta'))
    await escribir(contenedor, 'Nombre de la cuenta', 'Banco Nación')
    await pulsar(boton(contenedor, 'Guardar'))
    assert.match(contenedor.textContent, /Banco NaciónBancoARS/)
    assert.deepEqual(pedidos.filter((p) => p.metodo !== 'GET').map((p) => [p.metodo, p.ruta, p.cuerpo]), [
      ['PUT', '/tesorerias/1', '{"responsableUsuarioId":"u1"}'], ['PUT', '/tesorerias/1/operadores/u1', undefined],
      ['POST', '/tesorerias/1/cuentas', '{"nombre":"Banco Nación","tipo":"BANCO"}'],
    ])
    await desmontar()
  })
})

test('configuración: medios por cuenta según el contrato, con confirmación al deshabilitar y relectura si se pierde la respuesta', async () => {
  // La caja admite dos medios sólo en este contrato simulado: el catálogo real no se toca.
  const guardadas = [
    { id: 1, nombre: 'Caja General', tipo: 'CAJA', moneda: 'ARS', mediosCompatibles: ['EFECTIVO', 'SIMULADO'], medios: ['EFECTIVO'] },
    { id: 2, nombre: 'Banco Principal', tipo: 'BANCO', moneda: 'ARS', mediosCompatibles: ['TRANSFERENCIA'], medios: ['TRANSFERENCIA'] },
  ]
  const tesoreria = () => ({ id: 1, nombre: 'Tesorería General', responsable_usuario_id: null, operadores: [], cuentas: structuredClone(guardadas) })
  let perderRespuesta = false
  const responder = ({ metodo, ruta }) => {
    if (ruta === '/usuarios') return json({ ok: true, usuarios: [] })
    const cambio = ruta.match(/^\/tesorerias\/1\/cuentas\/(\d+)\/medios\/(\w+)$/)
    if (cambio) {
      const c = guardadas.find((x) => x.id === Number(cambio[1]))
      c.medios = metodo === 'PUT' ? [...c.medios, cambio[2]] : c.medios.filter((m) => m !== cambio[2])
      if (perderRespuesta) throw new TypeError('respuesta perdida')
    }
    return json({ ok: true, tesorerias: [tesoreria()] })
  }
  await conServidor(responder, async (pedidos) => {
    const cambios = () => pedidos.filter((p) => p.metodo !== 'GET').map((p) => [p.metodo, p.ruta])
    const porEtiqueta = (contenedor, etiqueta) => buscar(contenedor, 'button').find((b) => propiedades(b)['aria-label'] === etiqueta)
    const enDialogo = (contenedor, texto) => boton(buscar(contenedor, 'div').find((d) => propiedades(d)?.role === 'dialog'), texto)
    let { contenedor, desmontar } = await montar(Configuracion)
    assert.match(contenedor.textContent, /Caja GeneralCajaARSEfectivoHabilitadoDeshabilitarSIMULADODeshabilitadoHabilitarRenombrar/)
    assert.match(contenedor.textContent, /Banco PrincipalBancoARSTransferenciaHabilitadoDeshabilitarRenombrar/)

    await pulsar(porEtiqueta(contenedor, 'Deshabilitar Transferencia en Banco Principal'))
    assert.match(contenedor.textContent, /La cuenta Banco Principal dejará de estar disponible para nuevas órdenes de pago por transferencia\./)
    await pulsar(enDialogo(contenedor, 'Cancelar'))
    assert.deepEqual(cambios(), [])
    assert.doesNotMatch(contenedor.textContent, /dejará de estar disponible/)

    await pulsar(porEtiqueta(contenedor, 'Deshabilitar Transferencia en Banco Principal'))
    await pulsar(enDialogo(contenedor, 'Deshabilitar'))
    assert.deepEqual(cambios(), [['DELETE', '/tesorerias/1/cuentas/2/medios/TRANSFERENCIA']])
    assert.match(contenedor.textContent, /TransferenciaDeshabilitadoHabilitar/)
    assert.match(contenedor.textContent, /EfectivoHabilitado/)

    await pulsar(porEtiqueta(contenedor, 'Habilitar Transferencia en Banco Principal'))
    await desmontar()
    ;({ contenedor, desmontar } = await montar(Configuracion))
    assert.match(contenedor.textContent, /TransferenciaHabilitadoDeshabilitar/)

    // El servidor guardó pero la respuesta no llegó: se muestra lo releído, sin repetir el cambio.
    perderRespuesta = true
    const antes = pedidos.length
    await pulsar(porEtiqueta(contenedor, 'Habilitar SIMULADO en Caja General'))
    assert.deepEqual(pedidos.slice(antes).map((p) => p.metodo), ['PUT', 'GET', 'GET'])
    assert.match(contenedor.textContent, /No fue posible completar la operación/)
    assert.match(contenedor.textContent, /SIMULADOHabilitadoDeshabilitar/)
    assert.ok(!propiedades(boton(contenedor, 'Renombrar')).disabled)
    await desmontar()
  })
})

test('menú y rutas: Movimientos para todos; configuración sólo para ADMIN_EMPRESA', async () => {
  const leer = (ruta) => readFile(new URL(`../src/${ruta}`, import.meta.url), 'utf8')
  assert.match(await leer('components/ui/layout/SESLayout.jsx'), /label: "Tesorería", to: "\/tesoreria"/)
  const rutas = await leer('router/AppRouter.jsx')
  assert.match(rutas, /path="\/configuracion\/tesoreria"\s+element=\{\s+usuario\?\.rol === 'ADMIN_EMPRESA'/)
  assert.match(rutas, /path="\/tesoreria"\s+element=\{\s+<SESLayout>\s+<MovimientosTesoreriaPage \/>/)
})
