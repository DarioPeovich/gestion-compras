import { Router } from 'express'

import {
  altaEmpresa,
  altaUsuario,
  cambiarEstadoEmpresa,
  cambiarEstadoUsuario,
  desvincularUsuario,
  editarEmpresa,
  editarUsuario,
  listarEmpresas,
  listarUsuarios,
  listarUsuariosWinDevEmpresa,
  obtenerEmpresa,
  obtenerUsuario,
  vincularUsuario,
} from '../controllers/admin.controller.js'
import { anunciar, anunciarTodas, cancelar, confirmar, habilitar, listarMantenimientos } from '../controllers/mantenimiento.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import requerirAdminSes from '../middleware/requerirAdminSes.js'
import adminParametrosRouter from './adminParametros.routes.js'

const router = Router()

router.use(autenticarRequest, requerirAdminSes)
router.use('/empresas/:empresaId/parametros', adminParametrosRouter)
router.get('/mantenimiento', listarMantenimientos)
router.post('/mantenimiento', anunciarTodas)
router.post('/mantenimiento/:empresaId', anunciar)
router.post('/mantenimiento/:empresaId/confirmar', confirmar)
router.post('/mantenimiento/:empresaId/habilitar', habilitar)
router.delete('/mantenimiento/:empresaId', cancelar)
router.get('/empresas', listarEmpresas)
router.get('/empresas/:id', obtenerEmpresa)
router.post('/empresas', altaEmpresa)
router.put('/empresas/:id', editarEmpresa)
router.patch('/empresas/:id/estado', cambiarEstadoEmpresa)
router.get('/empresas/:empresaId/usuarios-windev', listarUsuariosWinDevEmpresa)
router.put('/usuarios/:id/vinculo', vincularUsuario)
router.delete('/usuarios/:id/vinculo', desvincularUsuario)
router.get('/usuarios', listarUsuarios)
router.get('/usuarios/:id', obtenerUsuario)
router.post('/usuarios', altaUsuario)
router.put('/usuarios/:id', editarUsuario)
router.patch('/usuarios/:id/estado', cambiarEstadoUsuario)

export default router
