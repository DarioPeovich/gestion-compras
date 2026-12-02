import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

import apiClient, { instalarIntegracionReserva } from '../src/services/apiClient.js'
import {
  CODIGOS_RESERVA, ESTADOS_RESERVA, ReservaDocumentoClienteError, crearClienteReservaDocumento, crearIntegracionApiClient, crearRegistroReservas, documentoIdDePeticion,
} from '../src/services/reservaDocumentoService.js'

// Infraestructura de cliente de la reserva exclusiva. Sin red ni navegador: cliente HTTP y reloj simulados.
const DOC = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'
const OTRO_DOC = '0f5a4d0e-4b0b-4f77-8a4e-0c1d2e3f4a5b'
const MIN = 60 * 1000

const reservaServidor = (extra = {}) => ({ token: 'token_servidor_00000001', instanciaId: 'pestana_ana_1', titular: { login: 'ana' }, adquiridaEn: '2026-11-26T12:00:00.000Z', venceEn: '2026-11-26T12:30:00.000Z', vencimientoMs: 30 * MIN, ...extra })
const crearClienteFalso = ({ adquirir, renovar, liberar } = {}) => {
  const llamadas = []
  return {
    llamadas,
    adquirir: async (id, datos) => { llamadas.push(['adquirir', id, datos]); return (adquirir ?? (async () => reservaServidor({ instanciaId: datos.instanciaId })))(id, datos) },
    renovar: async (id, datos) => { llamadas.push(['renovar', id, datos]); return (renovar ?? (async () => reservaServidor({ instanciaId: datos.instanciaId })))(id, datos) },
    liberar: async (id, datos) => { llamadas.push(['liberar', id, datos]); return (liberar ?? (async () => ({ liberada: true })))(id, datos) },
  }
}
const crear = (opciones = {}) => {
  const reloj = { ms: Date.parse('2026-11-26T12:00:00.000Z') }
  const cliente = opciones.cliente ?? crearClienteFalso()
  // Temporizadores controlables: el vencimiento local se dispara a mano, sin esperar ni usar timers reales.
  const temporizadores = []
  const programar = (accion, ms) => { const t = { accion, ms, cancelado: false }; temporizadores.push(t); return () => { t.cancelado = true } }
  const registro = crearRegistroReservas({ cliente, ahora: () => reloj.ms, instanciaId: 'pestana_ana_1', programar, ...opciones.registro })
  const dispararTemporizadores = () => temporizadores.filter((t) => !t.cancelado).forEach((t) => t.accion())
  return { registro, cliente, reloj, temporizadores, dispararTemporizadores }
}
const falla = (code, status = 409, detalle = {}) => new ReservaDocumentoClienteError('x', { codigo: code, status, detalle })

test('adquirir deja las credenciales EN MEMORIA, informa titular y momento de adquisición y habilita la edición', async () => {
  const { registro, cliente } = crear()
  const r = await registro.adquirir(DOC)
  assert.deepEqual([r.estado, r.editable, r.titular.login, r.adquiridaEn], [ESTADOS_RESERVA.ACTIVA, true, 'ana', '2026-11-26T12:00:00.000Z'])
  assert.deepEqual(cliente.llamadas[0], ['adquirir', DOC, { instanciaId: 'pestana_ana_1', token: null }])
  assert.deepEqual(registro.cabeceras(DOC), { 'X-Reserva-Token': 'token_servidor_00000001', 'X-Reserva-Instancia': 'pestana_ana_1' })
  assert.equal(registro.cabeceras(OTRO_DOC), null, 'otra factura no recibe las credenciales')
})

