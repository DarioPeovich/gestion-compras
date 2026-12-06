import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { crearExigirReservaDocumento, soloEnMutaciones } from '../../backend/src/middleware/exigirReservaDocumento.js'
import { crearReservaTrabajoDocumentoService } from '../../backend/src/services/reservaTrabajoDocumentoService.js'
import { crearAlmacenReservasMemoria, crearRelojServidor } from '../../backend/tests/helpers/almacenesReservaMemoria.mjs'
import apiClient, { instalarIntegracionReserva } from '../src/services/apiClient.js'
import { FacturaEnUsoError, ejecutarConReserva } from '../src/services/accionConReserva.js'
import { documentoAbandonado, documentoDeTrabajo } from '../src/services/documentoDeTrabajo.js'
import { crearIntegracionApiClient, crearRegistroReservas } from '../src/services/reservaDocumentoService.js'

// Simulación multioperador: el registro REAL de cada pestaña y apiClient contra el servicio y el guard REALES del servidor (almacén de reservas en
// memoria, reloj de servidor controlable). Sin red, bases, WinDev ni OpenAI. `exigida` modela SES_RESERVA_DOCUMENTO_EXIGIDA.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const OTRO = '0f5a4d0e-4b0b-4f77-8a4e-0c1d2e3f4a5b'
const MIN = 60_000
const reposo = () => new Promise((listo) => setImmediate(listo))
const asentar = async () => { for (let i = 0; i < 8; i += 1) await reposo() }

