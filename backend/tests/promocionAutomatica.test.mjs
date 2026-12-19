// Finalización automática de la actualización de versiones (documento 10, sección 21.6). Sin base de datos ni Docker: el ejecutor se simula.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { crearAppCentral } from '../src/central/appCentral.js'
import { correspondePromover, crearPromocionAutomatica } from '../src/central/promocionAutomatica.js'

const instancias = ({ aprobada = 'v2' } = {}) => [
  { id: 'A', rol: 'ESTABLE', version: 'v1', versionAprobada: null },
  { id: 'B', rol: 'PILOTO', version: 'v2', versionAprobada: aprobada },
]
const empresa = (id, extra = {}) => ({ id, razonSocial: id, activa: true, instanciaId: 'B', mantenimiento: 'NINGUNO', ...extra })
const completo = (extra = {}) => ({ instancias: instancias(), empresas: [empresa('1'), empresa('2')], ...extra })

test('corresponde promover sólo con la versión aprobada y todas las empresas activas actualizadas y habilitadas', () => {
  assert.equal(correspondePromover(completo()), true)
  assert.equal(correspondePromover(completo({ instancias: instancias({ aprobada: null }) })), false, 'sin aprobación vigente')
  assert.equal(correspondePromover(completo({ instancias: instancias({ aprobada: 'v1' }) })), false, 'aprobada otra versión')
  assert.equal(correspondePromover(completo({ empresas: [empresa('1'), empresa('2', { instanciaId: 'A' })] })), false, 'falta actualizar una')
  assert.equal(correspondePromover(completo({ empresas: [empresa('1'), empresa('2', { mantenimiento: 'LISTO' })] })), false, 'falta habilitar una')
  assert.equal(correspondePromover(completo({ empresas: [empresa('1'), empresa('2', { mantenimiento: 'AVISO' })] })), false, 'en aviso')
  assert.equal(correspondePromover(completo({ empresas: [empresa('1'), empresa('2', { activa: false, instanciaId: 'A', mantenimiento: 'BLOQUEADO' })] })), true, 'una inactiva no cuenta')
  assert.equal(correspondePromover(completo({ empresas: [] })), false, 'sin empresas activas')
  assert.equal(correspondePromover(completo({ empresas: [empresa('2', { activa: false })] })), false, 'sólo inactivas')
  assert.equal(correspondePromover({ instancias: [instancias()[1]], empresas: [empresa('1')] }), false, 'sin instancia ESTABLE')
})

const crear = ({ estado = completo(), respuesta = { status: 202, datos: { ok: true, operacion: { id: 'op-1' } } }, socketEjecutor = 'socket', ...extra } = {}) => {
  const pedidos = []
  const mensajes = []
  const promocion = crearPromocionAutomatica({
    socketEjecutor,
    consultar: async () => estado,
    pedir: async (socket, pedido) => {
      pedidos.push(pedido)
      if (respuesta instanceof Error) throw respuesta
      return typeof respuesta === 'function' ? respuesta(pedido) : respuesta
    },
    esperar: async () => {},
    registrar: (m) => mensajes.push(m),
    ...extra,
  })
  return { promocion, pedidos, mensajes }
}

test('pide la promoción de siempre, sin otros campos, cuando el ciclo está completo', async () => {
  const { promocion, pedidos } = crear()
  assert.equal(await promocion.intentar(), 'iniciada')
  assert.deepEqual(pedidos, [{ method: 'POST', path: '/v1/distribucion', cuerpo: { accion: 'promover' } }])
})

test('no pide nada si el ciclo no está completo o no hay ejecutor', async () => {
  const incompleto = crear({ estado: completo({ empresas: [empresa('1'), empresa('2', { instanciaId: 'A' })] }) })
  assert.equal(await incompleto.promocion.intentar(), 'no_corresponde')
  assert.deepEqual(incompleto.pedidos, [])
  const sinEjecutor = crear({ socketEjecutor: null })
  assert.equal(await sinEjecutor.promocion.intentar(), 'omitida')
  assert.deepEqual(sinEjecutor.pedidos, [])
})