test('las credenciales no se guardan en almacenamiento del navegador (una pestaña duplicada no hereda la identidad)', async () => {
  const fuente = await readFile(new URL('../src/services/reservaDocumentoService.js', import.meta.url), 'utf8')
  const sinComentarios = fuente.split('\n').filter((linea) => !/^\s*\/\//.test(linea)).join('\n')
  assert.doesNotMatch(sinComentarios, /sessionStorage|localStorage|indexedDB|document\.cookie/)
})

test('con la factura en uso por otro operador: estado EN_USO con titular y desde cuándo, sin edición ni credenciales', async () => {
  const cliente = crearClienteFalso({ adquirir: async () => { throw falla(CODIGOS_RESERVA.EN_USO, 409, { titular: { login: 'beto' }, adquiridaEn: '2026-11-26T11:50:00.000Z', venceEn: '2026-11-26T12:20:00.000Z' }) } })
  const { registro } = crear({ cliente })
  const r = await registro.adquirir(DOC)
  assert.deepEqual([r.estado, r.editable, r.titular.login, r.adquiridaEn], [ESTADOS_RESERVA.EN_USO, false, 'beto', '2026-11-26T11:50:00.000Z'])
  assert.equal(registro.cabeceras(DOC), null)
})

test('un error de red al adquirir deja ERROR (no editable) y se informa; no se asume nada', async () => {
  const { registro } = crear({ cliente: crearClienteFalso({ adquirir: async () => { throw new Error('sin red') } }) })
  await assert.rejects(registro.adquirir(DOC), /sin red/)
  assert.deepEqual([registro.obtener(DOC).estado, registro.obtener(DOC).editable], [ESTADOS_RESERVA.ERROR, false])
})

test('la renovación responde a actividad real y tiene límite de frecuencia: ráfagas seguidas generan una sola renovación', async () => {
  const { registro, cliente, reloj } = crear()
  await registro.adquirir(DOC)
  await Promise.all([registro.registrarActividad(DOC), registro.registrarActividad(DOC), registro.registrarActividad(DOC)])
  assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 0, 'recién adquirida: no hace falta renovar')
  reloj.ms += 4 * MIN
  await Promise.all([registro.registrarActividad(DOC), registro.registrarActividad(DOC), registro.registrarActividad(DOC)])
  const renovaciones = cliente.llamadas.filter(([n]) => n === 'renovar')
  assert.equal(renovaciones.length, 1)
  assert.deepEqual(renovaciones[0][2], { token: 'token_servidor_00000001', instanciaId: 'pestana_ana_1' })
  // Sin actividad no hay renovación (no hay latido periódico).
  reloj.ms += 60 * MIN
  assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 1)
})

test('si el servidor responde que la reserva venció o fue reemplazada, la pestaña pierde la edición y NO reintenta sola', async () => {
  for (const codigo of [CODIGOS_RESERVA.VENCIDA, CODIGOS_RESERVA.INVALIDA]) {
    const cliente = crearClienteFalso({ renovar: async () => { throw falla(codigo) } })
    const { registro, reloj } = crear({ cliente })
    await registro.adquirir(DOC)
    reloj.ms += 10 * MIN
    const r = await registro.registrarActividad(DOC)
    assert.deepEqual([r.estado, r.editable], [ESTADOS_RESERVA.PERDIDA, false], codigo)
    assert.equal(registro.cabeceras(DOC), null, 'ya no envía credenciales')
    reloj.ms += 10 * MIN
    await registro.registrarActividad(DOC)
    assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 1, 'no insiste con una reserva perdida')
  }
})

test('un error de red al renovar no da la reserva por perdida (el servidor decide) pero queda informado', async () => {
  const { registro, reloj } = crear({ cliente: crearClienteFalso({ renovar: async () => { throw new Error('sin red') } }) })
  await registro.adquirir(DOC)
  reloj.ms += 10 * MIN
  const r = await registro.registrarActividad(DOC)
  assert.deepEqual([r.estado, r.error], [ESTADOS_RESERVA.ACTIVA, 'sin red'])
})

test('un 409 de reserva vencida en cualquier mutación cierra la edición; otros 409 no', async () => {
  const { registro } = crear()
  await registro.adquirir(DOC)
  assert.equal(registro.notificarRespuesta(DOC, { status: 409, codigo: 'ARTICULO_DUPLICADO' }).editable, true)
  assert.equal(registro.notificarRespuesta(DOC, { status: 500, codigo: CODIGOS_RESERVA.VENCIDA }).editable, true)
  assert.equal(registro.notificarRespuesta(DOC, { status: 409, codigo: CODIGOS_RESERVA.VENCIDA }).editable, false)
})

test('la cancelación definitiva libera en el servidor y olvida las credenciales; sin reserva no llama al servidor', async () => {
  const { registro, cliente } = crear()
  await registro.adquirir(DOC)
  assert.deepEqual(await registro.liberar(DOC), { liberada: true })
  assert.deepEqual(cliente.llamadas.at(-1), ['liberar', DOC, { token: 'token_servidor_00000001', instanciaId: 'pestana_ana_1' }])
  assert.equal(registro.obtener(DOC), null)
  assert.equal(registro.cabeceras(DOC), null)
  assert.deepEqual(await registro.liberar(OTRO_DOC), { liberada: false })
  assert.equal(cliente.llamadas.filter(([n]) => n === 'liberar').length, 1)
})

