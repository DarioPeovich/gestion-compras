// Laboratorio IA — INTEGRAL_5: abre la pantalla local para confirmar, por artículo, la correspondencia con SES y la
// presentación (UNIDAD / PACK y unidades por pack). No llama a OpenAI, a PostgreSQL ni a HFSQL, ni modifica la ejecución
// original ni la evidencia de INTEGRAL_4: sólo lee la ejecución y escribe el JSON de confirmaciones.
//
//   node abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> --solicitud-integral4 <solicitud-integral-4-1.json> \
//        [--archivo <matching-presentaciones.json>] [--puerto 4175]
//   node abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> --ejecucion-sha256 <huella> \
//        --archivo <matching-presentaciones.json propio> [--puerto 4175]
//
// Integridad: se exige UNA fuente y siempre se compara con la huella calculada del archivo (cualquier diferencia aborta):
//  - --solicitud-integral4: la solicitud de INTEGRAL_4 registra la huella de la ejecución que recibió la IA;
//  - --ejecucion-sha256: para una ejecución sin solicitud de INTEGRAL_4 (otra factura). Exige --archivo propio, porque el
//    archivo de confirmaciones por omisión contiene las de la primera factura (de todos modos se rechaza un archivo de otro
//    documento).
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  construirRenglonesDocumentales, crearManejadorMatching, identificarDocumento, leerGuardado, sha256, verificarIntegridadEjecucion,
} from './matchingPresentacionesIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const rutaSolicitud = opcion('--solicitud-integral4')
const huellaDeclarada = opcion('--ejecucion-sha256')
const archivoIndicado = opcion('--archivo')
const puerto = Number(opcion('--puerto') ?? 4175)
const uso = 'Uso: node abrirMatchingPresentacionesIntegral5.mjs --ejecucion <ejecucion.json> (--solicitud-integral4 <solicitud.json> | --ejecucion-sha256 <huella> --archivo <json>) [--archivo <json>] [--puerto <1024-65535>]'
if (rutaEjecucion == null || !Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) {
  console.error(uso)
  process.exit(2)
}
if ((rutaSolicitud == null) === (huellaDeclarada == null)) {
  console.error(`Hay que indicar exactamente una fuente de integridad: --solicitud-integral4 o --ejecucion-sha256.\n${uso}`)
  process.exit(2)
}
if (huellaDeclarada != null && archivoIndicado == null) {
  console.error(`Con --ejecucion-sha256 hay que indicar --archivo: el archivo por omisión contiene las confirmaciones de la primera factura.\n${uso}`)
  process.exit(2)
}
const archivo = path.resolve(archivoIndicado ?? path.join(homedir(), '.ses-compras', 'experimentos', 'integral-5-presentaciones', 'matching-presentaciones.json'))

const bytesEjecucion = await readFile(rutaEjecucion)
const hashEjecucion = sha256(bytesEjecucion)
const integridad = verificarIntegridadEjecucion({
  hashEjecucion,
  solicitudIntegral4: rutaSolicitud == null ? null : JSON.parse(await readFile(rutaSolicitud, 'utf8')),
  ejecucionSha256: huellaDeclarada,
})
if (integridad.error) throw new Error(integridad.error)
const registro = JSON.parse(bytesEjecucion.toString('utf8'))

const renglones = construirRenglonesDocumentales(registro)
const documento = identificarDocumento(registro, hashEjecucion)
await leerGuardado(archivo, documento) // falla antes de abrir si el archivo existente es de otro documento o está dañado
const pagina = await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'recursos-laboratorio-ia', 'matching-presentaciones-integral-5.html'), 'utf8')

const servidor = http.createServer(crearManejadorMatching({ renglones, documento, archivo, pagina }))
servidor.listen(puerto, '127.0.0.1', () => {
  console.log(`Documento: ${documento.descripcion} (${renglones.length} renglones, ${renglones.filter((r) => r.matching == null).length} sin artículo SES)`)
  console.log(`Integridad de la ejecución: ${integridad.fuente}`)
  console.log(`Confirmaciones: ${archivo}`)
  console.log(`Abrí http://127.0.0.1:${puerto}/  (Ctrl+C para cerrar)`)
})
