import 'dotenv/config'

import { crearAppCentral, PUERTO_CENTRAL } from './src/central/appCentral.js'
import prismaGlobal from './src/config/prismaGlobal.js'

// Arranque de SES Central. Requiere SES_GLOBAL_DATABASE_URL y SES_INSTANCIA_A_URL (o SES_COMPRAS_URL; SES_INSTANCIA_B_URL es opcional); no usa DATABASE_URL ni abre bases de empresa.
const PORT = Number.parseInt(process.env.SES_CENTRAL_PORT ?? String(PUERTO_CENTRAL), 10)
const server = crearAppCentral().listen(PORT)

server.once('listening', () => console.log(`SES Central corriendo en http://localhost:${PORT}`))
server.on('error', (error) => {
  console.error(`[central] No se pudo escuchar en el puerto ${PORT}:`, error)
  process.exitCode = 1
})

const salir = async () => {
  await prismaGlobal.$disconnect().catch(() => {})
  process.exit(0)
}
process.once('SIGINT', salir)
process.once('SIGTERM', salir)
