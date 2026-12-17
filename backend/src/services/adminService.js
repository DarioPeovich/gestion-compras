import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

import prismaGlobal from '../config/prismaGlobal.js'
import { AuthError } from './authService.js'
import { esCuitArgentinoValido } from '../utils/cuitArgentino.js'
import { generarPasswordHash } from '../utils/password.js'
import { validarPostgresDatabase } from '../utils/postgresDatabase.js'
import { tomarEmpresaSinTraslado } from './mantenimientoEmpresaService.js'
import { verificarBaseActualizada } from './trasladoEmpresaService.js'

const CAMPOS_EMPRESA = new Set([
  'razonSocial',
  'cuit',
  'postgresDatabase',
  'windevApiUrl',
])
const CAMPOS_USUARIO = new Set(['login', 'password', 'empresaId', 'rol'])
const CAMPOS_EDICION_USUARIO = new Set(['login', 'empresaId', 'rol'])
const CAMPOS_USUARIO_EMPRESA = new Set(['login', 'password', 'rol'])
const CAMPOS_EDICION_USUARIO_EMPRESA = new Set(['login', 'rol'])
const CAMPO_ESTADO_EMPRESA = new Set(['activa'])
const CAMPO_ESTADO_USUARIO = new Set(['activo'])
const ROLES_EMPRESARIALES = new Set(['ADMIN_EMPRESA', 'USUARIO'])
const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const SELECT_EMPRESA = {
  id: true,
  razonSocial: true,
  cuit: true,
  postgresDatabase: true,
  windevApiUrl: true,
  activa: true,
}
const SELECT_VINCULO = { windevUserId: true, apellido: true, nombre: true }
const SELECT_USUARIO = {
  id: true,
  login: true,
  empresaId: true,
  rol: true,
  activo: true,
  ...SELECT_VINCULO,
}
const SELECT_USUARIO_CON_EMPRESA = {
  ...SELECT_USUARIO,
  empresa: { select: { id: true, razonSocial: true } },
}
const SELECT_USUARIO_EMPRESA = {
  id: true,
  login: true,
  rol: true,
  activo: true,
  ...SELECT_VINCULO,
}
const vinculoDe = ({ windevUserId = null, apellido = null, nombre = null }) =>
  ({ windevUserId, apellido, nombre })

const validarContratoEstricto = (datos, campos, nombre) => {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) {
    throw new AuthError(`El payload de ${nombre} es inválido`)
  }

  const recibidos = Object.keys(datos)
  if (
    recibidos.length !== campos.size ||
    recibidos.some((campo) => !campos.has(campo))
  ) {
    throw new AuthError(`El payload de ${nombre} contiene campos inválidos o incompletos`)
  }
}

const normalizarCuit = (cuit) =>
  typeof cuit === 'string' ? cuit.replace(/[\s-]/g, '') : ''

const normalizarWindevApiUrl = (valor) => {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new AuthError('windevApiUrl es obligatoria')
  }

  const normalizada = valor.trim().replace(/\/+$/, '')
  let url
  try {
    url = new URL(normalizada)
  } catch {
    throw new AuthError('windevApiUrl no tiene un formato válido')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new AuthError('windevApiUrl debe utilizar HTTP o HTTPS')
  }
  if (url.username || url.password) {
    throw new AuthError('windevApiUrl no debe incluir credenciales')
  }
  if (url.search || url.hash) {
    throw new AuthError('windevApiUrl no debe incluir query ni fragment')
  }
  return normalizada
}

const esErrorPrisma = (error, codigo) => error?.code === codigo

const validarUuid = (id, nombre = 'id') => {
  if (!UUID_VALIDO.test(id ?? '')) throw new AuthError(`${nombre} debe ser un UUID válido`)
}

const validarEstado = (datos, campos, campo, nombre) => {
  validarContratoEstricto(datos, campos, nombre)
  if (typeof datos[campo] !== 'boolean') {
    throw new AuthError(`${campo} debe ser boolean`)
  }
}

