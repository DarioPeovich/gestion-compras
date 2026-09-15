const PATRON_PERIODO_FISCAL = /^(0[1-9]|1[0-2])\/\d{4}$/
const PATRON_FECHA_DOCUMENTAL = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/

export const periodoFiscalValido = (valor) => (
  typeof valor === 'string' && PATRON_PERIODO_FISCAL.test(valor)
)

const periodoDesdeFecha = (valor) => {
  if (typeof valor !== 'string') return ''
  const partes = PATRON_FECHA_DOCUMENTAL.exec(valor)
  if (!partes) return ''

  const anio = Number(partes[1])
  const mes = Number(partes[2])
  const dia = Number(partes[3])
  const fecha = new Date(Date.UTC(anio, mes - 1, dia))
  if (
    fecha.getUTCFullYear() !== anio
    || fecha.getUTCMonth() !== mes - 1
    || fecha.getUTCDate() !== dia
  ) return ''

  return `${partes[2]}/${partes[1]}`
}

const periodosRecientes = (ahora) => Array.from({ length: 3 }, (_, indice) => {
  const fecha = new Date(ahora.getFullYear(), ahora.getMonth() - indice, 1)
  return `${String(fecha.getMonth() + 1).padStart(2, '0')}/${fecha.getFullYear()}`
})

export const prepararPeriodoFiscal = ({
  periodoFiscal = null,
  fechaEmision = null,
  ahora = new Date(),
} = {}) => {
  const periodoExplicito = periodoFiscal != null && periodoFiscal !== ''
  const seleccionado = periodoExplicito
    ? (periodoFiscalValido(periodoFiscal) ? periodoFiscal : '')
    : periodoDesdeFecha(fechaEmision)
  const opciones = periodosRecientes(ahora)

  if (seleccionado && !opciones.includes(seleccionado)) opciones.push(seleccionado)

  return {
    seleccionado,
    opciones,
    requiereOperador: seleccionado === '',
  }
}
