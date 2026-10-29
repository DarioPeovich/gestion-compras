// Laboratorio IA — INTEGRAL_5: abre la pantalla local para confirmar, por artículo, la correspondencia con SES y la
// presentación (UNIDAD / PACK y unidades por pack). No llama a OpenAI, a PostgreSQL ni a HFSQL, ni modifica la ejecución
// original ni la evidencia de INTEGRAL_4: sólo lee la ejecución y escribe el JSON de confirmaciones.
//
//   node abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud-integral-4-1.json> \
//        [--archivo <matching-presentaciones.json>] [--puerto 4175]
//
// La solicitud de INTEGRAL_4 registra la huella de la ejecución que recibió la IA: se comprueba que sea la misma.
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  construirRenglonesDocumentales, crearManejadorMatching, identificarDocumento, leerGuardado, sha256,
} from './matchingPresentacionesIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const rutaSolicitud = opcion('--solicitud-integral4')
const puerto = Number(opcion('--puerto') ?? 4175)
if (rutaEjecucion == null || rutaSolicitud == null || !Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
  console.error('Uso: node abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud.json> [--archivo <json>] [--puerto <1024-65535>]')
  process.exit(2)
}
const archivo = path.resolve(opcion('--archivo') ?? path.join(homedir(), '.ses-compras', 'experimentos', 'integral-5-presentaciones', 'matching-presentaciones.json'))

const bytesEjecucion = await readFile(rutaEjecucion)
const hashEjecucion = sha256(bytesEjecucion)
const solicitud = JSON.parse(await readFile(rutaSolicitud, 'utf8'))
if (solicitud.ejecucionSha256 !== hashEjecucion) throw new Error('La ejecución indicada no es la que recibió INTEGRAL_4 (la huella no coincide)')
const registro = JSON.parse(bytesEjecucion.toString('utf8'))

const renglones = construirRenglonesDocumentales(registro)
const documento = identificarDocumento(registro, hashEjecucion)
await leerGuardado(archivo, documento) // falla antes de abrir si el archivo existente es de otro documento o está dañado
const pagina = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'recursos-laboratorio-ia', 'matching-presentaciones-integral-5.html'), 'utf8')

const servidor = http.createServer(crearManejadorMatching({ renglones, documento, archivo, pagina }))
servidor.listen(puerto, '127.0.0.1', () => {
  console.log(`Documento: ${documento.descripcion} (${renglones.length} renglones, ${renglones.filter((r) => r.matching == null).length} sin artículo SES)`)
  console.log(`Confirmaciones: ${archivo}`)
  console.log(`Abrí http://127.0.0.1:${puerto}/  (Ctrl+C para cerrar)`)
})
