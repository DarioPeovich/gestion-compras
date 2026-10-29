// Experimento AISLADO (Paso 2 de INTEGRAL_3): evalúa una respuesta de condiciones ejecutables sobre la factura de origen.
// Lee la ejecución guardada y la respuesta (sólo lectura), escribe un informe separado y comprueba al final que ninguna
// de las dos cambió. No consulta a OpenAI.
//
//   node evaluarCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> --huella-catalogo <sha256> --respuesta <respuesta.json> \
//        --salida-json <evaluacion.json> --salida-informe <evaluacion.md>
//
// <respuesta.json> es el archivo que escribe consultarCondicionesDerivacionesLaboratorioIa.mjs (usa su campo json). Las
// salidas contienen datos de una factura real: deben quedar fuera del repositorio y no se sobrescriben.
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { extraerCatalogoDerivaciones, sha256 } from './catalogoDerivacionesIntegral3.js'
import { rutaFueraDelRepositorio } from './consultaCondicionesDerivaciones.js'
import { evaluarRespuestaCondiciones, informeEvaluacionCondiciones } from './evaluacionCondicionesDerivaciones.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const huellaCongelada = opcion('--huella-catalogo')
const rutaRespuesta = opcion('--respuesta')
const salidaJson = opcion('--salida-json')
const salidaInforme = opcion('--salida-informe')
if ([rutaEjecucion, huellaCongelada, rutaRespuesta, salidaJson, salidaInforme].includes(null)) {
  console.error('Uso: node evaluarCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> --huella-catalogo <sha256> --respuesta <respuesta.json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>')
  process.exit(2)
}
const repositorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const existe = async (ruta) => access(ruta).then(() => true, () => false)
for (const salida of [salidaJson, salidaInforme]) {
  if ([rutaEjecucion, rutaRespuesta].some((origen) => path.resolve(origen) === path.resolve(salida))) throw new Error('Una salida no puede ser una evidencia de origen')
  if (!rutaFueraDelRepositorio(salida, repositorio)) throw new Error(`${salida} está dentro del repositorio: la evidencia se guarda fuera`)
  if (await existe(salida)) throw new Error(`${salida} ya existe: no se sobrescribe`)
}

const leer = async (ruta) => {
  const bytes = await readFile(ruta)
  return { hash: sha256(bytes), json: JSON.parse(bytes.toString('utf8')) }
}
const ejecucion = await leer(rutaEjecucion)
const archivoRespuesta = await leer(rutaRespuesta)
const respuestaOriginal = ejecucion.json.respuestaOriginal?.json
const extraido = extraerCatalogoDerivaciones(respuestaOriginal)
if (!extraido.valido) throw new Error(`No se pudo extraer el catálogo: ${extraido.errores.join('; ')}`)

const evaluacion = evaluarRespuestaCondiciones({
  catalogo: extraido.catalogo,
  respuestaOriginal,
  huellaCongelada,
  entrada: ejecucion.json.entrada,
  respuesta: archivoRespuesta.json.json ?? null,
})
const informe = informeEvaluacionCondiciones(evaluacion, { respuesta: path.basename(rutaRespuesta) })
await writeFile(salidaJson, JSON.stringify({ ejecucionSha256: ejecucion.hash, respuestaSha256: archivoRespuesta.hash, ...evaluacion }, null, 2), { flag: 'wx' })
await writeFile(salidaInforme, informe, { flag: 'wx' })
for (const [ruta, { hash }] of [[rutaEjecucion, ejecucion], [rutaRespuesta, archivoRespuesta]]) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`${ruta} cambió durante la evaluación`)
}
console.log(informe)
