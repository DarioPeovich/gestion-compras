// Vinculación de usuarios SES con WinDev GroupWare (documento 12, I4). PostgreSQL y HFSQL no comparten
// transacción: cada operación es idempotente y ante un fallo se repite manualmente. Un `windevUserId`
// grabado significa que el vínculo se verificó en ambos sentidos.
import prismaGlobal from '../config/prismaGlobal.js'
import {
  cambiarEstadoUsuario,
  cambiarEstadoUsuarioEmpresa,
  crearUsuario,
  crearUsuarioEmpresa,
} from './adminService.js'
import { AuthError } from './authService.js'
import { fetchWinDev } from './windevHttp.js'

const TIMEOUT_MS = 8000
const ROLES_EMPRESARIALES = ['ADMIN_EMPRESA', 'USUARIO']
const MAXIMO_ENTERO = 2147483647

// Siempre 409: errorHandler oculta el mensaje de los 5xx y el administrador necesita saber qué pasó.
const rechazo = (mensaje) => new AuthError(mensaje, 409)

const validarWindevUserId = (valor) => {
  if (!Number.isInteger(valor) || valor <= 0 || valor > MAXIMO_ENTERO) {
    throw new AuthError('windevUserId debe ser un entero positivo')
  }
  return valor
}

const urlUsuarios = (windevApiUrl, ...segmentos) => {
  const base = String(windevApiUrl ?? '').trim().replace(/\/+$/, '')
  if (!base) throw rechazo('La empresa no tiene configurada la API WinDev')
  return [base, 'apicompras', 'usuarios', ...segmentos].join('/')
}

const llamarWinDev = async (url, options, fetchImpl) => {
  try {
    const response = await fetchImpl(url, options, { timeoutMs: TIMEOUT_MS })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return await response.json()
  } catch {
    throw rechazo('No fue posible comunicarse con WinDev. Volvé a intentar.')
  }
}

const leerUsuariosWinDev = async (windevApiUrl, fetchImpl) => {
  const data = await llamarWinDev(urlUsuarios(windevApiUrl), { method: 'GET' }, fetchImpl)
  if (data?.ok !== true || !Array.isArray(data.usuarios)) {
    throw rechazo('WinDev no pudo informar sus usuarios. Volvé a intentar.')
  }
  return data.usuarios.map((usuario) => ({
    userId: Number(usuario.userID),
    login: usuario.login ?? '',
    apellido: usuario.apellido ?? '',
    nombre: usuario.nombre ?? '',
    vinculadoA: usuario.idExternal ? String(usuario.idExternal).toLowerCase() : null,
  }))
}

const escribirVinculo = async (windevApiUrl, accion, windevUserId, usuarioId, exitos, fetchImpl) => {
  const data = await llamarWinDev(urlUsuarios(windevApiUrl, windevUserId, accion), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idExternal: usuarioId }),
  }, fetchImpl)
  if (data?.ok === true && exitos.includes(data.estado)) return
  throw rechazo(`WinDev no pudo ${accion} el usuario (${data?.estado ?? 'sin estado'}). Volvé a intentar.`)
}

const obtenerWindevApiUrl = async (db, empresaId) => {
  const empresa = await db.sesEmpresa.findUnique({
    where: { id: empresaId },
    select: { windevApiUrl: true },
  })
  if (!empresa) throw new AuthError('Empresa no encontrada', 404)
  return empresa.windevApiUrl
}

// `empresaId` limita el alcance del ADMIN_EMPRESA; ADMIN_SES lo omite. ADMIN_SES no es administrable.
const obtenerUsuarioVinculable = async (db, id, empresaId) => {
  const usuario = await db.sesUsuario.findFirst({
    where: { id, rol: { in: ROLES_EMPRESARIALES }, ...(empresaId ? { empresaId } : {}) },
    select: { id: true, login: true, empresaId: true, rol: true, activo: true, windevUserId: true },
  })
  if (!usuario) throw new AuthError('Usuario no encontrado', 404)
  return usuario
}

const revocarSesiones = (db, usuarioId) => db.sesSesion.updateMany({
  where: { usuarioId, revokedAt: null },
  data: { revokedAt: new Date() },
})

