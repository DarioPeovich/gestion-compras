import { NIVELES_ACCESO } from '../domain/parametros/catalogoParametros.js'
import { crearServicioParametros } from '../services/parametrosEmpresaService.js'

// Administración de parámetros por empresa (Etapa 2). Dos juegos de rutas sobre un mismo servicio, como el CRUD de usuarios:
//   ADMIN_EMPRESA: /api/parametros                               → sólo los parámetros de nivel EMPRESA de SU empresa;
//   ADMIN_SES:     /api/admin/empresas/:empresaId/parametros     → todos los niveles de la empresa seleccionada.
// El nivel de acceso se aplica AQUÍ (backend): un parámetro fuera del nivel del rol ni se lista ni se puede modificar (se informa como inexistente).
// Sólo listar y actualizar el valor: no hay alta ni baja de parámetros (el conjunto lo define el catálogo).

export const NIVELES_ADMIN_EMPRESA = Object.freeze([NIVELES_ACCESO.EMPRESA])
export const NIVELES_ADMIN_SES = Object.freeze([NIVELES_ACCESO.SUPERVISOR, NIVELES_ACCESO.EMPRESA])

const cuerpoActualizacion = (body) => {
  const cuerpo = body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {}
  return { valor: cuerpo.valor, version: cuerpo.version, tieneValor: Object.hasOwn(cuerpo, 'valor') }
}

export const crearControladoresParametros = ({ niveles, crearServicio = (db) => crearServicioParametros({ db }) }) => ({
  listar: async (req, res, next) => {
    try {
      res.json({ ok: true, parametros: await crearServicio(req.prismaEmpresa).listar({ niveles }) })
    } catch (error) {
      next(error)
    }
  },
  actualizar: async (req, res, next) => {
    try {
      const { valor, version, tieneValor } = cuerpoActualizacion(req.body)
      if (!tieneValor) throw Object.assign(new Error('Falta el valor del parámetro.'), { status: 400 })
      const parametro = await crearServicio(req.prismaEmpresa).actualizar(req.params.clave, valor, version, { niveles })
      res.json({ ok: true, parametro })
    } catch (error) {
      next(error)
    }
  },
})

export const { listar: listarParametrosEmpresa, actualizar: actualizarParametroEmpresa } = crearControladoresParametros({ niveles: NIVELES_ADMIN_EMPRESA })
export const { listar: listarParametrosAdminSes, actualizar: actualizarParametroAdminSes } = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES })
