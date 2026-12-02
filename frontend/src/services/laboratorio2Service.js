import apiClient from './apiClient.js'
import { DocumentosComprasServiceError } from './documentosComprasService.js'

// Laboratorio 2 (experimental): preparación de la entrada, UNA consulta a la IA y ejecuciones guardadas. El matching y el Pack
// Compra se guardan con el servicio del Laboratorio IA (laboratorioIaService.guardarPresentacionLaboratorio).

const pedir = async (ruta, { method = 'GET', cuerpo } = {}, mensaje) => {
  const response = await apiClient(`/laboratorio-2/documentos/${ruta}`, method === 'GET'
    ? undefined
    : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo ?? {}) })
  let data = null
  try { data = await response.json() } catch { /* sin JSON: mensaje seguro */ }
  if (!response.ok || data?.ok !== true) {
    throw new DocumentosComprasServiceError(
      typeof data?.error === 'string' && data.error.trim() ? data.error : mensaje, response.status, data?.code ?? null,
    )
  }
  return data
}
const id = encodeURIComponent

// Interpretación a ejecutar. Sin familia no se envía nada y el servidor usa la habitual (FISCAL_AUTONOMA_1, PROMPT_8.8, desde el 24/11/2026). Una familia informada
// (incluidas PROMPT_8.2 y COMPACTA_2, las alternativas anteriores) se envía siempre y de forma explícita.
export const FAMILIA_COMPACTA_2_LABO2 = 'COMPACTA_2'
export const FAMILIA_FISCAL_EXPERIMENTAL_LABO2 = 'FISCAL_EXPERIMENTAL_1'
export const FAMILIA_FISCAL_OBJETIVOS_LABO2 = 'FISCAL_OBJETIVOS_1'
export const FAMILIA_FISCAL_CLASIFICADO_LABO2 = 'FISCAL_CLASIFICADO_1'
export const FAMILIA_FISCAL_INCERTIDUMBRE_LABO2 = 'FISCAL_INCERTIDUMBRE_1'
export const FAMILIA_FISCAL_AUTONOMA_LABO2 = 'FISCAL_AUTONOMA_1'
export const FAMILIA_HABITUAL_LABO2 = FAMILIA_FISCAL_AUTONOMA_LABO2
const hayFamilia = (familia) => typeof familia === 'string' && familia !== ''
export const prepararLabo2 = async (documentoId, familia = null) => {
  const data = await pedir(`${id(documentoId)}/entrada${hayFamilia(familia) ? `?familia=${encodeURIComponent(familia)}` : ''}`, {}, 'No se pudo preparar la entrada del Laboratorio 2.')
  if (typeof data.preparada !== 'boolean' || !Array.isArray(data.problemas)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data
}
// Confirmación del operador: cómo expresa la factura sus cantidades ({ general: UNIDADES | PACKS | MIXTO, renglones: {n: UNIDAD | PACK} }).
// Sólo guarda esa decisión en el servidor; no consulta a la IA.
export const guardarModoDocumentalLabo2 = async (documentoId, modo) => (
  await pedir(`${id(documentoId)}/modo-documental`, { method: 'PUT', cuerpo: modo }, 'No se pudo guardar cómo expresa la factura las cantidades.')
).modoDocumental
// `familia` (circuito operativo): sólo la última ejecución de esa familia. Sin ella, la selección de los circuitos históricos y experimentales.
export const obtenerFuenteHidratacionLabo2 = async (documentoId, familia = null) => (
  await pedir(`${id(documentoId)}/hidratacion-compacta${hayFamilia(familia) ? `?familia=${encodeURIComponent(familia)}` : ''}`, {}, 'No se pudo cargar la prueba de hidratación guardada.')
)
// Una sola consulta real. La entrada sale de lo guardado en el servidor: el navegador sólo aporta la selección manual de modelo y
// razonamiento (sin selección, el servidor usa la predeterminada) y, opcionalmente, el contexto comercial habitual del proveedor que el
// operador informó para ESTA factura ({ modalidadHabitual: UNIDADES_FISICAS | PRESENTACIONES, observacion? }). El servidor valida todo
// y el contexto vale sólo para esta consulta.
export const consultarLabo2 = async (documentoId, seleccion = null, contextoComercial = null, familia = null) => (await pedir(
  `${id(documentoId)}/consulta`,
  {
    method: 'POST',
    cuerpo: {
      ...(hayFamilia(familia) ? { familia } : {}),
      ...(seleccion == null ? {} : { modelo: seleccion.modelo, razonamiento: seleccion.razonamiento }),
      ...(contextoComercial == null ? {} : { contextoComercial: { modalidadHabitual: contextoComercial.modalidadHabitual, ...(contextoComercial.observacion ? { observacion: contextoComercial.observacion } : {}) } }),
    },
  },
  'La consulta no se completó.',
))
// Confirmación del Review: liga las decisiones del operador a la ejecución COMPACTA_2 que revisó. El servidor la rechaza (409) si esa
// ejecución ya no es la vigente o si cambió el matching / Pack Compra. No consulta a la IA.
export const confirmarInterpretacionLabo2 = async (documentoId, ejecucionId, { decisiones, proveedorId = null, correcciones }) => (
  await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}/confirmacion-review`, { method: 'PUT', cuerpo: { decisiones, proveedorId, ...(correcciones === undefined ? {} : { correcciones }) } }, 'No se pudo confirmar la interpretación.')
).confirmacionReview
export const listarEjecucionesLabo2 = async (documentoId) => (await pedir(`${id(documentoId)}/ejecuciones`, {}, 'No se pudieron cargar las ejecuciones.')).ejecuciones ?? []
export const obtenerEjecucionLabo2 = async (documentoId, ejecucionId) => (await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}`, {}, 'No se pudo cargar la ejecución.')).ejecucion
export const evaluarEjecucionLabo2 = async (documentoId, ejecucionId, evaluacion) => (
  await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}/evaluacion`, { method: 'PUT', cuerpo: evaluacion }, 'No se pudo guardar la evaluación.')
).ejecucion

// Recorrido experimental «imagen directa»: sube el original (imagen o PDF) y hace UNA llamada a Terra Low (crea un documento nuevo con su lectura documental);
// el estado de esa interpretación; y, después del matching y del Pack Compra, la composición de la ejecución Fiscal completo. No registra comprobantes.
export const interpretarImagenDirectaLabo2 = async (archivo) => {
  const formData = new FormData()
  formData.append('archivo', archivo)
  const response = await apiClient('/laboratorio-2/imagen-directa', { method: 'POST', body: formData })
  let data = null
  try { data = await response.json() } catch { /* sin JSON: mensaje seguro */ }
  if (!response.ok || data?.ok !== true || typeof data?.documentoId !== 'string') {
    throw new DocumentosComprasServiceError(typeof data?.error === 'string' && data.error.trim() ? data.error : 'La interpretación por imagen directa no se completó.', response.status, data?.code ?? null)
  }
  return data
}
export const estadoImagenDirectaLabo2 = async (documentoId) => (await pedir(`${id(documentoId)}/imagen-directa`, {}, 'No se pudo consultar la interpretación de imagen directa.')).imagenDirecta
export const componerImagenDirectaLabo2 = async (documentoId) => await pedir(`${id(documentoId)}/imagen-directa/componer`, { method: 'POST' }, 'No se pudo componer la interpretación de imagen directa.')
