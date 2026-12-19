import prismaGlobal from '../config/prismaGlobal.js'
import { consultarDistribucion } from '../services/distribucionVersionesService.js'
import { pedirEjecutor } from './infraestructura.js'

// Finalización automática de la actualización de versiones (documento 10, sección 21.6). Cuando la versión PILOTO está aprobada y todas las empresas
// activas están actualizadas y habilitadas, SES Central pide al ejecutor la MISMA promoción de siempre (accion «promover»): el script vuelve a
// comprobar todo (aprobación vigente, versión en ejecución, bases verificadas, empresas habilitadas, transacción con candado) y, si algo falla, la
// operación queda registrada como fallida o con intervención y el estado real no cambia. Acá sólo se decide cuándo pedirla; no hay reintentos:
// una promoción fallida o rechazada la repite la persona desde el asistente.
//
// Se evalúa en el servidor, sin depender del navegador, en los dos momentos en que el ciclo puede quedar completo: al habilitar una empresa
// y al terminar la aprobación de la versión.

// Condición de arranque (sólo para no pedir una promoción que no corresponde): la autoridad es el script de promoción.
export const correspondePromover = ({ instancias, empresas }) => {
  const pilotos = instancias.filter((i) => i.rol === 'PILOTO')
  if (pilotos.length !== 1 || instancias.filter((i) => i.rol === 'ESTABLE').length !== 1) return false
  const [piloto] = pilotos
  if (!piloto.version || piloto.versionAprobada !== piloto.version) return false
  const activas = empresas.filter((e) => e.activa)
  return activas.length > 0 && activas.every((e) => e.instanciaId === piloto.id && e.mantenimiento === 'NINGUNO')
}

const esperarMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export const crearPromocionAutomatica = ({
  db = prismaGlobal,
  socketEjecutor = null,
  consultar = consultarDistribucion,
  pedir = pedirEjecutor,
  esperar = esperarMs,
  intervaloMs = 2_000,
  plazoAprobacionMs = 5 * 60_000,
  registrar = (mensaje) => console.log(`[central] ${mensaje}`),
} = {}) => {
  // Una sola evaluación a la vez: dos habilitaciones seguidas no piden dos promociones. El ejecutor y el script, además, rechazan la segunda.
  let evaluando = false

  const intentar = async () => {
    if (!socketEjecutor || evaluando) return 'omitida'
    evaluando = true
    try {
      if (!correspondePromover(await consultar({ db }))) return 'no_corresponde'
      const { status, datos } = await pedir(socketEjecutor, { method: 'POST', path: '/v1/distribucion', cuerpo: { accion: 'promover' } })
      if (status >= 300) {
        // Típicamente: hay otra operación en curso. No se reintenta: la persona la ve en el asistente y la pide manualmente.
        registrar(`Promoción automática no iniciada: ${datos?.error ?? `HTTP ${status}`}`)
        return 'rechazada'
      }
      registrar(`Promoción automática iniciada (operación ${datos?.operacion?.id ?? '?'}).`)
      return 'iniciada'
    } catch (error) {
      registrar(`Promoción automática no iniciada: ${error.code ?? error.message}`)
      return 'error'
    } finally {
      evaluando = false
    }
  }

  // Aprobar es una operación del ejecutor que termina después de responder: se espera su fin (con plazo) y recién entonces se evalúa.
  const esperarYIntentar = async (operacionId) => {
    if (!socketEjecutor || !operacionId) return 'omitida'
    const limite = Date.now() + plazoAprobacionMs
    try {
      while (Date.now() < limite) {
        await esperar(intervaloMs)
        const { status, datos } = await pedir(socketEjecutor, { path: '/v1/operacion' })
        const operacion = datos?.operacion
        if (status !== 200 || operacion?.id !== operacionId) return 'omitida'
        if (operacion.estado === 'EN_CURSO') continue
        return operacion.estado === 'COMPLETADA' ? await intentar() : 'no_corresponde'
      }
    } catch (error) {
      registrar(`No se pudo esperar la aprobación: ${error.code ?? error.message}`)
    }
    return 'omitida'
  }

  // Disparadores: nunca propagan errores a quien los llama.
  const sinFallar = (tarea) => { tarea.catch((error) => registrar(`Promoción automática: ${error.message}`)) }
  return {
    intentar,
    esperarYIntentar,
    alHabilitar: () => sinFallar(intentar()),
    alAprobar: (operacionId) => sinFallar(esperarYIntentar(operacionId)),
  }
}
