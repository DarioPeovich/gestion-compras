// Presentación y validación de Tesorería. Los importes viajan como texto y se calculan con decimales exactos.
import Decimal from 'decimal.js'

import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'

export const TIPOS_CUENTA = Object.freeze({ CAJA: 'Caja', BANCO: 'Banco' })
export const ACTOS = Object.freeze({ apertura: 'Registrar saldo inicial', ingreso: 'Registrar ingreso', egreso: 'Registrar egreso' })

export const saldoRegistrado = (saldo) => (saldo === null ? 'Sin saldo inicial' : formatearMonto(saldo))
export const estaAbierta = (cuenta) => cuenta.saldo !== null

// El saldo de cada fila es el que quedó después de ese movimiento, por fecha efectiva e identificador sobre el historial completo.
export const conSaldoProgresivo = (movimientos) => {
  let saldo = new Decimal(0)
  return [...movimientos]
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)
    .map((m) => {
      saldo = m.sentido === 'ENTRADA' ? saldo.plus(m.importe) : saldo.minus(m.importe)
      return { ...m, saldo: saldo.toFixed(2) }
    })
}

// Tesorerías presentes en las cuentas autorizadas, para acotar la vista.
export const tesoreriasDe = (cuentas) => [...new Map(cuentas.map((c) => [c.tesoreriaId, { id: c.tesoreriaId, nombre: c.tesoreriaNombre }])).values()]

// `importe` es el texto numérico del campo. La apertura admite cero y, en banco, negativo; ingresos y egresos, sólo positivos.
export const errorDeImporte = (tipo, tipoCuenta, importe) => {
  if (importe === '') return 'Indique el importe.'
  if (!/^-?\d{1,13}(\.\d{0,2})?$/.test(importe)) return 'El importe admite hasta dos decimales.'
  const valor = new Decimal(importe)
  if (tipo !== 'apertura') return valor.greaterThan(0) ? null : 'Indique un importe mayor que cero.'
  return tipoCuenta === 'CAJA' && valor.lessThan(0) ? 'Una caja no admite saldo inicial negativo.' : null
}

export const nombreDeUsuario = (usuarios, usuarioId) => {
  const usuario = usuarios.find((u) => u.id === usuarioId)
  if (!usuario) return 'Usuario no disponible'
  const completo = [usuario.apellido, usuario.nombre].filter(Boolean).join(', ')
  return `${completo ? `${completo} (${usuario.login})` : usuario.login}${usuario.activo ? '' : ' · inactivo'}`
}
