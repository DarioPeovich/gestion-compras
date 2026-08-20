import prismaGlobal from '../config/prismaGlobal.js'
import { AuthError } from './authService.js'
import { generarPasswordHash } from '../utils/password.js'
import { validarPostgresDatabase } from '../utils/postgresDatabase.js'

const CAMPOS_EMPRESA = new Set([
  'razonSocial',
  'cuit',
  'postgresDatabase',
  'windevApiUrl',
])
const CAMPOS_USUARIO = new Set(['login', 'password', 'empresaId', 'rol'])
const ROLES_EMPRESARIALES = new Set(['ADMIN_EMPRESA', 'USUARIO'])
const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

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

const esCuitValido = (cuit) => {
  if (!/^\d{11}$/.test(cuit)) return false
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
  const suma = pesos.reduce(
    (total, peso, indice) => total + Number(cuit[indice]) * peso,
    0,
  )
  const resto = 11 - (suma % 11)
  const verificador = resto === 11 ? 0 : resto === 10 ? 9 : resto
  return verificador === Number(cuit[10])
}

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

export const crearEmpresa = async (datos, { db = prismaGlobal } = {}) => {
  validarContratoEstricto(datos, CAMPOS_EMPRESA, 'empresa')

  if (typeof datos.razonSocial !== 'string') {
    throw new AuthError('razonSocial es obligatoria')
  }
  const razonSocial = datos.razonSocial.trim()
  if (!razonSocial || razonSocial.length > 200) {
    throw new AuthError('razonSocial debe contener entre 1 y 200 caracteres')
  }

  const cuit = normalizarCuit(datos.cuit)
  if (!esCuitValido(cuit)) throw new AuthError('El CUIT es inválido')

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

  const windevApiUrl = normalizarWindevApiUrl(datos.windevApiUrl)
  const existente = await db.sesEmpresa.findFirst({
    where: { OR: [{ cuit }, { postgresDatabase }] },
    select: { cuit: true, postgresDatabase: true },
  })
  if (existente?.cuit === cuit) throw new AuthError('El CUIT ya está registrado', 409)
  if (existente?.postgresDatabase === postgresDatabase) {
    throw new AuthError('La base PostgreSQL ya está registrada', 409)
  }

  try {
    return await db.sesEmpresa.create({
      data: { razonSocial, cuit, postgresDatabase, windevApiUrl, activa: true },
      select: {
        id: true,
        razonSocial: true,
        cuit: true,
        postgresDatabase: true,
        windevApiUrl: true,
        activa: true,
      },
    })
  } catch (error) {
    if (esErrorPrisma(error, 'P2002')) {
      throw new AuthError('El CUIT o la base PostgreSQL ya están registrados', 409)
    }
    throw error
  }
}

export const crearUsuario = async (datos, { db = prismaGlobal } = {}) => {
  validarContratoEstricto(datos, CAMPOS_USUARIO, 'usuario')

  if (typeof datos.login !== 'string') throw new AuthError('El login es obligatorio')
  const login = datos.login.trim()
  if (!login || login.length > 100) {
    throw new AuthError('El login debe contener entre 1 y 100 caracteres')
  }
  if (typeof datos.password !== 'string' || datos.password.length < 8) {
    throw new AuthError('La contraseña debe contener al menos 8 caracteres')
  }
  if (!UUID_VALIDO.test(datos.empresaId ?? '')) {
    throw new AuthError('empresaId debe ser un UUID válido')
  }
  if (!ROLES_EMPRESARIALES.has(datos.rol)) {
    throw new AuthError('El rol debe ser ADMIN_EMPRESA o USUARIO')
  }

  const usuarioExistente = await db.sesUsuario.findFirst({
    where: { login: { equals: login, mode: 'insensitive' } },
    select: { id: true },
  })
  if (usuarioExistente) throw new AuthError('El login ya está registrado', 409)

  const empresa = await db.sesEmpresa.findUnique({
    where: { id: datos.empresaId },
    select: { id: true, activa: true },
  })
  if (!empresa) throw new AuthError('Empresa no encontrada', 404)
  if (empresa.activa !== true) throw new AuthError('La empresa está inactiva', 409)

  const passwordHash = await generarPasswordHash(datos.password)
  try {
    return await db.sesUsuario.create({
      data: {
        login,
        passwordHash,
        empresaId: empresa.id,
        rol: datos.rol,
        activo: true,
      },
      select: {
        id: true,
        login: true,
        empresaId: true,
        rol: true,
        activo: true,
      },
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
