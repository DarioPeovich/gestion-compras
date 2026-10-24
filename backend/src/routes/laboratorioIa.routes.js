import { Router } from 'express'

import { laboratorioIaHabilitado } from '../config/laboratorioIaConfig.js'
import { listarDocumentos, obtenerContexto } from '../controllers/laboratorioIa.controller.js'
import autenticarRequest from '../middleware/autenticarRequest.js'
import resolverContextoEmpresa from '../middleware/resolverContextoEmpresa.js'
import resolverPrismaEmpresa from '../middleware/resolverPrismaEmpresa.js'

// Laboratorio IA (experimental, sólo lectura). Sin la bandera, 404 antes de autenticar o leer nada.
// El PDF se abre con GET /api/documentos-compras/:id/pdf y los datos maestros de artículos con
// /api/articulos (ambos de lectura, existentes).
export const exigirLaboratorioIaHabilitado = ({ habilitado = laboratorioIaHabilitado } = {}) => (req, res, next) => (
  habilitado() ? next() : res.status(404).json({ ok: false, error: 'No encontrado' })
)

const router = Router()

router.use(exigirLaboratorioIaHabilitado(), autenticarRequest, resolverContextoEmpresa, resolverPrismaEmpresa)
router.get('/documentos', listarDocumentos)
router.get('/documentos/:id/contexto', obtenerContexto)

export default router