const validarDatosEmpresa = (datos) => {
  validarContratoEstricto(datos, CAMPOS_EMPRESA, 'empresa')

  if (typeof datos.razonSocial !== 'string') {
    throw new AuthError('razonSocial es obligatoria')
  }
  const razonSocial = datos.razonSocial.trim()
  if (!razonSocial || razonSocial.length > 200) {
    throw new AuthError('razonSocial debe contener entre 1 y 200 caracteres')
  }

  const cuit = normalizarCuit(datos.cuit)
  if (!esCuitArgentinoValido(cuit)) throw new AuthError('El CUIT es inválido')

  if (typeof datos.postgresDatabase !== 'string') {
    throw new AuthError('postgresDatabase es obligatoria')
  }
  const postgresDatabase = datos.postgresDatabase.trim()
  try {
    validarPostgresDatabase(postgresDatabase)
  } catch {
    throw new AuthError(
      'postgresDatabase debe contener únicamente letras, números o underscore y tener entre 1 y 63 caracteres',
    )
  }

  return {
    razonSocial,
    cuit,
    postgresDatabase,
    windevApiUrl: normalizarWindevApiUrl(datos.windevApiUrl),
  }
}

const validarDatosUsuario = (datos, { conPassword }) => {
  validarContratoEstricto(
    datos,
    conPassword ? CAMPOS_USUARIO : CAMPOS_EDICION_USUARIO,
    'usuario',
  )
  if (typeof datos.login !== 'string') throw new AuthError('El login es obligatorio')
  const login = datos.login.trim()
  if (!login || login.length > 100) {
    throw new AuthError('El login debe contener entre 1 y 100 caracteres')
  }
  if (conPassword && (typeof datos.password !== 'string' || datos.password.length < 8)) {
    throw new AuthError('La contraseña debe contener al menos 8 caracteres')
  }
  validarUuid(datos.empresaId, 'empresaId')
  if (!ROLES_EMPRESARIALES.has(datos.rol)) {
    throw new AuthError('El rol debe ser ADMIN_EMPRESA o USUARIO')
  }
  return { login, empresaId: datos.empresaId, rol: datos.rol }
}

const obtenerEmpresaExistente = async (db, empresaId) => {
  const empresa = await db.sesEmpresa.findUnique({
    where: { id: empresaId },
    select: { id: true, activa: true },
  })
  if (!empresa) throw new AuthError('Empresa no encontrada', 404)
  return empresa
}

const obtenerEmpresaActiva = async (db, empresaId) => {
  const empresa = await obtenerEmpresaExistente(db, empresaId)
  if (empresa.activa !== true) throw new AuthError('La empresa está inactiva', 409)
  return empresa
}

