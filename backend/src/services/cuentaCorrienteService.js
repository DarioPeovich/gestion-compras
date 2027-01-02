// Cuenta Corriente de Proveedores calculada desde las operaciones originales (documento 14, sección 3.1). Sólo lectura: no hay tabla ni vista de
// movimientos derivados; este servicio es la única definición de qué opera sobre la deuda de un proveedor.
import { restarDecimal, sumarDecimal } from '../utils/decimalCompras.js'
import { CONDICION_DEFINITIVOS, WHERE_COMPROBANTES_CONSULTABLES } from './listadoComprobantesService.js'

const CERO = '0.000000'
const totalesDebeHaber = (filas) => ({
  totalDebe: filas.reduce((total, fila) => sumarDecimal(total, fila.debe), CERO),
  totalHaber: filas.reduce((total, fila) => sumarDecimal(total, fila.haber), CERO),
})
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

// Las dos fuentes originales del proveedor. Se llama dentro de una transacción para leerlas en la misma instantánea.
const leerFuentes = async (tx, proveedorId) => [
  await tx.compras_comprobantes.findMany({
    where: { ...CONDICION_DEFINITIVOS, proveedor_id: proveedorId, compras_comprobantes_tipo: { is: FILTRO_TIPOS_CUENTA_CORRIENTE } },
    select: {
      id: true, fecha: true, created_at: true, punto_venta: true, numero_comprobante: true, total: true, saldo: true,
      compras_comprobantes_tipo: { select: { descrip_abrev: true, descripcion: true, produce: true } },
    },
  }),
  await tx.compras_pagos.findMany({
    where: { proveedor_id: proveedorId },
    select: {
      id: true, fecha: true, created_at: true, importe_total: true, saldo: true, punto_venta: true, numero: true,
      estado: true, es_anticipo: true, anulacion_fecha: true, anulado_at: true,
    },
  }),
]
const INSTANTANEA = { isolationLevel: 'RepeatableRead' }

const operacionesDe = (comprobantes, pagos) => [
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
    // Un pago anulado conserva su crédito en la fecha original y suma el débito inverso en la fecha de la anulación.
    ...pagos.flatMap((p) => {
      const importe = sumarDecimal(p.importe_total.toString())
      const nombre = p.numero ? `Orden de Pago ${numeracion(p.punto_venta, p.numero)}` : 'Pago'
      const pago = {
        origen: 'PAGO', id: p.id, fecha: p.fecha, registrado: p.created_at, descripcion: nombre,
        esDebito: false, debito: CERO, credito: importe, saldoDocumento: p.saldo.toString(),
      }
      if (!p.anulacion_fecha) return [pago]
      return [pago, {
        origen: 'ANULACION_PAGO', id: p.id, fecha: p.anulacion_fecha, registrado: p.anulado_at, descripcion: `Anulación ${nombre}`,
        esDebito: true, debito: importe, credito: CERO, saldoDocumento: CERO,
      }]
    }),
].sort(enOrden)

export const consultarCuentaCorriente = async (db, proveedorId) => {
  // Una sola instantánea: los dos saldos se calculan sobre las mismas filas aunque haya altas en curso.
  const operaciones = operacionesDe(...await db.$transaction((tx) => leerFuentes(tx, proveedorId), INSTANTANEA))

  let saldo = CERO
  const movimientos = operaciones.map(({ origen, id, fecha, descripcion, debito, credito }) => {
    saldo = restarDecimal(sumarDecimal(saldo, debito), credito)
    return { origen, id, fecha: fecha.toISOString().slice(0, 10), descripcion, debito, credito, saldo }
  })

  const saldoGeneral = neto(operaciones) // control 1
  const saldoDocumentos = netoDeSaldos(operaciones) // control 2
  return { movimientos, saldoGeneral, saldoDocumentos, coinciden: saldoGeneral === saldoDocumentos }
}

// ── Composición de saldos actuales (documento 14, sección 30) ──
// Usa el saldo persistido de cada documento: no recalcula aplicaciones ni mira Tesorería.
const dia = (fecha) => fecha.toISOString().slice(0, 10)
const filaComprobante = (c, consultables) => ({
  origen: 'comprobante', id: c.id, detalle: consultables.has(c.id),
  tipo: c.compras_comprobantes_tipo.descripcion, tipo_codigo: c.compras_comprobantes_tipo.descrip_abrev,
  punto_venta: c.punto_venta, numero_comprobante: c.numero_comprobante,
})
// Un pago anterior sin estado no tiene detalle: se presenta con lo que quedó registrado.
const filaPago = (p) => ({
  origen: 'pago', id: p.id, detalle: p.estado !== null,
  tipo: p.estado === null ? 'Pago anterior' : p.es_anticipo ? 'Anticipo' : 'Orden de Pago', tipo_codigo: 'OrdPago',
  punto_venta: p.punto_venta, numero_comprobante: p.numero,
})