test('al cerrar la pestaña se libera todo lo que tiene (mejor esfuerzo, sin lanzar)', async () => {
  const cliente = crearClienteFalso({ liberar: async () => { throw new Error('sin red') } })
  const { registro } = crear({ cliente })
  await registro.adquirir(DOC)
  const resultados = await registro.liberarTodasAlSalir()
  assert.equal(resultados[0].status, 'rejected', 'no lanza: si no llega, la reserva vence sola')
})

test('los oyentes reciben cada cambio de estado', async () => {
  const { registro } = crear()
  const vistos = []
  const desuscribir = registro.suscribir((id, r) => vistos.push([id, r?.estado ?? null]))
  await registro.adquirir(DOC)
  await registro.liberar(DOC)
  desuscribir()
  assert.deepEqual(vistos.map(([, estado]) => estado), [ESTADOS_RESERVA.ADQUIRIENDO, ESTADOS_RESERVA.ACTIVA, ESTADOS_RESERVA.LIBERADA, null])
})

// ── Cliente HTTP y apiClient ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
const conFetch = async (fetchImpl, prueba) => {
  const anterior = globalThis.fetch
  globalThis.fetch = fetchImpl
  try { await prueba() } finally { globalThis.fetch = anterior }
}
const json = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } })

test('el cliente HTTP usa los endpoints de reserva, envía token e instancia y traduce los errores con su código estable', async () => {
  const pedidos = []
  const cliente = crearClienteReservaDocumento({
    api: async (ruta, opciones = {}) => {
      pedidos.push([ruta, opciones])
      return pedidos.length === 4
        ? json({ ok: false, error: 'en uso', code: 'FACTURA_EN_USO', titular: { login: 'beto' }, adquiridaEn: 'a', venceEn: 'b' }, 409)
        : json({ ok: true, reserva: reservaServidor(), liberacion: { liberada: true } })
    },
  })
  const token = 't'.repeat(20)
  await cliente.adquirir(DOC, { instanciaId: 'pestana_ana_1', token: null })
  await cliente.renovar(DOC, { token, instanciaId: 'pestana_ana_1' })
  await cliente.liberar(DOC, { token, instanciaId: 'pestana_ana_1' })
  assert.deepEqual(pedidos.map(([ruta, o]) => [o.method ?? 'GET', ruta]), [['POST', `/reservas-documento/${DOC}`], ['PUT', `/reservas-documento/${DOC}/renovacion`], ['POST', `/reservas-documento/${DOC}/liberacion`]])
  assert.deepEqual(pedidos[1][1].headers, { 'X-Reserva-Token': token, 'X-Reserva-Instancia': 'pestana_ana_1' })
  assert.deepEqual(JSON.parse(pedidos[2][1].body), { token, instanciaId: 'pestana_ana_1' })
  assert.equal(pedidos[2][1].keepalive, true, 'la liberación sobrevive al cierre de la pestaña')
  await assert.rejects(cliente.estado(DOC), (e) => e.code === 'FACTURA_EN_USO' && e.status === 409 && e.detalle.titular.login === 'beto' && e.detalle.adquiridaEn === 'a')
})

test('documentoIdDePeticion reconoce las rutas históricas de una factura y el documento_id del registro; nada más', () => {
  assert.equal(documentoIdDePeticion(`documentos-compras/${DOC}/confirmar-revision`), DOC)
  assert.equal(documentoIdDePeticion(`laboratorio-ia/documentos/${DOC}/presentaciones/2`), DOC)
  assert.equal(documentoIdDePeticion(`/laboratorio-2/documentos/${DOC}/consulta`), DOC)
  assert.equal(documentoIdDePeticion('comprobantes/registrar', { body: JSON.stringify({ documento_id: DOC }) }), DOC)
  assert.equal(documentoIdDePeticion('comprobantes/registrar', { body: JSON.stringify({ proveedor_id: 1 }) }), null, 'alta manual')
  assert.equal(documentoIdDePeticion('comprobantes/registrar', { body: 'no es json' }), null)
  assert.equal(documentoIdDePeticion('documentos-compras/captura-movil'), null)
  assert.equal(documentoIdDePeticion(`reservas-documento/${DOC}/renovacion`), null, 'la propia API de reserva no se autoanota')
  assert.equal(documentoIdDePeticion('proveedores'), null)
})

