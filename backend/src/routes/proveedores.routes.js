import { Router } from 'express'
import {
  getProveedores,
  buscarProveedores,
  getProveedorById,
  createProveedor,
  updateProveedor
} from '../controllers/proveedores.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)

router.get('/', getProveedores)
router.get('/buscar', buscarProveedores)
router.get('/:id', getProveedorById)
router.post('/', createProveedor)
router.put('/:id', updateProveedor)

export default router
