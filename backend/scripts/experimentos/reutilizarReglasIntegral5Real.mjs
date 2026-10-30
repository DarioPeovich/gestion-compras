// Laboratorio IA — INTEGRAL_5: ejecuta las reglas candidatas del repositorio sobre otra factura real del mismo proveedor.
// No llama a la IA, a PostgreSQL ni a HFSQL, y no modifica ningún archivo de entrada: sólo escribe el informe JSON nuevo
// (creación exclusiva, fuera del repositorio Git). La autorización experimental vale para la ejecución indicada y no se guarda.
//
//   node reutilizarReglasIntegral5Real.mjs --ejecucion <ejecucion.json> --ejecucion-sha256 <huella> \
//        --matching <matching-presentaciones.json> --repositorio <repositorio-reglas-integral-5.json> \
//        --autorizar-experimental <huella de la misma ejecucion> --reglas-autorizadas 8 --salida <informe.json nuevo>
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { esRutaFueraDelRepositorio } from './preparacionIntegral5.js'
import { ejecutarReutilizacionExperimental, escribirInformeVerificado } from './reutilizacionRealIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const [rutaEjecucion, huellaDeclarada, rutaMatching, rutaRepositorio, huellaAutorizada, reglasAutorizadas, salida] =
  ['--ejecucion', '--ejecucion-sha256', '--matching', '--repositorio', '--autorizar-experimental', '--reglas-autorizadas', '--salida'].map(opcion)
if ([rutaEjecucion, huellaDeclarada, rutaMatching, rutaRepositorio, huellaAutorizada, reglasAutorizadas, salida].some((valor) => valor == null)) {
  console.error('Uso: node reutilizarReglasIntegral5Real.mjs --ejecucion <json> --ejecucion-sha256 <huella> --matching <json> --repositorio <json> --autorizar-experimental <huella> --reglas-autorizadas <n> --salida <informe.json nuevo>')
  process.exit(2)
}
const raizRepositorio = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
if (!esRutaFueraDelRepositorio(salida, raizRepositorio)) throw new Error('El informe debe guardarse fuera del repositorio Git')
const entradas = [rutaEjecucion, rutaMatching, rutaRepositorio].map((ruta) => path.resolve(ruta).toLowerCase())
if (entradas.includes(path.resolve(salida).toLowerCase())) throw new Error('El informe no puede sustituir un archivo de entrada')

const leer = async (ruta) => readFile(ruta)
const [bytesEjecucion, bytesMatching, bytesRepositorio] = await Promise.all([leer(rutaEjecucion), leer(rutaMatching), leer(rutaRepositorio)])
const huellasAntes = [bytesEjecucion, bytesMatching, bytesRepositorio].map(sha256)

const informe = ejecutarReutilizacionExperimental({
  bytesEjecucion,
  ejecucionSha256Declarada: huellaDeclarada,
  guardadoMatching: JSON.parse(bytesMatching.toString('utf8')),
  repositorio: JSON.parse(bytesRepositorio.toString('utf8')),
  autorizacion: { ejecucionSha256: String(huellaAutorizada).trim().toLowerCase(), cantidadReglas: Number(reglasAutorizadas) },
})
informe.archivosDeEntrada = [
  { rol: 'ejecucion', ruta: path.resolve(rutaEjecucion), sha256: huellasAntes[0] },
  { rol: 'matching-presentaciones', ruta: path.resolve(rutaMatching), sha256: huellasAntes[1] },
  { rol: 'repositorio-reglas', ruta: path.resolve(rutaRepositorio), sha256: huellasAntes[2] },
]
await escribirInformeVerificado({
  informe,
  salida: path.resolve(salida),
  entradas: informe.archivosDeEntrada.map(({ ruta, sha256: huella }) => ({ ruta, sha256: huella })),
})

const { resumen } = informe
console.log(`Informe escrito en ${path.resolve(salida)}`)
console.log(`Renglones: ${resumen.renglones} (aplicados ${resumen.renglonesAplicados}, pendientes ${resumen.renglonesPendientes}, contradicciones ${resumen.renglonesConContradiccion})`)
console.log(`Reglas ejercitadas: ${resumen.reglasEjercitadas} de ${resumen.reglasTotales} (aplicadas alguna vez: ${resumen.reglasAplicadasAlgunaVez})`)
console.log('Estado de las reglas: sin cambios (candidatas, no confirmadas). Archivos de entrada intactos.')
