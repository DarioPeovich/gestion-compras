// Experimento AISLADO INTEGRAL_4: repite la interpretación integral de la ejecución original pidiendo, en la misma
// inferencia, las fórmulas y sus condiciones JavaScript. La IA interpreta todo desde cero: recibe el mismo PDF, la misma
// entrada (OCR V2 + contexto SES) y la misma configuración que el experimento original; no recibe ninguna fórmula previa.
//
// Por omisión NO consulta a OpenAI: escribe la solicitud revisable (PDF reemplazado por su huella) e imprime su huella.
// Sólo con --ejecutar y --confirmar-solicitud <huella revisada> hace UNA llamada, sin reintentos y con store: false.
// Antes de llamar comprueba las rutas (distintas, escribibles, fuera del repositorio, inexistentes) y reserva la
// respuesta con escritura exclusiva; si algo falla, no llama.
//
//   node consultarIntegral4LaboratorioIa.mjs --ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> [--max-output-tokens <n>]
//   node consultarIntegral4LaboratorioIa.mjs --ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> [--max-output-tokens <n>] \
//        --ejecutar --confirmar-solicitud <sha256> --salida-respuesta <respuesta.json>
//
// --max-output-tokens cambia el límite de salida del experimento original (60 000); cambia también la huella.
//
// Tiempos de espera propios de ESTE experimento (aprobados): 2700 s del SDK y 2760 s del transporte HTTP, mayor para que
// corte primero el SDK. Reemplazan sólo aquí los de la configuración integral compartida (openaiIntegralConfig.js, 900 s y
// 960 s), que no se modifica: la IA integral productiva conserva los suyos.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { obtenerOpenAIIntegralConfig } from '../../src/config/openaiIntegralConfig.js'
import { sha256 } from './catalogoDerivacionesIntegral3.js'
import { ejecutarConsultaControlada, verificarAutorizacionConsulta, verificarDestinosConsulta } from './consultaCondicionesDerivaciones.js'
import { construirSolicitudIntegral4, huellasSolicitudIntegral4, solicitudRevisableIntegral4 } from './contratoIntegral4LaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--ejecucion')
const salidaSolicitud = opcion('--salida-solicitud')
const salidaRespuesta = opcion('--salida-respuesta')
const ejecutar = argumentos.includes('--ejecutar')
const limite = opcion('--max-output-tokens')
if (rutaEjecucion == null || salidaSolicitud == null || (ejecutar && salidaRespuesta == null) || (limite != null && !/^[1-9]\d*$/.test(limite))) {
  console.error('Uso: node consultarIntegral4LaboratorioIa.mjs --ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> [--max-output-tokens <n>] [--ejecutar --confirmar-solicitud <sha256> --salida-respuesta <respuesta.json>]')
  process.exit(2)
}
const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const repositorio = path.resolve(backend, '..')
const erroresRutas = await verificarDestinosConsulta({ salidaSolicitud, salidaRespuesta: ejecutar ? salidaRespuesta : null, origenes: [rutaEjecucion], repositorio })
if (erroresRutas.length > 0) throw new Error(`Se aborta antes de llamar a la API: ${erroresRutas.join('; ')}`)

const bytesEjecucion = await readFile(rutaEjecucion)
const hashEjecucion = sha256(bytesEjecucion)
const registro = JSON.parse(bytesEjecucion.toString('utf8'))
if (registro.entrada?.observadoEnDocumento == null) throw new Error('La ejecución no tiene la entrada original')
if (registro.pdfEnviado?.sha256 == null) throw new Error('La ejecución no registra el PDF que recibió')

