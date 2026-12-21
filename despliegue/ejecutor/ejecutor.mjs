// Ejecutor restringido de infraestructura de SES (documento 10, secciones 21.3 y 21.4). Corre en el anfitrión como servicio de systemd, sin dependencias.
// Escucha sólo en un socket Unix y admite únicamente las operaciones de OPERACIONES: no recibe comandos. Algunas modifican algo: instalar una versión
// publicada en la instancia PILOTO ({version, digest}), ejecutar una acción fija del circuito de distribución (sección 21.5) y pedir un respaldo
// ({empresa} o {global}, sección 21.7), restaurar una empresa ({empresa, archivo}, sección 21.8) o actualizar SES Central ({version, digest}, sección 21.9);
// el resto son consultas sin parámetros. SES Central consulta además, por este mismo socket, si debe cerrar su admisión (sólo informa; no puede cerrarla ella).
import { chmodSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { pathToFileURL } from 'node:url'

import { crearActualizadorCentral } from './actualizacionCentral.mjs'
import { crearAdmision } from './admision.mjs'
import { crearDistribuidor } from './distribucion.mjs'
import { crearRegistro, ErrorRegistro } from './ghcr.mjs'
import { crearCli, crearDescarga, crearInstalador } from './instalacion.mjs'
import { crearControl, ErrorOperacion, leerVariable, PROTOCOLO } from './operaciones.mjs'
import { crearRespaldos } from './respaldos.mjs'
import { leerCanal, seleccionarPublicadas, tipoDeVersion } from './versiones.mjs'

export { PROTOCOLO }
// Los servicios de SES que se informan; cualquier otro contenedor del servidor queda fuera.
export const SERVICIOS = ['ses-a', 'ses-b', 'ses-central', 'postgres']
const FILTRO = encodeURIComponent(JSON.stringify({ label: ['com.docker.compose.project=ses'] }))

const consultarDocker = (socketPath, tiempoMaximoMs = 5_000) => new Promise((resolve, reject) => {
  const peticion = request({ socketPath, method: 'GET', path: `/containers/json?all=1&filters=${FILTRO}` }, (respuesta) => {
    let cuerpo = ''
    respuesta.setEncoding('utf8')
    respuesta.on('data', (parte) => { cuerpo += parte })
    respuesta.on('end', () => {
      try {
        if (respuesta.statusCode !== 200) throw new Error(`Docker respondió ${respuesta.statusCode}`)
        resolve(JSON.parse(cuerpo))
      } catch (error) {
        reject(error)
      }
    })
  })
  peticion.setTimeout(tiempoMaximoMs, () => peticion.destroy(new Error('Docker no respondió a tiempo')))
  peticion.on('error', reject)
  peticion.end()
})

// Sólo lo necesario de cada contenedor: nunca variables de entorno, montajes ni comandos.
export const resumirServicios = (contenedores) => SERVICIOS.map((servicio) => {
  const contenedor = contenedores.find((c) => c.Labels?.['com.docker.compose.service'] === servicio && c.Labels?.['com.docker.compose.oneoff'] !== 'True')
  return contenedor
    ? { servicio, imagen: contenedor.Image, estado: contenedor.State, detalle: contenedor.Status }
    : { servicio, imagen: null, estado: 'ausente', detalle: null }
})

// Lo que responde SES Central en su puerto local del anfitrión (SES_CENTRAL_PUERTO_LOCAL): estado, pantalla y archivos. Sólo lectura.
const consultarPuerto = (puerto) => (ruta) => new Promise((resolve, reject) => {
  const peticion = request({ host: '127.0.0.1', port: puerto, path: ruta, method: 'GET', headers: { accept: 'text/html,application/json,*/*' } }, (respuesta) => {
    let cuerpo = ''
    respuesta.setEncoding('utf8')
    respuesta.on('data', (parte) => { if (cuerpo.length < 200_000) cuerpo += parte })
    respuesta.on('end', () => resolve({ status: respuesta.statusCode, tipo: respuesta.headers['content-type'] ?? '', cuerpo }))
  })
  peticion.setTimeout(5_000, () => peticion.destroy(new Error('SES Central no respondió a tiempo')))
  peticion.on('error', reject)
  peticion.end()
})
const leerPuerto = (archivoEnv) => { try { return leerVariable(archivoEnv, 'SES_CENTRAL_PUERTO_LOCAL') } catch { return '' } }

// Las versiones publicadas de esos componentes que admite el canal de este servidor (21.9).
const versionesDe = (componentes) => async ({ registro, canal }) => {
  const vigente = leerCanal(canal)
  const publicadas = await registro.listar((etiquetas) => seleccionarPublicadas(etiquetas, componentes, vigente))
  return { canal: vigente, versiones: publicadas.map((p) => ({ ...p, tipo: tipoDeVersion(p.version) })) }
}

const OPERACIONES = {
  '/v1/estado': { metodo: 'GET', ejecutar: async ({ docker }) => ({ servicios: resumirServicios(await docker()) }) },
  // La consulta compartida del protocolo 5 se conserva para que una Central anterior pueda actualizarse; las nuevas usan la de cada componente.
  '/v1/versiones': { metodo: 'GET', ejecutar: versionesDe(['central', 'compras']) },
  '/v1/compras/versiones': { metodo: 'GET', ejecutar: versionesDe(['compras']) },
  '/v1/central/versiones': { metodo: 'GET', ejecutar: versionesDe(['central']) },
  '/v1/operacion': { metodo: 'GET', ejecutar: async ({ instalador }) => ({ operacion: instalador.consultar() }) },
  '/v1/instalar': {
    metodo: 'POST', status: 202, maximo: 1024,
    ejecutar: async ({ instalador, cuerpo }) => {
      if (Object.keys(cuerpo).sort().join() !== 'digest,version') throw new ErrorOperacion('Pedido no válido.', 400)
      return { operacion: instalador.iniciar(cuerpo) }
    },
  },
  // Respaldos (6D.1) y restauración (6D.2): la lista y la última operación son consultas; el pedido admite sólo {accion: 'respaldar', empresa | global} o
  // {accion: 'restaurar', empresa, archivo}.
  '/v1/respaldos': { metodo: 'GET', ejecutar: async ({ respaldos }) => await respaldos.listar() },
  '/v1/respaldos/operacion': { metodo: 'GET', ejecutar: async ({ respaldos }) => ({ operacion: respaldos.consultar() }) },
  '/v1/respaldos/pedido': { metodo: 'POST', status: 202, maximo: 1024, ejecutar: async ({ respaldos, cuerpo }) => ({ operacion: respaldos.iniciar(cuerpo) }) },
  // Actualización de SES Central (6D.3): la operación (consulta y pedido {version, digest}) y la consulta de admisión que hace Central (sólo informa).
  '/v1/central/operacion': { metodo: 'GET', ejecutar: async ({ actualizadorCentral }) => ({ operacion: actualizadorCentral.consultar() }) },
  '/v1/central/actualizar': {
    metodo: 'POST', status: 202, maximo: 1024,
    ejecutar: async ({ actualizadorCentral, cuerpo }) => {
      if (Object.keys(cuerpo).sort().join() !== 'digest,version') throw new ErrorOperacion('Pedido no válido.', 400)
      return { operacion: actualizadorCentral.iniciar(cuerpo) }
    },
  },
  '/v1/central/admision': { metodo: 'POST', maximo: 1024, ejecutar: async ({ admision, cuerpo }) => admision.consultar(cuerpo) },
  // El distribuidor valida la acción y sus parámetros.
  '/v1/distribucion': { metodo: 'POST', status: 202, maximo: 32_768, ejecutar: async ({ distribuidor, cuerpo }) => ({ operacion: distribuidor.iniciar(cuerpo) }) },
}

// Sólo un objeto JSON pequeño; cada operación comprueba sus campos.
const leerPedido = async (req, maximo) => {
  let texto = ''
  for await (const parte of req) {
    texto += parte
    if (texto.length > maximo) throw new ErrorOperacion('Pedido no válido.', 400)
  }
  try {
    const cuerpo = JSON.parse(texto)
    if (!cuerpo || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) throw new Error()
    return cuerpo
  } catch {
    throw new ErrorOperacion('Pedido no válido.', 400)
  }
}

export const crearEjecutor = ({ socketDocker = '/var/run/docker.sock', docker = () => consultarDocker(socketDocker), registro, instalador, distribuidor, respaldos, actualizadorCentral, admision, canal, registrar = console.error } = {}) => createServer(async (req, res) => {
  const responder = (status, cuerpo) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ protocolo: PROTOCOLO, ...cuerpo }))
  }
  const operacion = Object.hasOwn(OPERACIONES, req.url) ? OPERACIONES[req.url] : null
  if (!operacion || req.method !== operacion.metodo) {
    req.resume()
    return responder(operacion ? 405 : 404, { ok: false, error: 'Operación no autorizada' })
  }
  try {
    const cuerpo = operacion.metodo === 'POST' ? await leerPedido(req, operacion.maximo) : (req.resume(), null)
    responder(operacion.status ?? 200, { ok: true, ...(await operacion.ejecutar({ docker, registro, instalador, distribuidor, respaldos, actualizadorCentral, admision, canal, cuerpo })) })
  } catch (error) {
    registrar(`[ejecutor] ${req.url}: ${error.message}`)
    if (error instanceof ErrorOperacion) return responder(error.status, { ok: false, error: error.message })
    if (error instanceof ErrorRegistro) return responder(502, { ok: false, error: error.message })
    responder(503, { ok: false, error: req.url === '/v1/estado' ? 'No se pudo consultar Docker' : 'El ejecutor no pudo completar la operación' })
  }
})

