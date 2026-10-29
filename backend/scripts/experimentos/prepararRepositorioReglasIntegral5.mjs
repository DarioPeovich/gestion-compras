import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { construirRepositorioReglasIntegral5 } from './reutilizacionReglasIntegral5.js'

// Construye el repositorio local de candidatas a partir de la evidencia real ya conservada. No llama a la IA, no toca
// bases de datos y escribe una única salida con creación exclusiva. La salida debe quedar fuera del repositorio Git.

const aqui = path.dirname(fileURLToPath(import.meta.url))
const raizRepositorio = path.resolve(aqui, '..', '..', '..')
const hogar = process.env.USERPROFILE ?? process.env.HOME
if (!hogar) throw new Error('No se pudo resolver el directorio del usuario')

const origenPorOmision = path.join(hogar, '.ses-compras', 'experimentos')
const valoresPorOmision = {
  entrada: path.join(origenPorOmision, 'integral-5-preparacion-3', 'entrada-integral-5.json'),
  respuesta: path.join(origenPorOmision, 'integral-5-ejecucion-1', 'respuesta-integral-5-1.json'),
  evaluacion: path.join(origenPorOmision, 'integral-5-ejecucion-1', 'evaluacion-integral-5-1.json'),
  sumas: path.join(origenPorOmision, 'integral-5-ejecucion-1', 'SHA256SUMS'),
  salida: path.join(origenPorOmision, 'integral-5-reutilizacion-1', 'repositorio-reglas-integral-5.json'),
}

const opciones = { ...valoresPorOmision }
const argumentos = process.argv.slice(2)
for (let indice = 0; indice < argumentos.length; indice += 2) {
  const bandera = argumentos[indice]
  const valor = argumentos[indice + 1]
  const clave = { '--entrada': 'entrada', '--respuesta': 'respuesta', '--evaluacion': 'evaluacion', '--sumas': 'sumas', '--salida': 'salida' }[bandera]
  if (clave == null || valor == null) throw new Error(`Argumento inválido: ${bandera ?? '(vacío)'}`)
  opciones[clave] = path.resolve(valor)
}

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')
const fueraDelRepositorio = (ruta) => {
  const relativa = path.relative(raizRepositorio, path.resolve(ruta))
  return relativa.startsWith(`..${path.sep}`) || relativa === '..' || path.isAbsolute(relativa)
}
if (!fueraDelRepositorio(opciones.salida)) throw new Error('La evidencia experimental debe guardarse fuera del repositorio Git')
if (path.resolve(opciones.salida).toLowerCase() === path.resolve(opciones.respuesta).toLowerCase()) throw new Error('La salida no puede sustituir la respuesta histórica')

const [entradaTexto, respuestaBuffer, evaluacionTexto, sumasTexto] = await Promise.all([
  readFile(opciones.entrada, 'utf8'),
  readFile(opciones.respuesta),
  readFile(opciones.evaluacion, 'utf8'),
  readFile(opciones.sumas, 'utf8'),
])
const nombreRespuesta = path.basename(opciones.respuesta)
const sumaRegistrada = sumasTexto.split(/\r?\n/).map((linea) => linea.trim().split(/\s+\*?/)).find(([, nombre]) => nombre === nombreRespuesta)?.[0]?.toLowerCase()
const sumaActual = sha256(respuestaBuffer)
if (sumaRegistrada == null || sumaRegistrada !== sumaActual) throw new Error('La respuesta histórica no coincide con SHA256SUMS')

const sobreRespuesta = JSON.parse(respuestaBuffer.toString('utf8'))
const repositorio = construirRepositorioReglasIntegral5({
  entrada: JSON.parse(entradaTexto),
  respuesta: sobreRespuesta.json,
  evaluacion: JSON.parse(evaluacionTexto),
  evidencia: { respuestaId: sobreRespuesta.respuestaId, huellaArchivoRespuesta: sumaActual },
})

const directorio = path.dirname(opciones.salida)
await mkdir(directorio, { recursive: true })
await access(directorio, constants.W_OK)
await writeFile(opciones.salida, `${JSON.stringify(repositorio, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })

const porMagnitud = Object.fromEntries([...new Set(repositorio.reglas.map(({ magnitud }) => magnitud))].sort().map((magnitud) => [magnitud, repositorio.reglas.filter((regla) => regla.magnitud === magnitud).length]))
console.log(`Repositorio escrito en ${opciones.salida}`)
console.log(`Huella: ${repositorio.huella}`)
console.log(`Instancias históricas: ${repositorio.instanciasHistoricasIncluidas}; reglas candidatas: ${repositorio.reglas.length}`)
console.log(`Por magnitud: ${JSON.stringify(porMagnitud)}`)
console.log('Estado: candidatas verificadas sobre la factura original, no confirmadas y no habilitadas para producción')
