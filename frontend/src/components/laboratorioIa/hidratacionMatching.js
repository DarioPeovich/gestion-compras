import { articuloDesdeBusqueda } from './laboratorioIaEstado.js'

// Laboratorio IA (experimental): al reabrir una factura (F5) las correcciones locales de matching arrancan vacías. Esto
// reconstruye, SÓLO para lo que el operador dejó confirmado y sigue vigente, la asociación experimental artículo SES ↔ renglón
// que respalda esa confirmación de presentación. No escribe nada (ni en el servidor ni en datos maestros), no usa la IA y no
// reemplaza el matching productivo del documento.

export const MOTIVOS_OMISION = Object.freeze({
  NO_CONFIRMADA: 'NO_CONFIRMADA',
  MATCHING_NO_CONFIRMADO: 'MATCHING_NO_CONFIRMADO',
  NO_VIGENTE: 'NO_VIGENTE',
  ARTICULO_INVALIDO: 'ARTICULO_INVALIDO',
  RENGLON_INEXISTENTE: 'RENGLON_INEXISTENTE',
  CONFLICTO_MATCHING_PRODUCTIVO: 'CONFLICTO_MATCHING_PRODUCTIVO',
  YA_CORREGIDO: 'YA_CORREGIDO',
  ARTICULO_NO_RESUELTO: 'ARTICULO_NO_RESUELTO',
})

// Pack Compra confirmado en la Revisión (decimal positivo): marca de un registro PENDIENTE originado en el traspaso experimental.
const packCompraRevisionValido = (valor) => typeof valor === 'string' && /^\d+(\.\d{1,6})?$/.test(valor.trim()) && Number(valor) > 0

// Qué registros guardados pueden restaurarse. Devuelve { candidatos: [{ numeroLinea, articuloId }], omitidos: [{ numeroLinea, motivo }] }.
// Restaura sólo si el registro está CONFIRMADO (o es un PENDIENTE del traspaso experimental), con el matching verificado por el operador, con la evidencia del renglón vigente
// (vigencia.vigente === true; sin huella o con evidencia cambiada no vale), con un artículo SES válido, sobre un renglón que existe,
// sin una corrección ya hecha en pantalla y sin contradecir el matching productivo (un artículo productivo distinto no se pisa).
// Si el artículo productivo ya es el mismo no hay nada que restaurar.
export const seleccionarRestauraciones = ({ matching, registros, correcciones = {} }) => {
  const candidatos = []
  const omitidos = []
  for (const registro of Object.values(registros ?? {})) {
    const numeroLinea = registro?.numeroLinea
    const omitir = (motivo) => omitidos.push({ numeroLinea, motivo })
    // Un registro PENDIENTE sólo restaura la asociación SES si viene del traspaso experimental (Pack Compra confirmado en la
    // Revisión). Restaurar el artículo no confirma la presentación documental: el registro sigue PENDIENTE y sin modalidad.
    const delTraspaso = registro?.estado === 'PENDIENTE' && packCompraRevisionValido(registro.packCompraConfirmadoRevision)
    if (registro?.estado !== 'CONFIRMADO' && !delTraspaso) { omitir(MOTIVOS_OMISION.NO_CONFIRMADA); continue }
    if (registro.matchingCorrecto !== true) { omitir(MOTIVOS_OMISION.MATCHING_NO_CONFIRMADO); continue }
    if (registro.vigencia?.vigente !== true) { omitir(MOTIVOS_OMISION.NO_VIGENTE); continue }
    if (!(Number.isSafeInteger(registro.articuloSesId) && registro.articuloSesId > 0)) { omitir(MOTIVOS_OMISION.ARTICULO_INVALIDO); continue }
    const renglon = (matching ?? []).find((item) => item.numeroLinea === numeroLinea)
    if (renglon == null) { omitir(MOTIVOS_OMISION.RENGLON_INEXISTENTE); continue }
    if (correcciones[numeroLinea] != null) { omitir(MOTIVOS_OMISION.YA_CORREGIDO); continue }
    const productivo = renglon.resolucionArticulo?.articuloId ?? null
    if (productivo === registro.articuloSesId) continue
    if (productivo !== null) { omitir(MOTIVOS_OMISION.CONFLICTO_MATCHING_PRODUCTIVO); continue }
    candidatos.push({ numeroLinea, articuloId: registro.articuloSesId })
  }
  return { candidatos, omitidos }
}

// Datos visuales del artículo (código y descripción) desde la ficha existente (articulosService.buscarPorId). Si no existe, no
// coincide o la lectura falla, no se restaura la asociación.
export const resolverArticuloVisual = async (articuloId, { buscarPorId, proveedorId }) => {
  try {
    const respuesta = await buscarPorId(articuloId, proveedorId ?? 0)
    const datos = respuesta?.data
    const ficha = Array.isArray(datos) ? datos[0] : datos
    const articulo = ficha != null && typeof ficha === 'object' ? articuloDesdeBusqueda(ficha) : null
    return articulo != null && articulo.articuloId === articuloId ? articulo : null
  } catch {
    return null
  }
}

// Correcciones a restaurar: { restauradas: { [numeroLinea]: articulo }, omitidos }.
export const hidratarCorrecciones = async ({ matching, registros, correcciones, buscarPorId, proveedorId }) => {
  const { candidatos, omitidos } = seleccionarRestauraciones({ matching, registros, correcciones })
  const resueltos = await Promise.all(candidatos.map(async ({ numeroLinea, articuloId }) => ({
    numeroLinea, articulo: await resolverArticuloVisual(articuloId, { buscarPorId, proveedorId }),
  })))
  const restauradas = {}
  for (const { numeroLinea, articulo } of resueltos) {
    if (articulo == null) omitidos.push({ numeroLinea, motivo: MOTIVOS_OMISION.ARTICULO_NO_RESUELTO })
    else restauradas[numeroLinea] = articulo
  }
  return { restauradas, omitidos }
}

// Mezcla las restauraciones con las correcciones actuales sin pisar nada: lo que el operador corrigió mientras la carga
// asíncrona terminaba, o en un renglón cuya versión cambió desde que empezó la hidratación, tiene prioridad.
export const aplicarRestauraciones = (actual, restauradas, { versionesInicio = {}, versionesActuales = {} } = {}) => {
  const siguiente = { ...actual }
  for (const [numeroLinea, articulo] of Object.entries(restauradas)) {
    if (siguiente[numeroLinea] != null) continue
    if ((versionesActuales[numeroLinea] ?? 0) !== (versionesInicio[numeroLinea] ?? 0)) continue
    siguiente[numeroLinea] = { ...articulo }
  }
  return siguiente
}
