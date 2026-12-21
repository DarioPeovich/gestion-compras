import { request } from 'node:http'

import prismaGlobal from '../config/prismaGlobal.js'
import { VERSION_BACKEND } from '../config/versionBackend.js'
import { consultarDistribucion, ErrorDistribucion } from '../services/distribucionVersionesService.js'
import { consultarEstadoInstancia } from '../services/trasladoEmpresaService.js'

// Consulta de versiones e infraestructura para el Supervisor (documento 10, sección 21.3, 6A). Sólo lee.
// Los datos de ses_global y de cada instancia no dependen del ejecutor: sin él sólo falta el estado de los contenedores.

// Operaciones fijas: cada ruta de SES Central pide la suya al ejecutor y no puede pedirle otra cosa.
export const pedirEjecutor = (socketPath, { method = 'GET', path, cuerpo = null, tiempoMaximoMs = 8_000 }) => new Promise((resolve, reject) => {
  const texto = cuerpo === null ? null : JSON.stringify(cuerpo)
  const headers = texto === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(texto) }
  const peticion = request({ socketPath, method, path, headers }, (respuesta) => {
    let recibido = ''
    respuesta.setEncoding('utf8')
    respuesta.on('data', (parte) => { recibido += parte })
    respuesta.on('end', () => {
      try {
        resolve({ status: respuesta.statusCode, datos: JSON.parse(recibido) })
      } catch (error) {
        reject(error)
      }
    })
  })
  peticion.setTimeout(tiempoMaximoMs, () => peticion.destroy(new Error('El ejecutor no respondió a tiempo')))
  peticion.on('error', reject)
  peticion.end(texto ?? undefined)
})

export const consultarEjecutor = async (socketPath, tiempoMaximoMs) => {
  const { status, datos } = await pedirEjecutor(socketPath, { path: '/v1/estado', tiempoMaximoMs })
  if (status !== 200 || datos.ok !== true || !Array.isArray(datos.servicios)) throw new Error(datos.error || `HTTP ${status}`)
  return datos
}

// Buscar e instalar versiones (documento 10, sección 21.4). Todas las comprobaciones las hace el ejecutor; de lo que envía el navegador
// sólo pasan «version» y «digest».
export const crearRutasVersiones = ({
  socketEjecutor, pedir = pedirEjecutor, registrar = (detalle) => console.error('[central] Ejecutor no disponible:', detalle),
  // Se llama después de responder, con lo que respondió el ejecutor; un error acá no afecta la respuesta (la finalización automática, 21.6).
  despuesDeResponder = () => {},
}) => {
  const reenviar = (operacion) => async (req, res) => {
    const sinEjecutor = () => res.status(503).json({ ok: false, error: 'El ejecutor del servidor no responde.' })
    if (!socketEjecutor) return sinEjecutor()
    try {
      const { status, datos } = await pedir(socketEjecutor, operacion(req))
      const { protocolo, ...publico } = datos
      res.status(status).json(publico)
      try { despuesDeResponder(operacion(req), status, publico, req) } catch (fallo) { registrar(fallo.message) }
    } catch (error) {
      registrar(error.code ?? error.message)
      sinEjecutor()
    }
  }
  return {
    // Versiones publicadas de cada componente (21.9): el ejecutor las filtra por componente y canal.
    versiones: reenviar(() => ({ path: '/v1/compras/versiones', tiempoMaximoMs: 60_000 })),
    versionesCentral: reenviar(() => ({ path: '/v1/central/versiones', tiempoMaximoMs: 60_000 })),
    consultarInstalacion: reenviar(() => ({ path: '/v1/operacion' })),
    instalar: reenviar((req) => ({ method: 'POST', path: '/v1/instalar', cuerpo: { version: req.body?.version, digest: req.body?.digest } })),
    // Acciones del circuito de distribución (21.5): pasan sólo estos campos, y sólo los que vienen.
    operarDistribucion: reenviar((req) => ({
      method: 'POST', path: '/v1/distribucion',
      cuerpo: Object.fromEntries(['accion', 'empresas', 'todas', 'version'].filter((campo) => req.body?.[campo] !== undefined).map((campo) => [campo, req.body[campo]])),
    })),
    // Actualización de SES Central (21.9, 6D.3): la acción fija y sólo {version, digest}; el ejecutor valida todo y la controla aunque Central se reinicie.
    consultarCentral: reenviar(() => ({ path: '/v1/central/operacion' })),
    actualizarCentral: reenviar((req) => ({ method: 'POST', path: '/v1/central/actualizar', cuerpo: { version: req.body?.version, digest: req.body?.digest } })),
    // Respaldos (documento 10, sección 21.7, 6D.1). Central no ve la carpeta de respaldos ni Docker: todo pasa por el ejecutor, con la acción fija «respaldar».
    listarRespaldos: reenviar(() => ({ path: '/v1/respaldos', tiempoMaximoMs: 90_000 })),
    consultarRespaldo: reenviar(() => ({ path: '/v1/respaldos/operacion' })),
    respaldar: reenviar((req) => ({
      method: 'POST', path: '/v1/respaldos/pedido',
      cuerpo: { accion: 'respaldar', ...Object.fromEntries(['empresa', 'global'].filter((campo) => req.body?.[campo] !== undefined).map((campo) => [campo, req.body[campo]])) },
    })),
    // Restauración de una empresa (6D.2, sección 21.8): la acción fija «restaurar» con sólo la empresa y el nombre del respaldo; el ejecutor valida ambos.
    restaurar: reenviar((req) => ({
      method: 'POST', path: '/v1/respaldos/pedido',
      cuerpo: { accion: 'restaurar', empresa: req.body?.empresa, archivo: req.body?.archivo },
    })),
  }
}

// El estado del ciclo se lee de ses_global con el servicio existente: no depende del ejecutor.
export const crearConsultaDistribucion = ({ db = prismaGlobal, consultar = consultarDistribucion } = {}) => async (req, res, next) => {
  try {
    res.json({ ok: true, ...(await consultar({ db })) })
  } catch (error) {
    if (error instanceof ErrorDistribucion) return res.status(409).json({ ok: false, error: error.message })
    next(error)
  }
}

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
        // Con una piloto elegida o una aprobación vigente no se instala otra versión (20.9 y 21.4).
        distribucionEnCurso: Boolean(instancia.empresaPilotoId || instancia.pilotoIniciadoEn || instancia.versionAprobada),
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
      // `protocolo`: el contrato del ejecutor instalado en el servidor (las versiones por componente exigen el 6, 21.9).
      ejecutor: { configurado: Boolean(socketEjecutor), disponible: contenedores !== null, protocolo: Number.isInteger(contenedores?.protocolo) ? contenedores.protocolo : null },
    })
  } catch (error) {
    if (error instanceof ErrorDistribucion) return res.status(409).json({ ok: false, error: error.message })
    next(error)
  }
}
