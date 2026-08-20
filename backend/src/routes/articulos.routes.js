import { Router } from 'express'
import {
  buscarPorCodigoProveedor,
  buscarPorCodigoBarras,
  buscarPorCodigoSes,
  buscarPorDescripcion,
  buscarPorId
} from '../controllers/articulos.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

const router = Router()

router.use(autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)

router.get('/por-proveedor/:proveedorId/:codigo', buscarPorCodigoProveedor)
router.get('/por-codigo-barras/:proveedorId/:codBarras', buscarPorCodigoBarras)
router.get('/por-codigo-ses/:proveedorId/:articuloId', buscarPorCodigoSes)
router.get('/por-descripcion/:proveedorId/', buscarPorDescripcion)
router.get('/por-id/:proveedorId/:articuloId', buscarPorId)
export default router
