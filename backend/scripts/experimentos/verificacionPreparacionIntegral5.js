import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { sha256 } from './catalogoDerivacionesIntegral3.js'
import {
  construirEntradaIntegral5, construirSolicitudIntegral5, ESQUEMA_RESPUESTA_INTEGRAL_5, huellasSolicitudIntegral5, solicitudRevisableIntegral5,
} from './contratoIntegral5LaboratorioIa.js'
import { extraerEntradaEnviada, verificarConfirmaciones, verificarEntradaConservada, verificarSinSalidasIntegral4 } from './preparacionIntegral5.js'

// Laboratorio IA — INTEGRAL_5: verificación completa previa a preparar o a consultar. La usan el script de preparación y el
// de consulta, de modo que lo que se prepara y lo que se envía se comprueban exactamente igual. Sólo lectura.
//
// Devuelve `resultados` (título y errores de cada comprobación), `problemas` (lista plana) y, si las primeras comprobaciones
// pasan, la entrada, la solicitud y sus huellas. `pdf` (opcional) trae el PDF real leído para la consulta; la huella de la
// solicitud sólo depende de su huella y de su tamaño, no de sus bytes.

const leerArchivo = async (ruta) => {
  const bytes = await readFile(ruta)
  return { bytes, sha256: sha256(bytes), json: JSON.parse(bytes.toString('utf8')) }
}
const aplanar = (resultados) => resultados.flatMap(({ titulo, errores }) => errores.map((error) => `${titulo}: ${error}`))

export async function verificarPreparacionIntegral5({ rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching, pdf = null }) {
  const [ejecucion, solicitud4, respuesta4, matching] = await Promise.all([rutaEjecucion, rutaSolicitud4, rutaRespuesta4, rutaMatching].map(leerArchivo))
  const resultados = []
  const comprobar = (titulo, errores) => resultados.push({ titulo, errores })
  const registro = ejecucion.json

  comprobar('La ejecución es la que recibió INTEGRAL_4', solicitud4.json.ejecucionSha256 === ejecucion.sha256 ? [] : ['la huella no coincide'])
  comprobar('El PDF es el mismo', [
    ...(solicitud4.json.huellas?.pdfSha256 === registro.pdfEnviado?.sha256 ? [] : ['el PDF de INTEGRAL_4 no es el de la ejecución']),
    ...(registro.documento?.pdf?.sha256 === registro.pdfEnviado?.sha256 ? [] : ['el PDF del documento no es el que se envió']),
    ...(pdf == null || pdf.sha256 === registro.pdfEnviado?.sha256 ? [] : ['el PDF almacenado no es el que recibió la ejecución original']),
  ])
  // Integridad de la evidencia de INTEGRAL_4: sus archivos coinciden con las sumas de control guardadas al cerrarla.
  const carpetaIntegral4 = path.dirname(path.resolve(rutaSolicitud4))
  const sumas = (await readFile(path.join(carpetaIntegral4, 'SHA256SUMS'), 'utf8').catch(() => '')).split(/\r?\n/).filter(Boolean)
  comprobar('La evidencia de INTEGRAL_4 coincide con sus sumas de control', sumas.length === 0 ? ['no hay SHA256SUMS en la carpeta de INTEGRAL_4'] : (await Promise.all(sumas.map(async (linea) => {
    const [hash, ...resto] = linea.split(/\s+/)
    const nombre = resto.join(' ').replace(/^\*/, '')
    const actual = await readFile(path.join(carpetaIntegral4, nombre)).then((bytes) => sha256(bytes), () => null)
    return actual === hash ? null : `${nombre} no coincide`
  }))).filter(Boolean))

  const verificacion = verificarConfirmaciones({ registro, guardado: matching.json, sha256Ejecucion: ejecucion.sha256 })
  comprobar(`${verificacion.renglones.length} confirmaciones corresponden a los ${verificacion.renglones.length} artículos del experimento`, verificacion.errores)
  if (resultados.some(({ errores }) => errores.length > 0)) return { resultados, problemas: aplanar(resultados) }

  const config4 = solicitud4.json.configuracionEjecucion
  const config = { model: config4.modelo, reasoningEffort: config4.razonamiento, maxOutputTokens: config4.maxOutputTokens, timeoutMs: config4.timeoutMs, transporteTimeoutMs: config4.transporteTimeoutMs }
  const entrada = construirEntradaIntegral5({ entrada: registro.entrada, documentoId: verificacion.documento.documentoId, confirmaciones: verificacion.confirmaciones })
  comprobar('La evidencia OCR, el matching y los datos maestros son los de INTEGRAL_4', verificarEntradaConservada({ entradaIntegral5: entrada, entradaIntegral4: extraerEntradaEnviada(solicitud4.json) }))
  const pdfSolicitud = { sha256: registro.pdfEnviado.sha256, tamanoBytes: registro.pdfEnviado.tamanoBytes, bytes: pdf?.bytes ?? Buffer.alloc(0) }
  const solicitud = construirSolicitudIntegral5({ entrada, pdf: pdfSolicitud, config })
  const huellas = huellasSolicitudIntegral5(solicitud, pdfSolicitud)
  const revisable = solicitudRevisableIntegral5(solicitud, pdfSolicitud)
  comprobar('Ninguna salida de INTEGRAL_4 llegó a la solicitud', verificarSinSalidasIntegral4({ solicitud: revisable, respuestaIntegral4: respuesta4.json.json }))
  comprobar('Los pares de presentación son completos', verificacion.confirmaciones.flatMap((c) => (c.modoFacturacion === 'PACK'
    ? (c.unidadesPorPack > 0 ? [] : [`renglón ${c.numeroLinea}`])
    : (c.unidadesPorPack === null ? [] : [`renglón ${c.numeroLinea}`]))))
  const esquemaTexto = JSON.stringify(ESQUEMA_RESPUESTA_INTEGRAL_5)
  comprobar('La IA no devuelve cantidad ni costo en unidades SES', ['cantidadSes', 'precioCostoUnitarioSes'].filter((campo) => esquemaTexto.includes(`"${campo}"`)).map((campo) => `el esquema aún contiene ${campo}`))
  return {
    resultados, problemas: aplanar(resultados), ejecucion, solicitud4, matching, registro, verificacion, entrada, config, config4, solicitud, huellas, revisable, pdf: pdfSolicitud,
  }
}
