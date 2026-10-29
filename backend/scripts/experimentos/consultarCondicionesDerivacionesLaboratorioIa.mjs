// Experimento AISLADO (Paso 2 de INTEGRAL_3): arma la consulta para que la IA traduzca las condiciones narrativas de las
// derivaciones a condiciones ejecutables. Por omisión NO consulta a OpenAI: escribe la solicitud exacta para revisarla e
// imprime su huella. Sólo con --ejecutar y --confirmar-solicitud <huella revisada> hace UNA llamada, sin reintentos
// (maxRetries 0) y con store: false, y guarda la respuesta con su identificador. Lee la ejecución guardada del
// laboratorio (sólo lectura) y comprueba al final que no cambió.
//
//   node consultarCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> --huella-catalogo <sha256> --salida-solicitud <solicitud.json>
//   node consultarCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> --huella-catalogo <sha256> --salida-solicitud <solicitud.json> \
//        --ejecutar --confirmar-solicitud <sha256> --salida-respuesta <respuesta.json>
//
// Antes de cualquier llamada se comprueba que la solicitud y la respuesta sean rutas distintas, escribibles, fuera del
// repositorio y que no existan; si algo falla, se aborta sin llamar. Las salidas no se sobrescriben.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { obtenerOpenAIIntegralConfig } from '../../src/config/openaiIntegralConfig.js'
import { extraerCatalogoDerivaciones, sha256 } from './catalogoDerivacionesIntegral3.js'
import {
  construirSolicitudCondiciones,
  ejecutarConsultaControlada,
  huellasSolicitudCondiciones,
  verificarAutorizacionConsulta,
  verificarDestinosConsulta,
} from './consultaCondicionesDerivaciones.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const huellaCongelada = opcion('--huella-catalogo')
const salidaSolicitud = opcion('--salida-solicitud')
const salidaRespuesta = opcion('--salida-respuesta')
const ejecutar = argumentos.includes('--ejecutar')
if (rutaEjecucion == null || huellaCongelada == null || salidaSolicitud == null || (ejecutar && salidaRespuesta == null)) {
  console.error('Uso: node consultarCondicionesDerivacionesLaboratorioIa.mjs --ejecucion <ejecucion.json> --huella-catalogo <sha256> --salida-solicitud <solicitud.json> [--ejecutar --confirmar-solicitud <sha256> --salida-respuesta <respuesta.json>]')
  process.exit(2)
}
const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const repositorio = path.resolve(backend, '..')

// Comprobaciones de rutas antes de leer nada más y, sobre todo, antes de cualquier llamada.
const erroresRutas = await verificarDestinosConsulta({ salidaSolicitud, salidaRespuesta: ejecutar ? salidaRespuesta : null, origenes: [rutaEjecucion], repositorio })
if (erroresRutas.length > 0) throw new Error(`Se aborta antes de llamar a la API: ${erroresRutas.join('; ')}`)

const bytesEjecucion = await readFile(rutaEjecucion)
const hashEjecucion = sha256(bytesEjecucion)
const registro = JSON.parse(bytesEjecucion.toString('utf8'))
const respuestaOriginal = registro.respuestaOriginal?.json
const extraido = extraerCatalogoDerivaciones(respuestaOriginal)
if (!extraido.valido) throw new Error(`No se pudo extraer el catálogo: ${extraido.errores.join('; ')}`)
const { catalogo } = extraido

const config = obtenerOpenAIIntegralConfig()
const solicitud = construirSolicitudCondiciones({ catalogo, respuestaOriginal, huellaCongelada, observado: registro.entrada?.observadoEnDocumento, config })
const huellas = huellasSolicitudCondiciones(solicitud, catalogo)
const autorizacion = verificarAutorizacionConsulta({ ejecutar, confirmacion: opcion('--confirmar-solicitud'), huellaSolicitud: huellas.solicitud })
if (autorizacion.error) throw new Error(autorizacion.error)

await writeFile(salidaSolicitud, JSON.stringify({ ejecucionOrigen: registro.ejecucionId ?? null, ejecucionSha256: hashEjecucion, huellas, solicitud }, null, 2), { flag: 'wx' })
console.log(`Solicitud escrita en ${salidaSolicitud}.`)
console.log(`- Instrucciones: ${huellas.instrucciones} (${huellas.instruccionesSha256})`)
console.log(`- Esquema: ${huellas.esquema} (${huellas.esquemaSha256})`)
console.log(`- Catálogo: ${catalogo.total} derivaciones, huella ${huellas.catalogoHuella}`)
console.log(`- Evidencia documental: ${huellas.evidenciaSha256}`)
console.log(`- Modelo ${config.model}, razonamiento ${config.reasoningEffort}, máximo ${config.maxOutputTokens} tokens de salida, store: false`)
console.log(`- Huella de la solicitud (confirmarla para ejecutar): ${huellas.solicitud}`)

if (autorizacion.ejecutar) {
  process.loadEnvFile(path.join(backend, '.env'))
  const { apiKey } = obtenerOpenAIIntegralConfig()
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const { crearClienteOpenAIContextual } = await import('../../src/services/clienteOpenAIContextual.js')
  const { obtenerTextoEstructurado } = await import('../../src/services/interpretacionEconomicaContextualService.js')
  const cliente = crearClienteOpenAIContextual({ apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
  try {
    const { respuestaId } = await ejecutarConsultaControlada({
      cliente, solicitud, huellas, salidaSolicitud, salidaRespuesta, origenes: [rutaEjecucion], repositorio, config, obtenerTexto: obtenerTextoEstructurado,
    })
    console.log(`Respuesta escrita en ${salidaRespuesta} (id ${respuestaId ?? 'desconocido'}).`)
  } finally {
    await cliente.cerrar()
  }
}
if (sha256(await readFile(rutaEjecucion)) !== hashEjecucion) throw new Error('La ejecución de origen cambió durante la consulta')
