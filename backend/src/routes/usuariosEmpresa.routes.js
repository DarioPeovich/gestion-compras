import { Router } from 'express'

import {
  actualizar,
  cambiarEstado,
  crear,
  listar,
  obtener,
} from '../controllers/usuariosEmpresa.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminEmpresa from '../middleware/requerirAdminEmpresa.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, requerirAdminEmpresa)
router.get('/', listar)
router.get('/:id', obtener)
router.post('/', crear)
router.put('/:id', actualizar)
router.patch('/:id/estado', cambiarEstado)

export default router
