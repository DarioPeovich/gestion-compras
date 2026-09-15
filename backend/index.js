import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import proveedoresRouter from './src/routes/proveedores.routes.js'
import articulosRouter from './src/routes/articulos.routes.js'
import comprobantesRouter from './src/routes/comprobantes.routes.js'
import remitosRouter from './src/routes/remitos.routes.js'
import sucursalesRoutes from './src/routes/sucursales.routes.js'
import ivaTiposRouter from './src/routes/iva-tipos.routes.js'
import tributosRouter from './src/routes/tributos.routes.js'
import tributosRolesRouter from './src/routes/tributosRoles.routes.js'
import syncRouter from './src/routes/sync.routes.js'
import statusRouter from './src/routes/status.routes.js'
import authRouter from './src/routes/auth.routes.js'
import adminRouter from './src/routes/admin.routes.js'
import usuariosEmpresaRouter from './src/routes/usuariosEmpresa.routes.js'
import documentosComprasRouter from './src/routes/documentosCompras.routes.js'
import { crearCorsOptions } from './src/config/corsConfig.js'
import { desconectarPrismasEmpresa } from './src/config/prismaEmpresaManager.js'

import { errorHandler } from './src/middleware/errorHandler.js'

const app = express()
const PORT = process.env.PORT || 3000

app.use(cors(crearCorsOptions()))
app.use(express.json())

// Rutas
app.use('/api/status', statusRouter)
app.use('/api/auth', authRouter)
app.use('/api/admin', adminRouter)
app.use('/api/usuarios', usuariosEmpresaRouter)
app.use('/api/documentos-compras', documentosComprasRouter)
app.use('/api/proveedores', proveedoresRouter)
app.use('/api/sync', syncRouter)
app.use('/api/articulos', articulosRouter)
app.use('/api/comprobantes', comprobantesRouter)
app.use('/api/remitos', remitosRouter)
app.use('/api/sucursales', sucursalesRoutes)
app.use('/api/iva-tipos', ivaTiposRouter)
app.use('/api/tributos', tributosRouter)
app.use('/api/tributos-roles', tributosRolesRouter)

// Manejo de errores (siempre al final)
app.use(errorHandler)

app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`)
})

let cierreEnCurso = false

const cerrarPrismasEmpresa = async () => {
  if (cierreEnCurso) return
  cierreEnCurso = true

  try {
    await desconectarPrismasEmpresa()
    process.exit(0)
  } catch {
    console.error('No se pudieron cerrar correctamente las conexiones empresariales')
    process.exit(1)
  }
}

process.once('SIGINT', cerrarPrismasEmpresa)
process.once('SIGTERM', cerrarPrismasEmpresa)
