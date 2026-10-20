import 'dotenv/config'

import { backendRuntime } from '../src/config/backendRuntime.js'

const url = `http://localhost:${backendRuntime.puerto}/api/status`

const fallar = (mensaje) => {
  console.error(`[backend:check] ${mensaje}`)
  process.exitCode = 1
}

try {
  const respuesta = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
  const estado = await respuesta.json()
  if (!respuesta.ok || estado?.servicio !== 'SES Compras API') {
    fallar(`El puerto ${backendRuntime.puerto} no responde como SES Compras API.`)
  } else if (estado.runtime?.workspace !== backendRuntime.workspace) {
    fallar(`El puerto ${backendRuntime.puerto} pertenece a otra instancia o a un backend sin identificación.`)
  } else if (estado.runtime.codigo !== backendRuntime.codigo) {
    fallar(`BACKEND_DESACTUALIZADO en :${backendRuntime.puerto}. Cargado ${estado.runtime.codigo}; código actual ${backendRuntime.codigo}. Ejecutá npm run dev.`)
  } else {
    console.log(`[backend:check] OK :${backendRuntime.puerto} · PID ${estado.runtime.pid} · código ${estado.runtime.codigo} · iniciado ${estado.runtime.iniciadoEn}`)
  }
} catch (error) {
  fallar(`No hay un backend verificable en ${url}: ${error instanceof Error ? error.message : 'error desconocido'}`)
}
