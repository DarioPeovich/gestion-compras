// Laboratorio IA (Etapa 2.4): coordina «Nueva consulta IA» con INTEGRAL_5. Lógica sin React para poder probarla por comportamiento.
//
//  - La entrada (LABORATORIO_IA_ENTRADA_2) la arma el SERVIDOR con las confirmaciones de la sección C: acá no se envía matching ni
//    presentaciones; el POST va sin datos.
//  - Antes de abrir el diálogo de confirmación se vuelve a pedir la preparación al servidor; si no está preparada (`preparada !== true`)
//    el diálogo no se abre y no hay forma de confirmar.
//  - Una confirmación = un solo POST: mientras hay una consulta en curso no se acepta otra. Sin reintentos automáticos.
//  - La preparación queda asociada a la firma de las confirmaciones de la sección C con que se calculó: si cambian, deja de ser vigente.

export const PROMPT_INTEGRAL_5 = 'LABORATORIO_IA_PROMPT_7'
export const ENTRADA_INTEGRAL_5 = 'LABORATORIO_IA_ENTRADA_2'
export const RESPUESTA_INTEGRAL_5 = 'LABORATORIO_IA_INTEGRAL_5'

export const estadoInicialConsulta = Object.freeze({
  preparacion: null, // resultado del servidor (preparada, entrada, problemas, advertencias…) o null
  firmaPreparada: null, // firma de las confirmaciones de la sección C con que se calculó
  preparando: false,
  errorPreparacion: '',
  dialogoAbierto: false,
  ejecutando: false,
  error: '',
})

// Firma estable de las confirmaciones de la sección C (registros vigentes e historial de invalidadas).
export const firmaConfirmaciones = (estadoPresentaciones) => JSON.stringify([
  Object.values(estadoPresentaciones?.registros ?? {}).map((registro) => [registro.numeroLinea, registro.articuloSesId, registro.estado, registro.matchingCorrecto, registro.modoFacturacion, registro.unidadesPorPack, registro.confirmadoEn, registro.vigencia?.vigente ?? null]),
  Object.values(estadoPresentaciones?.invalidadas ?? {}).map((lista) => lista.length),
])

// ¿La preparación mostrada corresponde a las confirmaciones actuales?
export const preparacionVigente = (estado, firmaActual) => estado.preparacion != null && estado.firmaPreparada === firmaActual
export const puedeConsultar = (estado, firmaActual) => preparacionVigente(estado, firmaActual) && estado.preparacion.preparada === true && !estado.ejecutando

export function crearCoordinadorConsulta({ documentoId, api, alCambiar = () => {} }) {
  let estado = estadoInicialConsulta
  let liberado = false
  let enCurso = false
  const publicar = (cambios) => {
    estado = { ...estado, ...cambios }
    if (!liberado) alCambiar(estado)
  }

  // Pide la preparación al servidor; ante un error no queda ninguna preparación (nunca se asume preparada).
  const preparar = async (firma) => {
    publicar({ preparando: true, errorPreparacion: '' })
    try {
      const preparacion = await api.preparar(documentoId)
      publicar({ preparacion, firmaPreparada: firma, preparando: false })
      return preparacion
    } catch (causa) {
      publicar({ preparacion: null, firmaPreparada: null, preparando: false, errorPreparacion: causa?.message || 'No se pudo preparar la entrada INTEGRAL_5.' })
      return null
    }
  }

  return {
    obtenerEstado: () => estado,
    preparar,

    // Refresca la preparación y sólo abre el diálogo si está preparada.
    pedirConfirmacion: async (firma) => {
      if (enCurso || estado.preparando) return { abrir: false }
      const preparacion = await preparar(firma)
      if (preparacion?.preparada !== true) {
        publicar({ dialogoAbierto: false })
        return { abrir: false }
      }
      publicar({ dialogoAbierto: true })
      return { abrir: true }
    },

    cancelar: () => publicar({ dialogoAbierto: false }),

    // Una confirmación produce un solo POST (una segunda llamada mientras tanto se ignora). Devuelve la ejecución, abierta con su
    // detalle (donde está la evaluación económica) si se pudo leer.
    confirmar: async (firmaActual) => {
      if (enCurso || !estado.dialogoAbierto || !puedeConsultar(estado, firmaActual)) return null
      enCurso = true
      publicar({ dialogoAbierto: false, ejecutando: true, error: '' })
      try {
        const nueva = await api.interpretar(documentoId)
        let ejecucion = nueva
        if (nueva?.ejecucionId != null) {
          try {
            ejecucion = await api.abrir(documentoId, nueva.ejecucionId)
          } catch {
            // Se conserva el resultado de la consulta; el detalle se puede abrir desde el historial.
          }
        }
        return { ejecucion, guardada: nueva?.guardada !== false }
      } catch (causa) {
        publicar({ error: causa?.message || 'No se pudo completar la interpretación.' })
        return null
      } finally {
        enCurso = false
        publicar({ ejecutando: false })
      }
    },

    liberar: () => { liberado = true },
  }
}
