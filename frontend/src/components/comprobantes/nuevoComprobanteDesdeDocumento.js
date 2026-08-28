export const solicitarCargaDesdeDocumento = ({
  tieneDatosIngresados,
  onDesdeDocumento,
  onRequiereConfirmacion,
}) => {
  if (typeof onDesdeDocumento !== 'function') return

  if (tieneDatosIngresados) {
    onRequiereConfirmacion()
    return
  }

  onDesdeDocumento()
}

export const confirmarCargaDesdeDocumento = (onDesdeDocumento) => {
  if (typeof onDesdeDocumento === 'function') onDesdeDocumento()
}
