import assert from 'node:assert/strict'
import test from 'node:test'

import {
  altaUsuarioEmpresaVinculado,
  asignarUsuarioWinDev,
  cambiarEstadoUsuarioEmpresaVinculado,
  desvincularUsuarioWinDev,
} from '../src/services/vinculacionUsuariosService.js'
import { iniciarSesion } from '../src/services/authService.js'
import { generarPasswordHash } from '../src/utils/password.js'

const EMPRESA = '11111111-1111-4111-8111-111111111111'
const OTRA_EMPRESA = '22222222-2222-4222-8222-222222222222'
const ADMIN = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const OPERADOR = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const NUEVO = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const CONTEXTO = { empresaId: EMPRESA, usuarioAutenticadoId: ADMIN }
const ALTA = { login: 'nuevo', password: 'password-seguro', rol: 'USUARIO', windevUserId: 2 }

// WinDev simulado con el contrato del documento 03. `fallar` corta las operaciones indicadas.
const crearWinDev = (vinculos = {}) => {
  const estado = { 1: 'ses-user-001', 2: '', 3: '', ...vinculos }
  const escrituras = []
  const fallar = new Set()
  const responder = (cuerpo) => ({ ok: true, status: 200, json: async () => cuerpo })
  const fetchImpl = async (url, options) => {
    const [, userId, accion] = url.match(/usuarios(?:\/(\d+)\/(\w+))?$/) ?? []
    const operacion = accion ?? 'listar'
    if (fallar.has(operacion)) throw new Error('sin conexión')
    if (!accion) {
      return responder({
        ok: true,
        usuarios: Object.entries(estado).map(([id, idExternal]) => ({
          userID: Number(id), login: `gw${id}`, apellido: `Apellido${id}`, nombre: `Nombre${id}`, idExternal,
        })),
      })
    }
    const { idExternal } = JSON.parse(options.body)
    escrituras.push([accion, Number(userId)])
    if (accion === 'vincular') {
      if (estado[userId] === idExternal) return responder({ ok: true, estado: 'YA_VINCULADO' })
      if (estado[userId]) return responder({ ok: false, estado: 'YA_VINCULADO_OTRO_USUARIO' })
      estado[userId] = idExternal
      return responder({ ok: true, estado: 'VINCULADO' })
    }
    if (estado[userId] !== idExternal) return responder({ ok: false, estado: 'VINCULO_DISTINTO' })
    estado[userId] = ''
    return responder({ ok: true, estado: 'DESVINCULADO' })
  }
  return { estado, escrituras, fallar, fetchImpl }
}

const coincide = (registro, where) => Object.entries(where).every(([campo, valor]) => {
  if (campo === 'login') return registro.login.toLowerCase() === valor.equals.toLowerCase()
  if (valor?.in) return valor.in.includes(registro[campo])
  if (typeof valor === 'object' && valor !== null && 'not' in valor) return registro[campo] !== valor.not
  return registro[campo] === valor
})

const crearDb = () => {
  const usuarios = [
    { id: ADMIN, login: 'admin', empresaId: EMPRESA, rol: 'ADMIN_EMPRESA', activo: true, windevUserId: null },
    { id: OPERADOR, login: 'operador', empresaId: EMPRESA, rol: 'USUARIO', activo: true, windevUserId: null },
  ]
  const revocadas = []
  return {
    usuarios,
    revocadas,
    buscar: (id) => usuarios.find((usuario) => usuario.id === id),
    sesEmpresa: { findUnique: async ({ where }) => ({ id: where.id, activa: true, windevApiUrl: 'http://windev' }) },
    sesSesion: { updateMany: async ({ where }) => { revocadas.push(where.usuarioId) } },
    sesUsuario: {
      findFirst: async ({ where }) => {
        const usuario = usuarios.find((item) => coincide(item, where))
        return usuario ? { ...usuario } : null
      },
      count: async ({ where }) => usuarios.filter((item) => coincide(item, where)).length,
      create: async ({ data }) => {
        const usuario = { id: NUEVO, windevUserId: null, ...data }
        usuarios.push(usuario)
        return { ...usuario }
      },
      update: async ({ where, data }) => {
        const usuario = usuarios.find((item) => item.id === where.id)
        Object.assign(usuario, data)
        return { ...usuario }
      },
    },
  }
}

