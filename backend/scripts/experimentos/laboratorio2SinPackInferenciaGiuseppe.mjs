// Laboratorio 2 — SEGUNDO EXPERIMENTO: ¿puede Terra proponer valores de PackCompra inferidos de la evidencia documental y del artículo SES vinculado?
//
// Una única factura: Giuseppe de la Toscana 0026-00073210 con el matching corregido de los tres Flynn Paff al artículo SES 7394 (misma entrada, OCR, PDF, modelo y
// razonamiento que la última ejecución satisfactoria de SIN_PACK, laboratorio2SinPackGiuseppe7394.mjs). Cambian SÓLO las instrucciones (PROMPT_8.8_SIN_PACK + un
// bloque que pide propuestas de PackCompra) y el esquema (+ la propiedad informativa `propuestasPackCompra`). No se envía PackCompra como entrada, no se persiste nada
// y no se modifica ninguna variante anterior.
//
//   PREPARACIÓN (sin OpenAI):   node laboratorio2SinPackInferenciaGiuseppe.mjs --documentos <raíz de documentos>
//   CONSULTA REAL (UNA llamada, sin reintentos): … --ejecutar --confirmar <huella de la solicitud> [--tope-usd 0.1]
import { readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  ESQUEMA_RESPUESTA_INFERENCIA_PACK, HUELLA_ESQUEMA_INFERENCIA_PACK, HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA, INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA, separarPropuestas,
} from '../../src/domain/laboratorioIa/promptsLaboratorio2FiscalAutonomaSinPackInferencia.js'
import { CASOS, cargarReferencia, compararRespuestas, ejecutarCaso, localizarPdf, prepararCaso, revisarEstructura } from './laboratorio2SinPackExperimento.mjs'
import { sustituirMatching } from './laboratorio2SinPackGiuseppe7394.mjs'
import { createHash } from 'node:crypto'

const opcion = (nombre) => { const i = process.argv.indexOf(nombre); return i < 0 ? null : process.argv[i + 1] }
const salida = opcion('--salida') ?? path.join(homedir(), '.ses-compras', 'experimentos', 'laboratorio-2-sin-pack')
const sha256 = (dato) => createHash('sha256').update(dato).digest('hex')
const leerJson = async (archivo) => JSON.parse(await readFile(path.join(salida, archivo), 'utf8'))

// Solicitud del experimento a partir de la de SIN_PACK + 7394: sólo cambian las instrucciones y el esquema.
export const construirSolicitudInferencia = (solicitudSinPack) => ({
  ...solicitudSinPack,
  instructions: INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA,
  text: { format: { ...solicitudSinPack.text.format, schema: ESQUEMA_RESPUESTA_INFERENCIA_PACK } },
})