export const listarUsuariosWinDev = async (empresaId, { db = prismaGlobal, fetchImpl = fetchWinDev } = {}) =>
  leerUsuariosWinDev(await obtenerWindevApiUrl(db, empresaId), fetchImpl)

export const asignarUsuarioWinDev = async (
  id,
  datos,
  { empresaId, usuarioAutenticadoId } = {},
  { db = prismaGlobal, fetchImpl = fetchWinDev } = {},
) => {
  const windevUserId = validarWindevUserId(datos?.windevUserId)
  const usuario = await obtenerUsuarioVinculable(db, id, empresaId)
  const cambia = usuario.windevUserId != null && usuario.windevUserId !== windevUserId
  if (cambia && usuario.id === usuarioAutenticadoId) {
    throw rechazo('No podés cambiar tu propio vínculo: debe hacerlo otro administrador')
  }

  const windevApiUrl = await obtenerWindevApiUrl(db, usuario.empresaId)
  const usuariosWinDev = await leerUsuariosWinDev(windevApiUrl, fetchImpl)
  const elegido = usuariosWinDev.find((item) => item.userId === windevUserId)
  if (!elegido) throw rechazo('El usuario WinDev elegido no existe')
  const ocupadoEnSes = await db.sesUsuario.findFirst({
    where: { empresaId: usuario.empresaId, windevUserId, id: { not: usuario.id } },
    select: { id: true },
  })
  if (ocupadoEnSes || (elegido.vinculadoA && elegido.vinculadoA !== usuario.id)) {
    throw rechazo('El usuario WinDev elegido ya está vinculado a otro usuario')
  }

  // Al cambiar un vínculo, el usuario no opera hasta que el nuevo quede verificado.
  if (cambia) {
    await db.sesUsuario.update({ where: { id: usuario.id }, data: { activo: false, windevUserId: null } })
    await revocarSesiones(db, usuario.id)
  }

  for (const anterior of usuariosWinDev) {
    if (anterior.vinculadoA === usuario.id && anterior.userId !== windevUserId) {
      await escribirVinculo(windevApiUrl, 'desvincular', anterior.userId, usuario.id,
        ['DESVINCULADO', 'YA_DESVINCULADO'], fetchImpl)
    }
  }
  await escribirVinculo(windevApiUrl, 'vincular', windevUserId, usuario.id,
    ['VINCULADO', 'YA_VINCULADO'], fetchImpl)

  const verificados = (await leerUsuariosWinDev(windevApiUrl, fetchImpl))
    .filter((item) => item.vinculadoA === usuario.id)
  if (verificados.length !== 1 || verificados[0].userId !== windevUserId) {
    throw rechazo('No se pudo verificar el vínculo en WinDev. Volvé a intentar.')
  }

  try {
    return await db.sesUsuario.update({
      where: { id: usuario.id },
      data: {
        windevUserId,
        apellido: verificados[0].apellido,
        nombre: verificados[0].nombre,
        ...(cambia ? { activo: usuario.activo } : {}),
      },
      select: { id: true, login: true, rol: true, activo: true, windevUserId: true, apellido: true, nombre: true },
    })
  } catch (error) {
    if (error?.code === 'P2002') throw rechazo('El usuario WinDev elegido ya está vinculado a otro usuario')
    throw error
  }
}

// Libera el usuario WinDev de un usuario SES inactivo.
export const desvincularUsuarioWinDev = async (
  id,
  { empresaId } = {},
  { db = prismaGlobal, fetchImpl = fetchWinDev } = {},
) => {
  const usuario = await obtenerUsuarioVinculable(db, id, empresaId)
  if (usuario.activo) throw rechazo('Desactivá el usuario antes de desvincularlo')
  const windevApiUrl = await obtenerWindevApiUrl(db, usuario.empresaId)
  for (const item of await leerUsuariosWinDev(windevApiUrl, fetchImpl)) {
    if (item.vinculadoA === usuario.id) {
      await escribirVinculo(windevApiUrl, 'desvincular', item.userId, usuario.id,
        ['DESVINCULADO', 'YA_DESVINCULADO'], fetchImpl)
    }
  }
  await revocarSesiones(db, usuario.id)
  return db.sesUsuario.update({
    where: { id: usuario.id },
    data: { windevUserId: null },
    select: { id: true, login: true, rol: true, activo: true, windevUserId: true, apellido: true, nombre: true },
  })
}

