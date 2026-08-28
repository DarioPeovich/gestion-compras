const separarOrigenes = (value) => String(value ?? '')
  .split(',')
  .map((origen) => origen.trim())
  .filter(Boolean)

export const obtenerFrontendOrigins = (env = process.env) => {
  const configuracion = env.SES_FRONTEND_ORIGINS?.trim()
    ? env.SES_FRONTEND_ORIGINS
    : env.SES_FRONTEND_ORIGIN
  const origins = [...new Set(separarOrigenes(configuracion))]

  if (origins.length === 0) {
    throw new Error('SES_FRONTEND_ORIGINS o SES_FRONTEND_ORIGIN no está configurada')
  }

  return origins
}

export const crearCorsOptions = (env = process.env) => {
  const origins = obtenerFrontendOrigins(env)
  const permitidos = new Set(origins)

  return {
    credentials: true,
    origin: (origin, callback) => {
      if (!origin || permitidos.has(origin)) {
        callback(null, true)
        return
      }
      callback(new Error('Origen CORS no autorizado'))
    },
  }
}