test('si el ejecutor la rechaza o no responde no reintenta ni propaga el error: queda registrado', async () => {
  const rechazada = crear({ respuesta: { status: 409, datos: { ok: false, error: 'Ya hay una operación en curso: esperar a que termine.' } } })
  assert.equal(await rechazada.promocion.intentar(), 'rechazada')
  assert.equal(rechazada.pedidos.length, 1, 'un solo pedido')
  assert.match(rechazada.mensajes[0], /operación en curso/)

  const caido = crear({ respuesta: Object.assign(new Error('sin socket'), { code: 'ENOENT' }) })
  assert.equal(await caido.promocion.intentar(), 'error')
  assert.equal(caido.pedidos.length, 1)
  assert.match(caido.mensajes[0], /ENOENT/)
})

test('dos evaluaciones simultáneas piden una sola promoción', async () => {
  let liberar
  const { promocion, pedidos } = crear({ respuesta: () => new Promise((resolve) => { liberar = () => resolve({ status: 202, datos: { operacion: { id: 'op-1' } } }) }) })
  const primera = promocion.intentar()
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(await promocion.intentar(), 'omitida')
  liberar()
  assert.equal(await primera, 'iniciada')
  assert.equal(pedidos.length, 1)
})

test('los disparadores no propagan errores', async () => {
  const { promocion } = crear({ consultar: async () => { throw new Error('ses_global caído') } })
  promocion.alHabilitar()
  promocion.alAprobar('op-1')
  await new Promise((resolve) => setImmediate(resolve))
})

test('tras aprobar espera el fin de la operación y evalúa recién cuando completó', async () => {
  const operaciones = [{ id: 'op-1', estado: 'EN_CURSO' }, { id: 'op-1', estado: 'EN_CURSO' }, { id: 'op-1', estado: 'COMPLETADA' }]
  const { promocion, pedidos } = crear({ respuesta: ({ path }) => (path === '/v1/operacion' ? { status: 200, datos: { operacion: operaciones.shift() } } : { status: 202, datos: { operacion: { id: 'op-2' } } }) })
  assert.equal(await promocion.esperarYIntentar('op-1'), 'iniciada')
  assert.deepEqual(pedidos.map((p) => p.path), ['/v1/operacion', '/v1/operacion', '/v1/operacion', '/v1/distribucion'])
})

test('tras aprobar no promueve si la operación falló, fue reemplazada o se agotó el plazo', async () => {
  const fallida = crear({ respuesta: () => ({ status: 200, datos: { operacion: { id: 'op-1', estado: 'FALLIDA' } } }) })
  assert.equal(await fallida.promocion.esperarYIntentar('op-1'), 'no_corresponde')
  assert.ok(fallida.pedidos.every((p) => p.path === '/v1/operacion'))

  const otra = crear({ respuesta: () => ({ status: 200, datos: { operacion: { id: 'op-9', estado: 'COMPLETADA' } } }) })
  assert.equal(await otra.promocion.esperarYIntentar('op-1'), 'omitida')

  const eterna = crear({ respuesta: () => ({ status: 200, datos: { operacion: { id: 'op-1', estado: 'EN_CURSO' } } }), plazoAprobacionMs: 0 })
  assert.equal(await eterna.promocion.esperarYIntentar('op-1'), 'omitida')
  assert.equal(eterna.pedidos.length, 0)
})

// Conexión con las rutas de SES Central: sin base de datos, con el ejecutor simulado en un servidor local (tubería o socket).
const escuchar = (servidor, destino = 0) => new Promise((resolve) => servidor.listen(destino, () => resolve(typeof destino === 'number' ? `http://127.0.0.1:${servidor.address().port}` : destino)))
const autenticar = (req, res, next) => { req.auth = { rol: 'ADMIN_SES', empresaId: null, login: 'Supervisor', usuarioId: 's' }; next() }
const UUID = '00000000-0000-4000-8000-000000000001'
const socket = (nombre) => (process.platform === 'win32' ? `\\\\.\\pipe\\ses-${nombre}-${process.pid}` : join(tmpdir(), `ses-${nombre}-${process.pid}.sock`))

