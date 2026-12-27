// Reglas comunes a las aplicaciones de Cuenta Corriente hechas desde un pago, un anticipo o una nota de crédito: qué factura admite una
// aplicación, cómo se informa su saldo, el bloqueo y el permiso que se exige.
import { Prisma } from '@prisma/client'

import { CONDICION_DEFINITIVOS } from './listadoComprobantesService.js'
import { rechazo } from './tesoreriaMovimientosService.js'

// Facturas definitivamente registradas que generan deuda.
export const FACTURA_ELEGIBLE = Object.freeze({ ...CONDICION_DEFINITIVOS, compras_comprobantes_tipo: { is: { produce: 'D', descrip_abrev: { startsWith: 'FacCmp_' } } } })
export const INCLUIR_FACTURA = { compras_comprobantes_tipo: { select: { descrip_abrev: true } } }

export const numeracion = (puntoVenta, numero) => `${String(puntoVenta).padStart(4, '0')}-${String(numero).padStart(8, '0')}`
export const rotuloDe = (c) => `${c.compras_comprobantes_tipo.descrip_abrev} ${numeracion(c.punto_venta, c.numero_comprobante)}`
// El pago admite dos decimales: el máximo es el saldo truncado y el resto queda pendiente.
export const limites = (saldo) => {
  const maximo = saldo.greaterThan(0) ? saldo.toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN) : new Prisma.Decimal(0)
  return { saldoExacto: saldo.toFixed(6), maximoPagable: maximo.toFixed(2), residuo: saldo.greaterThan(0) ? saldo.minus(maximo).toFixed(6) : '0.000000' }
}

export const bloquearFactura = async (tx, id) => {
  await tx.$queryRaw`SELECT id FROM compras_comprobantes WHERE id = ${id} FOR UPDATE`
  return tx.compras_comprobantes.findFirst({ where: { ...FACTURA_ELEGIBLE, id }, include: INCLUIR_FACTURA })
}

export const crearExigirPermisos = (exigirOperador) => async (db, { usuarioId, empresaId }, permisos) => {
  await exigirOperador(usuarioId, empresaId)
  const fila = await db.compras_ordenes_pago_permisos.findUnique({ where: { usuario_id: usuarioId } })
  for (const permiso of permisos) {
    if (!fila?.[permiso]) throw rechazo(`El usuario no tiene permiso para ${permiso} órdenes de pago`, 'SIN_PERMISO', 403)
  }
}