test('apiClient agrega las cabeceras de reserva sólo a peticiones de una factura con reserva activa y respeta las explícitas; sin integración no cambia nada', async () => {
  const vistas = []
  const fetchFalso = async (url, opciones) => { vistas.push([String(url), Object.fromEntries(new Headers(opciones.headers))]); return json({ ok: true }) }
  await conFetch(fetchFalso, async () => {
    await apiClient(`/documentos-compras/${DOC}/confirmar-revision`, { method: 'POST' })
    assert.equal(vistas[0][1]['x-reserva-token'], undefined, 'sin integración instalada')
    const { registro } = crear()
    await registro.adquirir(DOC)
    const retirar = instalarIntegracionReserva({
      cabeceras: (path, options) => { const id = documentoIdDePeticion(path, options); return id == null ? null : registro.cabeceras(id) },
      alResponder: () => {},
    })
    try {
      await apiClient(`/documentos-compras/${DOC}/confirmar-revision`, { method: 'POST' })
      await apiClient(`/documentos-compras/${OTRO_DOC}/confirmar-revision`, { method: 'POST' })
      await apiClient('/proveedores')
      await apiClient(`/laboratorio-2/documentos/${DOC}/consulta`, { method: 'POST', headers: { 'X-Reserva-Token': 'explicito' } })
    } finally { retirar() }
    assert.deepEqual([vistas[1][1]['x-reserva-token'], vistas[1][1]['x-reserva-instancia']], ['token_servidor_00000001', 'pestana_ana_1'])
    assert.equal(vistas[2][1]['x-reserva-token'], undefined, 'otra factura')
    assert.equal(vistas[3][1]['x-reserva-token'], undefined, 'ruta ajena')
    assert.equal(vistas[4][1]['x-reserva-token'], 'explicito', 'una cabecera explícita no se pisa')
  })
})

test('las pantallas históricas no importan la infraestructura de reserva: su comportamiento HTTP no cambia', async () => {
  const archivos = []
  for (const carpeta of ['components/labo2', 'components/laboratorioIa', 'components/documentos', 'components/comprobantes']) {
    for (const nombre of await readdir(new URL(`../src/${carpeta}/`, import.meta.url)).catch(() => [])) {
      // La bandeja sí toma la reserva para «Procesar» y «Eliminar» (etapa B). Las pantallas históricas la reciben desde el enrutador.
      if (/\.jsx?$/.test(nombre) && nombre !== 'DocumentosComprasPage.jsx') archivos.push(new URL(`../src/${carpeta}/${nombre}`, import.meta.url))
    }
  }
  assert.ok(archivos.length > 5, 'se inspeccionaron las pantallas históricas')
  for (const url of archivos) assert.doesNotMatch(await readFile(url, 'utf8'), /reservaDocumento|useReservaDocumento/, url.pathname)
})

// ── B2: renovación sólo por actividad real o acción explícita; vencimiento local del estado editable ─────────────────────────────────────────
test('B2: el tráfico HTTP genérico de una factura con reserva activa NO renueva la reserva (aunque pase mucho tiempo entre peticiones)', async () => {
  const { registro, cliente, reloj } = crear()
  await registro.adquirir(DOC)
  const integracion = crearIntegracionApiClient(registro)
  const respuesta = new Response(JSON.stringify({ ok: true }), { status: 200 })
  for (const ruta of ['documentos-compras/' + DOC + '/revision', 'laboratorio-2/documentos/' + DOC + '/ejecuciones', 'laboratorio-ia/documentos/' + DOC + '/contexto']) {
    reloj.ms += 5 * MIN // más que el mínimo entre renovaciones (3 min) y sin cumplir el vencimiento local
    assert.deepEqual(Object.keys(integracion.cabeceras(ruta, {})), ['X-Reserva-Token', 'X-Reserva-Instancia'], 'sigue enviando las credenciales')
    integracion.alResponder(ruta, {}, respuesta)
  }
  assert.equal(cliente.llamadas.filter(([nombre]) => nombre === 'renovar').length, 0, 'ninguna renovación originada por tráfico HTTP')
})

