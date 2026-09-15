import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

const URL_MOVIMIENTOS = 'https://portalpumaenergy.com.ar/Subcliente/MovimientosEstacion'
const HOST_PUMA = 'portalpumaenergy.com.ar'
const RUTA_MOVIMIENTOS = '/Subcliente/MovimientosEstacion'
const ESPERA_LOGIN_MS = 15 * 60 * 1000
const INTERVALO_VERIFICACION_MS = 1000

const directorioScript = path.dirname(fileURLToPath(import.meta.url))
const perfilPersistente = path.resolve(directorioScript, '../../.local/puma-profile')

const esperar = (milisegundos) => new Promise((resolve) => {
  setTimeout(resolve, milisegundos)
})

const obtenerPaginaActiva = (contexto, paginaInicial) => {
  const abiertas = contexto.pages().filter((pagina) => !pagina.isClosed())
  return abiertas.at(-1) ?? paginaInicial
}

const clasificarUrl = (urlActual) => {
  let url
  try {
    url = new URL(urlActual)
  } catch {
    return 'DESCONOCIDO'
  }

  const host = url.hostname.toLowerCase()
  const esPuma = host === HOST_PUMA || host.endsWith(`.${HOST_PUMA}`)
  if (esPuma && url.pathname.toLowerCase().startsWith(RUTA_MOVIMIENTOS.toLowerCase())) {
    return 'AUTENTICADO'
  }

  const esMicrosoft = host === 'login.microsoftonline.com'
    || host.endsWith('.microsoftonline.com')
    || host === 'login.live.com'
    || host === 'account.live.com'

  return esMicrosoft ? 'REQUIERE_LOGIN' : 'DESCONOCIDO'
}

let contexto

try {
  contexto = await chromium.launchPersistentContext(perfilPersistente, {
    headless: false,
    viewport: null,
  })

  const paginaInicial = contexto.pages()[0] ?? await contexto.newPage()
  await paginaInicial.goto(URL_MOVIMIENTOS, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })

  const limite = Date.now() + ESPERA_LOGIN_MS
  let loginInformado = false

  while (Date.now() < limite) {
    const pagina = obtenerPaginaActiva(contexto, paginaInicial)
    const estado = clasificarUrl(pagina.url())

    if (estado === 'AUTENTICADO') {
      await pagina.waitForLoadState('domcontentloaded', { timeout: 30_000 }).catch(() => {})
      console.log('AUTENTICADO')
      process.exitCode = 0
      break
    }

    if (estado === 'REQUIERE_LOGIN' && !loginInformado) {
      console.log('REQUIERE_LOGIN')
      console.log('Completá manualmente el acceso en la ventana Chromium abierta.')
      loginInformado = true
    }

    await esperar(INTERVALO_VERIFICACION_MS)
  }

  if (Date.now() >= limite) {
    console.log('REQUIERE_LOGIN')
    console.log('No se completó el acceso manual dentro del tiempo de espera.')
    process.exitCode = 2
  }
} catch (error) {
  console.error('ERROR')
  console.error(error instanceof Error ? error.message : 'Error inesperado al probar la sesión Puma.')
  process.exitCode = 1
} finally {
  await contexto?.close().catch(() => {})
}
