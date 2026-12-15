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

// Empresas y usuarios: sólo usan ses_global y WinDev. Las montan SES Compras y SES Central, siempre detrás de autenticación y requerirAdminSes.
const router = Router()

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
