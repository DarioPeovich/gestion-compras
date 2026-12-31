// Selección de comprobantes de una Orden de Pago (documento 14, sección 24). Sólo valida y suma con decimales exactos: la distribución entre
// créditos y débitos la calcula el servidor. Los importes viajan como texto y nunca se redondean ni se ajustan.
import Decimal from 'decimal.js'

import { formatearMonto } from '../comprobantes/detalle/detalleComprobante.js'
import { formatearNumero } from '../comprobantes/listado/listadoComprobantes.js'

const CERO = new Decimal(0)
export const decimalesDe = (tipo) => (tipo === 'ANTICIPO' ? 2 : 6)
export const claveDe = (fila) => `${fila.tipo}:${fila.id}`

// El backend rotula con el código del tipo; acá se muestra su nombre habitual.
export const nombreDocumento = (documento) => {
  const [codigo, numero = ''] = documento.comprobante.split(' ')
  if (documento.tipo === 'ANTICIPO') return `Anticipo ${numero}`
  const [puntoVenta, correlativo] = numero.split('-')
  return `${documento.descripcion} ${formatearNumero(Number(puntoVenta), Number(correlativo), codigo)}`
}

const importeValido = (texto) => (/^\d+(\.\d*)?$/.test(texto ?? '') ? new Decimal(texto) : null)

export const errorDeImporte = (fila, texto) => {
  if (!texto) return 'Indique el importe.'
  const valor = importeValido(texto)
  if (!valor || !valor.greaterThan(0)) return 'Indique un importe mayor que cero.'
  const maximo = decimalesDe(fila.tipo)
  if (valor.decimalPlaces() > maximo) return `El importe admite hasta ${maximo} decimales.`
  if (valor.greaterThan(fila.saldo)) return `Supera el saldo disponible (${formatearMonto(fila.saldo)}).`
  return null
}

// Totales de las filas elegidas. `exceso` es lo que hay que reducir cuando los créditos superan a los débitos.
export const resumir = ({ debitos, creditos }, elegidas, importes) => {
  const de = (filas) => filas.filter((f) => elegidas.has(claveDe(f)))
  const sumar = (filas) => filas.reduce((total, f) => total.plus(importeValido(importes[claveDe(f)]) ?? CERO), CERO)
  const [d, c] = [de(debitos), de(creditos)]
  const [totalDebitos, totalCreditos] = [sumar(d), sumar(c)]
  const neto = totalDebitos.minus(totalCreditos)
  const validas = [...d, ...c].every((f) => !errorDeImporte(f, importes[claveDe(f)]))
  return {
    totalDebitos: totalDebitos.toFixed(), totalCreditos: totalCreditos.toFixed(),
    neto: neto.isNegative() ? null : neto.toFixed(), exceso: neto.isNegative() ? neto.negated().toFixed() : null,
    puedeRevisar: d.length > 0 && validas && !neto.isNegative(),
  }
}

export const pedidoDePreparacion = (proveedorId, { debitos, creditos }, elegidas, importes) => {
  const de = (filas) => filas.filter((f) => elegidas.has(claveDe(f))).map((f) => ({ tipo: f.tipo, id: f.id, importe: importes[claveDe(f)] }))
  return { proveedorId, debitos: de(debitos), creditos: de(creditos) }
}

// Explica un rechazo de la preparación y señala las filas que la respuesta permita identificar.
export const explicarRechazo = (error) => {
  const d = error.detalle ?? {}
  const fila = d.tipo && d.id ? [`${d.tipo}:${d.id}`] : []
  if (error.code === 'IMPORTE_EXCEDE_SALDO') {
    return { mensaje: 'El saldo de un comprobante es menor que el importe indicado. Revise la fila señalada, que muestra el saldo vigente.', filas: fila, saldo: d.saldo }
  }
  if (error.code === 'DOCUMENTO_NO_ELEGIBLE') return { mensaje: 'Un comprobante ya no está disponible. Quite la selección de la fila señalada.', filas: fila }
  if (error.code === 'DISTRIBUCION_NO_REPRESENTABLE') {
    const debito = d.debitoId ? [`FACTURA:${d.debitoId}`, `NOTA_DEBITO:${d.debitoId}`] : []
    const origen = d.origenId ? [`${d.origen}:${d.origenId}`] : []
    return {
      mensaje: `${d.neto ? `El importe a pagar (${formatearMonto(d.neto)}) no se puede expresar en centavos.` : 'La distribución no se puede expresar en centavos.'} Revise los decimales de los importes${d.debitoId || d.origenId ? ' de las filas señaladas' : ''}: no se redondea ni se ajusta ninguno.`,
      filas: [...debito, ...origen],
    }
  }
  return { mensaje: error.status ? error.message : 'No se pudo preparar la selección. Vuelva a intentarlo.', filas: [] }
}
