// Experimento AISLADO: aplica los criterios congelados del experimento 4 a una respuesta de reglas IA, sobre los seis
// conjuntos congelados (referencias de los experimentos 2 y 3). Sólo lectura: no llama a OpenAI ni usa la base, y
// comprueba que los archivos leídos no cambien.
//
//   node aplicarCriteriosExperimento4ReglasIa.mjs --respuesta <respuesta.json> --origen-ejecucion <ejecucion.json>
//        --destino-ejecucion <ejecucion.json> [--instrucciones <versión>] [--salida criterios.json] [--revision revision.md]
//
// La versión de instrucciones (que elige el esquema de la validación) sale de --instrucciones o de las huellas del
// archivo de respuesta (LABORATORIO_IA_PROMPT_REGLAS_5 usa el esquema _5). --revision escribe la hoja de revisión manual
// informativa, que no altera el resultado.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { aplicarCriteriosExperimento4, evaluarParaExperimento4, HUELLAS_REFERENCIAS_EXPERIMENTO_4, plantillaRevisionManual } from './criteriosExperimento4ReglasIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaRespuesta = opcion('--respuesta')
const rutaOrigen = opcion('--origen-ejecucion')
const rutaDestino = opcion('--destino-ejecucion')
const salida = opcion('--salida')
const revision = opcion('--revision')
if (rutaRespuesta == null || rutaOrigen == null || rutaDestino == null) {
  console.error('Uso: node aplicarCriteriosExperimento4ReglasIa.mjs --respuesta <respuesta.json> --origen-ejecucion <ejecucion.json> --destino-ejecucion <ejecucion.json> [--instrucciones <versión>] [--salida criterios.json] [--revision revision.md]')
  process.exit(2)
}
const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures')
const rutaReferencias = path.join(FIXTURES, 'laboratorioIaReferenciasReglasIaLincoln.json')
const rutaAdicionales = path.join(FIXTURES, 'laboratorioIaReferenciasReglasIaLincolnExperimento3.json')
const entradas = [rutaRespuesta, rutaOrigen, rutaDestino, rutaReferencias, rutaAdicionales]
for (const destino of [salida, revision].filter(Boolean)) {
  if (entradas.some((ruta) => path.resolve(ruta) === path.resolve(destino))) throw new Error('Una salida no puede ser un archivo de entrada')
}

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const hashes = new Map()
const leerJson = async (ruta) => {
  const bytes = await readFile(ruta)
  hashes.set(ruta, sha256(bytes))
  return JSON.parse(bytes.toString('utf8'))
}
const archivoRespuesta = await leerJson(rutaRespuesta)
const respuesta = Object.hasOwn(archivoRespuesta, 'json') && Object.hasOwn(archivoRespuesta, 'texto') ? archivoRespuesta.json : archivoRespuesta
const versionInstrucciones = opcion('--instrucciones') ?? archivoRespuesta.huellas?.instrucciones ?? undefined
const referencias = await leerJson(rutaReferencias)
const adicionales = await leerJson(rutaAdicionales)
// Los conjuntos deben ser los congelados (huella del JSON, independiente de los finales de línea).
if (sha256(JSON.stringify(referencias)) !== HUELLAS_REFERENCIAS_EXPERIMENTO_4.experimento2) throw new Error('Las referencias de los experimentos 1 y 2 no son las congeladas')
if (sha256(JSON.stringify(adicionales)) !== HUELLAS_REFERENCIAS_EXPERIMENTO_4.experimento3) throw new Error('Las referencias del experimento 3 no son las congeladas')

const evaluacion = evaluarParaExperimento4({
  respuesta,
  versionInstrucciones,
  referencias,
  variantesAdicionales: adicionales.variantes,
  entradaOrigen: (await leerJson(rutaOrigen)).entrada,
  entradaDestino: (await leerJson(rutaDestino)).entrada,
})
const criterios = aplicarCriteriosExperimento4(evaluacion)
for (const [ruta, hash] of hashes) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`El archivo ${path.basename(ruta)} cambió durante la evaluación`)
}
const informe = { respuesta: path.basename(rutaRespuesta), respuestaSha256: hashes.get(rutaRespuesta), versionInstrucciones: versionInstrucciones ?? null, ...criterios }
if (salida != null) await writeFile(salida, `${JSON.stringify(informe, null, 1)}\n`)
if (revision != null) await writeFile(revision, plantillaRevisionManual({ respuesta, criterios, nombre: path.basename(rutaRespuesta) }))
console.log(JSON.stringify({ respuesta: informe.respuesta, versionInstrucciones: informe.versionInstrucciones, resultado: criterios.resultado, cumple: criterios.cumple, fracaso: Object.fromEntries(Object.entries(criterios.fracaso).map(([clave, valor]) => [clave, Array.isArray(valor) ? valor.length : valor])) }, null, 1))