const mundo = ({ exigida = false } = {}) => {
  const reloj = crearRelojServidor()
  const bases = new Map()
  const almacen = (db) => {
    if (!bases.has(db.nombre)) bases.set(db.nombre, crearAlmacenReservasMemoria({ reloj }))
    return bases.get(db.nombre)
  }
  const servicio = crearReservaTrabajoDocumentoService({ obtenerAlmacen: almacen })
  const guardia = soloEnMutaciones(crearExigirReservaDocumento({ servicio, exigida: () => exigida, obtenerDocumentoId: (req) => req.documentoId }), { requiereUuidEnRuta: false })
  const publicado = []
  let n = 0

  const pestana = ({ login = 'ana', empresa = 'empresa_a' } = {}) => {
    const db = { nombre: empresa }
    const instanciaId = `pestana_${login}_${++n}00000`
    const identidad = { db, empresaId: empresa, usuarioId: `usuario-${login}`, login }
    const cliente = {
      adquirir: (documentoId, datos) => servicio.adquirir({ ...identidad, documentoId, ...datos }),
      renovar: (documentoId, datos) => servicio.renovar({ ...identidad, documentoId, ...datos }),
      liberar: (documentoId, datos) => servicio.liberar({ ...identidad, documentoId, ...datos }),
    }
    const registro = crearRegistroReservas({ cliente, instanciaId, ahora: () => reloj.ms, programar: () => () => {} })
    const integracion = crearIntegracionApiClient(registro)

    // Una petición de ESTA pestaña. `durante` modela lo que pasa mientras el servidor trabaja (antes de publicar).
    const pedir = async (ruta, { method = 'POST', body, durante } = {}) => {
      const retirar = instalarIntegracionReserva(integracion)
      const fetchAnterior = globalThis.fetch
      globalThis.fetch = async (url, opciones) => {
        const documentoId = /documentos[^/]*\/(?:documentos\/)?([0-9a-f-]{36})/.exec(String(url))?.[1] ?? JSON.parse(opciones.body ?? '{}').documento_id
        const headers = Object.fromEntries([...new Headers(opciones.headers)])
        const req = { method: opciones.method ?? 'GET', documentoId, headers, params: {}, prismaEmpresa: db, contextoEmpresa: { empresaId: empresa } }
        const error = await new Promise((listo) => { guardia(req, {}, listo) })
        if (error) return new Response(JSON.stringify({ ok: false, code: error.code }), { status: error.status ?? 500 })
        await durante?.()
        if (req.method !== 'GET') publicado.push({ login, empresa, ruta: String(url).replace(/^.*\/api\//, '') })
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      try {
        const peticion = apiClient(ruta, { method, ...(body === undefined ? {} : { body }) })
        retirar()
        const respuesta = await peticion
        return { status: respuesta.status, ...(await respuesta.json()) }
      } finally {
        retirar()
        globalThis.fetch = fetchAnterior
      }
    }
    return { registro, pedir, db }
  }
  const titular = async (empresa = 'empresa_a', documentoId = DOC) => (await servicio.estado({ db: { nombre: empresa }, empresaId: empresa, documentoId })).titular?.login ?? null
  return { pestana, reloj, publicado, titular }
}

const MUTACIONES = [
  [`documentos-compras/${DOC}/extraer`, 'POST'], [`documentos-compras/${DOC}/confirmar-revision`, 'POST'], [`documentos-compras/${DOC}`, 'DELETE'],
  [`laboratorio-ia/documentos/${DOC}/presentaciones/1`, 'PUT'], [`laboratorio-2/documentos/${DOC}/consulta`, 'POST'],
  [`matching-operativo/documentos/${DOC}/procesar`, 'POST'],
]

test('rutas de trabajo: todas las pantallas de un documento comparten reserva; moverse entre ellas no la abandona', () => {
  const pantallas = ['preparacion-factura', 'revision-factura', 'ingreso-factura', 'revisar', 'ingresar', 'laboratorio-ia', 'labo-2', 'labo-2/review', 'labo-2/ingreso']
  for (const desde of pantallas) {
    assert.equal(documentoDeTrabajo(`/documentos-compras/${DOC}/${desde}`), DOC, desde)
    for (const hacia of pantallas) assert.equal(documentoAbandonado(`/documentos-compras/${DOC}/${desde}`, `/documentos-compras/${DOC}/${hacia}`), null)
  }
  for (const destino of ['/documentos-compras', '/comprobantes/nuevo', '/', `/documentos-compras/${OTRO}/preparacion-factura`, '/documentos-compras/imagen-directa']) {
    assert.equal(documentoAbandonado(`/documentos-compras/${DOC}/revisar`, destino), DOC, destino)
  }
  for (const ajena of ['/documentos-compras', '/documentos-compras/laboratorio-ia', '/documentos-compras/imagen-directa']) assert.equal(documentoDeTrabajo(ajena), null)
})

for (const exigida of [false, true]) {
  test(`dos operadores y dos pestañas: mientras uno trabaja, nadie más modifica, reprocesa, registra ni elimina (exigencia ${exigida ? 'activa' : 'apagada'})`, async () => {
    const t = mundo({ exigida })
    const ana = t.pestana()
    await ana.registro.adquirir(DOC)
    for (const otra of [t.pestana({ login: 'beto' }), t.pestana({ login: 'ana' })]) {
      assert.equal((await otra.registro.adquirir(DOC)).estado, 'EN_USO')
      let ejecutada = false
      await assert.rejects(ejecutarConReserva(otra.registro, DOC, async () => { ejecutada = true }), FacturaEnUsoError)
      assert.equal(ejecutada, false)
      // Leer el documento original sigue permitido.
      assert.equal((await otra.pedir(`documentos-compras/${DOC}/pdf`, { method: 'GET' })).status, 200)
      // Con la exigencia activa, ni siquiera un cliente que ignore la reserva puede escribir.
      if (exigida) for (const [ruta, method] of MUTACIONES) assert.equal((await otra.pedir(ruta, { method })).code, 'RESERVA_REQUERIDA', `${method} ${ruta}`)
    }
    for (const [ruta, method] of MUTACIONES) assert.equal((await ana.pedir(ruta, { method })).status, 200, `${method} ${ruta}`)
    assert.equal((await ana.pedir('comprobantes/registrar', { body: JSON.stringify({ documento_id: DOC }) })).status, 200)
    assert.equal(t.publicado.every((p) => p.login === 'ana'), true)
  })
}

test('reserva perdida: lo que la pestaña envíe después lleva las credenciales viejas y el servidor lo rechaza, aun con la exigencia apagada', async () => {
  const t = mundo({ exigida: false })
  const ana = t.pestana()
  const beto = t.pestana({ login: 'beto' })
  await ana.registro.adquirir(DOC)
  t.reloj.avanzar(31 * MIN) // venció por inactividad y la toma otro operador
  await beto.registro.adquirir(DOC)
  assert.equal(ana.registro.obtener(DOC).editable, false)
  for (const [ruta, method] of MUTACIONES) assert.equal((await ana.pedir(ruta, { method })).status, 409, `${method} ${ruta}`)
  assert.equal((await ana.pedir('comprobantes/registrar', { body: JSON.stringify({ documento_id: DOC }) })).status, 409)
  assert.equal(t.publicado.length, 0)
  assert.equal(await t.titular(), 'beto')
})

test('después de salir, una petición rezagada de la pantalla abandonada también se rechaza', async () => {
  const t = mundo()
  const ana = t.pestana()
  await ana.registro.adquirir(DOC)
  ana.registro.abandonar(DOC)
  await asentar()
  assert.equal(await t.titular(), null)
  assert.equal((await ana.pedir(`documentos-compras/${DOC}/confirmar-revision`)).code, 'RESERVA_VENCIDA')
  assert.equal(t.publicado.length, 0)
})

test('salir durante una operación larga: no se suelta hasta que termina, su resultado se publica y después queda libre', async () => {
  const t = mundo()
  const ana = t.pestana()
  const beto = t.pestana({ login: 'beto' })
  await ana.registro.adquirir(DOC)
  let mientras = null
  const resultado = await ana.pedir(`matching-operativo/documentos/${DOC}/procesar`, {
    durante: async () => {
      ana.registro.abandonar(DOC) // el operador se va a la bandeja con la consulta en curso
      await asentar()
      mientras = [await t.titular(), (await beto.registro.adquirir(DOC)).estado]
    },
  })
  assert.deepEqual(mientras, ['ana', 'EN_USO'])
  assert.equal(resultado.status, 200)
  await asentar()
  assert.equal(await t.titular(), null)
  assert.equal((await beto.registro.adquirir(DOC)).estado, 'ACTIVA')
})

test('volver al documento antes de que se suelte cancela la liberación pendiente', async () => {
  const t = mundo()
  const ana = t.pestana()
  await ana.registro.adquirir(DOC)
  const terminar = ana.registro.iniciarOperacion(DOC)
  ana.registro.abandonar(DOC)
  await ana.registro.adquirir(DOC)
  terminar()
  await asentar()
  assert.equal(await t.titular(), 'ana')
  assert.equal(ana.registro.obtener(DOC).editable, true)
})

test('salir y volver de inmediato: la liberación en vuelo no borra la reserva recién tomada', async () => {
  const t = mundo()
  const ana = t.pestana()
  await ana.registro.adquirir(DOC)
  const liberando = ana.registro.liberar(DOC)
  assert.equal(ana.registro.obtener(DOC).editable, false, 'la edición se cierra antes de esperar al servidor')
  const de = ana.registro.adquirir(DOC)
  await Promise.all([liberando, de])
  await asentar()
  assert.equal(ana.registro.obtener(DOC).editable, true)
  assert.equal(await t.titular(), 'ana')
  assert.equal((await ana.pedir(`documentos-compras/${DOC}/confirmar-revision`)).status, 200)
})

test('salir mientras todavía se está tomando la reserva: no queda tomada', async () => {
  const t = mundo()
  const ana = t.pestana()
  const adquiriendo = ana.registro.adquirir(DOC)
  ana.registro.abandonar(DOC)
  await adquiriendo
  await asentar()
  assert.equal(await t.titular(), null)
})

test('una modificación que falla por la red también da por terminada la operación y permite soltar', async () => {
  const t = mundo()
  const ana = t.pestana()
  await ana.registro.adquirir(DOC)
  await assert.rejects(ana.pedir(`documentos-compras/${DOC}/extraer`, { durante: async () => { ana.registro.abandonar(DOC); throw new TypeError('red') } }), /red/)
  await asentar()
  assert.equal(await t.titular(), null)
})

test('acciones de la bandeja: toman, ejecutan y sueltan; si la pestaña ya la tenía no la sueltan; también sueltan si la acción falla', async () => {
  const t = mundo({ exigida: true })
  const ana = t.pestana()
  assert.equal((await ejecutarConReserva(ana.registro, DOC, () => ana.pedir(`documentos-compras/${DOC}/extraer`))).status, 200)
  await asentar()
  assert.equal(await t.titular(), null)
  await assert.rejects(ejecutarConReserva(ana.registro, DOC, async () => { throw new Error('falló el OCR') }), /falló el OCR/)
  await asentar()
  assert.equal(await t.titular(), null)
  await ana.registro.adquirir(DOC)
  await ejecutarConReserva(ana.registro, DOC, () => ana.pedir(`documentos-compras/${DOC}`, { method: 'DELETE' }))
  await asentar()
  assert.equal(await t.titular(), 'ana')
  // Abandonada con una operación pendiente: la acción siguiente no la deja retenida.
  const terminar = ana.registro.iniciarOperacion(DOC)
  ana.registro.abandonar(DOC)
  await ejecutarConReserva(ana.registro, DOC, async () => {})
  terminar()
  await asentar()
  assert.equal(await t.titular(), null)
})

test('multiempresa: el mismo identificador de documento en dos empresas no se bloquea ni se libera entre sí', async () => {
  const t = mundo({ exigida: true })
  const ana = t.pestana({ login: 'ana', empresa: 'empresa_a' })
  const beto = t.pestana({ login: 'beto', empresa: 'empresa_b' })
  await ana.registro.adquirir(DOC)
  assert.equal((await beto.registro.adquirir(DOC)).estado, 'ACTIVA')
  assert.deepEqual([await t.titular('empresa_a'), await t.titular('empresa_b')], ['ana', 'beto'])
  await ana.registro.liberar(DOC)
  assert.deepEqual([await t.titular('empresa_a'), await t.titular('empresa_b')], [null, 'beto'])
  assert.equal((await beto.pedir(`documentos-compras/${DOC}/confirmar-revision`)).status, 200)
  assert.equal(t.publicado.at(-1).empresa, 'empresa_b')
})

test('enrutador y bandeja: las pantallas históricas se envuelven sin modificarlas, la liberación está en un solo lugar y «Ver» no toma reserva', async () => {
  const leer = async (ruta) => (await readFile(new URL(ruta, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
  const router = await leer('../src/router/AppRouter.jsx')
  for (const componente of ['RevisionDocumentoComprasPage', 'IngresoDocumentoComprasPage', 'LaboratorioIaPage', 'Labo2Page', 'Labo2ReviewPage']) {
    assert.match(router, new RegExp(`<RutaConReserva>\\n\\s*<${componente} />\\n\\s*</RutaConReserva>`), componente)
  }
  // El Ingreso experimental de Laboratorio 2 ya no se abre: su URL redirige al Review (no toma reserva ni monta la pantalla).
  assert.match(router, /element=\{<RedirigirIngresoLabo2 \/>\}/)
  assert.doesNotMatch(router, /<IngresoLabo2ComprobantePage \/>/)
  assert.match(await leer('../src/App.jsx'), /<LiberarReservaAlSalir \/>/)
  const envoltorio = await leer('../src/components/reservas/RutaConReserva.jsx')
  assert.match(envoltorio, /if \(reserva\.editable && !abierta\) setAbierta\(true\)/, 'se monta recién con la reserva')
  assert.match(envoltorio, /inert=\{!reserva\.editable\}/, 'perdida: se inhabilita sin desmontar')
  const bandeja = await leer('../src/components/documentos/DocumentosComprasPage.jsx')
  assert.match(bandeja, /ejecutarConReserva\(registroReservas, documentoId, \(\) => extraerDocumento\(documentoId\)\)/)
  assert.match(bandeja, /ejecutarConReserva\(registroReservas, documentoEliminar\.id, \(\) => eliminarDocumento\(documentoEliminar\.id\)\)/)
  assert.doesNotMatch(/const abrirVista[\s\S]*?const cancelarArchivo/.exec(bandeja)[0], /Reserva/)
  assert.match(await leer('../src/components/facturasIa/AvisoReservaFactura.jsx'), /Ver documento original/)
})