const principal = async () => {
  const raizDocumentos = opcion('--documentos') ?? process.env.SES_DOCUMENT_STORAGE_ROOT
  if (!raizDocumentos) throw new Error('Indicá --documentos <raíz> (sólo lectura)')
  const raizResultados = opcion('--resultados') ?? path.join(homedir(), '.ses-compras', 'laboratorio-ia', 'laboratorio-2')
  const caso = { ...CASOS.find((c) => c.clave === 'giuseppe'), clave: 'giuseppe-7394-inferencia-pack' }
  const { ejecucion } = await cargarReferencia({ raizResultados, caso })
  const { maestro } = await leerJson('maestro-7394.json')
  const { bytes } = await localizarPdf({ raizDocumentos, sha256: ejecucion.pdfEnviado.sha256, bytes: ejecucion.pdfEnviado.tamanoBytes })
  const preparado = prepararCaso({ caso, ejecucion: { ...ejecucion, entrada: sustituirMatching({ entrada: ejecucion.entrada, maestro }) }, pdf: { sha256: ejecucion.pdfEnviado.sha256, bytes } })

  // La entrada debe ser EXACTAMENTE la de la última ejecución satisfactoria de SIN_PACK (misma huella de entrada) y sin PackCompra.
  const anterior = await leerJson('respuesta-sin-pack-giuseppe-7394.json')
  const solicitud = construirSolicitudInferencia(preparado.solicitud)
  const textoEntrada = (s) => s.input[0].content.find(({ type }) => type === 'input_text').text
  const revisable = structuredClone(solicitud)
  for (const parte of revisable.input[0].content) if (parte.type === 'input_file') parte.file_data = `[PDF en base64: ${bytes.length} bytes, sha256 ${ejecucion.pdfEnviado.sha256}]`
  const verificacion = {
    entradaIdenticaALaUltimaSinPack: preparado.huellas.entradaSinPackSha256 === anterior.huellas.entradaSinPackSha256,
    pdfIgual: preparado.huellas.pdfSha256 === anterior.huellas.pdfSha256,
    sinPackCompraEnLaEntrada: !/packCompra|unidadesPorPackCompra|unidadesPorPackConfirmadas|modoFacturacion/.test(textoEntrada(solicitud)),
    mismoModeloRazonamientoYTope: JSON.stringify([solicitud.model, solicitud.reasoning, solicitud.max_output_tokens]) === JSON.stringify([preparado.solicitud.model, preparado.solicitud.reasoning, preparado.solicitud.max_output_tokens]),
    auditoria: preparado.auditoria.ok,
  }
  const ok = Object.values(verificacion).every(Boolean)
  const resumen = { ok, verificacion, huellaSolicitud: sha256(JSON.stringify(revisable)), instruccionesSha256: HUELLA_INSTRUCCIONES_PROMPT_8_8_SIN_PACK_INFERENCIA, esquemaSha256: HUELLA_ESQUEMA_INFERENCIA_PACK, estimacion: preparado.estimacion }
  await writeFile(path.join(salida, 'solicitud-inferencia-pack-giuseppe-7394.json'), `${JSON.stringify(revisable, null, 2)}\n`)
  await writeFile(path.join(salida, 'preparacion-inferencia-pack-giuseppe-7394.json'), `${JSON.stringify(resumen, null, 2)}\n`)
  if (!process.argv.includes('--ejecutar')) { console.log(JSON.stringify(resumen, null, 2)); if (!ok) process.exitCode = 1; return }

  if (!ok) throw new Error('La verificación previa falló: no se hizo ninguna llamada.')
  if (opcion('--confirmar') !== resumen.huellaSolicitud) throw new Error('La huella de la solicitud no coincide: no se hizo ninguna llamada.')
  if (!(preparado.estimacion.usdBandaAlta * 1.2 <= Number(opcion('--tope-usd') ?? '0.1'))) throw new Error('El costo estimado supera el tope: no se hizo ninguna llamada.')
  const [{ obtenerOpenAIIntegralConfig }, { crearClienteOpenAIContextual }, { obtenerTextoEstructurado }] = await Promise.all([
    import('../../src/config/openaiIntegralConfig.js'), import('../../src/services/clienteOpenAIContextual.js'), import('../../src/services/extractorDocumentoCompras.js'),
  ])
  const config = obtenerOpenAIIntegralConfig()
  if (!config.apiKey) throw new Error('La IA no está configurada: no se hizo ninguna llamada.')
  const cfg = ejecucion.configuracion ?? {}
  const cliente = crearClienteOpenAIContextual({ apiKey: config.apiKey, timeoutMs: cfg.timeoutMs, transporteTimeoutMs: cfg.transporteTimeoutMs })
  let ejecutada
  try { ejecutada = await ejecutarCaso({ cliente, solicitud, obtenerTexto: obtenerTextoEstructurado }) } finally { await cliente.cerrar?.()?.catch?.(() => {}) }
  const { economica, propuestas } = separarPropuestas(ejecutada.json)
  // La parte económica se revisa con el contrato VIGENTE (sin la propiedad informativa).
  const estructura = economica == null ? { valida: false, errores: ['La respuesta no es JSON'] } : revisarEstructura({ json: economica, entrada: preparado.entrada })
  await writeFile(path.join(salida, 'respuesta-inferencia-pack-giuseppe-7394.json'), `${JSON.stringify({ caso: caso.clave, ...ejecutada, estructuraEconomica: estructura, propuestas }, null, 2)}\n`, { flag: 'wx' })
  const comparacion = compararRespuestas({ referencia: anterior.json, nueva: economica })
  await writeFile(path.join(salida, 'comparacion-inferencia-pack-giuseppe-7394.json'), `${JSON.stringify(comparacion, null, 2)}\n`, { flag: 'wx' })
  console.log(JSON.stringify({ estado: ejecutada.respuestaProveedor.estado, estructuraEconomicaValida: estructura.valida, usoTokens: [ejecutada.uso?.input_tokens, ejecutada.uso?.output_tokens], duracionMs: ejecutada.duracionMs, resumenComparacion: comparacion.resumen }, null, 1))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((error) => { console.error(`ERROR: ${error.message}`); process.exitCode = 1 })
}
