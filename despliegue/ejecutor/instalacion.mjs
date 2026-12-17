// Instalación de una versión publicada en la instancia PILOTO (documento 10, sección 21.4, 6B). Usa lo mismo que el procedimiento manual:
// descarga por digest, versión en .env, «docker compose up» de esa instancia y distribucionVersiones.mjs para consultar y registrar.
// El destino se decide acá, con lo que dice ses_global: lo que llegue de SES Central sólo elige una versión ya publicada.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, ftruncateSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { dirname, join } from 'node:path'

import { DIGEST_VALIDO, IMAGEN, VERSION_VALIDA } from './ghcr.mjs'

export class ErrorOperacion extends Error {
  constructor(mensaje, status = 409) {
    super(mensaje)
    this.status = status
  }
}

// Docker sin intérprete de comandos, con un entorno mínimo: ninguna variable del servicio se cuela en Compose.
export const crearCli = ({ directorio }) => (argumentos, variables = {}) => new Promise((resolve, reject) => {
  execFile('docker', argumentos, {
    env: { PATH: process.env.PATH, HOME: directorio, DOCKER_CONFIG: directorio, ...variables }, timeout: 10 * 60_000, maxBuffer: 8 * 1024 * 1024,
  }, (error, salida, errores) => {
    if (error) reject(new Error(`docker ${argumentos[0]} falló: ${String(errores || error.message).trim().slice(-400)}`))
    else resolve(salida)
  })
})

export const crearDescarga = ({ socketDocker = '/var/run/docker.sock' } = {}) => (digest, autorizacion) => new Promise((resolve, reject) => {
  const peticion = request({
    socketPath: socketDocker, method: 'POST', headers: { 'x-registry-auth': autorizacion },
    path: `/images/create?fromImage=${encodeURIComponent(IMAGEN)}&tag=${encodeURIComponent(digest)}`,
  }, (respuesta) => {
    let cuerpo = ''
    respuesta.setEncoding('utf8')
    // Docker informa el avance línea por línea; sólo hace falta saber si alguna es un error.
    respuesta.on('data', (parte) => { cuerpo = (cuerpo + parte).slice(-20_000) })
    respuesta.on('end', () => {
      const error = /"error"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(cuerpo)?.[1]
      if (respuesta.statusCode !== 200 || error) reject(new Error(`No se pudo descargar la imagen: ${error ?? `Docker respondió ${respuesta.statusCode}`}`))
      else resolve()
    })
  })
  peticion.setTimeout(10 * 60_000, () => peticion.destroy(new Error('La descarga no avanzó a tiempo')))
  peticion.on('error', reject)
  peticion.end()
})

const lineaDe = (nombre) => new RegExp(`^[ \\t]*${nombre}[ \\t]*=(.*)$`, 'gm')

