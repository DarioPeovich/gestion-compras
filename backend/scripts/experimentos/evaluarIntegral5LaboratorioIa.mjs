// Experimento AISLADO INTEGRAL_5: evalúa la respuesta (fórmulas, condiciones JavaScript y presentación confirmada) sobre la
// entrada que efectivamente se envió. Lee la solicitud preparada (de la que recupera esa entrada) y la respuesta, sólo
// lectura; escribe un informe separado y comprueba al final que ninguna cambió. No consulta a OpenAI ni a la base de datos.
//
//   node evaluarIntegral5LaboratorioIa.mjs --solicitud <solicitud-integral-5-1.json> --respuesta <respuesta.json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>
//
// <respuesta.json> es el archivo que escriba la consulta de INTEGRAL_5 (se usa su campo json). Las salidas quedan fuera del
// repositorio y no se sobrescriben.
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { aplicarCriteriosIntegral5, informeCriteriosIntegral5 } from './criteriosIntegral5LaboratorioIa.js'
import { evaluarRespuestaIntegral5, informeIntegral5 } from './evaluacionIntegral5LaboratorioIa.js'
import { esRutaFueraDelRepositorio, extraerEntradaEnviada } from './preparacionIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const [rutaSolicitud, rutaRespuesta, salidaJson, salidaInforme] = ['--solicitud', '--respuesta', '--salida-json', '--salida-informe'].map(opcion)
if ([rutaSolicitud, rutaRespuesta, salidaJson, salidaInforme].includes(null)) {
  console.error('Uso: node evaluarIntegral5LaboratorioIa.mjs --solicitud <json> --respuesta <json> --salida-json <evaluacion.json> --salida-informe <evaluacion.md>')
  process.exit(2)
}
const repositorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const existe = async (ruta) => access(ruta).then(() => true, () => false)
for (const salida of [salidaJson, salidaInforme]) {
  if ([rutaSolicitud, rutaRespuesta].some((origen) => path.resolve(origen) === path.resolve(salida))) throw new Error('Una salida no puede ser una evidencia de origen')
  if (!esRutaFueraDelRepositorio(salida, repositorio)) throw new Error(`${salida} está dentro del repositorio: la evidencia se guarda fuera`)
  if (await existe(salida)) throw new Error(`${salida} ya existe: no se sobrescribe`)
}
if (path.resolve(salidaJson) === path.resolve(salidaInforme)) throw new Error('Las dos salidas deben ser distintas')
const leer = async (ruta) => {
  const bytes = await readFile(ruta)
  return { hash: sha256(bytes), json: JSON.parse(bytes.toString('utf8')) }
}
const solicitud = await leer(rutaSolicitud)
const archivoRespuesta = await leer(rutaRespuesta)
const evaluacion = evaluarRespuestaIntegral5({ entrada: extraerEntradaEnviada(solicitud.json), respuesta: archivoRespuesta.json.json ?? null })
// Criterios de éxito congelados antes de consultar (criteriosIntegral5LaboratorioIa.js): sólo informan, no corrigen.
const criterios = aplicarCriteriosIntegral5({ evaluacion })
const informe = `${informeIntegral5(evaluacion, { respuesta: path.basename(rutaRespuesta) })}
${informeCriteriosIntegral5(criterios)}`
await writeFile(salidaJson, JSON.stringify({ solicitudSha256: solicitud.hash, respuestaSha256: archivoRespuesta.hash, ...evaluacion, criterios }, null, 2), { flag: 'wx' })
await writeFile(salidaInforme, informe, { flag: 'wx' })
for (const [ruta, { hash }] of [[rutaSolicitud, solicitud], [rutaRespuesta, archivoRespuesta]]) {
  if (sha256(await readFile(ruta)) !== hash) throw new Error(`${ruta} cambió durante la evaluación`)
}
console.log(informe)
