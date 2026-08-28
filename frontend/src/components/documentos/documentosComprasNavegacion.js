export const ORIGEN_NUEVO_COMPROBANTE = 'nuevo-comprobante'

export const vieneDeNuevoComprobante = (state) =>
  state?.origen === ORIGEN_NUEVO_COMPROBANTE

export const volverANuevoComprobante = (navigate) => {
  navigate('/comprobantes/nuevo')
}