export const leerVariable = (archivoEnv, nombre) => {
  const lineas = [...readFileSync(archivoEnv, 'utf8').matchAll(lineaDe(nombre))]
  // Con dos definiciones no se sabe cuál corrige Compose: se rechaza antes de tocar nada.
  if (lineas.length > 1) throw new ErrorOperacion(`.env define ${nombre} más de una vez: dejar una sola línea.`)
  return lineas[0]?.[1].trim().replace(/^(['"])(.*)\1$/, '$2') ?? ''
}

// Se escribe sobre el mismo archivo para conservar dueño y permisos, sin vaciarlo antes: no libera espacio que después podría faltar.
const escribirEnElLugar = (archivo, contenido) => {
  const descriptor = openSync(archivo, 'r+')
  try {
    writeFileSync(descriptor, contenido)
    ftruncateSync(descriptor, contenido.length)
    fsyncSync(descriptor)
  } finally {
    closeSync(descriptor)
  }
}

export const crearInstalador = ({
  registro, cli, descargar, archivoEnv, directorioEstado,
  esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), plazoInstanciaMs = 180_000, registrar = console.log, escribir = escribirEnElLugar,
}) => {
  const archivoOperacion = join(directorioEstado, 'operacion.json')
  const copiaEnv = join(directorioEstado, 'env.anterior')
  const directorioProyecto = dirname(archivoEnv)
  let enCurso = false
  let operacion = null

  const guardar = () => {
    writeFileSync(`${archivoOperacion}.tmp`, JSON.stringify(operacion), { mode: 0o600 })
    renameSync(`${archivoOperacion}.tmp`, archivoOperacion)
  }
  try {
    operacion = JSON.parse(readFileSync(archivoOperacion, 'utf8'))
  } catch {
    operacion = null
  }
  // El ejecutor se detuvo a mitad de una operación: se informa; no se reintenta ni se actúa solo.
  if (operacion?.estado === 'EN_CURSO') {
    Object.assign(operacion, {
      estado: 'REQUIERE_INTERVENCION', fin: new Date().toISOString(),
      mensaje: `La instalación se interrumpió en «${operacion.paso}». Revisar la instancia ${operacion.instancia ?? 'PILOTO'}; versión anterior: ${operacion.anterior ?? 'sin cambios'}.${operacion.respaldo ? ` Copia previa de .env: ${operacion.respaldo}.` : ''}`,
    })
    guardar()
  }

  const paso = (texto) => {
    operacion.paso = texto
    operacion.pasos.push({ texto, en: new Date().toISOString() })
    registrar(`[instalación ${operacion.id}] ${texto}`)
    guardar()
  }

  const compose = (argumentos, variables) => cli(['compose', '--project-directory', directorioProyecto, '-f', join(directorioProyecto, 'compose.yaml'), ...argumentos], variables)

  // El script de distribución corre con la imagen de SES Central, que acompaña a ses_global.
  const distribucion = async (imagenCentral, argumentos) => JSON.parse(await compose(
    ['run', '--rm', '--no-deps', '-T', 'mantenimiento', 'node', 'scripts/distribucionVersiones.mjs', ...argumentos],
    { SES_A_VERSION: imagenCentral },
  ))

  const imagenLocal = async (referencia) => {
    try {
      return JSON.parse(await cli(['image', 'inspect', referencia]))[0]
    } catch {
      return null
    }
  }

  const verificarDestino = async (imagenCentral, version) => {
    const { instancias, empresas } = await distribucion(imagenCentral, ['estado'])
    const pilotos = instancias.filter((i) => i.rol === 'PILOTO')
    if (pilotos.length !== 1 || !['A', 'B'].includes(pilotos[0].id)) throw new ErrorOperacion('No se pudo identificar la instancia PILOTO.')
    const [piloto] = pilotos
    if (piloto.empresaPilotoId || piloto.versionAprobada || piloto.pilotoIniciadoEn) throw new ErrorOperacion('Hay una distribución en curso: no se puede instalar hasta terminarla.')
    // Una inactiva de PILOTO no puede reactivarse: SES sólo reactiva en la instancia ESTABLE.
    const activas = empresas.filter((e) => e.instanciaId === piloto.id && e.activa)
    if (activas.length > 0) throw new ErrorOperacion(`La instancia PILOTO ${piloto.id} tiene empresas activas: ${activas.map((e) => e.razonSocial).join(', ')}.`)
    const variable = `SES_${piloto.id}_VERSION`
    const anterior = leerVariable(archivoEnv, variable)
    if (!anterior) throw new ErrorOperacion(`.env no define ${variable}: sin versión anterior no se puede recuperar.`)
    if (anterior === version) throw new ErrorOperacion(`La versión ${version} ya está instalada en ${piloto.id}.`)
    if (!(await imagenLocal(`ses-compras:${anterior}`))) throw new ErrorOperacion(`No está la imagen de la versión anterior (${anterior}): no se podría recuperar.`)
    return { instancia: piloto.id, servicio: `ses-${piloto.id.toLowerCase()}`, variable, anterior }
  }

  const esperarInstancia = async (servicio, version) => {
    const limite = Date.now() + plazoInstanciaMs
    do {
      const id = (await compose(['ps', '-q', '--all', servicio])).trim()
      if (id) {
        const [{ State, Config }] = JSON.parse(await cli(['inspect', id]))
        if (Config.Image !== `ses-compras:${version}`) throw new Error(`${servicio} no quedó con la imagen pedida.`)
        if (['exited', 'dead'].includes(State.Status)) throw new Error(`${servicio} se detuvo al arrancar.`)
        if (State.Health?.Status === 'unhealthy') throw new Error(`${servicio} arrancó con fallas.`)
        if (State.Status === 'running' && State.Health?.Status === 'healthy') return
      }
      await esperar(5_000)
    } while (Date.now() < limite)
    throw new Error(`${servicio} no respondió a tiempo.`)
  }

  // Se relee lo escrito: sin .env completo no se sigue.
  const escribirEnv = (contenido) => {
    escribir(archivoEnv, contenido)
    if (!readFileSync(archivoEnv).equals(contenido)) throw new Error('.env no quedó escrito completo.')
  }

  // Una recuperación sólo vale si la instancia ejecuta la versión anterior y ses_global la tiene registrada.
  const confirmarRecuperacion = async (imagenCentral, instancia, version) => {
    const pedido = ['registrar', '--instancia', instancia]
    const consultar = async () => (await distribucion(imagenCentral, pedido)).instancias?.[0]
    let actual = await consultar()
    if (actual?.version !== version) throw new Error(`La instancia informa «${actual?.version}» en lugar de «${version}».`)
    if (actual.anterior === version) return
    await distribucion(imagenCentral, [...pedido, '--execute'])
    actual = await consultar()
    if (actual?.version !== version || actual.anterior !== version) throw new Error(`No quedó registrada la versión ${version}.`)
  }

  const ejecutar = async () => {
    const { version, digest } = operacion
    let destino = null
    let imagenCentral = null
    let respaldo = null
    let cambiado = false
    try {
      paso('Verificando la versión publicada')
      if (await registro.digestDe(version) !== digest) throw new ErrorOperacion('La versión y el digest pedidos no coinciden con lo publicado: buscar de nuevo.')
      // Sin versión propia, SES Central seguiría a la de A y cambiaría junto con ella.
      imagenCentral = leerVariable(archivoEnv, 'SES_CENTRAL_VERSION')
      if (!imagenCentral) throw new ErrorOperacion('.env debe fijar SES_CENTRAL_VERSION.')

      paso('Verificando el destino')
      destino = await verificarDestino(imagenCentral, version)
      Object.assign(operacion, { instancia: destino.instancia, anterior: destino.anterior })

      paso('Descargando la imagen')
      await descargar(digest, registro.autorizacionDocker())

      paso('Comprobando la identidad de la imagen')
      const referencia = `${IMAGEN}@${digest}`
      const imagen = await imagenLocal(referencia)
      const etiquetas = imagen?.Config?.Labels ?? {}
      if (!imagen?.RepoDigests?.includes(referencia) || imagen.Os !== 'linux' || imagen.Architecture !== 'amd64' || etiquetas['org.opencontainers.image.version'] !== version) {
        throw new ErrorOperacion('La imagen descargada no corresponde a la versión pedida.')
      }
      // Cambiar adónde apunta un nombre ya usado alteraría la próxima recreación de quien lo usa.
      const previa = await imagenLocal(`ses-compras:${version}`)
      if (previa && previa.Id !== imagen.Id) throw new ErrorOperacion(`Ya existe otra imagen local llamada ses-compras:${version}.`)
      await cli(['tag', referencia, `ses-compras:${version}`])
      const interna = JSON.parse(await cli(['run', '--rm', '--network', 'none', '--entrypoint', 'cat', `ses-compras:${version}`, '/app/VERSION.json']))
      if (interna.version !== version || interna.sinCommit !== false || interna.commit !== etiquetas['org.opencontainers.image.revision']) {
        throw new ErrorOperacion('VERSION.json no corresponde a la versión pedida.')
      }

      // La descarga puede demorar: se vuelve a comprobar justo antes de cambiar.
      paso('Instalando en PILOTO')
      const vigente = await verificarDestino(imagenCentral, version)
      if (vigente.instancia !== destino.instancia || vigente.anterior !== destino.anterior) throw new ErrorOperacion('El destino cambió durante la descarga.')
      // Copia previa, íntegra y privada (.env contiene contraseñas): de ella se repone si algo falla.
      respaldo = readFileSync(archivoEnv)
      writeFileSync(copiaEnv, respaldo, { mode: 0o600, flush: true })
      operacion.respaldo = copiaEnv
      guardar()
      cambiado = true
      escribirEnv(Buffer.from(respaldo.toString('utf8').replace(lineaDe(destino.variable), `${destino.variable}=${version}`)))
      await compose(['up', '-d', '--no-deps', destino.servicio])

      paso('Esperando que la instancia responda')
      await esperarInstancia(destino.servicio, version)

      paso('Verificando y registrando la versión')
      const registrarPiloto = ['registrar', '--instancia', destino.instancia]
      const plan = await distribucion(imagenCentral, registrarPiloto)
      if (plan.instancias?.[0]?.version !== version) throw new Error(`La instancia informa «${plan.instancias?.[0]?.version}» en lugar de «${version}».`)
      await distribucion(imagenCentral, [...registrarPiloto, '--execute'])

      Object.assign(operacion, { estado: 'COMPLETADA', mensaje: `Versión ${version} instalada y registrada en la instancia ${destino.instancia}.` })
    } catch (error) {
      const causa = error.message
      if (!cambiado) {
        Object.assign(operacion, { estado: 'FALLIDA', mensaje: `${causa} No se modificó ninguna instancia.` })
      } else {
        try {
          // El archivo actual puede estar dañado: se repone entero, sin leerlo. Antes de anotar el avance, que también escribe en disco.
          escribirEnv(respaldo)
          paso('Recuperando la versión anterior')
          await compose(['up', '-d', '--no-deps', destino.servicio])
          await esperarInstancia(destino.servicio, destino.anterior)
          await confirmarRecuperacion(imagenCentral, destino.instancia, destino.anterior)
          Object.assign(operacion, { estado: 'FALLIDA', mensaje: `${causa} Se recuperó la versión anterior (${destino.anterior}) en ${destino.instancia}.` })
        } catch (fallo) {
          Object.assign(operacion, {
            estado: 'REQUIERE_INTERVENCION',
            mensaje: `${causa} Además falló la recuperación: ${fallo.message} Revisar ${destino.variable} (anterior: ${destino.anterior}), el servicio ${destino.servicio} y la versión registrada. Copia previa de .env: ${copiaEnv}.`,
          })
        }
      }
    } finally {
      operacion.fin = new Date().toISOString()
      registrar(`[instalación ${operacion.id}] ${operacion.estado}: ${operacion.mensaje}`)
      guardar()
    }
  }

  return {
    consultar: () => operacion,
    // Responde enseguida: la instalación sigue en el servidor aunque se corte el navegador.
    iniciar({ version, digest } = {}) {
      if (typeof version !== 'string' || !VERSION_VALIDA.test(version) || typeof digest !== 'string' || !DIGEST_VALIDO.test(digest)) {
        throw new ErrorOperacion('Versión o digest no válidos.', 400)
      }
      if (enCurso) throw new ErrorOperacion('Ya hay una instalación en curso.')
      operacion = { id: randomUUID(), estado: 'EN_CURSO', version, digest, instancia: null, anterior: null, paso: null, pasos: [], mensaje: null, inicio: new Date().toISOString(), fin: null }
      guardar()
      enCurso = true
      const iniciada = structuredClone(operacion)
      this.terminada = ejecutar()
        .catch((error) => registrar(`[instalación ${operacion.id}] no se pudo guardar el resultado: ${error.message}`))
        .finally(() => { enCurso = false })
      return iniciada
    },
    terminada: Promise.resolve(),
  }
}
