import { obtenerPrismaEmpresa } from '../config/prismaEmpresaManager.js'
import prismaGlobal from '../config/prismaGlobal.js'
import { AuthError } from '../services/authService.js'
import { bloqueaPeticiones, errorEnMantenimiento, registroPeticiones } from '../services/mantenimientoEmpresaService.js'
import { esDeOtraInstancia, responderInstanciaIncorrecta } from './exigirEmpresaDeInstancia.js'

// ÚNICO camino por el que un ADMIN_SES alcanza la base de una empresa: la que elige con :empresaId, y sólo para administrar sus PARÁMETROS
// (se monta únicamente en rutas de parametrización). No completa req.contextoEmpresa: ninguna ruta empresarial lo puede reutilizar.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const errorHttp = (status, message) => Object.assign(new Error(message), { status })

export const crearResolverEmpresaSeleccionada = ({ db = prismaGlobal, obtenerPrisma = obtenerPrismaEmpresa, registro = registroPeticiones, ahora = () => new Date(), env = process.env } = {}) =>
  async (req, res, next) => {
    try {
      if (!req.auth) throw new AuthError('No autenticado', 401)
      if (req.auth.rol !== 'ADMIN_SES' || req.auth.empresaId !== null) throw new AuthError('Acceso denegado', 403)

      const empresaId = req.params.empresaId
      if (typeof empresaId !== 'string' || !UUID.test(empresaId)) throw errorHttp(404, 'Empresa no encontrada')

      // Abre la base de la empresa: se registra y se bloquea igual que las peticiones de sus operadores.
      registro.registrar(req, res, empresaId.toLowerCase())
      const empresa = await db.sesEmpresa.findUnique({
        where: { id: empresaId },
        select: { id: true, razonSocial: true, postgresDatabase: true, windevApiUrl: true, activa: true, instanciaId: true, mantenimientoBloqueoDesde: true, mantenimientoListoEn: true },
      })
      if (!empresa) throw errorHttp(404, 'Empresa no encontrada')
      // El tratamiento de empresas inactivas queda para la etapa de despliegue (docs/01-Backend/09, 2.10): por ahora no se administran.
      if (empresa.activa !== true) throw errorHttp(409, 'La empresa está inactiva.')

      if (esDeOtraInstancia(empresa, env)) return responderInstanciaIncorrecta(res)
      if (bloqueaPeticiones(empresa, ahora())) throw errorEnMantenimiento()

      // windevApiUrl sólo sirve para leer las opciones del catálogo de IVA que validan un parámetro de selección (no abre otro acceso a WinDev).
      req.empresaSeleccionada = { empresaId: empresa.id, razonSocial: empresa.razonSocial, windevApiUrl: empresa.windevApiUrl }
      req.prismaEmpresa = obtenerPrisma(empresa.postgresDatabase)
      next()
    } catch (error) {
      next(error)
    }
  }

const resolverEmpresaSeleccionada = crearResolverEmpresaSeleccionada()

export default resolverEmpresaSeleccionada
