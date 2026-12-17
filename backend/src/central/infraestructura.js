import { request } from 'node:http'

import prismaGlobal from '../config/prismaGlobal.js'
import { VERSION_BACKEND } from '../config/versionBackend.js'
import { consultarDistribucion, ErrorDistribucion } from '../services/distribucionVersionesService.js'
import { consultarEstadoInstancia } from '../services/trasladoEmpresaService.js'

// Consulta de versiones e infraestructura para el Supervisor (documento 10, sección 21.3, 6A). Sólo lee.
// Los datos de ses_global y de cada instancia no dependen del ejecutor: sin él sólo falta el estado de los contenedores.

// Una sola operación, fija: desde SES Central no se le puede pedir otra cosa al ejecutor.
export const consultarEjecutor = (socketPath, tiempoMaximoMs = 8_000) => new Promise((resolve, reject) => {
  const peticion = request({ socketPath, method: 'GET', path: '/v1/estado' }, (respuesta) => {
    let cuerpo = ''
    respuesta.setEncoding('utf8')
    respuesta.on('data', (parte) => { cuerpo += parte })
    respuesta.on('end', () => {
      try {
        const datos = JSON.parse(cuerpo)
        if (respuesta.statusCode !== 200 || datos.ok !== true || !Array.isArray(datos.servicios)) throw new Error(datos.error || `HTTP ${respuesta.statusCode}`)
        resolve(datos)
      } catch (error) {
        reject(error)
      }
    })
  })
  peticion.setTimeout(tiempoMaximoMs, () => peticion.destroy(new Error('El ejecutor no respondió a tiempo')))
  peticion.on('error', reject)
  peticion.end()
})

const estadoInstancia = async (id, direccion, consultar) => {
  if (!direccion) return { responde: false, version: null }
  try {
    const estado = await consultar(direccion)
    if (estado?.ok !== true || estado.instancia !== id) return { responde: false, version: null }
    return { responde: true, version: estado.version ?? null }
  } catch {
    return { responde: false, version: null }
  }
}

export const crearConsultaInfraestructura = ({
  db = prismaGlobal,
  direcciones,
  socketEjecutor,
  version = VERSION_BACKEND,
  consultarInstancia = consultarEstadoInstancia,
  ejecutor = consultarEjecutor,
  registrar = (detalle) => console.error('[central] Ejecutor no disponible:', detalle),
}) => async (req, res, next) => {
  try {
    const [distribucion, contenedores] = await Promise.all([
      consultarDistribucion({ db }),
      // Sin configurar o sin responder se informa igual el resto.
      socketEjecutor
        ? ejecutor(socketEjecutor).catch((error) => { registrar(error.code ?? error.message); return null })
        : Promise.resolve(null),
    ])
    const servicio = (nombre) => contenedores?.servicios.find((s) => s.servicio === nombre) ?? null
    const instancias = await Promise.all(distribucion.instancias.map(async (instancia) => {
      const enEjecucion = await estadoInstancia(instancia.id, direcciones[instancia.id], consultarInstancia)
      const asignadas = distribucion.empresas.filter((e) => e.instanciaId === instancia.id)
      return {
        id: instancia.id,
        rol: instancia.rol,
        versionRegistrada: instancia.version,
        versionAprobada: instancia.versionAprobada,
        versionEnEjecucion: enEjecucion.version,
        responde: enEjecucion.responde,
        empresas: asignadas.length,
        empresasActivas: asignadas.filter((e) => e.activa).length,
        contenedor: servicio(`ses-${instancia.id.toLowerCase()}`),
      }
    }))
    res.json({
      ok: true,
      instancias,
      central: { version, contenedor: servicio('ses-central') },
      postgres: { contenedor: servicio('postgres') },
      ejecutor: { configurado: Boolean(socketEjecutor), disponible: contenedores !== null },
    })
  } catch (error) {
    if (error instanceof ErrorDistribucion) return res.status(409).json({ ok: false, error: error.message })
    next(error)
  }
}
