// Experimento AISLADO (Paso 2): evalúa automáticamente las reglas que generó la IA, sin editarlas. Las ejecuta sobre
// la factura de origen (la que vio la IA), la de destino (no vista) y variantes sintéticas, y las compara con las
// referencias. Sólo lectura: no llama a OpenAI ni usa la base, y comprueba que los archivos leídos no cambien.
//
//   node evaluarReglasIaLaboratorioIa.mjs --respuesta <respuesta.json> --origen-ejecucion <ejecucion.json>
//        [--destino-ejecucion <ejecucion.json>] [--referencias <referencias.json>]
//        [--referencias-adicionales <variantes.json>] [--instrucciones <versión>] [--salida informe.md]
//
// --respuesta acepta el JSON de la IA o el archivo que escribe consultarReglasIaLaboratorioIa.mjs ({ json }).
// La versión de instrucciones (que elige el esquema de la validación) sale de --instrucciones o de las huellas de ese
// archivo; si no hay ninguna, se usa la vigente.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { documentosEvaluacion, evaluarRespuestaReglasIa, informeEvaluacionReglasIa } from './evaluacionReglasIaLaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaRespuesta = opcion('--respuesta')
const rutaOrigen = opcion('--origen-ejecucion')
const rutaDestino = opcion('--destino-ejecucion')
const rutaReferencias = opcion('--referencias')
  ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/laboratorioIaReferenciasReglasIaLincoln.json')
const rutaAdicionales = opcion('--referencias-adicionales')
const instrucciones = opcion('--instrucciones')
const salida = opcion('--salida')
if (rutaRespuesta == null || rutaOrigen == null) {
  console.error('Uso: node evaluarReglasIaLaboratorioIa.mjs --respuesta <respuesta.json> --origen-ejecucion <ejecucion.json> [--destino-ejecucion <ejecucion.json>] [--referencias <referencias.json>] [--referencias-adicionales <variantes.json>] [--instrucciones <versión>] [--salida informe.md]')
  process.exit(2)
}
const entradas = [rutaRespuesta, rutaOrigen, rutaDestino, rutaReferencias, rutaAdicionales].filter(Boolean)
if (salida != null && entradas.some((ruta) => path.resolve(ruta) === path.resolve(salida))) throw new Error('--salida no puede ser un archivo de entrada')

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const hashes = new Map()
const leerJson = async (ruta) => {
  const bytes = await readFile(ruta)
  hashes.set(ruta, sha256(bytes))
  return JSON.parse(bytes.toString('utf8'))
}
const archivoRespuesta = await leerJson(rutaRespuesta)
const respuesta = Object.hasOwn(archivoRespuesta, 'json') && Object.hasOwn(archivoRespuesta, 'texto') ? archivoRespuesta.json : archivoRespuesta
const origen = await leerJson(rutaOrigen)
const destino = rutaDestino == null ? null : await leerJson(rutaDestino)
const referencias = await leerJson(rutaReferencias)
const adicionales = rutaAdicionales == null ? null : await leerJson(rutaAdicionales)

const evaluacion = evaluarRespuestaReglasIa({
  respuesta,
  documentos: documentosEvaluacion({ referencias, entradaOrigen: origen.entrada, entradaDestino: destino?.entrada ?? null, variantesAdicionales: adicionales?.variantes ?? [] }),
  versionInstrucciones: instrucciones ?? archivoRespuesta.huellas?.instrucciones ?? undefined,
})
for (const [ruta, hash] of hashes) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`El archivo ${path.basename(ruta)} cambió durante la evaluación`)
}
const informe = informeEvaluacionReglasIa(evaluacion, { respuesta: path.basename(rutaRespuesta) })
if (salida != null) await writeFile(salida, informe)
process.stdout.write(informe)
