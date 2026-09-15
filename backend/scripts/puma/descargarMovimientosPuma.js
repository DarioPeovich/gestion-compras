import { access, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

const URL_MOVIMIENTOS = 'https://portalpumaenergy.com.ar/Subcliente/MovimientosEstacion'
const HOST_PUMA = 'portalpumaenergy.com.ar'
const RUTA_MOVIMIENTOS = '/Subcliente/MovimientosEstacion'
const PATRON_FECHA_HORA = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/

const directorioScript = path.dirname(fileURLToPath(import.meta.url))
const perfilPersistente = path.resolve(directorioScript, '../../.local/puma-profile')
const directorioDescargas = path.resolve(directorioScript, '../../.local/puma-downloads')

const leerArgumentos = (argumentos) => {
  const resultado = {}
  for (let indice = 0; indice < argumentos.length; indice += 1) {
    const argumento = argumentos[indice]
    if (argumento !== '--desde' && argumento !== '--hasta') {
      throw new Error(`Argumento no reconocido: ${argumento}`)
    }
    const nombre = argumento.slice(2)
    const valor = argumentos[indice + 1]
    if (!valor || valor.startsWith('--')) {
      throw new Error(`Falta el valor de ${argumento}`)
    }
    if (resultado[nombre] !== undefined) {
      throw new Error(`El argumento ${argumento} está repetido`)
    }
    resultado[nombre] = valor
    indice += 1
  }

  if (!resultado.desde || !resultado.hasta) {
    throw new Error('Los argumentos --desde y --hasta son obligatorios')
  }
  return resultado
}

const fechaComparable = (valor, nombre) => {
  const coincidencia = PATRON_FECHA_HORA.exec(valor)
  if (!coincidencia) {
    throw new Error(`${nombre} debe usar el formato DD/MM/YYYY HH:mm`)
  }
  const [, dia, mes, anio, hora, minuto] = coincidencia.map(Number)
  const fecha = new Date(anio, mes - 1, dia, hora, minuto)
  if (
    fecha.getFullYear() !== anio
    || fecha.getMonth() !== mes - 1
    || fecha.getDate() !== dia
    || fecha.getHours() !== hora
    || fecha.getMinutes() !== minuto
  ) {
    throw new Error(`${nombre} no es una fecha/hora válida`)
  }
  return fecha.getTime()
}

const sesionAutenticada = (urlActual) => {
  const url = new URL(urlActual)
  const host = url.hostname.toLowerCase()
  const esPuma = host === HOST_PUMA || host.endsWith(`.${HOST_PUMA}`)
  return esPuma && url.pathname.toLowerCase().startsWith(RUTA_MOVIMIENTOS.toLowerCase())
}

const requiereLogin = (urlActual) => {
  const url = new URL(urlActual)
  const host = url.hostname.toLowerCase()
  return host === 'login.microsoftonline.com'
    || host.endsWith('.microsoftonline.com')
    || host === 'login.live.com'
    || host === 'account.live.com'
}

const nombreSeguro = (nombre) => {
  const base = path.basename(nombre).replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim()
  return base || 'movimientos-puma.xlsx'
}

const existe = async (ruta) => {
  try {
    await access(ruta)
    return true
  } catch {
    return false
  }
}

const rutaDisponible = async (nombre) => {
  const extension = path.extname(nombre)
  const base = path.basename(nombre, extension)
  let candidato = path.join(directorioDescargas, nombre)
  for (let numero = 1; await existe(candidato); numero += 1) {
    candidato = path.join(directorioDescargas, `${base}-${numero}${extension}`)
  }
  return candidato
}

let contexto

try {
  const { desde, hasta } = leerArgumentos(process.argv.slice(2))
  const instanteDesde = fechaComparable(desde, '--desde')
  const instanteHasta = fechaComparable(hasta, '--hasta')
  if (instanteDesde > instanteHasta) {
    throw new Error('--desde no puede ser posterior a --hasta')
  }

  contexto = await chromium.launchPersistentContext(perfilPersistente, {
    headless: false,
    viewport: null,
    acceptDownloads: true,
  })

  const pagina = contexto.pages()[0] ?? await contexto.newPage()
  await pagina.goto(URL_MOVIMIENTOS, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })
  await pagina.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {})

  if (requiereLogin(pagina.url()) || !sesionAutenticada(pagina.url())) {
    console.log('REQUIERE_LOGIN')
    process.exitCode = 2
  } else {
    const campoDesde = pagina.locator('#dtpFechaDesde')
    const campoHasta = pagina.locator('#dtpFechaHasta')
    const botonExportar = pagina.getByRole('button', { name: 'Exportar', exact: true })

    await campoDesde.waitFor({ state: 'visible', timeout: 30_000 })
    await campoHasta.waitFor({ state: 'visible', timeout: 30_000 })
    await botonExportar.waitFor({ state: 'visible', timeout: 30_000 })

    await campoDesde.fill(desde)
    await campoHasta.fill(hasta)

    const [descarga] = await Promise.all([
      pagina.waitForEvent('download', { timeout: 60_000 }),
      botonExportar.click(),
    ])

    const fallo = await descarga.failure()
    if (fallo) throw new Error('Puma informó un error durante la descarga')

    const nombre = nombreSeguro(descarga.suggestedFilename())
    if (path.extname(nombre).toLowerCase() !== '.xlsx') {
      throw new Error('Puma no devolvió un archivo XLSX')
    }

    await mkdir(directorioDescargas, { recursive: true })
    const rutaArchivo = await rutaDisponible(nombre)
    await descarga.saveAs(rutaArchivo)
    const informacion = await stat(rutaArchivo)
    if (!informacion.isFile() || informacion.size <= 0) {
      throw new Error('El archivo descargado está vacío')
    }

    console.log('AUTENTICADO')
    console.log('DESCARGA_OK')
    console.log(`archivo=${rutaArchivo}`)
    console.log(`nombre=${path.basename(rutaArchivo)}`)
  }
} catch (error) {
  console.error('ERROR')
  console.error(error instanceof Error ? error.message : 'Error inesperado al descargar movimientos Puma')
  process.exitCode = 1
} finally {
  await contexto?.close().catch(() => {})
}
