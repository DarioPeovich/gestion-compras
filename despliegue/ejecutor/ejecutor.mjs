// Ejecutor restringido de infraestructura de SES (documento 10, secciones 21.3 y 21.4). Corre en el anfitrión como servicio de systemd, sin dependencias.
// Escucha sólo en un socket Unix y admite únicamente las operaciones de OPERACIONES: no recibe comandos. La única que modifica algo instala una
// versión publicada en la instancia PILOTO y sólo acepta {version, digest}; el resto son consultas sin parámetros.
import { chmodSync, rmSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { pathToFileURL } from 'node:url'

import { crearRegistro, ErrorRegistro } from './ghcr.mjs'
import { crearCli, crearDescarga, crearInstalador, ErrorOperacion } from './instalacion.mjs'

export const PROTOCOLO = 2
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
  '/v1/estado': { metodo: 'GET', ejecutar: async ({ docker }) => ({ servicios: resumirServicios(await docker()) }) },
  '/v1/versiones': { metodo: 'GET', ejecutar: async ({ registro }) => ({ versiones: await registro.listar() }) },
  '/v1/operacion': { metodo: 'GET', ejecutar: async ({ instalador }) => ({ operacion: instalador.consultar() }) },
  '/v1/instalar': { metodo: 'POST', status: 202, ejecutar: async ({ instalador, cuerpo }) => ({ operacion: instalador.iniciar(cuerpo) }) },
}

// El único cuerpo admitido: un JSON pequeño con exactamente «version» y «digest».
const leerPedido = async (req) => {
  let texto = ''
  for await (const parte of req) {
    texto += parte
    if (texto.length > 1024) throw new ErrorOperacion('Pedido no válido.', 400)
  }
  try {
    const cuerpo = JSON.parse(texto)
    if (Object.keys(cuerpo).sort().join() !== 'digest,version') throw new Error()
    return cuerpo
  } catch {
    throw new ErrorOperacion('Pedido no válido.', 400)
  }
}

export const crearEjecutor = ({ socketDocker = '/var/run/docker.sock', docker = () => consultarDocker(socketDocker), registro, instalador, registrar = console.error } = {}) => createServer(async (req, res) => {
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
    const cuerpo = operacion.metodo === 'POST' ? await leerPedido(req) : (req.resume(), null)
    responder(operacion.status ?? 200, { ok: true, ...(await operacion.ejecutar({ docker, registro, instalador, cuerpo })) })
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
  const instalador = crearInstalador({
    registro, directorioEstado, archivoEnv: process.env.SES_EJECUTOR_ENV || '/srv/ses/.env',
    cli: crearCli({ directorio: directorioEstado }), descargar: crearDescarga(),
  })
  const servidor = crearEjecutor({ registro, instalador })
  await escuchar(servidor, socketPath)
  console.log(`Ejecutor de SES escuchando en ${socketPath}`)
  for (const senal of ['SIGINT', 'SIGTERM']) process.once(senal, () => servidor.close(() => process.exit(0)))
}
