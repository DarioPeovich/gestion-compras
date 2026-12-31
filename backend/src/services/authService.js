import { createHash, randomBytes } from 'node:crypto'

import prismaGlobal from '../config/prismaGlobal.js'
// Import circular (el servicio de vinculación usa AuthError): válido porque sólo se usa dentro de funciones.
import { validarVinculoIngreso } from './vinculacionUsuariosService.js'
import { errorEnMantenimiento } from './mantenimientoEmpresaService.js'
import { generarPasswordHash, verificarPassword } from '../utils/password.js'

export const DURACION_SESION_MS = 8 * 60 * 60 * 1000
export const NOMBRE_COOKIE_SESION = 'ses_session'

const LOGIN_SUPERVISOR = 'Supervisor'
const ERROR_CREDENCIALES = 'Credenciales inválidas'
const ERROR_NO_AUTENTICADO = 'No autenticado'
const ERROR_ACCESO_DENEGADO = 'Acceso denegado'

export class AuthError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

const normalizarLogin = (login) => String(login ?? '').trim()

const buscarUsuarioPorLogin = (db, login, includeEmpresa = false) =>
  db.sesUsuario.findFirst({
    where: {
      login: {
        equals: normalizarLogin(login),
        mode: 'insensitive',
      },
    },
    ...(includeEmpresa
      ? {
          include: {
            empresa: {
              select: { id: true, activa: true, mantenimientoBloqueoDesde: true },
            },
          },
        }
      : {}),
  })

const esSupervisorPendiente = (usuario) =>
  usuario?.login === LOGIN_SUPERVISOR &&
  usuario.activo === true &&
  usuario.rol === 'ADMIN_SES' &&
  usuario.empresaId === null &&
  usuario.passwordHash === null

export const hashTokenSesion = (token) =>
  createHash('sha256').update(token, 'utf8').digest('hex')

export const autenticarTokenSesion = async (
  token,
  { db = prismaGlobal, ahora = new Date() } = {},
) => {
  if (typeof token !== 'string' || !token) {
    throw new AuthError(ERROR_NO_AUTENTICADO, 401)
  }

  const sesion = await db.sesSesion.findUnique({
    where: { tokenHash: hashTokenSesion(token) },
    include: {
      usuario: {
        include: {
          empresa: { select: { id: true, activa: true, instanciaId: true } },
        },
      },
    },
  })

  if (!sesion || sesion.revokedAt !== null || sesion.expiresAt <= ahora) {
    throw new AuthError(ERROR_NO_AUTENTICADO, 401)
  }

  const usuario = sesion.usuario
  if (!usuario) throw new AuthError(ERROR_NO_AUTENTICADO, 401)
  if (usuario.activo !== true) throw new AuthError(ERROR_ACCESO_DENEGADO, 403)

  const esAdminSes = usuario.rol === 'ADMIN_SES'
  const esUsuarioEmpresarial =
    usuario.rol === 'ADMIN_EMPRESA' || usuario.rol === 'USUARIO'

  if (
    sesion.empresaId !== usuario.empresaId ||
    (esAdminSes && usuario.empresaId !== null) ||
    (esUsuarioEmpresarial && usuario.empresaId === null) ||
    (!esAdminSes && !esUsuarioEmpresarial)
  ) {
    throw new AuthError(ERROR_ACCESO_DENEGADO, 403)
  }

  if (
    usuario.empresaId !== null &&
    (usuario.empresa?.id !== usuario.empresaId || usuario.empresa.activa !== true)
  ) {
    throw new AuthError(ERROR_ACCESO_DENEGADO, 403)
  }

  return {
    // Identificador de la fila de la sesión: no es secreto ni sirve para autenticar. Distingue dos ingresos de la misma persona.
    sesionId: sesion.id,
    usuarioId: usuario.id,
    login: usuario.login,
    rol: usuario.rol,
    empresaId: usuario.empresaId,
    // Instancia comercial de la empresa (null para el Supervisor); la usa SES Central para dirigir y cada backend para validar.
    instanciaId: usuario.empresa?.instanciaId ?? null,
    // Identidad del operador en las registraciones. Cambiar el vínculo revoca las sesiones (D9).
    windevUserId: usuario.windevUserId,
    apellido: usuario.apellido,
    nombre: usuario.nombre,
  }
}

export const identificarInicioAcceso = async (
  { login },
  { db = prismaGlobal } = {},
) => {
  const loginNormalizado = normalizarLogin(login)
  if (!loginNormalizado) throw new AuthError('El login es obligatorio')

  const usuario = await buscarUsuarioPorLogin(db, loginNormalizado)

  return { requiereActivacion: esSupervisorPendiente(usuario) }
}

