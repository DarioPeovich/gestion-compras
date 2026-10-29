// Experimento AISLADO INTEGRAL_4: evalúa la respuesta (fórmulas y condiciones JavaScript) sobre la factura original. Lee
// la ejecución original (para la entrada) y la respuesta, sólo lectura; escribe un informe separado y comprueba al final
// que ninguna cambió. No consulta a OpenAI.
//
//   node evaluarIntegral4LaboratorioIa.mjs --ejecucion <ejecucion.json> --respuesta <respuesta.json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>
//
// <respuesta.json> es el archivo que escribe consultarIntegral4LaboratorioIa.mjs (usa su campo json). Las salidas quedan
// fuera del repositorio y no se sobrescriben.
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { rutaFueraDelRepositorio } from './consultaCondicionesDerivaciones.js'
import { evaluarRespuestaIntegral4, informeIntegral4 } from './evaluacionIntegral4LaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const rutaRespuesta = opcion('--respuesta')
const salidaJson = opcion('--salida-json')
const salidaInforme = opcion('--salida-informe')
if ([rutaEjecucion, rutaRespuesta, salidaJson, salidaInforme].includes(null)) {
  console.error('Uso: node evaluarIntegral4LaboratorioIa.mjs --ejecucion <ejecucion.json> --respuesta <respuesta.json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>')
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
const evaluacion = evaluarRespuestaIntegral4({ entrada: ejecucion.json.entrada, respuesta: archivoRespuesta.json.json ?? null })
const informe = informeIntegral4(evaluacion, { respuesta: path.basename(rutaRespuesta) })
await writeFile(salidaJson, JSON.stringify({ ejecucionSha256: ejecucion.hash, respuestaSha256: archivoRespuesta.hash, ...evaluacion }, null, 2), { flag: 'wx' })
await writeFile(salidaInforme, informe, { flag: 'wx' })
for (const [ruta, { hash }] of [[rutaEjecucion, ejecucion], [rutaRespuesta, archivoRespuesta]]) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`${ruta} cambió durante la evaluación`)
}
console.log(informe)
