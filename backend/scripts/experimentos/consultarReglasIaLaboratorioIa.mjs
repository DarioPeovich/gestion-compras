// Experimento AISLADO (Paso 2): arma la consulta a OpenAI para que la IA genere reglas con condiciones ejecutables
// (LABORATORIO_IA_REGLAS_CONDICIONALES_1) a partir de UNA factura. Por omisión NO consulta a OpenAI: escribe la
// solicitud exacta (con el PDF reemplazado por su huella) para revisarla. Sólo con --ejecutar hace UNA llamada, sin
// reintentos y con store: false, y guarda la respuesta. Lee la ejecución del laboratorio (OCR que se envía) y, salvo
// --sin-pdf, el PDF original del documento desde el almacenamiento (findUnique, sin escribir).
//
//   node consultarReglasIaLaboratorioIa.mjs --origen-ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> [--sin-pdf] [--instrucciones <versión>]
//   node consultarReglasIaLaboratorioIa.mjs --origen-ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> --ejecutar --salida-respuesta <respuesta.json>
//
// --instrucciones elige la versión del prompt (por omisión, VERSION_INSTRUCCIONES_REGLAS_IA); el esquema de la respuesta
// es el de esa versión (LABORATORIO_IA_PROMPT_REGLAS_5 usa el esquema con la justificación semántica).
// Los archivos de salida contienen datos de una factura real: no se versionan.
import { createHash } from 'node:crypto'
import { access, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { obtenerOpenAIIntegralConfig } from '../../src/config/openaiIntegralConfig.js'
import { construirSolicitudReglasIa, huellasSolicitudReglasIa, VERSION_INSTRUCCIONES_REGLAS_IA } from './contratoReglasIaLaboratorioIa.js'

const argumentos = process.argv.slice(2)
const opcion = (nombre) => {
  const indice = argumentos.indexOf(nombre)
  return indice < 0 ? null : argumentos[indice + 1]
}
const rutaEjecucion = opcion('--origen-ejecucion')
const salidaSolicitud = opcion('--salida-solicitud')
const salidaRespuesta = opcion('--salida-respuesta')
const ejecutar = argumentos.includes('--ejecutar')
const sinPdf = argumentos.includes('--sin-pdf')
const versionInstrucciones = opcion('--instrucciones') ?? VERSION_INSTRUCCIONES_REGLAS_IA
if (rutaEjecucion == null || salidaSolicitud == null || (ejecutar && salidaRespuesta == null)) {
  console.error('Uso: node consultarReglasIaLaboratorioIa.mjs --origen-ejecucion <ejecucion.json> --salida-solicitud <solicitud.json> [--sin-pdf] [--instrucciones <versión>] [--ejecutar --salida-respuesta <respuesta.json>]')
  process.exit(2)
}
const existe = async (ruta) => access(ruta).then(() => true, () => false)
for (const salida of [salidaSolicitud, salidaRespuesta].filter(Boolean)) {
  if (path.resolve(salida) === path.resolve(rutaEjecucion)) throw new Error('Una salida no puede ser la ejecución de origen')
}
if (ejecutar && await existe(salidaRespuesta)) throw new Error('La respuesta ya existe: no se sobrescribe')

const sha256 = (contenido) => createHash('sha256').update(contenido).digest('hex')
const bytesEjecucion = await readFile(rutaEjecucion)
const hashEjecucion = sha256(bytesEjecucion)
const registro = JSON.parse(bytesEjecucion.toString('utf8'))
const observado = registro.entrada?.observadoEnDocumento
if (observado == null) throw new Error('La ejecución no tiene entrada.observadoEnDocumento')

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const cargarEntorno = () => process.loadEnvFile(path.join(backend, '.env'))

// PDF original del documento (el mismo que recibió la ejecución V3): sólo lectura y con la huella registrada.
const leerPdf = async () => {
  cargarEntorno()
  const { default: prismaGlobal } = await import('../../src/config/prismaGlobal.js')
  const { obtenerPrismaEmpresa, desconectarPrismasEmpresa } = await import('../../src/config/prismaEmpresaManager.js')
  const { default: laboratorio } = await import('../../src/services/laboratorioIaService.js')
  try {
    const empresa = await prismaGlobal.sesEmpresa.findUnique({ where: { id: registro.empresaId }, select: { postgresDatabase: true } })
    const pdf = await laboratorio.leerPdfOriginal({ db: obtenerPrismaEmpresa(empresa.postgresDatabase), empresaId: registro.empresaId, id: registro.documento.id })
    if (registro.pdfEnviado?.sha256 != null && pdf.sha256 !== registro.pdfEnviado.sha256) throw new Error('El PDF almacenado no es el que recibió la ejecución de origen')
    return pdf
  } finally {
    await desconectarPrismasEmpresa()
    await prismaGlobal.$disconnect()
  }
}
const pdf = sinPdf ? null : await leerPdf()
const config = obtenerOpenAIIntegralConfig()
const solicitud = construirSolicitudReglasIa({ observado, pdf, config, versionInstrucciones })
const huellas = huellasSolicitudReglasIa(solicitud)

// Solicitud revisable: idéntica a la que se enviaría, con el PDF reemplazado por su huella.
const revisable = structuredClone({ ...solicitud, input: solicitud.input })
for (const parte of revisable.input[0].content) {
  if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${pdf.tamanoBytes} bytes, sha256 ${pdf.sha256}]`
}
await writeFile(salidaSolicitud, JSON.stringify({
  documento: { id: registro.documento?.id ?? null, comprobante: observado.comprobante },
  ejecucionOrigen: registro.ejecucionId,
  pdf: pdf == null ? null : { nombre: pdf.nombre, sha256: pdf.sha256, bytes: pdf.tamanoBytes, paginas: pdf.paginas },
  huellas,
  solicitud: revisable,
}, null, 2))
console.log(`Solicitud escrita en ${salidaSolicitud} (instrucciones ${huellas.instrucciones}, modelo ${config.model}, razonamiento ${config.reasoningEffort}, PDF ${pdf == null ? 'no' : 'sí'}).`)

if (ejecutar) {
  if (sinPdf) cargarEntorno()
  const { apiKey } = obtenerOpenAIIntegralConfig()
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  const { crearClienteOpenAIContextual } = await import('../../src/services/clienteOpenAIContextual.js')
  const { obtenerTextoEstructurado } = await import('../../src/services/interpretacionEconomicaContextualService.js')
  const cliente = crearClienteOpenAIContextual({ apiKey, timeoutMs: config.timeoutMs, transporteTimeoutMs: config.transporteTimeoutMs })
  const inicio = Date.now()
  try {
    const response = await cliente.responses.create(solicitud)
    const texto = obtenerTextoEstructurado(response)
    let json = null
    try {
      json = JSON.parse(texto)
    } catch {
      // Se conserva el texto: la evaluación informará que no cumple el contrato.
    }
    await writeFile(salidaRespuesta, JSON.stringify({
      ejecutadaEn: new Date().toISOString(), modelo: response.model ?? config.model, razonamiento: config.reasoningEffort,
      duracionMs: Date.now() - inicio, usage: response.usage ?? null, huellas, texto, json,
    }, null, 2))
    console.log(`Respuesta escrita en ${salidaRespuesta}.`)
  } finally {
    await cliente.cerrar()
  }
}
if (sha256(await readFile(rutaEjecucion)) !== hashEjecucion) throw new Error('La ejecución de origen cambió durante la consulta')
