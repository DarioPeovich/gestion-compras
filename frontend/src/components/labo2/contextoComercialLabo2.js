// Laboratorio 2 — contexto comercial habitual del proveedor, informado por el operador para la factura que está consultando.
//
// Es información para que la IA razone mejor: cómo expresa habitualmente este proveedor la cantidad impresa de sus renglones. No es una
// confirmación de la modalidad de esta factura, no se guarda como dato del proveedor y no se reutiliza en otra factura ni en otra consulta:
// viaja en el cuerpo de UNA consulta y el servidor la valida y la registra en esa ejecución.

export const MODALIDADES_HABITUALES = Object.freeze([
  Object.freeze({ valor: 'UNIDADES_FISICAS', etiqueta: 'Unidades físicas', ayuda: 'La cantidad impresa cuenta unidades individuales (botellas, paquetes sueltos), aunque la descripción nombre un pack.' }),
  Object.freeze({ valor: 'PRESENTACIONES', etiqueta: 'Presentaciones comerciales', ayuda: 'La cantidad impresa cuenta packs, cajas o bultos de varias unidades.' }),
])
export const MAX_OBSERVACION_CONTEXTO = 500

export const CONTEXTO_COMERCIAL_VACIO = Object.freeze({ modalidadHabitual: '', observacion: '' })

// Estado del formulario (por documento) → contexto para el servidor (null si el operador no informó ninguno).
export const contextoComercialParaConsulta = (estado) => {
  const valor = estado?.modalidadHabitual
  if (!MODALIDADES_HABITUALES.some((opcion) => opcion.valor === valor)) return null
  const observacion = typeof estado.observacion === 'string' ? estado.observacion.trim().slice(0, MAX_OBSERVACION_CONTEXTO) : ''
  return observacion === '' ? { modalidadHabitual: valor } : { modalidadHabitual: valor, observacion }
}

// El contexto informado pertenece a un único documento: si el operador cambia de factura, vuelve a estar vacío.
export const contextoVigenteDelDocumento = (estado, documentoId) => (
  estado?.documentoId === documentoId ? { modalidadHabitual: estado.modalidadHabitual, observacion: estado.observacion } : CONTEXTO_COMERCIAL_VACIO
)

export const etiquetaContextoComercial = (contexto) => {
  const opcion = MODALIDADES_HABITUALES.find(({ valor }) => valor === contexto?.modalidadHabitual)
  return opcion == null ? 'sin informar' : opcion.etiqueta.toLowerCase()
}
