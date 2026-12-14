// Mantenimiento por empresa (documento 10, secciones 7, 8 y 19). Sin base de datos: ses_global y la base empresarial se simulan en memoria; la
// compuerta, el registro de peticiones, el servicio y el manejador de errores son los reales, sobre un servidor Express.
import assert from 'node:assert/strict'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

import express from 'express'
import multer from 'multer'

import { crearObtenerContextoEmpresa } from '../src/controllers/auth.controller.js'
import { crearConsultarEstadoPropio } from '../src/controllers/mantenimiento.controller.js'
import { errorHandler } from '../src/middleware/errorHandler.js'
import { crearResolverContextoEmpresa } from '../src/middleware/resolverContextoEmpresa.js'
import { crearResolverEmpresaSeleccionada } from '../src/middleware/resolverEmpresaSeleccionada.js'
import { ejecutarCLI } from '../src/services/actualizacionBasesService.js'
import { iniciarSesion } from '../src/services/authService.js'
import { crearRegistroPeticiones, crearServicioMantenimiento, estadoMantenimiento } from '../src/services/mantenimientoEmpresaService.js'
import { generarPasswordHash } from '../src/utils/password.js'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const MINUTO = 60_000
const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const cumple = (fila, where) => Object.entries(where).every(([clave, valor]) => {
  if (valor !== null && typeof valor === 'object' && 'not' in valor) return fila[clave] !== valor.not
  if (valor instanceof Date) return fila[clave]?.getTime() === valor.getTime()
  return fila[clave] === valor
})

const crearBase = () => {
  const empresas = [A, B].map((id, n) => ({
    id, razonSocial: `Empresa ${n ? 'B' : 'A'}`, cuit: `3000000000${n}`, postgresDatabase: `compras_${n ? 'b' : 'a'}`, windevApiUrl: 'http://windev.test',
    activa: true, mantenimientoBloqueoDesde: null, mantenimientoListoEn: null,
  }))
  const sesiones = [{ empresaId: A, revokedAt: null }, { empresaId: B, revokedAt: null }, { empresaId: null, revokedAt: null }]
  const actualizar = (filas, where, data) => {
    const elegidas = filas.filter((f) => cumple(f, where))
    for (const fila of elegidas) Object.assign(fila, data)
    return { count: elegidas.length }
  }
  const db = {
    sesEmpresa: {
      findUnique: async ({ where }) => { const f = empresas.find((e) => cumple(e, where)); return f ? { ...f } : null },
      findMany: async () => empresas.map((f) => ({ ...f })),
      updateMany: async ({ where, data }) => actualizar(empresas, where, data),
      update: async ({ where, data }) => { actualizar(empresas, where, data); return empresas.find((e) => e.id === where.id) },
    },
    sesSesion: { updateMany: async ({ where, data }) => actualizar(sesiones, where, data) },
    // Transacción simulada: si la operación falla se restauran las filas.
    $transaction: async (operacion) => {
      const copia = [...empresas, ...sesiones].map((fila) => [fila, { ...fila }])
      try {
        return await operacion(db)
      } catch (error) {
        for (const [fila, previa] of copia) Object.assign(fila, previa)
        throw error
      }
    },
  }
  return { db, empresas, sesiones }
}