export const crearEmpresa = async (datos, { db = prismaGlobal } = {}) => {
  const { razonSocial, cuit, postgresDatabase, windevApiUrl } =
    validarDatosEmpresa(datos)
  const existente = await db.sesEmpresa.findFirst({
    where: { OR: [{ cuit }, { postgresDatabase }] },
    select: { cuit: true, postgresDatabase: true },
  })
  if (existente?.cuit === cuit) throw new AuthError('El CUIT ya está registrado', 409)
  if (existente?.postgresDatabase === postgresDatabase) {
    throw new AuthError('La base PostgreSQL ya está registrada', 409)
  }

  // Las empresas nuevas entran a la versión oficial (documento 10, sección 20.9).
  const estable = await db.sesInstancia.findFirst({ where: { rol: 'ESTABLE' }, select: { id: true } })
  if (!estable) throw new AuthError('No hay una instancia ESTABLE definida', 409)

  try {
    return await db.sesEmpresa.create({
      data: { razonSocial, cuit, postgresDatabase, windevApiUrl, activa: true, instanciaId: estable.id },
      select: SELECT_EMPRESA,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) {
      throw new AuthError('El CUIT o la base PostgreSQL ya están registrados', 409)
    }
    throw error
  }
}

export const crearUsuario = async (datos, { db = prismaGlobal, activo = true } = {}) => {
  const { login, empresaId, rol } = validarDatosUsuario(datos, { conPassword: true })

  const usuarioExistente = await db.sesUsuario.findFirst({
    where: { login: { equals: login, mode: 'insensitive' } },
    select: { id: true },
  })
  if (usuarioExistente) throw new AuthError('El login ya está registrado', 409)

  const empresa = await obtenerEmpresaActiva(db, empresaId)

  const passwordHash = await generarPasswordHash(datos.password)
  try {
    return await db.sesUsuario.create({
      data: {
        login,
        passwordHash,
        empresaId: empresa.id,
        rol,
        activo,
      },
      select: SELECT_USUARIO,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) {
      throw new AuthError('El login ya está registrado', 409)
    }
    if (esErrorPrisma(error, 'P2003')) {
      throw new AuthError('Empresa no encontrada', 404)
    }
    throw error
  }
}

export const listarEmpresas = ({ db = prismaGlobal } = {}) =>
  db.sesEmpresa.findMany({ select: SELECT_EMPRESA, orderBy: { razonSocial: 'asc' } })

export const obtenerEmpresa = async (id, { db = prismaGlobal } = {}) => {
  validarUuid(id)
  const empresa = await db.sesEmpresa.findUnique({ where: { id }, select: SELECT_EMPRESA })
  if (!empresa) throw new AuthError('Empresa no encontrada', 404)
  return empresa
}

export const actualizarEmpresa = async (id, datos, { db = prismaGlobal } = {}) => {
  validarUuid(id)
  const normalizados = validarDatosEmpresa(datos)
  const actual = await db.sesEmpresa.findUnique({ where: { id }, select: { id: true } })
  if (!actual) throw new AuthError('Empresa no encontrada', 404)

  const existente = await db.sesEmpresa.findFirst({
    where: {
      id: { not: id },
      OR: [
        { cuit: normalizados.cuit },
        { postgresDatabase: normalizados.postgresDatabase },
      ],
    },
    select: { cuit: true, postgresDatabase: true },
  })
  if (existente?.cuit === normalizados.cuit) {
    throw new AuthError('El CUIT ya está registrado', 409)
  }
  if (existente?.postgresDatabase === normalizados.postgresDatabase) {
    throw new AuthError('La base PostgreSQL ya está registrada', 409)
  }

  try {
    return await db.sesEmpresa.update({
      where: { id },
      data: normalizados,
      select: SELECT_EMPRESA,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) {
      throw new AuthError('El CUIT o la base PostgreSQL ya están registrados', 409)
    }
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Empresa no encontrada', 404)
    throw error
  }
}

const RAIZ_BACKEND = resolve(fileURLToPath(import.meta.url), '..', '..', '..')

// Con instancias A/B, una empresa inactiva quedó fuera de las distribuciones: sólo la reactiva la instancia ESTABLE que la tiene asignada y
// después de verificar su base con las migraciones y parámetros de esa versión (documento 10, sección 20.9). El cerrojo evita reactivarla
// mientras trasladarEmpresa.mjs la actualiza.
const reactivarEnInstancia = (id, { db, env, verificarBase }) => db.$transaction(async (tx) => {
  if (!(await tomarEmpresaSinTraslado(tx, id))) throw new AuthError('La empresa se está actualizando: esperar a que termine', 409)
  const empresa = await tx.sesEmpresa.findUnique({ where: { id }, select: { ...SELECT_EMPRESA, instanciaId: true, instancia: { select: { rol: true } } } })
  if (!empresa) throw new AuthError('Empresa no encontrada', 404)
  const { instanciaId, instancia, ...publica } = empresa
  if (publica.activa) return publica
  if (instanciaId !== env.SES_INSTANCIA_ID) throw new AuthError(`La empresa está asignada a la instancia ${instanciaId} de SES`, 403)
  if (instancia.rol !== 'ESTABLE') {
    throw new AuthError('Antes de reactivarla, actualizarla hacia la instancia ESTABLE con scripts/trasladarEmpresa.mjs', 409)
  }
  try {
    await verificarBase(publica.postgresDatabase)
  } catch (error) {
    throw new AuthError(`La base de la empresa no está actualizada: actualizarla con scripts/trasladarEmpresa.mjs antes de reactivarla. ${error.message}`, 409)
  }
  return tx.sesEmpresa.update({ where: { id }, data: { activa: true }, select: SELECT_EMPRESA })
}, { maxWait: 10_000, timeout: 60_000 })

export const cambiarEstadoEmpresa = async (id, datos, {
  db = prismaGlobal, env = process.env, verificarBase = (database) => verificarBaseActualizada(database, { rutaBackend: RAIZ_BACKEND }),
} = {}) => {
  validarUuid(id)
  validarEstado(datos, CAMPO_ESTADO_EMPRESA, 'activa', 'estado de empresa')
  if (datos.activa && env.SES_INSTANCIA_ID) return reactivarEnInstancia(id, { db, env, verificarBase })
  try {
    return await db.sesEmpresa.update({
      where: { id },
      data: { activa: datos.activa },
      select: SELECT_EMPRESA,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Empresa no encontrada', 404)
    throw error
  }
}

export const listarUsuarios = ({ db = prismaGlobal } = {}) =>
  db.sesUsuario.findMany({
    where: { rol: { in: [...ROLES_EMPRESARIALES] } },
    select: SELECT_USUARIO_CON_EMPRESA,
    orderBy: { login: 'asc' },
  })

export const obtenerUsuario = async (id, { db = prismaGlobal } = {}) => {
  validarUuid(id)
  const usuario = await db.sesUsuario.findFirst({
    where: { id, rol: { in: [...ROLES_EMPRESARIALES] } },
    select: SELECT_USUARIO_CON_EMPRESA,
  })
  if (!usuario) throw new AuthError('Usuario no encontrado', 404)
  return usuario
}

export const actualizarUsuario = async (id, datos, { db = prismaGlobal } = {}) => {
  validarUuid(id)
  const normalizados = validarDatosUsuario(datos, { conPassword: false })
  const actual = await db.sesUsuario.findFirst({
    where: { id, rol: { in: [...ROLES_EMPRESARIALES] } },
    select: { id: true, empresaId: true, windevUserId: true },
  })
  if (!actual) throw new AuthError('Usuario no encontrado', 404)
  if (actual.windevUserId != null && normalizados.empresaId !== actual.empresaId) {
    throw new AuthError('El usuario está vinculado a WinDev: desactivalo y desvinculalo antes de cambiar su empresa', 409)
  }

  const existente = await db.sesUsuario.findFirst({
    where: {
      id: { not: id },
      login: { equals: normalizados.login, mode: 'insensitive' },
    },
    select: { id: true },
  })
  if (existente) throw new AuthError('El login ya está registrado', 409)
  if (normalizados.empresaId === actual.empresaId) {
    await obtenerEmpresaExistente(db, normalizados.empresaId)
  } else {
    await obtenerEmpresaActiva(db, normalizados.empresaId)
  }

  try {
    return await db.sesUsuario.update({
      where: { id },
      data: normalizados,
      select: SELECT_USUARIO,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) {
      throw new AuthError('El login ya está registrado', 409)
    }
    if (esErrorPrisma(error, 'P2003')) throw new AuthError('Empresa no encontrada', 404)
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Usuario no encontrado', 404)
    throw error
  }
}

export const cambiarEstadoUsuario = async (id, datos, { db = prismaGlobal } = {}) => {
  validarUuid(id)
  validarEstado(datos, CAMPO_ESTADO_USUARIO, 'activo', 'estado de usuario')
  const actual = await db.sesUsuario.findFirst({
    where: { id, rol: { in: [...ROLES_EMPRESARIALES] } },
    select: { id: true },
  })
  if (!actual) throw new AuthError('Usuario no encontrado', 404)
  try {
    return await db.sesUsuario.update({
      where: { id },
      data: { activo: datos.activo },
      select: SELECT_USUARIO,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Usuario no encontrado', 404)
    throw error
  }
}

const validarEmpresaContexto = (empresaId) => validarUuid(empresaId, 'empresaId')

const obtenerUsuarioAdministrableEmpresa = async (db, id, empresaId) => {
  validarUuid(id)
  validarEmpresaContexto(empresaId)
  const usuario = await db.sesUsuario.findFirst({
    where: {
      id,
      empresaId,
      rol: { in: [...ROLES_EMPRESARIALES] },
    },
    select: { ...SELECT_USUARIO_EMPRESA, empresaId: true },
  })
  if (!usuario) throw new AuthError('Usuario no encontrado', 404)
  return usuario
}

const asegurarAdministradorActivoRestante = async (db, usuario) => {
  if (usuario.rol !== 'ADMIN_EMPRESA' || usuario.activo !== true) return
  const administradoresActivos = await db.sesUsuario.count({
    where: {
      empresaId: usuario.empresaId,
      rol: 'ADMIN_EMPRESA',
      activo: true,
    },
  })
  if (administradoresActivos <= 1) {
    throw new AuthError('La empresa debe conservar al menos un administrador activo', 409)
  }
}

export const listarUsuariosEmpresa = (empresaId, { db = prismaGlobal } = {}) => {
  validarEmpresaContexto(empresaId)
  return db.sesUsuario.findMany({
    where: {
      empresaId,
      rol: { in: [...ROLES_EMPRESARIALES] },
    },
    select: SELECT_USUARIO_EMPRESA,
    orderBy: { login: 'asc' },
  })
}

export const obtenerUsuarioEmpresa = async (id, empresaId, { db = prismaGlobal } = {}) => {
  const usuario = await obtenerUsuarioAdministrableEmpresa(db, id, empresaId)
  return {
    id: usuario.id,
    login: usuario.login,
    rol: usuario.rol,
    activo: usuario.activo,
    ...vinculoDe(usuario),
  }
}

export const crearUsuarioEmpresa = async (datos, empresaId, { db = prismaGlobal, activo = true } = {}) => {
  validarContratoEstricto(datos, CAMPOS_USUARIO_EMPRESA, 'usuario')
  validarEmpresaContexto(empresaId)
  const usuario = await crearUsuario({ ...datos, empresaId }, { db, activo })
  return {
    id: usuario.id,
    login: usuario.login,
    rol: usuario.rol,
    activo: usuario.activo,
    ...vinculoDe(usuario),
  }
}

export const actualizarUsuarioEmpresa = async (
  id,
  datos,
  { empresaId, usuarioAutenticadoId },
  { db = prismaGlobal } = {},
) => {
  validarContratoEstricto(datos, CAMPOS_EDICION_USUARIO_EMPRESA, 'usuario')
  const normalizados = validarDatosUsuario(
    { ...datos, empresaId },
    { conPassword: false },
  )
  const actual = await obtenerUsuarioAdministrableEmpresa(db, id, empresaId)

  if (actual.id === usuarioAutenticadoId && normalizados.rol !== 'ADMIN_EMPRESA') {
    throw new AuthError('No puede quitarse su propio rol de administrador', 409)
  }
  if (actual.rol === 'ADMIN_EMPRESA' && normalizados.rol !== 'ADMIN_EMPRESA') {
    await asegurarAdministradorActivoRestante(db, actual)
  }

  const existente = await db.sesUsuario.findFirst({
    where: {
      id: { not: id },
      login: { equals: normalizados.login, mode: 'insensitive' },
    },
    select: { id: true },
  })
  if (existente) throw new AuthError('El login ya está registrado', 409)

  try {
    return await db.sesUsuario.update({
      where: { id },
      data: { login: normalizados.login, rol: normalizados.rol },
      select: SELECT_USUARIO_EMPRESA,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) throw new AuthError('El login ya está registrado', 409)
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Usuario no encontrado', 404)
    throw error
  }
}

export const cambiarEstadoUsuarioEmpresa = async (
  id,
  datos,
  { empresaId, usuarioAutenticadoId },
  { db = prismaGlobal } = {},
) => {
  validarEstado(datos, CAMPO_ESTADO_USUARIO, 'activo', 'estado de usuario')
  const actual = await obtenerUsuarioAdministrableEmpresa(db, id, empresaId)

  if (actual.id === usuarioAutenticadoId && datos.activo === false) {
    throw new AuthError('No puede desactivarse a sí mismo', 409)
  }
  if (datos.activo === false) await asegurarAdministradorActivoRestante(db, actual)

  try {
    return await db.sesUsuario.update({
      where: { id },
      data: { activo: datos.activo },
      select: SELECT_USUARIO_EMPRESA,
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2025')) throw new AuthError('Usuario no encontrado', 404)
    throw error
  }
}
