import { Router } from 'express'

import {
  altaEmpresa,
  altaUsuario,
  cambiarEstadoEmpresa,
  cambiarEstadoUsuario,
  editarEmpresa,
  editarUsuario,
  listarEmpresas,
  listarUsuarios,
  obtenerEmpresa,
  obtenerUsuario,
} from '../controllers/admin.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import adminParametrosRouter from './adminParametros.routes.js'

const router = Router()

router.use(autenticarRequest, requerirAdminSes)
router.use('/empresas/:empresaId/parametros', adminParametrosRouter)
router.get('/empresas', listarEmpresas)
router.get('/empresas/:id', obtenerEmpresa)
router.post('/empresas', altaEmpresa)
router.put('/empresas/:id', editarEmpresa)
router.patch('/empresas/:id/estado', cambiarEstadoEmpresa)
router.get('/usuarios', listarUsuarios)
router.get('/usuarios/:id', obtenerUsuario)
router.post('/usuarios', altaUsuario)
router.put('/usuarios/:id', editarUsuario)
router.patch('/usuarios/:id/estado', cambiarEstadoUsuario)

export default router
