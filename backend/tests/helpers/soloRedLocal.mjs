// Precarga (--import) para los procesos del backend de la validación E2E: cualquier conexión TCP de Node hacia un destino que no sea la propia máquina
// falla antes de salir. Garantiza que no exista forma de llegar a OpenAI, WinDev ni ningún otro servicio real desde esos procesos.
import net from 'node:net'

const LOCALES = new Set(['127.0.0.1', 'localhost', '::1'])
const conectar = net.Socket.prototype.connect

net.Socket.prototype.connect = function conectarSoloLocal(...args) {
  const opciones = Array.isArray(args[0]) ? args[0][0] : args[0]
  const porPuerto = typeof opciones === 'number'
  const ruta = !porPuerto && opciones != null && typeof opciones === 'object' ? opciones.path : null
  const host = porPuerto
    ? (typeof args[1] === 'string' ? args[1] : 'localhost')
    : typeof opciones === 'string' ? 'ruta-local' : (opciones?.host ?? 'localhost')
  if (ruta == null && host !== 'ruta-local' && !LOCALES.has(host)) {
    console.error(`[e2e] conexión externa bloqueada: ${host}`)
    process.nextTick(() => this.destroy(new Error(`E2E: conexión externa bloqueada (${host})`)))
    return this
  }
  return conectar.apply(this, args)
}
