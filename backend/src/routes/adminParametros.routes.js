import { Router } from 'express'

import {
  actualizarParametroAdminSes,
  listarParametrosAdminSes,
} from '../controllers/parametros.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import resolverEmpresaSeleccionada from '../middleware/resolverEmpresaSeleccionada.js'

// ADMIN_SES administra todos los parámetros de la empresa seleccionada. Se monta en /api/admin/empresas/:empresaId/parametros.
// Las dependencias son inyectables para probar el enrutamiento real sin la base global.
export const crearRouterAdminParametros = ({
  autenticar = autenticarRequest,
  exigirAdmin = requerirAdminSes,
  empresa = resolverEmpresaSeleccionada,
  listar = listarParametrosAdminSes,
  actualizar = actualizarParametroAdminSes,
} = {}) => {
  const router = Router({ mergeParams: true })
  router.use(autenticar, exigirAdmin, empresa)
  router.get('/', listar)
  router.put('/:clave', actualizar)
  return router
}

export default crearRouterAdminParametros()
