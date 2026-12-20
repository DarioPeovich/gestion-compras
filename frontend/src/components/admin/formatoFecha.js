// Fechas y horas con el huso horario local y formato de 24 horas (hourCycle h23: la medianoche es 00:xx, nunca 24:xx).
const OPCIONES = { hourCycle: 'h23', hour12: false }

export const fechaHora24 = (valor) => {
  const fecha = new Date(valor)
  return Number.isNaN(fecha.getTime()) ? '—' : fecha.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium', ...OPCIONES })
}

export const hora24 = (valor) => {
  const fecha = new Date(valor)
  return Number.isNaN(fecha.getTime()) ? '' : fecha.toLocaleTimeString('es-AR', { timeStyle: 'medium', ...OPCIONES })
}
