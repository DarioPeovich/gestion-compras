// A dónde lleva el botón habitual de la bandeja de Documentos de Compras («Continuar»).
// Manda la persistencia operativa (PostgreSQL): la ejecución vigente de la familia operativa. Los indicadores del documento (datos_json) no la
// sustituyen: sin ejecución, Preparación; con ejecución, Revisión; con la confirmación ligada a esa ejecución y el documento confirmado, ingreso.
// No se leen archivos ni circuitos históricos o experimentales. Sólo se lee: no consulta a la IA ni escribe, y no toma la reserva (la toma cada pantalla).
export const FAMILIA_OPERATIVA = 'FISCAL_AUTONOMA_SIN_PACK_1'

// Rechazos del servidor que significan «no hay una interpretación vigente utilizable» (no existe, quedó desactualizada o no sirve).
const sinInterpretacionVigente = (error) => [404, 409, 422].includes(error?.status) && error.code != null

export const resolverRutaDocumento = async (documento, { obtenerFuente }) => {
  const ir = (pantalla) => ({ ruta: `/documentos-compras/${documento.id}/${pantalla}` })
  const indeterminado = { ruta: null, mensaje: 'No se pudo determinar en qué paso continuar este documento. Volvé a intentarlo.' }

  let fuente
  try {
    fuente = await obtenerFuente(documento.id, FAMILIA_OPERATIVA)
  } catch (error) {
    return sinInterpretacionVigente(error) ? ir('preparacion-factura') : indeterminado
  }
  if (fuente?.contrato?.familia !== FAMILIA_OPERATIVA) return indeterminado

  // «Confirmada» exige las dos cosas: las decisiones ligadas a esta interpretación y el documento confirmado desde la revisión económica.
  const confirmado = documento.listoParaCompletarEnIngreso === true && documento.revisadoEnLaboratorio2 === true
  return ir(confirmado && fuente.confirmacionReview != null ? 'ingreso-factura' : 'revision-factura')
}
