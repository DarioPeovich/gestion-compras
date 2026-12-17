// Ejecutor restringido de infraestructura de SES (documento 10, sección 21.3, 6A). Corre en el anfitrión como servicio de systemd, sin dependencias.
// Escucha sólo en un socket Unix y admite únicamente las operaciones de OPERACIONES: no recibe parámetros, cuerpos ni comandos.
// En 6A todo es consulta: a Docker sólo se le hace un GET fijo.
import { chmodSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { pathToFileURL } from 'node:url'

export const PROTOCOLO = 1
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

const OPERACIONES = {
  '/v1/estado': async ({ docker }) => ({ servicios: resumirServicios(await docker()) }),
}

export const crearEjecutor = ({ socketDocker = '/var/run/docker.sock', docker = () => consultarDocker(socketDocker), registrar = console.error } = {}) => createServer(async (req, res) => {
  const responder = (status, cuerpo) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ protocolo: PROTOCOLO, ...cuerpo }))
  }
  req.resume()
  const operacion = Object.hasOwn(OPERACIONES, req.url) ? OPERACIONES[req.url] : null
  if (!operacion) return responder(404, { ok: false, error: 'Operación no autorizada' })
  if (req.method !== 'GET') return responder(405, { ok: false, error: 'Operación no autorizada' })
  try {
    responder(200, { ok: true, ...(await operacion({ docker })) })
  } catch (error) {
    registrar(`[ejecutor] ${req.url}: ${error.message}`)
    responder(503, { ok: false, error: 'No se pudo consultar Docker' })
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
  const servidor = crearEjecutor()
  await escuchar(servidor, socketPath)
  console.log(`Ejecutor de SES escuchando en ${socketPath}`)
  for (const senal of ['SIGINT', 'SIGTERM']) process.once(senal, () => servidor.close(() => process.exit(0)))
}