test('alta: vincula, copia apellido y nombre y recién entonces activa', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const usuario = await altaUsuarioEmpresaVinculado(ALTA, EMPRESA, { db, fetchImpl: windev.fetchImpl })
  assert.equal(usuario.avisoVinculo, undefined)
  assert.deepEqual(
    [usuario.activo, usuario.windevUserId, usuario.apellido, usuario.nombre],
    [true, 2, 'Apellido2', 'Nombre2'],
  )
  assert.equal(windev.estado[2], NUEVO)
})

test('alta con fallo: queda inactivo y se recupera con el mismo UUID', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  windev.fallar.add('vincular')
  const usuario = await altaUsuarioEmpresaVinculado(ALTA, EMPRESA, opciones)
  assert.match(usuario.avisoVinculo, /inactivo/)
  assert.deepEqual([db.buscar(NUEVO).activo, db.buscar(NUEVO).windevUserId], [false, null])
  await assert.rejects(
    cambiarEstadoUsuarioEmpresaVinculado(NUEVO, { activo: true }, CONTEXTO, opciones),
    /no tiene vínculo/,
  )

  windev.fallar.clear()
  await asignarUsuarioWinDev(NUEVO, { windevUserId: 2 }, CONTEXTO, opciones)
  assert.equal(db.buscar(NUEVO).activo, false)
  await cambiarEstadoUsuarioEmpresaVinculado(NUEVO, { activo: true }, CONTEXTO, opciones)
  assert.equal(db.buscar(NUEVO).activo, true)
  assert.equal(windev.estado[2], NUEVO)
})

test('usuario WinDev ocupado o inexistente: rechaza sin escribir', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  await assert.rejects(asignarUsuarioWinDev(OPERADOR, { windevUserId: 1 }, CONTEXTO, opciones), /ya está vinculado/)
  await assert.rejects(asignarUsuarioWinDev(OPERADOR, { windevUserId: 99 }, CONTEXTO, opciones), /no existe/)
  assert.deepEqual(windev.escrituras, [])
  assert.equal(windev.estado[1], 'ses-user-001')
})

test('completar un usuario existente no lo desactiva y repetir es idempotente', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  for (let i = 0; i < 2; i += 1) {
    await asignarUsuarioWinDev(ADMIN, { windevUserId: 3 }, CONTEXTO, opciones)
  }
  assert.deepEqual([db.buscar(ADMIN).activo, db.buscar(ADMIN).windevUserId], [true, 3])
  assert.deepEqual(db.revocadas, [])
})

test('cambio de vínculo: libera el anterior, revoca sesiones y conserva el estado', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  await asignarUsuarioWinDev(OPERADOR, { windevUserId: 2 }, CONTEXTO, opciones)
  await asignarUsuarioWinDev(OPERADOR, { windevUserId: 3 }, CONTEXTO, opciones)
  assert.deepEqual([windev.estado[2], windev.estado[3]], ['', OPERADOR])
  assert.deepEqual([db.buscar(OPERADOR).activo, db.buscar(OPERADOR).windevUserId], [true, 3])
  assert.deepEqual(db.revocadas, [OPERADOR])
})

test('cambio interrumpido: queda inactivo y el reintento lo completa', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  await asignarUsuarioWinDev(OPERADOR, { windevUserId: 2 }, CONTEXTO, opciones)
  windev.fallar.add('vincular')
  await assert.rejects(asignarUsuarioWinDev(OPERADOR, { windevUserId: 3 }, CONTEXTO, opciones), /WinDev/)
  assert.deepEqual([db.buscar(OPERADOR).activo, db.buscar(OPERADOR).windevUserId], [false, null])
  windev.fallar.clear()
  await asignarUsuarioWinDev(OPERADOR, { windevUserId: 3 }, CONTEXTO, opciones)
  assert.deepEqual([windev.estado[2], windev.estado[3]], ['', OPERADOR])
})

test('permisos: no cambia el vínculo propio ni alcanza usuarios de otra empresa', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  await asignarUsuarioWinDev(ADMIN, { windevUserId: 2 }, CONTEXTO, opciones)
  await assert.rejects(asignarUsuarioWinDev(ADMIN, { windevUserId: 3 }, CONTEXTO, opciones), /propio vínculo/)
  await assert.rejects(
    asignarUsuarioWinDev(OPERADOR, { windevUserId: 3 }, { empresaId: OTRA_EMPRESA }, opciones),
    { status: 404 },
  )
  assert.equal(db.buscar(ADMIN).windevUserId, 2)
})