test('B2: la integración con apiClient no renueva ni siquiera en una cadena real de peticiones; sólo la actividad real lo hace', async () => {
  const { registro, cliente, reloj } = crear()
  await registro.adquirir(DOC)
  const retirar = instalarIntegracionReserva(crearIntegracionApiClient(registro))
  try {
    await conFetch(async () => json({ ok: true }), async () => {
      for (let i = 0; i < 5; i += 1) { reloj.ms += 5 * MIN; await apiClient('/documentos-compras/' + DOC + '/revision') }
    })
  } finally { retirar() }
  assert.equal(cliente.llamadas.filter(([nombre]) => nombre === 'renovar').length, 0)
  // La actividad real del operador (evento de interacción) sí renueva.
  reloj.ms += 4 * MIN
  await registro.registrarActividad(DOC)
  assert.equal(cliente.llamadas.filter(([nombre]) => nombre === 'renovar').length, 1)
})

test('B2: una acción operativa explícita renueva aunque no haya pasado el mínimo entre renovaciones; la actividad común sí respeta el límite', async () => {
  const { registro, cliente, reloj } = crear()
  await registro.adquirir(DOC)
  reloj.ms += 1 * MIN
  await registro.registrarActividad(DOC)
  assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 0, 'actividad común dentro del límite: no renueva')
  await registro.registrarActividad(DOC, { accion: true })
  assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 1, 'acción explícita: renueva')
})

test('B2: el vencimiento local usa la duración informada por el servidor: editable hasta el último instante y no editable al cumplirse, sin llamar al servidor', async () => {
  const { registro, cliente, reloj } = crear({ cliente: crearClienteFalso({ adquirir: async (id, datos) => reservaServidor({ instanciaId: datos.instanciaId, vencimientoMs: 10 * MIN }) }) })
  await registro.adquirir(DOC)
  reloj.ms += 10 * MIN - 1
  assert.equal(registro.obtener(DOC).editable, true)
  assert.notEqual(registro.cabeceras(DOC), null)
  reloj.ms += 1
  const r = registro.obtener(DOC)
  assert.deepEqual([r.estado, r.editable], [ESTADOS_RESERVA.PERDIDA, false])
  assert.equal(registro.cabeceras(DOC), null, 'deja de enviar credenciales')
  assert.equal(cliente.llamadas.filter(([n]) => n !== 'adquirir').length, 0, 'se decide localmente, sin consultar')
})

test('B2: el temporizador local cierra la edición y avisa a los oyentes aunque nadie consulte el estado; una renovación lo reprograma', async () => {
  const { registro, reloj, temporizadores, dispararTemporizadores } = crear()
  const vistos = []
  registro.suscribir((id, r) => vistos.push(r?.estado))
  await registro.adquirir(DOC)
  assert.equal(temporizadores.filter((t) => !t.cancelado).length, 1)
  assert.equal(temporizadores.at(-1).ms, 30 * MIN, 'programado a la duración informada por el servidor')
  reloj.ms += 4 * MIN
  await registro.registrarActividad(DOC)
  assert.equal(temporizadores.filter((t) => !t.cancelado).length, 1, 'un único temporizador vigente: el anterior se canceló')
  reloj.ms += 29 * MIN
  dispararTemporizadores()
  assert.equal(vistos.at(-1), ESTADOS_RESERVA.ACTIVA, 'la renovación extendió el vencimiento local')
  reloj.ms += 2 * MIN
  dispararTemporizadores()
  assert.equal(vistos.at(-1), ESTADOS_RESERVA.PERDIDA)
  assert.equal(registro.obtener(DOC).editable, false)
})

test('B2: con el vencimiento local cumplido no se renueva (la pestaña ya perdió la edición) y el vencimiento se cuenta desde que se PIDIÓ la adquisición', async () => {
  const { registro, cliente, reloj } = crear({ cliente: crearClienteFalso({ adquirir: async (id, datos) => { reloj.ms += 2 * MIN; return reservaServidor({ instanciaId: datos.instanciaId }) } }) })
  const inicio = reloj.ms
  await registro.adquirir(DOC)
  assert.equal(registro.obtener(DOC).venceLocalEn, inicio + 30 * MIN, 'conservador: se cuenta desde el pedido, no desde la respuesta')
  reloj.ms = inicio + 30 * MIN
  await registro.registrarActividad(DOC, { accion: true })
  assert.equal(cliente.llamadas.filter(([n]) => n === 'renovar').length, 0)
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.PERDIDA)
})

test('B2: el backend sigue siendo la autoridad: un 409 del servidor cierra la edición aunque el vencimiento local no se haya cumplido', async () => {
  const { registro } = crear()
  await registro.adquirir(DOC)
  assert.equal(registro.obtener(DOC).editable, true)
  assert.equal(registro.notificarRespuesta(DOC, { status: 409, codigo: CODIGOS_RESERVA.INVALIDA }).editable, false)
})

