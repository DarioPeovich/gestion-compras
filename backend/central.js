import 'dotenv/config'

import { crearAdmision } from './src/central/admision.js'
import { crearAppCentral, PUERTO_CENTRAL } from './src/central/appCentral.js'
import prismaGlobal from './src/config/prismaGlobal.js'

// Arranque de SES Central. Requiere SES_GLOBAL_DATABASE_URL y SES_INSTANCIA_A_URL (o SES_COMPRAS_URL; SES_INSTANCIA_B_URL es opcional); no usa DATABASE_URL ni abre bases de empresa.
const PORT = Number.parseInt(process.env.SES_CENTRAL_PORT ?? String(PUERTO_CENTRAL), 10)
// Consulta periódica al ejecutor del anfitrión: sólo informa y, si el ejecutor está actualizando Central, cierra la admisión (documento 10, sección 21.9).
const admision = crearAdmision({ socketEjecutor: process.env.SES_EJECUTOR_SOCKET?.trim() || null })
const server = crearAppCentral({ admision }).listen(PORT)

server.once('listening', () => {
  console.log(`SES Central corriendo en http://localhost:${PORT}`)
  admision.iniciar()
})
server.on('error', (error) => {
  console.error(`[central] No se pudo escuchar en el puerto ${PORT}:`, error)
  process.exitCode = 1
})

// Reinicio ordenado: deja de aceptar conexiones y espera lo que está respondiendo (con un tope menor al plazo de «docker stop»).
const salir = () => {
  admision.detener()
  server.close(() => prismaGlobal.$disconnect().catch(() => {}).finally(() => process.exit(0)))
  server.closeIdleConnections()
  setTimeout(() => process.exit(0), 8_000).unref()
}
process.once('SIGINT', salir)
process.once('SIGTERM', salir)