// Proveedor, comprobantes con detalle y fuentes en una sola instantánea. Devuelve null si el proveedor no existe en la base de la empresa.
const leerProveedor = (db, proveedorId) => db.$transaction(async (tx) => {
  const proveedor = await tx.compras_proveedores.findUnique({
    where: { id: proveedorId }, select: { id: true, razon_social: true, cuit: true, activo: true },
  })
  if (!proveedor) return null
  const consultables = await tx.compras_comprobantes.findMany({
    where: { ...WHERE_COMPROBANTES_CONSULTABLES, proveedor_id: proveedorId }, select: { id: true },
  })
  return { proveedor, consultables: new Set(consultables.map((c) => c.id)), fuentes: await leerFuentes(tx, proveedorId) }
}, INSTANTANEA)

export const consultarComposicionSaldos = async (db, proveedorId) => {
  const lectura = await leerProveedor(db, proveedorId)
  if (!lectura) return null

  const { proveedor, consultables, fuentes: [comprobantes, pagos] } = lectura
  const pendientes = [
    ...comprobantes.map((c) => ({
      doc: c, origen: 'COMPROBANTE', esDebito: c.compras_comprobantes_tipo.produce === 'D', original: c.total, datos: filaComprobante(c, consultables),
    })),
    // Registrados: ejecutados y anteriores sin estado. Una orden aplicada tiene saldo cero y sale por ese criterio.
    ...pagos.filter((p) => p.estado !== 'ANULADA').map((p) => ({ doc: p, origen: 'PAGO', esDebito: false, original: p.importe_total, datos: filaPago(p) })),
  ]
    .filter(({ doc }) => !doc.saldo.isZero())
    .map((f) => ({ ...f, fecha: f.doc.fecha, registrado: f.doc.created_at, id: f.doc.id }))
    .sort(enOrden)

  let acumulado = CERO
  const filas = pendientes.map(({ doc, esDebito, original, datos }) => {
    const pendiente = sumarDecimal(doc.saldo.toString())
    acumulado = esDebito ? sumarDecimal(acumulado, pendiente) : restarDecimal(acumulado, pendiente)
    return {
      ...datos, fecha: dia(doc.fecha), importeOriginal: sumarDecimal(original.toString()),
      debe: esDebito ? pendiente : CERO, haber: esDebito ? CERO : pendiente, saldo: acumulado,
    }
  })

  const saldoGeneral = neto(operacionesDe(comprobantes, pagos))
  return {
    proveedor, filas, saldoComposicion: acumulado, saldoGeneral, ...totalesDebeHaber(filas),
    diferencia: restarDecimal(saldoGeneral, acumulado), coinciden: saldoGeneral === acumulado,
  }
}

// ── Historial por período (documento 14, sección 30) ──
// `desde` y `hasta` son fechas de negocio inclusivas o null. El saldo progresivo nace antes de la primera operación, no del período.
export const consultarHistorialCuentaCorriente = async (db, proveedorId, { desde = null, hasta = null } = {}) => {
  const lectura = await leerProveedor(db, proveedorId)
  if (!lectura) return null

  const { proveedor, consultables, fuentes: [comprobantes, pagos] } = lectura
  const datos = new Map([
    ...comprobantes.map((c) => [`COMPROBANTE:${c.id}`, filaComprobante(c, consultables)]),
    ...pagos.map((p) => [`PAGO:${p.id}`, filaPago(p)]),
  ])
  const inicio = desde && dia(desde)
  const fin = hasta && dia(hasta)

  let saldo = CERO
  let saldoAnterior = CERO
  let saldoCierre = CERO
  const filas = []
  const operaciones = operacionesDe(comprobantes, pagos)
  for (const { origen, id, fecha, debito, credito } of operaciones) {
    saldo = restarDecimal(sumarDecimal(saldo, debito), credito)
    const diaOperacion = dia(fecha)
    if (inicio && diaOperacion < inicio) saldoAnterior = saldo
    if (fin && diaOperacion > fin) continue
    saldoCierre = saldo
    if (inicio && diaOperacion < inicio) continue
    const anulacion = origen === 'ANULACION_PAGO'
    filas.push({ ...datos.get(`${anulacion ? 'PAGO' : origen}:${id}`), anulacion, fecha: diaOperacion, debe: debito, haber: credito, saldo })
  }

  return {
    proveedor, desde: inicio, hasta: fin, filas, saldoAnterior, saldoCierre,
    ...totalesDebeHaber(filas),
    saldoGeneral: neto(operaciones),
  }
}