// ── Adquisición simultánea desde una misma instancia (React StrictMode) ─────────────────────────────────────────────────────────────────
test('dos adquisiciones simultáneas del mismo documento y la misma instancia generan un único POST y la reserva queda ACTIVA con su token', async () => {
  const { registro, cliente } = crear()
  const [a, b] = await Promise.all([registro.adquirir(DOC), registro.adquirir(DOC)])
  assert.equal(cliente.llamadas.filter(([operacion]) => operacion === 'adquirir').length, 1)
  assert.equal(a, b, 'se reutiliza la misma promesa / resultado')
  const actual = registro.obtener(DOC)
  assert.deepEqual([actual.estado, actual.editable, actual.token], [ESTADOS_RESERVA.ACTIVA, true, 'token_servidor_00000001'])
  assert.deepEqual(registro.cabeceras(DOC), { 'X-Reserva-Token': 'token_servidor_00000001', 'X-Reserva-Instancia': 'pestana_ana_1' })
})

test('montaje, limpieza y remontaje de StrictMode (dos efectos seguidos) no pierden la reserva; un nuevo pedido posterior reanuda con el token', async () => {
  const { registro, cliente } = crear()
  registro.adquirir(DOC).catch(() => {}) // efecto
  registro.adquirir(DOC).catch(() => {}) // remontaje
  await registro.adquirir(DOC)
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.ACTIVA)
  await registro.adquirir(DOC) // ya terminada: no es una adquisición en curso, se reanuda con el token vigente
  const pedidos = cliente.llamadas.filter(([operacion]) => operacion === 'adquirir')
  assert.deepEqual(pedidos.map(([, , datos]) => datos.token), [null, 'token_servidor_00000001'])
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.ACTIVA)
})

test('ante un fallo de la adquisición en curso ambas llamadas fallan igual, el estado es ERROR y se puede reintentar', async () => {
  let fallar = true
  const cliente = crearClienteFalso({ adquirir: async (id, datos) => { if (fallar) throw new Error('sin red'); return reservaServidor({ instanciaId: datos.instanciaId }) } })
  const { registro } = crear({ cliente })
  const resultados = await Promise.allSettled([registro.adquirir(DOC), registro.adquirir(DOC)])
  assert.deepEqual(resultados.map(({ status }) => status), ['rejected', 'rejected'])
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.ERROR)
  assert.equal(cliente.llamadas.length, 1, 'un solo pedido pese a las dos llamadas')
  fallar = false
  assert.equal((await registro.adquirir(DOC)).estado, ESTADOS_RESERVA.ACTIVA)
  assert.equal(cliente.llamadas.length, 2, 'el reintento sale como pedido nuevo')
})

test('otro operador sigue recibiendo EN_USO aunque la pestaña propia reutilice su adquisición; documentos distintos no se mezclan', async () => {
  const cliente = crearClienteFalso({ adquirir: async (id) => { if (id === OTRO_DOC) throw falla(CODIGOS_RESERVA.EN_USO, 409, { titular: { login: 'beto' }, adquiridaEn: '2026-11-26T11:59:00.000Z' }); return reservaServidor() } })
  const { registro } = crear({ cliente })
  await Promise.all([registro.adquirir(DOC), registro.adquirir(OTRO_DOC), registro.adquirir(OTRO_DOC)])
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.ACTIVA)
  const ajeno = registro.obtener(OTRO_DOC)
  assert.deepEqual([ajeno.estado, ajeno.editable, ajeno.titular.login], [ESTADOS_RESERVA.EN_USO, false, 'beto'])
  assert.equal(cliente.llamadas.filter(([, id]) => id === OTRO_DOC).length, 1)
})

test('renovación, vencimiento y liberación siguen funcionando después de una adquisición reutilizada', async () => {
  const { registro, cliente, reloj } = crear()
  await Promise.all([registro.adquirir(DOC), registro.adquirir(DOC)])
  reloj.ms += 4 * MIN
  await registro.registrarActividad(DOC)
  assert.equal(cliente.llamadas.filter(([operacion]) => operacion === 'renovar').length, 1)
  const liberada = await registro.liberar(DOC)
  assert.equal(liberada.liberada, true)
  assert.equal(registro.obtener(DOC), null)
  const nueva = crear()
  await Promise.all([nueva.registro.adquirir(DOC), nueva.registro.adquirir(DOC)])
  nueva.reloj.ms += 31 * MIN
  nueva.dispararTemporizadores()
  assert.equal(nueva.registro.obtener(DOC).estado, ESTADOS_RESERVA.PERDIDA)
})

