// Acción puntual sobre un documento (extraer, eliminar) fuera de sus pantallas de trabajo: toma la reserva, ejecuta y la suelta. Si esta pestaña ya
// la tenía para trabajar, no la suelta. Si la tiene otro operador (u otra pestaña), no ejecuta nada.
export class FacturaEnUsoError extends Error {
  constructor(reserva) {
    super(`La factura está en uso: la está trabajando ${reserva?.titular?.login ?? 'otro operador'}.`)
    this.name = 'FacturaEnUsoError'
    this.code = 'FACTURA_EN_USO'
  }
}

export const ejecutarConReserva = async (registro, documentoId, accion) => {
  const yaLaTenia = registro.obtener(documentoId)?.editable === true && !registro.abandonada(documentoId)
  const reserva = await registro.adquirir(documentoId)
  if (reserva?.editable !== true) throw new FacturaEnUsoError(reserva)
  try {
    return await accion()
  } finally {
    // `abandonar` espera a que terminen las modificaciones en vuelo del documento antes de soltar.
    if (!yaLaTenia) registro.abandonar(documentoId)
  }
}
