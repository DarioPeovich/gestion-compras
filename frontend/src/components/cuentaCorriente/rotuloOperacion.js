import { rotuloComprobante } from '../comprobantes/detalle/detalleComprobante.js'

// Un pago anterior no tiene numeración: se identifica por su registro. La anulación nombra al documento que anula.
export const rotuloOperacion = (fila) => {
  const nombre = fila.numero_comprobante === null ? `${fila.tipo} (registro ${fila.id})` : rotuloComprobante(fila)
  return fila.anulacion ? `Anulación ${nombre}` : nombre
}
