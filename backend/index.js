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
import parametrosRouter from './src/routes/parametros.routes.js'
import documentosComprasRouter from './src/routes/documentosCompras.routes.js'
import laboratorioIaRouter from './src/routes/laboratorioIa.routes.js'
import laboratorio2Router from './src/routes/laboratorio2.routes.js'
import reservasDocumentoRouter from './src/routes/reservasDocumento.routes.js'
import matchingOperativoRouter from './src/routes/matchingOperativo.routes.js'
import mantenimientoRouter from './src/routes/mantenimiento.routes.js'
import tesoreriasRouter from './src/routes/tesorerias.routes.js'
import movimientosTesoreriaRouter from './src/routes/movimientosTesoreria.routes.js'
import ordenesPagoRouter from './src/routes/ordenesPago.routes.js'
import notasCreditoRouter from './src/routes/notasCredito.routes.js'
import { crearCorsOptions } from './src/config/corsConfig.js'
import { backendRuntime } from './src/config/backendRuntime.js'
import { desconectarPrismasEmpresa } from './src/config/prismaEmpresaManager.js'
import { BASE_COMPRAS, montarFrontend, quitarPrefijoCompras } from './src/config/frontendEstatico.js'

import { errorHandler } from './src/middleware/errorHandler.js'
import exigirVersionFrontend from './src/middleware/exigirVersionFrontend.js'

const app = express()
const PORT = backendRuntime.puerto

// Antes de CORS: los archivos del frontend no son la API (el navegador envía Origin al pedir los módulos).
app.use(quitarPrefijoCompras)
montarFrontend(app, { base: BASE_COMPRAS })

app.use(cors(crearCorsOptions()))
app.use(exigirVersionFrontend)
app.use(express.json())

// Rutas
app.use('/api/status', statusRouter)
app.use('/api/auth', authRouter)
app.use('/api/mantenimiento', mantenimientoRouter)
app.use('/api/admin', adminRouter)
app.use('/api/usuarios', usuariosEmpresaRouter)
app.use('/api/tesorerias', tesoreriasRouter)
app.use('/api/movimientos-tesoreria', movimientosTesoreriaRouter)
app.use('/api/ordenes-pago', ordenesPagoRouter)
app.use('/api/notas-credito', notasCreditoRouter)
app.use('/api/parametros', parametrosRouter)
app.use('/api/documentos-compras', documentosComprasRouter)
app.use('/api/laboratorio-ia', laboratorioIaRouter)
app.use('/api/laboratorio-2', laboratorio2Router)
app.use('/api/reservas-documento', reservasDocumentoRouter)
app.use('/api/matching-operativo', matchingOperativoRouter)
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

const server = app.listen(PORT)

server.once('listening', () => {
  console.log(`Servidor corriendo en http://localhost:${PORT} · PID ${backendRuntime.pid} · código ${backendRuntime.codigo}`)
})

server.on('error', (error) => {
  console.error(`[backend] No se pudo escuchar en el puerto ${PORT}:`, error)
  process.exitCode = 1
})

server.on('close', () => {
  console.log(`[backend] El servidor del puerto ${PORT} se cerró`)
})

let cierreEnCurso = false

const cerrarPrismasEmpresa = async (signal) => {
  if (cierreEnCurso) return
  cierreEnCurso = true

  console.log(`[backend] ${signal} recibido; cerrando conexiones antes de salir`)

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