const aplicacion = async (t, { respuestaMantenimiento = 200, status = 202 } = {}) => {
  const llamadas = []
  const promocion = { alHabilitar: () => llamadas.push('habilitar'), alAprobar: (id) => llamadas.push(`aprobar:${id}`) }
  const ejecutor = createServer((req, res) => {
    req.resume()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: status < 300, protocolo: 3, operacion: { id: 'op-7', estado: 'EN_CURSO' } }))
  })
  const destino = socket(`promo${llamadas.length}${Math.random().toString(36).slice(2, 6)}`)
  await escuchar(ejecutor, destino)
  const central = createServer(crearAppCentral({
    env: { SES_CENTRAL_ORIGINS: 'http://localhost:4177', SES_COMPRAS_URL: 'http://127.0.0.1:9', SES_EJECUTOR_SOCKET: destino },
    autenticar,
    db: { $queryRaw: async () => [] },
    directorioFrontend: 'no-existe',
    promocion,
    delegar: (req, res) => res.status(respuestaMantenimiento).json({ ok: respuestaMantenimiento < 300 }),
  }))
  t.after(() => { central.close(); ejecutor.close() })
  return { base: await escuchar(central), llamadas }
}

const enviar = (base, ruta, metodo = 'POST', cuerpo = {}) => fetch(base + ruta, { method: metodo, headers: { 'content-type': 'application/json', origin: 'http://localhost:4177' }, body: metodo === 'GET' ? undefined : JSON.stringify(cuerpo) })
const pasar = () => new Promise((resolve) => setImmediate(resolve))

test('habilitar una empresa con éxito evalúa la finalización; otras acciones o un rechazo no', async (t) => {
  const { base, llamadas } = await aplicacion(t)
  assert.equal((await enviar(base, `/api/admin/mantenimiento/${UUID}/habilitar`)).status, 200)
  await pasar()
  assert.deepEqual(llamadas, ['habilitar'])
  for (const ruta of [`/api/admin/mantenimiento/${UUID}`, `/api/admin/mantenimiento/${UUID}/confirmar`, '/api/admin/mantenimiento']) await enviar(base, ruta)
  await enviar(base, `/api/admin/mantenimiento/${UUID}/habilitar`, 'GET')
  await pasar()
  assert.deepEqual(llamadas, ['habilitar'])

  const rechazo = await aplicacion(t, { respuestaMantenimiento: 409 })
  assert.equal((await enviar(rechazo.base, `/api/admin/mantenimiento/${UUID}/habilitar`)).status, 409)
  await pasar()
  assert.deepEqual(rechazo.llamadas, [])
})

test('sólo la aprobación aceptada por el ejecutor espera su fin para evaluar la finalización', async (t) => {
  const { base, llamadas } = await aplicacion(t)
  assert.equal((await enviar(base, '/api/admin/distribucion', 'POST', { accion: 'aprobar', version: 'v2' })).status, 202)
  await pasar()
  assert.deepEqual(llamadas, ['aprobar:op-7'])
  for (const cuerpo of [{ accion: 'suspender' }, { accion: 'promover' }, { accion: 'piloto', empresas: [UUID] }, { accion: 'distribuir', todas: true }]) await enviar(base, '/api/admin/distribucion', 'POST', cuerpo)
  await pasar()
  assert.deepEqual(llamadas, ['aprobar:op-7'], 'las demás acciones no disparan nada')

  const rechazada = await aplicacion(t, { status: 409 })
  await enviar(rechazada.base, '/api/admin/distribucion', 'POST', { accion: 'aprobar', version: 'v2' })
  await pasar()
  assert.deepEqual(rechazada.llamadas, [], 'una aprobación rechazada no dispara nada')
})
