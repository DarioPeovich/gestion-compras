// Carga de medios del dinero nuevo. Qué medios admite cada cuenta lo informa el servidor; acá sólo están la etiqueta y el formulario de cada código.
import Decimal from 'decimal.js'

export const MEDIOS = Object.freeze({
  EFECTIVO: Object.freeze({ etiqueta: 'Efectivo', rotuloCuenta: 'Caja', pideReferencia: false }),
  TRANSFERENCIA: Object.freeze({ etiqueta: 'Transferencia', rotuloCuenta: 'Cuenta bancaria', pideReferencia: true }),
})
export const etiquetaMedio = (codigo) => MEDIOS[codigo]?.etiqueta ?? codigo

// Cuentas en las que se puede cargar algún medio: abiertas y con un medio habilitado. El servidor ya entrega sólo las autorizadas.
export const cuentasAptas = (cuentas) => cuentas.filter((c) => c.saldo !== null && (c.medios ?? []).some((m) => Object.hasOwn(MEDIOS, m)))
export const admite = (cuenta, medio) => Boolean(cuenta?.medios.includes(medio))

export const errorDeImporteDeMedio = (texto) => {
  if (!texto) return 'Indique el importe.'
  if (!/^\d{1,13}(\.\d{0,2})?$/.test(texto)) return 'El importe admite hasta dos decimales.'
  return new Decimal(texto).greaterThan(0) ? null : 'Indique un importe mayor que cero.'
}

// Diferencia exacta entre el neto y lo cargado: positiva falta cubrir, negativa es exceso.
export const cobertura = (neto, lineas) => {
  const cargado = lineas.reduce((total, l) => total.plus(l.importe), new Decimal(0))
  const diferencia = new Decimal(neto).minus(cargado)
  return { cargado: cargado.toFixed(), falta: diferencia.greaterThan(0) ? diferencia.toFixed() : null, exceso: diferencia.lessThan(0) ? diferencia.negated().toFixed() : null }
}

export const fechaVisible = (fecha) => fecha.split('-').reverse().join('/')