// Servidor con dos empresas, el Supervisor y rutas de prueba detrás de la compuerta real.
const armar = async (t, { base = crearBase(), registro, reloj = { ahora: Date.now() }, borrarReservas = async () => ({ count: 2 }) } = {}) => {
  const ahora = () => new Date(reloj.ahora)
  const peticiones = registro ?? crearRegistroPeticiones({ ahora })
  const desconectadas = []
  const reservasBorradas = []
  const escrituras = []
  const pendientes = []
  const servicio = crearServicioMantenimiento({
    db: base.db, registro: peticiones, ahora,
    desconectar: async (nombre) => desconectadas.push(nombre),
    obtenerPrisma: (nombre) => ({ $queryRaw: async () => [{ corte: new Date(reloj.ahora) }], compras_reservas_documento: { deleteMany: async () => { reservasBorradas.push(nombre); return borrarReservas() } } }),
  })
  // El estado se evalúa con el reloj de la prueba: se adelanta la hora guardada en lugar de esperar 5 minutos.
  const app = express()
  const autenticar = (req, _res, next) => {
    const empresaId = req.headers['x-empresa'] ?? null
    req.auth = { usuarioId: 'u1', login: 'ana', nombre: 'Ana', apellido: 'Pérez', empresaId, rol: empresaId ? 'USUARIO' : 'ADMIN_SES' }
    next()
  }
  const compuerta = [autenticar, crearResolverContextoEmpresa({ db: base.db, registro: peticiones, ahora })]
  app.post('/corta', ...compuerta, (req, res) => { escrituras.push(req.auth.empresaId); res.json({ ok: true }) })
  app.post('/larga', ...compuerta, async (req, res) => {
    await new Promise((resolve) => pendientes.push(resolve))
    escrituras.push(req.auth.empresaId)
    res.json({ ok: true })
  })
  app.get('/descarga', ...compuerta, (_req, res) => {
    let n = 0
    new Readable({ read() { setTimeout(() => this.push(n++ < 200 ? Buffer.alloc(65536) : null), 10) } }).pipe(res)
  })
  app.post('/subida', ...compuerta, multer({ dest: join(tmpdir(), 'ses-mant-subidas') }).single('archivo'), (_req, res) => res.json({ ok: true }))
  app.get('/admin/:empresaId/parametros', autenticar, crearResolverEmpresaSeleccionada({ db: base.db, registro: peticiones, ahora, obtenerPrisma: () => ({}) }), (_req, res) => res.json({ ok: true }))
  app.use(errorHandler)
  const server = app.listen(0)
  t.after(() => { server.closeAllConnections(); server.close() })
  await new Promise((resolve) => server.once('listening', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  const pedir = async (ruta, empresa = A, metodo = 'POST') => {
    const r = await fetch(url + ruta, { method: metodo, headers: empresa ? { 'x-empresa': empresa } : {} })
    return { status: r.status, cuerpo: await r.json() }
  }
  const vencerAviso = () => { reloj.ahora += 11 * MINUTO }
  return { base, servicio, peticiones, reloj, ahora, pedir, url, server, desconectadas, reservasBorradas, escrituras, pendientes, vencerAviso }
}

test('estado: sin mantenimiento, aviso con segundos restantes, bloqueado y listo', () => {
  const ahora = new Date('2026-12-14T10:00:00Z')
  const desde = new Date(ahora.getTime() + 90_500)
  assert.deepEqual(estadoMantenimiento({ mantenimientoBloqueoDesde: null }, ahora), { estado: 'NINGUNO', segundosRestantes: null })
  assert.deepEqual(estadoMantenimiento({ mantenimientoBloqueoDesde: desde }, ahora), { estado: 'AVISO', segundosRestantes: 91 })
  assert.equal(estadoMantenimiento({ mantenimientoBloqueoDesde: ahora }, ahora).estado, 'BLOQUEADO')
  assert.equal(estadoMantenimiento({ mantenimientoBloqueoDesde: ahora, mantenimientoListoEn: ahora }, ahora).estado, 'LISTO')
})

test('aviso de 5 o 10 minutos: durante el aviso se sigue trabajando; al vencer no se admite nada nuevo, ni escribe, y la otra empresa sigue', async (t) => {
  const c = await armar(t)
  await assert.rejects(c.servicio.anunciar(A, { avisoMinutos: 7 }), /5 o 10/)
  assert.equal((await c.servicio.anunciar(A, { avisoMinutos: 5 })).estado, 'AVISO')
  await assert.rejects(c.servicio.anunciar(A, { avisoMinutos: 5 }), /ya tiene un mantenimiento/)
  assert.equal((await c.pedir('/corta')).status, 200, 'durante el aviso el trabajo abierto se puede guardar')
  await assert.rejects(c.servicio.confirmar(A), /aviso todavía no venció/)

  c.vencerAviso()
  const rechazo = await c.pedir('/corta')
  assert.equal(rechazo.status, 503)
  assert.equal(rechazo.cuerpo.code, 'EMPRESA_EN_MANTENIMIENTO')
  assert.match(rechazo.cuerpo.error, /en mantenimiento/)
  assert.deepEqual(c.escrituras, [A], 'la petición rechazada no llegó a escribir')
  assert.equal((await c.pedir('/corta', B)).status, 200)
  assert.equal((await c.pedir(`/admin/${A}/parametros`, null, 'GET')).status, 503, 'tampoco el Supervisor abre la base bloqueada')
  assert.equal((await c.pedir(`/admin/${B}/parametros`, null, 'GET')).status, 200)
})

test('una petición admitida termina; mientras esté en curso no se confirma y se identifica usuario, petición y tiempo', async (t) => {
  const c = await armar(t)
  const larga = c.pedir('/larga?dato=reservado')
  while (c.pendientes.length === 0) await esperar(5)
  await c.servicio.anunciar(A, { avisoMinutos: 10 })
  c.vencerAviso()

  const error = await c.servicio.confirmar(A).catch((e) => e)
  assert.equal(error.code, 'PETICIONES_EN_CURSO')
  const [peticion] = error.detalle.peticiones
  assert.deepEqual([peticion.login, peticion.nombre, peticion.metodo, peticion.ruta], ['ana', 'Ana Pérez', 'POST', '/larga'])
  assert.ok(peticion.segundos >= 600)
  assert.deepEqual(c.desconectadas, [], 'no se liberan conexiones con una operación en curso')
  assert.equal((await c.servicio.consultar(A)).estado, 'BLOQUEADO')

  c.pendientes[0]()
  assert.equal((await larga).status, 200)
  assert.equal((await c.servicio.confirmar(A)).estado, 'LISTO')
  assert.deepEqual(c.desconectadas, ['compras_a'])
})

test('cliente desconectado a mitad de la operación: sigue contada hasta que el backend termina', async (t) => {
  const c = await armar(t)
  const peticion = http.request(`${c.url}/larga`, { method: 'POST', headers: { 'x-empresa': A } })
  peticion.on('error', () => {})
  peticion.end()
  while (c.pendientes.length === 0) await esperar(5)
  peticion.destroy()
  await esperar(100)
  await c.servicio.anunciar(A, { avisoMinutos: 5 })
  c.vencerAviso()
  assert.equal(c.peticiones.contar(A), 1)
  await assert.rejects(c.servicio.confirmar(A), /peticiones en ejecución/)

  c.pendientes[0]()
  await esperar(50)
  assert.equal(c.peticiones.contar(A), 0)
  assert.deepEqual(c.escrituras, [A], 'la operación admitida terminó aunque el cliente se fue')
  assert.equal((await c.servicio.confirmar(A)).estado, 'LISTO')
})

test('descarga o subida cortadas por el cliente no quedan contadas para siempre', async (t) => {
  const c = await armar(t)
  const descarga = http.get(`${c.url}/descarga`, { headers: { 'x-empresa': A } }, (r) => r.once('data', () => descarga.destroy()))
  descarga.on('error', () => {})
  const subida = http.request(`${c.url}/subida`, { method: 'POST', headers: { 'x-empresa': A, 'content-type': 'multipart/form-data; boundary=x', 'content-length': 100_000 } })
  subida.on('error', () => {})
  subida.write('--x\r\nContent-Disposition: form-data; name="archivo"; filename="a.bin"\r\n\r\nabc')
  await esperar(100)
  subida.destroy()
  await esperar(300)
  assert.equal(c.peticiones.contar(A), 0)
})

test('el bloqueo se conserva ante un reinicio de Node (estado en ses_global, registro nuevo)', async (t) => {
  const antes = await armar(t)
  await antes.servicio.anunciar(A, { avisoMinutos: 5 })
  antes.vencerAviso()
  const despues = await armar(t, { base: antes.base, reloj: antes.reloj })
  assert.equal((await despues.pedir('/corta')).status, 503)
  assert.equal((await despues.servicio.confirmar(A)).estado, 'LISTO')
})

test('cancelar no cierra sesiones ni toca reservas; habilitar (sólo después de confirmar) libera reservas y revoca las sesiones de esa empresa', async (t) => {
  const c = await armar(t)
  await c.servicio.anunciar(A, { avisoMinutos: 5 })
  await assert.rejects(c.servicio.habilitar(A), /Sólo se habilita una empresa confirmada/)
  assert.equal((await c.servicio.cancelar(A)).estado, 'NINGUNO')
  assert.deepEqual([c.reservasBorradas, c.base.sesiones.filter((s) => s.revokedAt).length], [[], 0])

  await c.servicio.anunciar(A, { avisoMinutos: 5 })
  c.vencerAviso()
  await c.servicio.confirmar(A)
  await assert.rejects(c.servicio.cancelar(A), /corresponde habilitar/)
  const resultado = await c.servicio.habilitar(A)
  assert.deepEqual([resultado.estado, resultado.reservasLiberadas, resultado.sesionesRevocadas], ['NINGUNO', 2, 1])
  assert.deepEqual(c.reservasBorradas, ['compras_a'])
  assert.deepEqual(c.base.sesiones.map((s) => s.revokedAt != null), [true, false, false], 'ni la otra empresa ni el Supervisor')
  assert.equal((await c.pedir('/corta')).status, 200)
})

test('si las reservas no se pueden liberar, la empresa sigue bloqueada', async (t) => {
  const c = await armar(t, { borrarReservas: async () => { throw new Error('base no disponible') } })
  await c.servicio.anunciar(A, { avisoMinutos: 5 })
  c.vencerAviso()
  await c.servicio.confirmar(A)
  await assert.rejects(c.servicio.habilitar(A), /base no disponible/)
  assert.equal((await c.servicio.consultar(A)).estado, 'LISTO')
  assert.equal(c.base.sesiones.filter((s) => s.revokedAt).length, 0)
})

test('anunciar a todas alcanza a las empresas activas sin mantenimiento', async (t) => {
  const c = await armar(t)
  await c.servicio.anunciar(A, { avisoMinutos: 10 })
  const horaDeA = c.base.empresas[0].mantenimientoBloqueoDesde
  const resultado = await c.servicio.anunciarTodas({ avisoMinutos: 5 })
  assert.equal(resultado.anunciadas, 1)
  assert.equal(c.base.empresas[0].mantenimientoBloqueoDesde, horaDeA)
  assert.deepEqual(resultado.empresas.map((e) => e.estado), ['AVISO', 'AVISO'])
})

test('desde el anuncio no hay ingresos nuevos a la empresa (después de validar la clave); no se consulta WinDev ni se crea sesión', async () => {
  const passwordHash = await generarPasswordHash('clave-sintetica')
  const creadas = []
  const db = {
    sesUsuario: { findFirst: async () => ({ id: 'u1', login: 'ana', rol: 'USUARIO', empresaId: A, activo: true, passwordHash, empresa: { id: A, activa: true, mantenimientoBloqueoDesde: new Date(Date.now() + MINUTO) } }) },
    sesSesion: { create: async (x) => creadas.push(x) },
  }
  const fetchImpl = async () => { throw new Error('no debe consultar WinDev') }
  await assert.rejects(iniciarSesion({ login: 'ana', password: 'clave-sintetica' }, { db, fetchImpl }), (e) => e.status === 409 && e.code === 'EMPRESA_EN_MANTENIMIENTO')
  await assert.rejects(iniciarSesion({ login: 'ana', password: 'otra-clave' }, { db, fetchImpl }), /Credenciales inválidas/)
  assert.equal(creadas.length, 0)
})

test('contexto de sesión durante el bloqueo: se informa sin abrir la base de la empresa', async () => {
  const req = { auth: { empresaId: A, usuarioId: 'u1' }, method: 'GET', originalUrl: '/api/auth/contexto-empresa' }
  const base = crearBase()
  base.empresas[0].mantenimientoBloqueoDesde = new Date(Date.now() - MINUTO)
  const registro = crearRegistroPeticiones()
  let error = null
  await crearResolverContextoEmpresa({ db: base.db, registro, permitirBloqueada: true })(req, {}, (e) => { error = e ?? null })
  assert.equal(error, null)
  let cuerpo = null
  await crearObtenerContextoEmpresa({ obtenerPrisma: () => { throw new Error('no debe abrir la base') } })(req, { json: (x) => { cuerpo = x } })
  assert.equal(cuerpo.parametros, null)
  assert.equal(cuerpo.parametrosError, 'EMPRESA_EN_MANTENIMIENTO')
  assert.equal(registro.contar(A), 0)
})

test('estado propio para operadores y Supervisor', async () => {
  const base = crearBase()
  const ahora = new Date('2026-12-14T10:00:00Z')
  base.empresas[0].mantenimientoBloqueoDesde = new Date(ahora.getTime() + 2 * MINUTO)
  const consultar = crearConsultarEstadoPropio({ db: base.db, ahora: () => ahora, version: 'v-prueba' })
  const pedir = async (empresaId) => { let cuerpo; await consultar({ auth: { empresaId } }, { json: (x) => { cuerpo = x } }, (e) => { throw e }); return cuerpo }
  assert.deepEqual(await pedir(A), { ok: true, estado: 'AVISO', segundosRestantes: 120, version: 'v-prueba' })
  assert.equal((await pedir(B)).estado, 'NINGUNO')
  assert.equal((await pedir(null)).estado, 'NINGUNO')
})

test('los scripts rechazan modificar la base de una empresa anunciada sin confirmar', async () => {
  const env = { SES_GLOBAL_DATABASE_URL: 'postgresql://u:c@localhost:5432/ses_global', SES_BACKUP_DIR: join(tmpdir(), 'ses-mant-respaldos') }
  const registrada = { id: A, razonSocial: 'Empresa A', cuit: '30000000000', mantenimientoBloqueoDesde: '2026-12-14T10:00:00+00:00', mantenimientoListoEn: null }
  const resultado = await ejecutarCLI('empresa', ['--database', 'compras_a', '--execute', '--confirm-database', 'compras_a'], { env, rutaBackend: join(import.meta.dirname, '..'), buscarEmpresa: async () => registrada })
  assert.equal(resultado.codigoSalida, 1)
  assert.match(resultado.error, /mantenimiento anunciado sin confirmar/)
})
