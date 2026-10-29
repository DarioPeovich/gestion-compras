// Experimento AISLADO INTEGRAL_5: ejecuta UNA inferencia con la solicitud preparada (prepararIntegral5LaboratorioIa.mjs).
//
// NO se ejecuta sin autorización expresa. Por omisión no consulta a OpenAI: repite todas las comprobaciones (incluida la
// lectura de sólo lectura del PDF original) e imprime la huella de la solicitud que se enviaría. Sólo con --ejecutar y
// --confirmar-solicitud <huella revisada> hace UNA llamada, sin reintentos (el cliente no reintenta) y con store: false.
// Antes de llamar comprueba las rutas (distintas, escribibles, fuera del repositorio, inexistentes) y reserva la respuesta con
// escritura exclusiva; si algo falla, no llama. La respuesta se conserva íntegra, con su consumo (usage), para evaluarla
// después con evaluarIntegral5LaboratorioIa.mjs sin repetir la llamada.
//
//   node consultarIntegral5LaboratorioIa.mjs --preparacion <directorio> --ejecucion <ejecucion.json> \
//        --solicitud-integral4 <solicitud-integral-4-1.json> --respuesta-integral4 <respuesta-integral-4-1.json> --matching <matching-presentaciones.json>
//   ... (mismos argumentos) --ejecutar --confirmar-solicitud <sha256> --salida-respuesta <respuesta-integral-5-1.json>
//
// Modelo, razonamiento, límite de tokens y tiempos de espera: los de INTEGRAL_4 (configuracionEjecucion de su solicitud),
// guardados en la preparación. No se modifica openaiIntegralConfig.js.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { obtenerOpenAIIntegralConfig } from '../../src/config/openaiIntegralConfig.js'
import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { ejecutarConsultaControlada, verificarAutorizacionConsulta, verificarDestinosConsulta } from './consultaCondicionesDerivaciones.js'
import { verificarConsultaIntegral5 } from './consultaIntegral5.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const [rutaPreparacion, rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching] =
  ['--preparacion', '--ejecucion', '--solicitud-integral4', '--respuesta-integral4', '--matching'].map(opcion)
const salidaRespuesta = opcion('--salida-respuesta')
const ejecutar = argumentos.includes('--ejecutar')
if ([rutaPreparacion, rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching].includes(null) || (ejecutar && salidaRespuesta == null)) {
  console.error('Uso: node consultarIntegral5LaboratorioIa.mjs --preparacion <dir> --ejecucion <json> --solicitud-integral4 <json> --respuesta-integral4 <json> --matching <json> [--ejecutar --confirmar-solicitud <sha256> --salida-respuesta <json>]')
  process.exit(2)
}
const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const repositorio = path.resolve(backend, '..')
const salidaSolicitud = path.join(path.resolve(rutaPreparacion), 'solicitud-integral-5-1.json')
const origenes = [rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching]
const erroresRutas = await verificarDestinosConsulta({ salidaSolicitud, salidaRespuesta: ejecutar ? salidaRespuesta : null, origenes, repositorio, solicitudEscrita: true })
if (erroresRutas.length > 0) throw new Error(`Se aborta antes de llamar a la API: ${erroresRutas.join('; ')}`)

// PDF original del documento: sólo lectura; la huella se calcula sobre los bytes leídos.
process.loadEnvFile(path.join(backend, '.env'))
const leerPdf = async (registro) => {
  const { default: prismaGlobal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { default: laboratorio } = await import('../../src/services/laboratorioIaService.js')
  try {
    const empresa = await prismaGlobal.sesEmpresa.findUnique({ where: { id: registro.empresaId }, select: { postgresDatabase: true } })
    return await laboratorio.leerPdfOriginal({ db: obtenerPrismaEmpresa(empresa.postgresDatabase), empresaId: registro.empresaId, id: registro.documento.id })
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobal.$disconnect()
  }
}

const verificacion = await verificarConsultaIntegral5({ rutaPreparacion, rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, leerPdf })
for (const { titulo, errores } of verificacion.resultados ?? []) console.log(`${errores.length === 0 ? 'OK ' : 'ERROR'} ${titulo}`)
if (verificacion.errores.length > 0) throw new Error(`Se aborta antes de llamar a la API: ${verificacion.errores.join('; ')}`)
const { solicitud, huellas, config } = verificacion

const autorizacion = verificarAutorizacionConsulta({ ejecutar, confirmacion: opcion('--confirmar-solicitud'), huellaSolicitud: huellas.solicitud })
if (autorizacion.error) throw new Error(autorizacion.error)
console.log(`OK  La solicitud coincide con la preparación (huellas de entrada, instrucciones, esquema, PDF y solicitud)`)
console.log(`- Instrucciones: ${huellas.instrucciones} (${huellas.instruccionesSha256})`)
console.log(`- Esquema: ${huellas.esquema} (${huellas.esquemaSha256})`)
console.log(`- Entrada: ${huellas.entradaSha256} · PDF: ${huellas.pdfSha256}`)
console.log(`- Modelo ${config.model}, razonamiento ${config.reasoningEffort}, máximo ${config.maxOutputTokens} tokens de salida, store: false`)
console.log(`- Tiempo de espera: SDK ${config.timeoutMs / 1000} s, transporte ${config.transporteTimeoutMs / 1000} s`)
console.log(`- Huella de la solicitud (confirmarla para ejecutar): ${huellas.solicitud}`)

if (autorizacion.ejecutar) {
  const configIntegral = obtenerOpenAIIntegralConfig()
  if (!configIntegral.apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const { crearClienteOpenAIContextual } = await import('../../src/services/clienteOpenAIContextual.js')
  const { obtenerTextoEstructurado } = await import('../../src/services/interpretacionEconomicaContextualService.js')
  const cliente = crearClienteOpenAIContextual({ apiKey: configIntegral.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
  try {
    const { respuestaId } = await ejecutarConsultaControlada({ cliente, solicitud, huellas, salidaSolicitud, salidaRespuesta, origenes, repositorio, config, obtenerTexto: obtenerTextoEstructurado })
    console.log(`Respuesta escrita en ${salidaRespuesta} (id ${respuestaId ?? 'desconocido'}). Evaluarla con evaluarIntegral5LaboratorioIa.mjs, sin repetir la llamada.`)
  } finally {
    await cliente.cerrar()
  }
}
if (sha256(await readFile(rutaEjecucion)) !== (await readFile(salidaSolicitud, 'utf8').then((texto) => JSON.parse(texto).ejecucionSha256))) throw new Error('La ejecución original cambió durante la consulta')
