import prismaGlobal from '../config/prismaGlobal.js'
import { informacionRuntimePublica } from '../config/backendRuntime.js'
import { PROTECCIONES_TRASLADO, VERSION_BACKEND } from '../config/versionBackend.js'
import { consultarStatusWinDev } from '../services/windevClient.js'

const STATUS_WINDEV_NO_VERIFICADO = {
  ok: false,
  servicio: 'Gestión Ventas API',
  estado: 'NO_DISPONIBLE',
  database: { estado: 'NO_VERIFICADA' },
}

export const getStatus = async (req, res) => {
  const runtime = informacionRuntimePublica()
  // Con instancias comerciales (documento 10, sección 20.9) informa cuál es, qué versión ejecuta y qué protecciones de traslado tiene.
  const instancia = process.env.SES_INSTANCIA_ID ? { instancia: process.env.SES_INSTANCIA_ID, version: VERSION_BACKEND, proteccionesTraslado: PROTECCIONES_TRASLADO } : {}
  try {
    // Sobre ses_global: este control es periódico y no debe tomar conexiones de ninguna empresa (mantenimiento, documento 10, sección 19).
    await prismaGlobal.$queryRaw`SELECT 1`

    res.json({
      ok: true,
      servicio: 'SES Compras API',
      estado: 'ACTIVO',
      database: {
        estado: 'ACTIVA',
      },
      ...instancia,
      ...(runtime == null ? {} : { runtime }),
    })
  } catch (error) {
    console.error('[status] PostgreSQL no disponible:', error)

    res.status(503).json({
      ok: false,
      servicio: 'SES Compras API',
      estado: 'NO_DISPONIBLE',
      database: {
        estado: 'NO_DISPONIBLE',
      },
      ...(runtime == null ? {} : { runtime }),
    })
  }
}

export const getStatusWinDev = async (req, res) => {
  const status = await consultarStatusWinDev(req.contextoEmpresa.windevApiUrl)

  if (status.disponible) return res.json(status.resultado)
  if (status.respuestaValida) return res.status(503).json(status.resultado)

  console.error(
    `[status/windev] API no verificable para ${req.contextoEmpresa.postgresDatabase}`,
  )
  return res.status(503).json(STATUS_WINDEV_NO_VERIFICADO)
}
