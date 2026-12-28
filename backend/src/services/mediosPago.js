// Catálogo de medios de pago (documento 14, sección 25). Se define y versiona acá; la base sólo guarda qué cuentas tienen habilitado cada código.
export const MEDIOS_PAGO = Object.freeze({
  EFECTIVO: Object.freeze({ tipoCuenta: 'CAJA', requiereReferencia: false }),
  // Representa una transferencia ya realizada.
  TRANSFERENCIA: Object.freeze({ tipoCuenta: 'BANCO', requiereReferencia: true }),
})

export const esMedio = (codigo) => Object.hasOwn(MEDIOS_PAGO, codigo)
export const compatible = (codigo, tipoCuenta) => esMedio(codigo) && MEDIOS_PAGO[codigo].tipoCuenta === tipoCuenta
// Valor inicial de una cuenta: se aplica sólo al crearla.
export const medioPredeterminado = (tipoCuenta) => Object.keys(MEDIOS_PAGO).find((codigo) => compatible(codigo, tipoCuenta))
// Códigos habilitados y vigentes en el catálogo para la cuenta, en el orden del catálogo.
export const mediosHabilitados = (tipoCuenta, habilitaciones) =>
  Object.keys(MEDIOS_PAGO).filter((codigo) => compatible(codigo, tipoCuenta) && habilitaciones.some((h) => h.medio === codigo))
