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

// Interpretación a ejecutar: COMPACTA_2 (habitual, predeterminada; no se envía nada) o la experimental FISCAL_EXPERIMENTAL_1 («Fiscal completo»).
export const FAMILIA_HABITUAL_LABO2 = 'COMPACTA_2'
export const FAMILIA_FISCAL_EXPERIMENTAL_LABO2 = 'FISCAL_EXPERIMENTAL_1'
const esExperimental = (familia) => familia === FAMILIA_FISCAL_EXPERIMENTAL_LABO2
export const prepararLabo2 = async (documentoId, familia = null) => {
  const data = await pedir(`${id(documentoId)}/entrada${esExperimental(familia) ? `?familia=${encodeURIComponent(familia)}` : ''}`, {}, 'No se pudo preparar la entrada del Laboratorio 2.')
  if (typeof data.preparada !== 'boolean' || !Array.isArray(data.problemas)) throw new DocumentosComprasServiceError('La respuesta del laboratorio no es válida.')
  return data
}
// Confirmación del operador: cómo expresa la factura sus cantidades ({ general: UNIDADES | PACKS | MIXTO, renglones: {n: UNIDAD | PACK} }).
// Sólo guarda esa decisión en el servidor; no consulta a la IA.
export const guardarModoDocumentalLabo2 = async (documentoId, modo) => (
  await pedir(`${id(documentoId)}/modo-documental`, { method: 'PUT', cuerpo: modo }, 'No se pudo guardar cómo expresa la factura las cantidades.')
).modoDocumental
export const obtenerFuenteHidratacionLabo2 = async (documentoId) => (
  await pedir(`${id(documentoId)}/hidratacion-compacta`, {}, 'No se pudo cargar la prueba de hidratación guardada.')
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
      ...(esExperimental(familia) ? { familia } : {}),
      ...(seleccion == null ? {} : { modelo: seleccion.modelo, razonamiento: seleccion.razonamiento }),
      ...(contextoComercial == null ? {} : { contextoComercial: { modalidadHabitual: contextoComercial.modalidadHabitual, ...(contextoComercial.observacion ? { observacion: contextoComercial.observacion } : {}) } }),
    },
  },
  'La consulta no se completó.',
))
// Confirmación del Review: liga las decisiones del operador a la ejecución COMPACTA_2 que revisó. El servidor la rechaza (409) si esa
// ejecución ya no es la vigente o si cambió el matching / Pack Compra. No consulta a la IA.
export const confirmarInterpretacionLabo2 = async (documentoId, ejecucionId, { decisiones, proveedorId = null }) => (
  await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}/confirmacion-review`, { method: 'PUT', cuerpo: { decisiones, proveedorId } }, 'No se pudo confirmar la interpretación.')
).confirmacionReview
export const listarEjecucionesLabo2 = async (documentoId) => (await pedir(`${id(documentoId)}/ejecuciones`, {}, 'No se pudieron cargar las ejecuciones.')).ejecuciones ?? []
export const obtenerEjecucionLabo2 = async (documentoId, ejecucionId) => (await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}`, {}, 'No se pudo cargar la ejecución.')).ejecucion
export const evaluarEjecucionLabo2 = async (documentoId, ejecucionId, evaluacion) => (
  await pedir(`${id(documentoId)}/ejecuciones/${id(ejecucionId)}/evaluacion`, { method: 'PUT', cuerpo: evaluacion }, 'No se pudo guardar la evaluación.')
).ejecucion
