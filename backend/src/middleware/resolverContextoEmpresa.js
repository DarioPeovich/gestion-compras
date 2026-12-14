import prismaGlobal from '../config/prismaGlobal.js'
import { AuthError } from '../services/authService.js'
import { bloqueaPeticiones, errorEnMantenimiento, registroPeticiones } from '../services/mantenimientoEmpresaService.js'

// Además es la compuerta de mantenimiento de las peticiones empresariales: primero registra la petición y después evalúa el estado.
// `permitirBloqueada` es sólo para el contexto de sesión (ses_global): no rechaza, informa `enMantenimiento` y el controlador no abre la base.
export const crearResolverContextoEmpresa = ({ db = prismaGlobal, registro = registroPeticiones, permitirBloqueada = false, ahora = () => new Date() } = {}) =>
  async (req, res, next) => {
    try {
      if (!req.auth) throw new AuthError('No autenticado', 401)
      if (req.auth.empresaId == null) throw new AuthError('Acceso denegado', 403)

      const liberar = registro.registrar(req, res, req.auth.empresaId)

      const empresa = await db.sesEmpresa.findUnique({
        where: { id: req.auth.empresaId },
        select: {
          id: true,
          razonSocial: true,
          cuit: true,
          postgresDatabase: true,
          windevApiUrl: true,
          activa: true,
          mantenimientoBloqueoDesde: true,
          mantenimientoListoEn: true,
        },
      })

      if (!empresa || empresa.activa !== true) {
        throw new AuthError('Acceso denegado', 403)
      }

      const bloqueada = bloqueaPeticiones(empresa, ahora())
      if (bloqueada) {
        liberar()
        if (!permitirBloqueada) throw errorEnMantenimiento()
      }

      req.contextoEmpresa = {
        empresaId: empresa.id,
        razonSocial: empresa.razonSocial,
        cuit: empresa.cuit,
        postgresDatabase: empresa.postgresDatabase,
        windevApiUrl: empresa.windevApiUrl,
        ...(bloqueada ? { enMantenimiento: true } : {}),
      }
      next()
    } catch (error) {
      next(error)
    }
  }

const resolverContextoEmpresa = crearResolverContextoEmpresa()

export default resolverContextoEmpresa