export const activarSupervisor = async (
  { login, password, passwordConfirmacion },
  { db = prismaGlobal } = {},
) => {
  const loginNormalizado = normalizarLogin(login)
  if (loginNormalizado !== LOGIN_SUPERVISOR) {
    throw new AuthError('La activación inicial no está disponible', 409)
  }
  if (typeof password !== 'string' || password.length < 8) {
    throw new AuthError('La contraseña debe contener al menos 8 caracteres')
  }
  if (password !== passwordConfirmacion) {
    throw new AuthError('La contraseña y su confirmación no coinciden')
  }

  const usuario = await buscarUsuarioPorLogin(db, loginNormalizado)
  if (!esSupervisorPendiente(usuario)) {
    throw new AuthError('La activación inicial no está disponible', 409)
  }

  const passwordHash = await generarPasswordHash(password)
  const actualizacion = await db.sesUsuario.updateMany({
    where: {
      id: usuario.id,
      login: LOGIN_SUPERVISOR,
      activo: true,
      rol: 'ADMIN_SES',
      empresaId: null,
      passwordHash: null,
    },
    data: { passwordHash },
  })

  if (actualizacion.count !== 1) {
    throw new AuthError('La activación inicial no está disponible', 409)
  }

  return { activado: true }
}

// La validación con WinDev puede demorar y en el medio puede anunciarse un mantenimiento: la sesión de un usuario de empresa se crea
// comprobando el estado con la fila de la empresa bloqueada. El anuncio espera a esta transacción, o ésta ve el anuncio y no crea la sesión.
const crearSesion = (db, data) => {
  if (data.empresaId === null) return db.sesSesion.create({ data })
  return db.$transaction(async (tx) => {
    const [empresa] = await tx.$queryRaw`SELECT mantenimiento_bloqueo_desde FROM ses_empresas WHERE id = ${data.empresaId}::uuid FOR SHARE`
    if (empresa?.mantenimiento_bloqueo_desde != null) throw errorEnMantenimiento(409)
    return tx.sesSesion.create({ data })
  })
}

export const iniciarSesion = async (
  { login, password },
  { db = prismaGlobal, ahora = new Date(), fetchImpl } = {},
) => {
  const loginNormalizado = normalizarLogin(login)
  if (!loginNormalizado || typeof password !== 'string' || !password) {
    throw new AuthError(ERROR_CREDENCIALES, 401)
  }

  const usuario = await buscarUsuarioPorLogin(db, loginNormalizado, true)
  const credencialesUtilizables =
    usuario?.activo === true && typeof usuario.passwordHash === 'string'

  let passwordValida = false
  if (credencialesUtilizables) {
    try {
      passwordValida = await verificarPassword(usuario.passwordHash, password)
    } catch {
      passwordValida = false
    }
  }

  const empresaValida =
    Boolean(usuario) &&
    (usuario.empresaId === null ||
      (usuario.empresa?.id === usuario.empresaId && usuario.empresa.activa === true))

  if (!credencialesUtilizables || !passwordValida || !empresaValida) {
    throw new AuthError(ERROR_CREDENCIALES, 401)
  }

  // Desde el anuncio de mantenimiento no se admiten ingresos nuevos a la empresa (el Supervisor no pertenece a ninguna).
  if (usuario.empresaId !== null && usuario.empresa?.mantenimientoBloqueoDesde != null) throw errorEnMantenimiento(409)

  // Sólo con credenciales válidas y sólo al ingresar (documento 12, D10). ADMIN_SES no depende de WinDev (D11).
  if (usuario.rol !== 'ADMIN_SES') {
    await validarVinculoIngreso(usuario, { db, fetchImpl })
  }

  const token = randomBytes(32).toString('base64url')
  const tokenHash = hashTokenSesion(token)
  const expiresAt = new Date(ahora.getTime() + DURACION_SESION_MS)

  await crearSesion(db, {
    tokenHash,
    usuarioId: usuario.id,
    empresaId: usuario.empresaId,
    createdAt: ahora,
    expiresAt,
    revokedAt: null,
  })

  return {
    token,
    expiresAt,
    usuario: {
      id: usuario.id,
      login: usuario.login,
      rol: usuario.rol,
      empresaId: usuario.empresaId,
    },
  }
}

export const revocarSesion = async (
  token,
  { db = prismaGlobal, ahora = new Date() } = {},
) => {
  if (typeof token !== 'string' || !token) return { revocada: false }

  const resultado = await db.sesSesion.updateMany({
    where: {
      tokenHash: hashTokenSesion(token),
      revokedAt: null,
    },
    data: { revokedAt: ahora },
  })

  return { revocada: resultado.count > 0 }
}