export const escuchar = (servidor, socketPath) => new Promise((resolve, reject) => {
  // Un socket que quedó de una ejecución anterior impide escuchar.
  rmSync(socketPath, { force: true })
  servidor.once('error', reject)
  servidor.listen(socketPath, () => {
    // Sólo el usuario del servicio y su grupo (el que se le agrega a ses-central).
    if (process.platform !== 'win32') chmodSync(socketPath, 0o660)
    resolve()
  })
})

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const socketPath = process.env.SES_EJECUTOR_SOCKET || '/var/lib/ses-ejecutor/ejecutor.sock'
  // Directorio privado: no es el del socket, que ses-central monta.
  const directorioEstado = process.env.SES_EJECUTOR_ESTADO || '/var/lib/ses-ejecutor-estado'
  const registro = crearRegistro({ archivoCredencial: process.env.SES_EJECUTOR_CREDENCIAL || '/etc/ses-ejecutor/ghcr.token' })
  const archivoEnv = process.env.SES_EJECUTOR_ENV || '/srv/ses/.env'
  const cli = crearCli({ directorio: directorioEstado })
  // Un único bloqueo: instalar, distribuir y respaldar no se superponen. Los respaldos guardan su última operación aparte (respaldo.json).
  const bloqueo = { enCurso: false }
  const control = crearControl({ directorioEstado, bloqueo })
  const controlRespaldos = crearControl({ directorioEstado, nombreArchivo: 'respaldo.json', bloqueo })
  // Canal de versiones de este servidor (21.9): «produccion» (predeterminado) o «pruebas».
  const canal = process.env.SES_CANAL_VERSIONES
  const instalador = crearInstalador({ registro, directorioEstado, archivoEnv, cli, descargar: crearDescarga(), control, canal })
  const distribuidor = crearDistribuidor({ control, cli, archivoEnv })
  // Credencial administrativa de PostgreSQL para restaurar (6D.2): archivo del anfitrión, propietario root y grupo del ejecutor, modo 0640. Nunca se expone.
  const respaldos = crearRespaldos({ control: controlRespaldos, cli, archivoEnv, archivoAdmin: process.env.SES_EJECUTOR_PG_ADMIN || '/etc/ses-ejecutor/postgres-admin.url' })
  // Actualización de SES Central (6D.3): última operación aparte (central.json) y el mismo bloqueo. Central se consulta por su puerto local.
  const controlCentral = crearControl({ directorioEstado, nombreArchivo: 'central.json', bloqueo })
  const admision = crearAdmision()
  const puertoCentral = Number.parseInt(leerPuerto(archivoEnv), 10) || 3002
  const actualizadorCentral = crearActualizadorCentral({
    registro, cli, descargar: crearDescarga(), archivoEnv, directorioEstado, control: controlCentral, admision, canal,
    respaldarGlobal: (imagen) => respaldos.respaldarGlobal(imagen), consultarCentral: consultarPuerto(puertoCentral),
  })
  const servidor = crearEjecutor({ registro, instalador, distribuidor, respaldos, actualizadorCentral, admision, canal })
  await escuchar(servidor, socketPath)
  console.log(`Ejecutor de SES escuchando en ${socketPath}`)
  try { console.log(`Canal de versiones: ${leerCanal(canal)}`) } catch (error) { console.error(error.message) }
  for (const senal of ['SIGINT', 'SIGTERM']) process.once(senal, () => servidor.close(() => process.exit(0)))
}