test('un documentoId inválido sigue rechazándose', async () => {
  const { registro } = crear()
  await assert.rejects(registro.adquirir('no-es-uuid'), TypeError)
})

// ── Integración con el servicio REAL del backend (almacén en memoria con advisory lock simulado) ─────────────────────────────────────────
const { crearReservaTrabajoDocumentoService } = await import('../../backend/src/services/reservaTrabajoDocumentoService.js')
const { crearAlmacenReservasMemoria } = await import('../../backend/tests/helpers/almacenesReservaMemoria.mjs')

const montarServidorReal = () => {
  const almacen = crearAlmacenReservasMemoria()
  let n = 0
  const servicio = crearReservaTrabajoDocumentoService({ obtenerAlmacen: () => almacen, tomarEnTransaccion: almacen.tomarEnTransaccion, temporizacion: () => ({ vencimientoMs: 30 * MIN }), nuevoToken: () => `token_real_${String(++n).padStart(12, '0')}` })
  const posts = []
  const clienteDe = (usuario) => ({
    adquirir: async (id, { instanciaId, token }) => {
      const pedido = { instanciaId, token, respuesta: null }
      posts.push(pedido)
      try {
        const r = await servicio.adquirir({ db: {}, empresaId: 'e', documentoId: id, ...usuario, instanciaId, token })
        pedido.respuesta = `OK v${r.version}`
        return r
      } catch (error) {
        pedido.respuesta = error.code
        throw new ReservaDocumentoClienteError(error.message, { codigo: error.code, status: error.status, detalle: error.detalle })
      }
    },
    renovar: async (id, { token, instanciaId }) => servicio.renovar({ db: {}, empresaId: 'e', documentoId: id, token, instanciaId }),
    liberar: async (id, { token, instanciaId }) => servicio.liberar({ db: {}, empresaId: 'e', documentoId: id, token, instanciaId }),
  })
  const pestana = (usuario, instanciaId) => crearRegistroReservas({ cliente: clienteDe(usuario), instanciaId })
  return { posts, pestana, servicio }
}
const OPERADOR = { usuarioId: '22222222-2222-4222-8222-222222222222', login: 'operador_e2e' }
const OTRO = { usuarioId: '33333333-3333-4333-8333-333333333333', login: 'otro_operador' }

test('integración con el backend real: la doble adquisición de StrictMode deja ACTIVA la reserva (antes: EN_USO contra sí misma)', async () => {
  const { posts, pestana } = montarServidorReal()
  const registro = pestana(OPERADOR, 'pestana_e2e_00000001')
  await Promise.all([registro.adquirir(DOC), registro.adquirir(DOC)])
  assert.deepEqual(posts.map(({ respuesta }) => respuesta), ['OK v1'], 'un solo POST, aceptado')
  const actual = registro.obtener(DOC)
  assert.deepEqual([actual.estado, actual.editable, actual.titular.login], [ESTADOS_RESERVA.ACTIVA, true, 'operador_e2e'])
  assert.ok(actual.token)
})

test('integración con el backend real: otra pestaña del mismo usuario y otro operador reciben FACTURA_EN_USO; la renovación y la liberación del titular funcionan', async () => {
  const { posts, pestana } = montarServidorReal()
  const titular = pestana(OPERADOR, 'pestana_e2e_00000001')
  await Promise.all([titular.adquirir(DOC), titular.adquirir(DOC)])
  const segundaPestana = pestana(OPERADOR, 'pestana_e2e_00000002')
  const ajeno = pestana(OTRO, 'pestana_otro_0000001')
  await Promise.all([segundaPestana.adquirir(DOC), segundaPestana.adquirir(DOC), ajeno.adquirir(DOC), ajeno.adquirir(DOC)])
  for (const registro of [segundaPestana, ajeno]) {
    const r = registro.obtener(DOC)
    assert.deepEqual([r.estado, r.editable], [ESTADOS_RESERVA.EN_USO, false])
    assert.equal(r.titular.login, 'operador_e2e')
  }
  assert.deepEqual(posts.map(({ respuesta }) => respuesta), ['OK v1', 'FACTURA_EN_USO', 'FACTURA_EN_USO'], 'cada pestaña distinta hace su propio pedido y los competidores son rechazados')
  assert.equal(titular.obtener(DOC).estado, ESTADOS_RESERVA.ACTIVA)
  await titular.registrarActividad(DOC, { accion: true })
  assert.equal(titular.obtener(DOC).estado, ESTADOS_RESERVA.ACTIVA)
  assert.equal((await titular.liberar(DOC)).liberada, true)
  // Con la reserva liberada otra pestaña puede adquirirla.
  assert.equal((await ajeno.adquirir(DOC)).estado, ESTADOS_RESERVA.ACTIVA)
})

