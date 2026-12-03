import { NIVELES_ACCESO } from '../domain/parametros/catalogoParametros.js'
import { crearServicioParametros } from '../services/parametrosEmpresaService.js'
import { crearResolverOpciones } from '../services/opcionesParametrosService.js'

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

// Las opciones de los parámetros con origen externo (IVA_ALICUOTAS) se leen del catálogo de la empresa, cuya URL viaja con la empresa de la petición.
const servicioDe = (crearServicio, req) => crearServicio(req.prismaEmpresa, { windevApiUrl: (req.contextoEmpresa ?? req.empresaSeleccionada)?.windevApiUrl })

export const crearControladoresParametros = ({
  niveles,
  crearServicio = (db, { windevApiUrl } = {}) => crearServicioParametros({ db, resolverOpciones: crearResolverOpciones({ windevApiUrl }) }),
}) => ({
  listar: async (req, res, next) => {
    try {
      res.json({ ok: true, parametros: await servicioDe(crearServicio, req).listar({ niveles }) })
    } catch (error) {
      next(error)
    }
  },
  actualizar: async (req, res, next) => {
    try {
      const { valor, version, tieneValor } = cuerpoActualizacion(req.body)
      if (!tieneValor) throw Object.assign(new Error('Falta el valor del parámetro.'), { status: 400 })
      const parametro = await servicioDe(crearServicio, req).actualizar(req.params.clave, valor, version, { niveles })
      res.json({ ok: true, parametro })
    } catch (error) {
      next(error)
    }
  },
})

export const { listar: listarParametrosEmpresa, actualizar: actualizarParametroEmpresa } = crearControladoresParametros({ niveles: NIVELES_ADMIN_EMPRESA })
export const { listar: listarParametrosAdminSes, actualizar: actualizarParametroAdminSes } = crearControladoresParametros({ niveles: NIVELES_ADMIN_SES })