test('desvincular: sólo inactivos; libera el usuario WinDev y es repetible', async () => {
  const db = crearDb()
  const windev = crearWinDev()
  const opciones = { db, fetchImpl: windev.fetchImpl }
  await asignarUsuarioWinDev(OPERADOR, { windevUserId: 2 }, CONTEXTO, opciones)
  await assert.rejects(desvincularUsuarioWinDev(OPERADOR, CONTEXTO, opciones), /Desactivá/)
  db.buscar(OPERADOR).activo = false
  await desvincularUsuarioWinDev(OPERADOR, CONTEXTO, opciones)
  await desvincularUsuarioWinDev(OPERADOR, CONTEXTO, opciones)
  assert.deepEqual([windev.estado[2], db.buscar(OPERADOR).windevUserId], ['', null])
  assert.equal(windev.estado[1], 'ses-user-001')
})

// Ingreso (I5): credencial válida más vínculo coincidente; ADMIN_SES no consulta WinDev.
const CLAVE = 'password-de-prueba'

const prepararIngreso = async (cambios = {}) => {
  const db = crearDb()
  Object.assign(db.buscar(OPERADOR), { passwordHash: await generarPasswordHash(CLAVE), ...cambios })
  db.sesiones = []
  db.sesSesion.create = async ({ data }) => { db.sesiones.push(data) }
  // La sesión de un usuario de empresa se crea comprobando el mantenimiento dentro de una transacción.
  db.$transaction = async (operacion) => operacion({ ...db, $queryRaw: async () => [{ mantenimiento_bloqueo_desde: null }] })
  const buscar = db.sesUsuario.findFirst
  db.sesUsuario.findFirst = async (consulta) => {
    if (!consulta.include) return buscar(consulta)
    const usuario = await buscar({ where: { login: consulta.where.login } })
    return usuario && { ...usuario, empresa: usuario.empresaId ? { id: usuario.empresaId, activa: true } : null }
  }
  return db
}
const ingresar = (db, windev, password = CLAVE) =>
  iniciarSesion({ login: 'operador', password }, { db, fetchImpl: windev.fetchImpl })

test('ingreso: con vínculo coincidente abre la sesión', async () => {
  const db = await prepararIngreso({ windevUserId: 2 })
  const resultado = await ingresar(db, crearWinDev({ 2: OPERADOR }))
  assert.equal(resultado.usuario.id, OPERADOR)
  assert.equal(db.sesiones.length, 1)
})

test('ingreso: rechaza sin sesión cuando falta, no coincide o WinDev no responde', async () => {
  const caido = crearWinDev({ 2: OPERADOR })
  caido.fallar.add('listar')
  const casos = [
    [{ windevUserId: null }, crearWinDev(), /no está vinculado/],
    [{ windevUserId: 2 }, crearWinDev(), /no coincide/],
    [{ windevUserId: 2 }, crearWinDev({ 3: OPERADOR }), /no coincide/],
    [{ windevUserId: 2 }, crearWinDev({ 2: OPERADOR, 3: OPERADOR }), /no coincide/],
    [{ windevUserId: 2 }, caido, /no responde/],
  ]
  for (const [cambios, windev, motivo] of casos) {
    const db = await prepararIngreso(cambios)
    await assert.rejects(ingresar(db, windev), (error) => error.status === 403 && motivo.test(error.message))
    assert.equal(db.sesiones.length, 0)
    assert.deepEqual(windev.escrituras, [])
  }
})

test('ingreso: ADMIN_SES no consulta WinDev y una clave errónea no revela el vínculo', async () => {
  const sinWinDev = { fetchImpl: async () => { throw new Error('no debe consultarse') } }
  const admin = await prepararIngreso({ rol: 'ADMIN_SES', empresaId: null })
  await ingresar(admin, sinWinDev)
  assert.equal(admin.sesiones.length, 1)
  const db = await prepararIngreso({ windevUserId: null })
  await assert.rejects(ingresar(db, sinWinDev, 'clave-equivocada'), { status: 401, message: 'Credenciales inválidas' })
})
