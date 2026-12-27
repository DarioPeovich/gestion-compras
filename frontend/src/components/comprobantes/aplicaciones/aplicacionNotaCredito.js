// Lógica de la aplicación de una nota de crédito a una factura. Los importes viajan como texto y se calculan con decimales exactos (hasta seis).
import Decimal from 'decimal.js'

export const esNotaCredito = (codigo) => typeof codigo === 'string' && (codigo.startsWith('NCCmp_') || codigo === 'NCInt_Cmp')

export const tieneCredito = (nota) => new Decimal(nota.disponible).greaterThan(0)

export const maximoAplicable = (nota, factura) => Decimal.min(nota.disponible, factura.saldo).toFixed()

// Cómo quedan ambos saldos, o el motivo por el que el importe no se puede confirmar.
export const simularAplicacion = (nota, factura, importe) => {
  if (!/^\d+(\.\d{0,6})?$/.test(importe ?? '') || !new Decimal(importe).greaterThan(0)) return { error: 'Indique un importe mayor que cero.' }
  const valor = new Decimal(importe)
  if (valor.greaterThan(maximoAplicable(nota, factura))) return { error: 'El importe supera el máximo aplicable.' }
  return { saldoNota: new Decimal(nota.disponible).minus(valor).toFixed(), saldoFactura: new Decimal(factura.saldo).minus(valor).toFixed() }
}

export const hoy = (ahora = new Date()) => `${ahora.getFullYear()}-${String(ahora.getMonth() + 1).padStart(2, '0')}-${String(ahora.getDate()).padStart(2, '0')}`
export const fechaMinima = (...fechas) => fechas.filter(Boolean).sort().at(-1)
export const errorDeFecha = (fecha, minima, maxima = hoy()) => {
  if (!fecha) return 'Indique la fecha.'
  if (minima && fecha < minima) return `La fecha no puede ser anterior al ${minima.split('-').reverse().join('/')}.`
  return fecha > maxima ? 'La fecha no puede ser futura.' : null
}

// randomUUID sólo existe en contextos seguros; al entrar por la red local en HTTP se arma con getRandomValues.
export const nuevaOperacionId = (cripto = globalThis.crypto) => {
  if (typeof cripto.randomUUID === 'function') return cripto.randomUUID()
  const bytes = cripto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// Un reintento del mismo pedido conserva su identidad: si el primero se había guardado, no se aplica dos veces.
export const crearIdentidades = (generar = nuevaOperacionId) => {
  let anterior = null
  return (pedido) => {
    const clave = JSON.stringify(pedido)
    if (anterior?.clave !== clave) anterior = { clave, id: generar() }
    return anterior.id
  }
}

// Sin un rechazo con código del servidor (red caída, error interno, respuesta ilegible) no se sabe si el pedido se guardó.
export const esResultadoIncierto = (error) => !(error?.status >= 400 && error.status < 500 && error.code)

// Mensajes para el operador según el rechazo del servidor.
const MENSAJES = {
  SALDOS_CAMBIARON: 'Los saldos cambiaron mientras revisaba. Controle los importes vigentes y vuelva a confirmar.',
  IMPORTE_EXCEDE_SALDO: 'El importe supera lo que hoy se puede aplicar. Revíselo y vuelva a confirmar.',
  FACTURA_NO_ELEGIBLE: 'La factura ya no admite la aplicación. Elija otra.',
  FECHA_ANTERIOR: 'La fecha es anterior a la permitida para estos documentos.',
  ESTADO_INCOMPATIBLE: 'La aplicación ya había sido revertida.',
  SIN_PERMISO: 'Su usuario no tiene permiso para aplicar ni revertir notas de crédito.',
  SIN_AUTORIZACION: 'Su usuario no puede realizar esta operación.',
  NO_ENCONTRADO: 'El documento ya no está disponible.',
}
export const mensajeDeRechazo = (error) => MENSAJES[error?.code]
  ?? 'No se pudo confirmar. Vuelva a intentar: si ya se había guardado, no se repetirá.'
