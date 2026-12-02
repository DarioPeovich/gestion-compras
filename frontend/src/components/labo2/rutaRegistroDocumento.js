// A dónde lleva el botón habitual de la bandeja de Documentos de Compras («Registrar en Compras» / «Completar ingreso»).
// El circuito principal es el operativo (Preparación → Revisión → ingreso) y no depende del Laboratorio IA. Se decide con la última ejecución de SU
// familia: las experimentales no la desplazan. Los documentos ya resueltos por un circuito histórico conservan su camino. Sólo se lee: no consulta
// a la IA ni escribe, y no toma la reserva (la toma cada pantalla al abrirse).
export const FAMILIA_OPERATIVA = 'FISCAL_AUTONOMA_SIN_PACK_1'
const CODIGO_SIN_EJECUCION = 'LABO2_HIDRATACION_SIN_EJECUCION'

// Rechazos del servidor que significan «no hay una interpretación vigente utilizable» (no existe, quedó desactualizada o no sirve).
const sinInterpretacionVigente = (error) => [404, 409, 422].includes(error?.status) && error.code != null

const base = (documento) => `/documentos-compras/${documento.id}`
const confirmadoEnLaboratorio2 = (documento) => documento.listoParaCompletarEnIngreso === true && documento.revisadoEnLaboratorio2 === true

// Documentos resueltos por Review V2 (resuelto o en contingencia): su destino no depende de ninguna interpretación.
export const destinoHistoricoDirecto = (documento) => (
  documento.listoParaRegistrar === true || (documento.listoParaCompletarEnIngreso === true && documento.revisadoEnLaboratorio2 !== true)
    ? `${base(documento)}/ingresar`
    : null
)

export const resolverRutaDocumento = async (documento, { obtenerFuente, laboratorioHabilitado = false }) => {
  const directo = destinoHistoricoDirecto(documento)
  if (directo != null) return { ruta: directo }

  const leer = async (familia) => {
    try {
      return { fuente: await obtenerFuente(documento.id, familia) }
    } catch (error) {
      return { error }
    }
  }
  const ir = (pantalla) => ({ ruta: `${base(documento)}/${pantalla}` })
  const indeterminado = { ruta: null, mensaje: 'No se pudo determinar en qué paso continuar este documento. Volvé a intentarlo.' }
  const confirmado = confirmadoEnLaboratorio2(documento)
  const historico = () => ir(laboratorioHabilitado ? 'labo-2/review' : 'ingresar')

  const operativa = await leer(FAMILIA_OPERATIVA)
  if (operativa.error != null) {
    if (!sinInterpretacionVigente(operativa.error)) return indeterminado
    // Sin ejecución operativa: lo ya confirmado lo fue por el circuito histórico.
    if (confirmado && operativa.error.code === CODIGO_SIN_EJECUCION) return historico()
    return ir('preparacion-factura')
  }
  if (operativa.fuente?.contrato?.familia !== FAMILIA_OPERATIVA) return indeterminado
  if (!confirmado) return ir('revision-factura')
  // «Confirmada» exige las dos cosas: el documento confirmado y las decisiones ligadas a esta interpretación.
  if (operativa.fuente.confirmacionReview != null) return ir('ingreso-factura')

  // Documento confirmado y ejecución operativa sin decisiones: puede haberse confirmado antes con otra interpretación.
  const otra = await leer(null)
  if (otra.error != null && !sinInterpretacionVigente(otra.error)) return indeterminado
  return otra.fuente?.contrato?.familia !== FAMILIA_OPERATIVA && otra.fuente?.confirmacionReview != null ? historico() : ir('revision-factura')
}