// ── Revalidación de una reserva activa (transición entre pantallas del circuito: Preparación → Revisión → ingreso) ───────────────────────
// Adquiere la reserva y deja la revalidación siguiente en suspenso, para observar qué pasa mientras el servidor todavía no respondió.
const revalidacionEnCurso = async () => {
  let pendiente = null
  let primera = true
  const cliente = crearClienteFalso({
    adquirir: (id, datos) => {
      if (primera) { primera = false; return reservaServidor({ instanciaId: datos.instanciaId }) }
      return new Promise((resolve, reject) => { pendiente = { resolve, reject } })
    },
  })
  const contexto = crear({ cliente })
  await contexto.registro.adquirir(DOC)
  const promesa = contexto.registro.adquirir(DOC)
  return { ...contexto, promesa, responder: () => pendiente.resolve(reservaServidor()), rechazar: (error) => pendiente.reject(error) }
}
const CREDENCIALES = { 'X-Reserva-Token': 'token_servidor_00000001', 'X-Reserva-Instancia': 'pestana_ana_1' }

test('revalidar una reserva activa no le quita el token a las peticiones que salen mientras tanto', async () => {
  const { registro, cliente, promesa, responder } = await revalidacionEnCurso()
  assert.deepEqual([registro.obtener(DOC).estado, registro.obtener(DOC).editable], [ESTADOS_RESERVA.ACTIVA, true])
  assert.deepEqual(registro.cabeceras(DOC), CREDENCIALES)
  assert.deepEqual(cliente.llamadas.at(-1), ['adquirir', DOC, { instanciaId: 'pestana_ana_1', token: 'token_servidor_00000001' }], 'se revalida en el servidor con el token vigente')
  responder()
  await promesa
  assert.deepEqual(registro.cabeceras(DOC), CREDENCIALES)
})

test('si el servidor rechaza la revalidación porque la factura está en uso, se pierde la edición y no se envía más el token', async () => {
  const { registro, promesa, rechazar } = await revalidacionEnCurso()
  rechazar(falla(CODIGOS_RESERVA.EN_USO, 409, { titular: { login: 'beto' } }))
  await promesa
  const actual = registro.obtener(DOC)
  assert.deepEqual([actual.estado, actual.editable, actual.titular.login], [ESTADOS_RESERVA.EN_USO, false, 'beto'])
  assert.equal(registro.cabeceras(DOC), null)
})

test('cualquier otro rechazo o fallo de la revalidación también cierra la edición', async () => {
  const { registro, promesa, rechazar } = await revalidacionEnCurso()
  rechazar(falla('RESERVA_INSTANCIA_INVALIDA', 400))
  await assert.rejects(promesa)
  assert.deepEqual([registro.obtener(DOC).estado, registro.obtener(DOC).editable], [ESTADOS_RESERVA.ERROR, false])
  assert.equal(registro.cabeceras(DOC), null)
})

test('la revalidación en curso no extiende el vencimiento local: cumplido el plazo, se pierde la edición', async () => {
  const { registro, reloj, dispararTemporizadores } = await revalidacionEnCurso()
  reloj.ms += 30 * MIN
  dispararTemporizadores()
  assert.equal(registro.obtener(DOC).estado, ESTADOS_RESERVA.PERDIDA)
  assert.equal(registro.cabeceras(DOC), null)
})

test('una reserva vencida o perdida no conserva el token mientras se vuelve a adquirir', async () => {
  let primera = true
  const cliente = crearClienteFalso({ adquirir: (id, datos) => { if (primera) { primera = false; return reservaServidor({ instanciaId: datos.instanciaId }) } return new Promise(() => {}) } })
  const { registro, reloj } = crear({ cliente })
  await registro.adquirir(DOC)
  reloj.ms += 30 * MIN // venció sin que nadie lo consultara
  registro.adquirir(DOC)
  assert.deepEqual([registro.obtener(DOC).estado, registro.obtener(DOC).editable], [ESTADOS_RESERVA.ADQUIRIENDO, false])
  assert.equal(registro.cabeceras(DOC), null)
})