// Ingreso (I5): exige que ambos sentidos coincidan. El motivo se informa porque ya se validó la credencial.
export const validarVinculoIngreso = async (usuario, { db = prismaGlobal, fetchImpl = fetchWinDev } = {}) => {
  const denegar = (motivo) => new AuthError(motivo, 403)
  if (usuario.windevUserId == null) {
    throw denegar('Tu usuario no está vinculado con WinDev. Pedí a un administrador que lo vincule.')
  }
  let lista
  try {
    lista = await leerUsuariosWinDev(await obtenerWindevApiUrl(db, usuario.empresaId), fetchImpl)
  } catch (error) {
    if (!(error instanceof AuthError)) throw error
    throw denegar('No se pudo verificar tu vinculación porque WinDev no responde. Intentá nuevamente.')
  }
  const propios = lista.filter((item) => item.vinculadoA === usuario.id)
  if (propios.length !== 1 || propios[0].userId !== usuario.windevUserId) {
    throw denegar('Tu vinculación con WinDev no coincide. Pedí a un administrador que la revise.')
  }
}

// No se habilita un usuario sin comprobar que ambos sistemas coinciden.
const verificarVinculo = async (id, empresaId, { db, fetchImpl }) => {
  const usuario = await obtenerUsuarioVinculable(db, id, empresaId)
  if (usuario.windevUserId == null) throw rechazo('El usuario no tiene vínculo con WinDev: vinculalo antes de activarlo')
  const lista = await leerUsuariosWinDev(await obtenerWindevApiUrl(db, usuario.empresaId), fetchImpl)
  if (!lista.some((item) => item.userId === usuario.windevUserId && item.vinculadoA === usuario.id)) {
    throw rechazo('El vínculo no coincide con WinDev: volvé a vincularlo antes de activarlo')
  }
}

// El alta crea el usuario inactivo y lo habilita sólo con el vínculo verificado. Si el vínculo falla,
// el usuario queda inactivo (con su mismo UUID) y se informa el motivo para reintentar.
const completarAlta = async (usuario, windevUserId, opciones) => {
  try {
    await asignarUsuarioWinDev(usuario.id, { windevUserId }, {}, opciones)
    const activado = await opciones.db.sesUsuario.update({
      where: { id: usuario.id },
      data: { activo: true },
      select: { activo: true, windevUserId: true, apellido: true, nombre: true },
    })
    return { ...usuario, ...activado }
  } catch (error) {
    if (!(error instanceof AuthError)) throw error
    return {
      ...usuario,
      avisoVinculo: `El usuario se creó inactivo: ${error.message}`,
    }
  }
}

const separarVinculo = (datos) => {
  const { windevUserId, ...resto } = datos ?? {}
  return { windevUserId: validarWindevUserId(windevUserId), resto }
}

export const altaUsuarioVinculado = async (datos, { db = prismaGlobal, fetchImpl = fetchWinDev } = {}) => {
  const { windevUserId, resto } = separarVinculo(datos)
  const usuario = await crearUsuario(resto, { db, activo: false })
  return completarAlta(usuario, windevUserId, { db, fetchImpl })
}

export const altaUsuarioEmpresaVinculado = async (
  datos,
  empresaId,
  { db = prismaGlobal, fetchImpl = fetchWinDev } = {},
) => {
  const { windevUserId, resto } = separarVinculo(datos)
  const usuario = await crearUsuarioEmpresa(resto, empresaId, { db, activo: false })
  return completarAlta(usuario, windevUserId, { db, fetchImpl })
}

export const cambiarEstadoUsuarioVinculado = async (
  id,
  datos,
  { db = prismaGlobal, fetchImpl = fetchWinDev } = {},
) => {
  if (datos?.activo === true) await verificarVinculo(id, undefined, { db, fetchImpl })
  return cambiarEstadoUsuario(id, datos, { db })
}

export const cambiarEstadoUsuarioEmpresaVinculado = async (
  id,
  datos,
  contexto,
  { db = prismaGlobal, fetchImpl = fetchWinDev } = {},
) => {
  if (datos?.activo === true) await verificarVinculo(id, contexto.empresaId, { db, fetchImpl })
  return cambiarEstadoUsuarioEmpresa(id, datos, contexto, { db })
}
