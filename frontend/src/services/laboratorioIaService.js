import apiClient from './apiClient.js'
import { DocumentosComprasServiceError } from './documentosComprasService.js'

// Laboratorio IA (experimental). Sobre los datos productivos sólo hay lecturas: el PDF se obtiene con
// obtenerPdf (documentos) y los datos maestros de artículos con articulosService.buscarPorId (WinDev).
// Las ejecuciones de la interpretación integral y sus decisiones se guardan en archivos JSON del
// laboratorio, en el servidor.

const leer = async (ruta, mensaje) => {
  const response = await apiClient(ruta)
  let data = null
  try {
    data = await response.json()
  } catch {
    // Sin JSON: mensaje seguro.
  }
  if (!response.ok || data?.ok !== true) {
    const detalle = response.status === 404 && ruta === '/laboratorio-ia/documentos'
      ? 'El Laboratorio IA no está habilitado en el servidor.'
      : typeof data?.error === 'string' && data.error.trim() ? data.error : mensaje
    throw new DocumentosComprasServiceError(detalle, response.status)
  }
  return data
}

const enviar = async (ruta, cuerpo, mensaje, method = 'POST') => {
  const response = await apiClient(ruta, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
  let data = null
  try {
    data = await response.json()
  } catch {
    // Sin JSON: mensaje seguro.
  }
  if (!response.ok || data?.ok !== true) {
    throw new DocumentosComprasServiceError(
      typeof data?.error === 'string' && data.error.trim() ? data.error : mensaje, response.status, data?.code ?? null,
    )
  }
  return data
}

const rutaDocumento = (documentoId) => `/laboratorio-ia/documentos/${encodeURIComponent(documentoId)}`

// Forma pública de una ejecución (nueva o guardada).
const ejecucionDesde = (data) => ({
  ejecucionId: data.ejecucionId,
  estadoEjecucion: data.estadoEjecucion,
  creadaEn: data.creadaEn,
  modalidadEntrada: data.modalidadEntrada ?? null,
  pdfEnviado: data.pdfEnviado ?? null,
  entrada: data.entrada,
  ejecucion: data.ejecucion,
  validacion: data.validacion,
  respuesta: data.respuesta,
  respuestaTexto: data.respuestaTexto ?? null,
  verificacion: data.verificacion,
  // Análisis SES de las derivaciones (contrato INTEGRAL_3); null en las ejecuciones anteriores.
  derivaciones: data.derivaciones ?? null,
  // Etapa 2.2: contrato (versión) de la respuesta guardada; null con un servidor anterior.
  contrato: data.contrato ?? null,
  // Etapa 2.3: evaluación económica INTEGRAL_5 (sólo al abrir el detalle de una ejecución INTEGRAL_5); no se persiste.
  evaluacionEconomica: data.evaluacionEconomica ?? null,
  error: data.error ?? null,
  decisiones: data.decisiones ?? {},
  revision: data.revision ?? null,
  ...(Object.hasOwn(data, 'guardada') ? { guardada: data.guardada } : {}),
})

// Etapa 2. Entrada exacta que recibiría la IA (no la consulta).
export const obtenerEntradaIntegral = async (documentoId, matching) => (await enviar(
  `${rutaDocumento(documentoId)}/entrada-integral`, { matching }, 'No se pudo preparar la entrada para la IA.',
)).entrada

// Etapa 2. UNA consulta real a la IA (sólo por acción explícita del operador). El servidor la guarda
// automáticamente como ejecución experimental.
// Etapa 2.4: el cuerpo va vacío. La entrada (LABORATORIO_IA_ENTRADA_2) la arma el servidor con las confirmaciones de la sección C; el
// servidor rechaza cualquier campo que mande el navegador.
export const interpretarIntegral = async (documentoId) => ejecucionDesde(await enviar(
  `${rutaDocumento(documentoId)}/interpretacion-integral`, {}, 'No se pudo completar la interpretación con IA.',
))

// Ejecuciones guardadas del documento (abrirlas no consulta a la IA).
export const listarEjecucionesLaboratorio = async (documentoId) => {
  const data = await leer(`${rutaDocumento(documentoId)}/ejecuciones`, 'No se pudieron cargar las ejecuciones guardadas.')
  if (!Array.isArray(data.ejecuciones)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data.ejecuciones
}

export const obtenerEjecucionLaboratorio = async (documentoId, ejecucionId) => ejecucionDesde(await leer(
  `${rutaDocumento(documentoId)}/ejecuciones/${encodeURIComponent(ejecucionId)}`, 'No se pudo abrir la ejecución guardada.',
))

// Reverificación SES de una ejecución guardada: el servidor recalcula la verificación con la entrada y
// la respuesta originales. No consulta a la IA y no guarda nada.
export const reverificarEjecucionLaboratorio = async (documentoId, ejecucionId) => {
  const data = await enviar(
    `${rutaDocumento(documentoId)}/ejecuciones/${encodeURIComponent(ejecucionId)}/reverificacion`, {}, 'No se pudo reverificar la ejecución.',
  )
  if (data.verificacion == null || data.comparacion == null) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return { verificacion: data.verificacion, verificacionHistorica: data.verificacionHistorica ?? null, comparacion: data.comparacion }
}

// Decisiones del operador: se guardan en el archivo de la ejecución, nunca en el documento.
export const guardarDecisionesLaboratorio = async (documentoId, ejecucionId, decisiones) => ejecucionDesde(await enviar(
  `${rutaDocumento(documentoId)}/ejecuciones/${encodeURIComponent(ejecucionId)}/decisiones`, { decisiones }, 'No se pudieron guardar las decisiones.', 'PUT',
))

export const listarDocumentosLaboratorio = async () => {
  const data = await leer('/laboratorio-ia/documentos', 'No se pudieron cargar los documentos del laboratorio.')
  if (!Array.isArray(data.documentos)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data.documentos
}

export const obtenerContextoLaboratorio = async (documentoId) => {
  const data = await leer(`${rutaDocumento(documentoId)}/contexto`, 'No se pudo cargar el contexto del documento.')
  if (data.documento == null || !Array.isArray(data.matching)) {
    throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  }
  return { documento: data.documento, evidencia: data.evidencia ?? null, ocrV2: data.ocrV2 === true, matching: data.matching }
}

// Presentación documental (UNIDAD / PACK) confirmada por el operador. Se guarda en un archivo JSON del laboratorio, en el
// servidor: no toca el documento, el matching productivo, los datos maestros ni la base.
export const obtenerPresentacionesLaboratorio = async (documentoId) => {
  const data = await leer(`${rutaDocumento(documentoId)}/presentaciones`, 'No se pudieron cargar las presentaciones confirmadas.')
  if (!Array.isArray(data.renglones)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return { documento: data.documento ?? null, renglones: data.renglones, invalidadas: Array.isArray(data.invalidadas) ? data.invalidadas : [] }
}

export const guardarPresentacionLaboratorio = async (documentoId, numeroLinea, decision) => {
  const data = await enviar(
    `${rutaDocumento(documentoId)}/presentaciones/${encodeURIComponent(numeroLinea)}`, decision, 'No se pudo guardar la presentación.', 'PUT',
  )
  if (data.registro == null) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data.registro
}

// El artículo SES de un renglón cambió en la pantalla (o se deshizo la corrección): el servidor invalida la confirmación
// anterior y la conserva como histórica. No modifica el matching productivo. null = el renglón quedó sin artículo.
export const registrarCambioArticuloLaboratorio = async (documentoId, numeroLinea, articuloSesId) => {
  const data = await enviar(
    `${rutaDocumento(documentoId)}/presentaciones/${encodeURIComponent(numeroLinea)}/cambio-articulo`, { articuloSesId }, 'No se pudo registrar el cambio de artículo.',
  )
  return { invalidada: data.invalidada === true, invalidadas: Array.isArray(data.invalidadas) ? data.invalidadas : [] }
}

// Paso 2.1: estado de preparación de la entrada INTEGRAL_5 (LABORATORIO_IA_ENTRADA_2) y, si está lista, el JSON. El servidor la arma
// sólo con las presentaciones confirmadas que guardó; no consulta a la IA ni escribe nada.
export const obtenerEntradaIntegral5Laboratorio = async (documentoId) => {
  const data = await leer(`${rutaDocumento(documentoId)}/entrada-integral-5`, 'No se pudo preparar la entrada INTEGRAL_5.')
  if (typeof data.preparada !== 'boolean' || !Array.isArray(data.problemas)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  if (data.preparada && data.entrada == null) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return {
    version: data.version ?? null,
    preparada: data.preparada,
    entrada: data.preparada ? data.entrada : null,
    requeridos: data.requeridos ?? null,
    confirmados: data.confirmados ?? 0,
    problemas: data.problemas,
    advertencias: Array.isArray(data.advertencias) ? data.advertencias : [],
  }
}
