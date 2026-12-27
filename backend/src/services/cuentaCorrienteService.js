// Cuenta Corriente de Proveedores calculada desde las operaciones originales (documento 14, sección 3.1). Sólo lectura: no hay tabla ni vista de
// movimientos derivados; este servicio es la única definición de qué opera sobre la deuda de un proveedor.
import { restarDecimal, sumarDecimal } from '../utils/decimalCompras.js'
import { CONDICION_DEFINITIVOS } from './listadoComprobantesService.js'

const CERO = '0.000000'
// El efecto lo da `produce` (D aumenta la deuda, C la reduce), nunca `factor`: el remito también vale 1. La Orden de Pago es un crédito, pero
// los pagos salen de compras_pagos y no de un comprobante.
const FILTRO_TIPOS_CUENTA_CORRIENTE = Object.freeze({ produce: { in: ['D', 'C'] }, descrip_abrev: { not: 'OrdPago' } })

const numeracion = (puntoVenta, numero) => `${String(puntoVenta).padStart(4, '0')}-${String(numero).padStart(8, '0')}`
const neto = (filas) => restarDecimal(
  sumarDecimal(...filas.map((fila) => fila.debito)),
  sumarDecimal(...filas.map((fila) => fila.credito)),
)
// El signo del saldo individual es el mismo que el del importe de la operación.
const netoDeSaldos = (filas) => filas.reduce(
  (total, fila) => (fila.esDebito ? sumarDecimal(total, fila.saldoDocumento) : restarDecimal(total, fila.saldoDocumento)),
  CERO,
)
const enOrden = (x, y) => x.fecha - y.fecha || x.registrado - y.registrado || x.origen.localeCompare(y.origen) || x.id - y.id

export const consultarCuentaCorriente = async (db, proveedorId) => {
  // Una sola instantánea: los dos saldos se calculan sobre las mismas filas aunque haya altas en curso.
  const [comprobantes, pagos] = await db.$transaction(async (tx) => [
    await tx.compras_comprobantes.findMany({
      where: { ...CONDICION_DEFINITIVOS, proveedor_id: proveedorId, compras_comprobantes_tipo: { is: FILTRO_TIPOS_CUENTA_CORRIENTE } },
      select: {
        id: true, fecha: true, created_at: true, punto_venta: true, numero_comprobante: true, total: true, saldo: true,
        compras_comprobantes_tipo: { select: { descrip_abrev: true, produce: true } },
      },
    }),
    await tx.compras_pagos.findMany({
      where: { proveedor_id: proveedorId },
      select: { id: true, fecha: true, created_at: true, importe_total: true, saldo: true },
    }),
  ], { isolationLevel: 'RepeatableRead' })

  const operaciones = [
    ...comprobantes.map((c) => {
      const esDebito = c.compras_comprobantes_tipo.produce === 'D'
      const total = c.total.toString()
      return {
        origen: 'COMPROBANTE',
        id: c.id,
        fecha: c.fecha,
        registrado: c.created_at,
        descripcion: `${c.compras_comprobantes_tipo.descrip_abrev} ${numeracion(c.punto_venta, c.numero_comprobante)}`,
        esDebito,
        debito: esDebito ? sumarDecimal(total) : CERO,
        credito: esDebito ? CERO : sumarDecimal(total),
        saldoDocumento: c.saldo.toString(),
      }
    }),
    ...pagos.map((p) => ({
      origen: 'PAGO',
      id: p.id,
      fecha: p.fecha,
      registrado: p.created_at,
      descripcion: 'Pago',
      esDebito: false,
      debito: CERO,
      credito: sumarDecimal(p.importe_total.toString()),
      saldoDocumento: p.saldo.toString(),
    })),
  ].sort(enOrden)

  let saldo = CERO
  const movimientos = operaciones.map(({ origen, id, fecha, descripcion, debito, credito }) => {
    saldo = restarDecimal(sumarDecimal(saldo, debito), credito)
    return { origen, id, fecha: fecha.toISOString().slice(0, 10), descripcion, debito, credito, saldo }
  })

  const saldoGeneral = neto(operaciones) // control 1
  const saldoDocumentos = netoDeSaldos(operaciones) // control 2
  return { movimientos, saldoGeneral, saldoDocumentos, coinciden: saldoGeneral === saldoDocumentos }
}