// PDF original del documento (el mismo que recibió la ejecución): sólo lectura, verificado por su huella.
process.loadEnvFile(path.join(backend, '.env'))
const leerPdf = async () => {
  const { default: prismaGlobal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { default: laboratorio } = await import('../../src/services/laboratorioIaService.js')
  try {
    const empresa = await prismaGlobal.sesEmpresa.findUnique({ where: { id: registro.empresaId }, select: { postgresDatabase: true } })
    const pdf = await laboratorio.leerPdfOriginal({ db: obtenerPrismaEmpresa(empresa.postgresDatabase), empresaId: registro.empresaId, id: registro.documento.id })
    if (pdf.sha256 !== registro.pdfEnviado.sha256) throw new Error('El PDF almacenado no es el que recibió la ejecución original')
    return pdf
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobal.$disconnect()
  }
}
const pdf = await leerPdf()

const TIMEOUT_SDK_INTEGRAL_4_MS = 2_700_000
const TIMEOUT_TRANSPORTE_INTEGRAL_4_MS = 2_760_000
const config = {
  ...obtenerOpenAIIntegralConfig(),
  ...(limite == null ? {} : { maxOutputTokens: Number(limite) }),
  timeoutMs: TIMEOUT_SDK_INTEGRAL_4_MS,
  transporteTimeoutMs: TIMEOUT_TRANSPORTE_INTEGRAL_4_MS,
}
const solicitud = construirSolicitudIntegral4({ entrada: registro.entrada, pdf, config })
const huellas = huellasSolicitudIntegral4(solicitud, pdf)
const autorizacion = verificarAutorizacionConsulta({ ejecutar, confirmacion: opcion('--confirmar-solicitud'), huellaSolicitud: huellas.solicitud })
if (autorizacion.error) throw new Error(autorizacion.error)

await writeFile(salidaSolicitud, JSON.stringify({
  ejecucionOrigen: registro.ejecucionId ?? null, ejecucionSha256: hashEjecucion, configuracionOriginal: registro.configuracion ?? null,
  configuracionEjecucion: { modelo: config.model, razonamiento: config.reasoningEffort, maxOutputTokens: config.maxOutputTokens, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs },
  huellas, solicitud: solicitudRevisableIntegral4(solicitud, pdf),
}, null, 2), { flag: 'wx' })
console.log(`Solicitud escrita en ${salidaSolicitud}.`)
console.log(`- Instrucciones: ${huellas.instrucciones} (${huellas.instruccionesSha256})`)
console.log(`- Esquema: ${huellas.esquema} (${huellas.esquemaSha256})`)
console.log(`- Entrada: ${huellas.entradaSha256} · PDF: ${huellas.pdfSha256}`)
console.log(`- Modelo ${config.model}, razonamiento ${config.reasoningEffort}, máximo ${config.maxOutputTokens} tokens de salida (original: ${registro.configuracion?.maxOutputTokens ?? '?'}), store: false`)
console.log(`- Tiempo de espera: SDK ${config.timeoutMs / 1000} s, transporte ${config.transporteTimeoutMs / 1000} s (original: ${(registro.configuracion?.timeoutMs ?? 0) / 1000} s)`)
console.log(`- Huella de la solicitud (confirmarla para ejecutar): ${huellas.solicitud}`)

if (autorizacion.ejecutar) {
  if (!config.apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const { crearClienteOpenAIContextual } = await import('../../src/services/clienteOpenAIContextual.js')
  const { obtenerTextoEstructurado } = await import('../../src/services/interpretacionEconomicaContextualService.js')
  const cliente = crearClienteOpenAIContextual({ apiKey: config.apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
  try {
    const { respuestaId } = await ejecutarConsultaControlada({
      cliente, solicitud, huellas, salidaSolicitud, salidaRespuesta, origenes: [rutaEjecucion], repositorio, config, obtenerTexto: obtenerTextoEstructurado,
    })
    console.log(`Respuesta escrita en ${salidaRespuesta} (id ${respuestaId ?? 'desconocido'}).`)
  } finally {
    await cliente.cerrar()
  }
}
if (sha256(await readFile(rutaEjecucion)) !== hashEjecucion) throw new Error('La ejecución original cambió durante la consulta')
