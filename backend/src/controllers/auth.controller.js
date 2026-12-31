import { obtenerPrismaEmpresa } from '../config/prismaEmpresaManager.js'
import { ParametrosError } from '../domain/parametros/catalogoParametros.js'
import { crearServicioParametros } from '../services/parametrosEmpresaService.js'
import { CODIGO_MANTENIMIENTO } from '../services/mantenimientoEmpresaService.js'
import {
  activarSupervisor,
  DURACION_SESION_MS,
  identificarInicioAcceso,
  iniciarSesion,
  NOMBRE_COOKIE_SESION,
  revocarSesion,
} from '../services/authService.js'

const cookieSecure = () => {
  if (process.env.SES_AUTH_COOKIE_SECURE === 'true') return true
  if (process.env.SES_AUTH_COOKIE_SECURE === 'false') return false
  return process.env.NODE_ENV === 'production'
}

export const opcionesCookieSesion = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: cookieSecure(),
  path: '/',
  maxAge: DURACION_SESION_MS,
})

export const opcionesEliminarCookieSesion = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: cookieSecure(),
  path: '/',
})

export const obtenerCookie = (req, nombre) => {
  const encabezado = req.headers?.cookie
  if (typeof encabezado !== 'string') return null

  for (const parte of encabezado.split(';')) {
    const separador = parte.indexOf('=')
    if (separador < 0) continue
    const clave = parte.slice(0, separador).trim()
    if (clave !== nombre) continue
    try {
      return decodeURIComponent(parte.slice(separador + 1).trim())
    } catch {
      return null
    }
  }
  return null
}

export const identificarAcceso = async (req, res, next) => {
  try {
    const resultado = await identificarInicioAcceso(req.body ?? {})
    res.json({ ok: true, ...resultado })
  } catch (error) {
    next(error)
  }
}

export const activarSupervisorInicial = async (req, res, next) => {
  try {
    const resultado = await activarSupervisor(req.body ?? {})
    res.json({ ok: true, ...resultado })
  } catch (error) {
    next(error)
  }
}

export const login = async (req, res, next) => {
  try {
    const resultado = await iniciarSesion(req.body ?? {})
    res.cookie(NOMBRE_COOKIE_SESION, resultado.token, opcionesCookieSesion())
    res.json({ ok: true, usuario: resultado.usuario })
  } catch (error) {
    next(error)
  }
}

export const logout = async (req, res, next) => {
  try {
    const token = obtenerCookie(req, NOMBRE_COOKIE_SESION)
    await revocarSesion(token)
    res.clearCookie(NOMBRE_COOKIE_SESION, opcionesEliminarCookieSesion())
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
}

export const me = (req, res) => {
  res.json({
    usuario: {
      id: req.auth.usuarioId,
      login: req.auth.login,
      rol: req.auth.rol,
      empresaId: req.auth.empresaId,
      sesionId: req.auth.sesionId,
    },
  })
}

// Contexto de la empresa + valores vigentes de su parametrización (diseño 2.6: claves y valores, sin definiciones, abiertos a los usuarios de la empresa).
// Un fallo de parametrización NO impide ingresar: se informa `parametros: null` con el código y el frontend lo trata como "no disponible" (nunca
// como un valor predeterminado).
export const crearObtenerContextoEmpresa = ({
  obtenerPrisma = obtenerPrismaEmpresa,
  crearServicio = (db) => crearServicioParametros({ db }),
  registrar = (evento) => console.error('[parametros]', evento),
} = {}) => async (req, res) => {
  const empresa = {
    id: req.contextoEmpresa.empresaId,
    razonSocial: req.contextoEmpresa.razonSocial,
    cuit: req.contextoEmpresa.cuit,
    postgresDatabase: req.contextoEmpresa.postgresDatabase,
    windevApiUrl: req.contextoEmpresa.windevApiUrl,
  }
  // En mantenimiento la sesión se puede reconstruir, pero no se abre la base de la empresa.
  if (req.contextoEmpresa.enMantenimiento) return res.json({ empresa, parametros: null, parametrosError: CODIGO_MANTENIMIENTO })
  try {
    const parametros = await crearServicio(obtenerPrisma(req.contextoEmpresa.postgresDatabase)).valoresVigentes()
    res.json({ empresa, parametros })
  } catch (error) {
    const codigo = error instanceof ParametrosError ? error.code : 'PARAMETROS_NO_DISPONIBLES'
    registrar({ evento: 'CONTEXTO_SIN_PARAMETROS', codigo, detalle: String(error?.message ?? error) })
    res.json({ empresa, parametros: null, parametrosError: codigo })
  }
}

export const obtenerContextoEmpresa = crearObtenerContextoEmpresa()

export const obtenerPrismaContextoEmpresa = async (req, res, next) => {
  try {
    const tiposComprobante = await req.prismaEmpresa.compras_comprobantes_tipo.count()

    res.json({
      empresa: {
        id: req.contextoEmpresa.empresaId,
        razonSocial: req.contextoEmpresa.razonSocial,
        postgresDatabase: req.contextoEmpresa.postgresDatabase,
      },
      database: {
        ok: true,
        tiposComprobante,
      },
    })
  } catch (error) {
    next(error)
  }
}
