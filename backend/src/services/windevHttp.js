// Acceso HTTP compartido hacia las APIs WinDev. El Webmaster de WinDev rechaza con HTTP 500 y un
// "fault" de conexiones simultáneas mucho antes de su límite nominal (10): medido contra el sitio
// real, 2 solicitudes en curso no generan rechazos, 3 ya los producen y 4 rechazan ~50%. WinDev
// además las atiende en serie, así que más concurrencia no aumenta el rendimiento.
// Todas las llamadas de este proceso hacia un mismo origen WinDev comparten un cupo acotado, sin
// importar empresa, operador ni documento; el excedente espera en cola FIFO. El cupo es por
// proceso: con varias instancias Node contra el mismo WinDev, configurar WINDEV_MAX_CONEXIONES
// para que su suma no supere 2.
export const MAX_CONEXIONES_WINDEV_POR_DEFECTO = 2
const PAUSAS_REINTENTO_SATURACION_MS = Object.freeze([150, 400, 900])
const PATRON_SATURACION_WINDEV = /n[uú]mero m[aá]ximo de conexiones simult[aá]neas/i

const esperarMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const leerMaxConexiones = () => {
  const valor = Number(process.env.WINDEV_MAX_CONEXIONES)
  return Number.isSafeInteger(valor) && valor > 0 ? valor : MAX_CONEXIONES_WINDEV_POR_DEFECTO
}

const claveOrigen = (url) => {
  try {
    return new URL(String(url)).origin
  } catch {
    return String(url)
  }
}

const esRespuestaSaturada = async (response) => {
  if (!response || response.status < 500 || typeof response.clone !== 'function') return false
  try {
    return PATRON_SATURACION_WINDEV.test(await response.clone().text())
  } catch {
    return false
  }
}

export const crearClienteWinDev = ({
  fetchImpl = (...argumentos) => globalThis.fetch(...argumentos),
  maxConexiones,
  pausasReintentoSaturacion = PAUSAS_REINTENTO_SATURACION_MS,
  esperar = esperarMs,
  aleatorio = Math.random,
} = {}) => {
  const cupos = new Map()
  const limite = () => maxConexiones ?? leerMaxConexiones()

  const cupoDe = (origen) => {
    if (!cupos.has(origen)) cupos.set(origen, { activas: 0, cola: [] })
    return cupos.get(origen)
  }

  const adquirir = (origen) => {
    const cupo = cupoDe(origen)
    if (cupo.activas < limite()) {
      cupo.activas += 1
      return Promise.resolve()
    }
    return new Promise((resolve) => cupo.cola.push(resolve))
  }

  const liberar = (origen) => {
    const cupo = cupoDe(origen)
    const siguiente = cupo.cola.shift()
    if (siguiente) {
      siguiente()
      return
    }
    cupo.activas -= 1
    if (cupo.activas === 0) cupos.delete(origen)
  }

  // El timeout empieza a correr al obtener el cupo: la espera en cola no consume el plazo
  // de la solicitud.
  const ejecutar = async (url, options, timeoutMs) => {
    const origen = claveOrigen(url)
    await adquirir(origen)
    const controller = timeoutMs ? new AbortController() : null
    const temporizador = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
    try {
      return await fetchImpl(url, controller ? { ...options, signal: controller.signal } : options)
    } finally {
      if (temporizador) clearTimeout(temporizador)
      liberar(origen)
    }
  }

  // Sólo GET/HEAD se reintentan ante saturación: son idempotentes. Los POST conservan su propio
  // mecanismo de confirmación de operaciones.
  const fetchWinDev = async (url, options = {}, { timeoutMs } = {}) => {
    const metodo = String(options.method ?? 'GET').toUpperCase()
    const reintentable = metodo === 'GET' || metodo === 'HEAD'
    for (let intento = 0; ; intento += 1) {
      const response = await ejecutar(url, options, timeoutMs)
      if (!reintentable || intento >= pausasReintentoSaturacion.length) return response
      if (!(await esRespuestaSaturada(response))) return response
      // Jitter: evita que procesos saturados a la vez reintenten sincronizados.
      await esperar(Math.round(pausasReintentoSaturacion[intento] * (0.5 + aleatorio())))
    }
  }

  const estado = (url) => {
    const cupo = cupos.get(claveOrigen(url))
    return { activas: cupo?.activas ?? 0, enCola: cupo?.cola.length ?? 0, maxConexiones: limite() }
  }

  return { fetchWinDev, estado }
}

const clienteCompartido = crearClienteWinDev()

export const fetchWinDev = (url, options, configuracion) => (
  clienteCompartido.fetchWinDev(url, options, configuracion)
)
