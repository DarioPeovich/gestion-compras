// Consulta de las aplicaciones de Cuenta Corriente y del acto que las originó (documento 14, sección 29.5). Sólo lectura: presenta los vínculos
// registrados, sin reconstruir los que falten, sin leer el resultado guardado de las operaciones y sin exigir permisos operativos.
import { Prisma } from '@prisma/client'

import prismaGlobal from '../config/prismaGlobal.js'
import { habilitacionDe, restitucionesDe } from './accionesAnulacionService.js'
import { interpretarId, nombreRegistrado } from './detalleComprobanteService.js'
import { ConsultaComprobantesError, WHERE_COMPROBANTES_CONSULTABLES } from './listadoComprobantesService.js'
import { TIPO_CONFIRMACION_CONJUNTA } from './tiposOperacion.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const importe = (valor) => (valor == null ? null : valor.toFixed())
const dia = (valor) => (valor == null ? null : valor.toISOString().slice(0, 10))

const DOCUMENTO = { select: { id: true, punto_venta: true, numero_comprobante: true, compras_comprobantes_tipo: { select: { descripcion: true, descrip_abrev: true } } } }
export const INCLUIR_VINCULOS = Object.freeze({
  compras_nota_credito: DOCUMENTO, compras_factura: DOCUMENTO, compras_nota_debito: DOCUMENTO,
  compras_pagos: { select: { id: true, es_anticipo: true, estado: true, punto_venta: true, numero: true } },
})

// `origen` e `id` identifican el detalle que se puede abrir; un pago anterior sin estado no tiene detalle.
const documento = (c) => c && {
  origen: 'comprobante', id: c.id,
  tipo: c.compras_comprobantes_tipo.descripcion, tipo_codigo: c.compras_comprobantes_tipo.descrip_abrev,
  punto_venta: c.punto_venta, numero_comprobante: c.numero_comprobante,
}
const pagoComoDocumento = (p) => p && {
  origen: 'pago', id: p.estado ? p.id : null,
  tipo: p.es_anticipo ? 'Anticipo' : 'Orden de Pago', tipo_codigo: 'OrdPago', punto_venta: p.punto_venta, numero_comprobante: p.numero,
}

// El acto de cada aplicación. La orden creada por la misma operación tiene prioridad. El pago de un anticipo identifica al crédito, no al acto;
// el de una orden directa anterior, a su orden. Sin identidad registrada no hay acto.
export const actosDe = async (db, filas) => {
  const operaciones = [...new Set(filas.map((a) => a.operacion_id).filter(Boolean))]
  const ordenes = operaciones.length === 0 ? [] : await db.compras_pagos.findMany({
    where: { operacion_id: { in: operaciones }, es_anticipo: false, estado: { in: ['EJECUTADA', 'ANULADA'] } },
    select: { id: true, operacion_id: true },
  })
  const ordenDe = new Map(ordenes.map((o) => [o.operacion_id, o.id]))
  return new Map(filas.map((a) => {
    const directa = a.compras_pagos && !a.compras_pagos.es_anticipo && a.compras_pagos.estado ? a.compras_pagos.id : null
    const pagoId = ordenDe.get(a.operacion_id) ?? directa
    if (pagoId) return [a.id, { tipo: 'orden', id: pagoId }]
    return [a.id, a.operacion_id ? { tipo: 'aplicacion', id: a.operacion_id } : null]
  }))
}

// `filas` llegan con INCLUIR_VINCULOS. Los nombres salen sólo de usuarios de la empresa autenticada.
export const presentarAplicaciones = async (db, filas, { empresaId, global = prismaGlobal } = {}) => {
  const usuarios = [...new Set(filas.flatMap((a) => [a.operador_usuario_id, a.anulada_usuario_id]).filter(Boolean))]
  const [actos, nombres] = await Promise.all([
    actosDe(db, filas),
    Promise.all(usuarios.map(async (usuario) => [usuario, await nombreRegistrado(global, usuario, empresaId)])).then((pares) => new Map(pares)),
  ])
  return filas.map((a) => ({
    id: a.id,
    fecha: dia(a.fecha),
    importe: importe(a.importe),
    credito: documento(a.compras_nota_credito) ?? pagoComoDocumento(a.compras_pagos),
    debito: documento(a.compras_factura) ?? documento(a.compras_nota_debito),
    operador: nombres.get(a.operador_usuario_id) ?? null,
    acto: actos.get(a.id),
    reversion: a.anulada_fecha
      ? { fecha: dia(a.anulada_fecha), motivo: a.anulada_motivo, usuario: nombres.get(a.anulada_usuario_id) ?? null }
      : null,
  }))
}

// Historial de una factura, nota de débito o nota de crédito consultable; null si no está disponible en la empresa.
export const consultarAplicacionesDeComprobante = async (db, idSolicitado, contexto) => {
  const id = interpretarId(idSolicitado)
  const comprobante = await db.compras_comprobantes.findFirst({ where: { id, ...WHERE_COMPROBANTES_CONSULTABLES }, select: { id: true } })
  if (!comprobante) return null
  const filas = await db.compras_cc_aplicaciones.findMany({
    where: { OR: [{ factura_id: id }, { nota_debito_id: id }, { nota_credito_id: id }] }, include: INCLUIR_VINCULOS, orderBy: { id: 'asc' },
  })
  return presentarAplicaciones(db, filas, contexto)
}

// Acto sin orden: una aplicación con neto cero o una individual con identidad. Si la operación creó una orden, se consulta en ella.
export const consultarActo = async (db, idSolicitado, contexto) => {
  const id = String(idSolicitado ?? '')
  if (!UUID.test(id)) throw new ConsultaComprobantesError('El acto solicitado no es válido.')
  const filas = await db.compras_cc_aplicaciones.findMany({
    where: { operacion_id: id },
    include: { ...INCLUIR_VINCULOS, compras_proveedores: { select: { razon_social: true, cuit: true } }, operacion: { select: { tipo: true } } },
    orderBy: { id: 'asc' },
  })
  if (filas.length === 0) return null
  const aplicaciones = await presentarAplicaciones(db, filas, contexto)
  if (aplicaciones.some((a) => a.acto.tipo === 'orden')) return null
  const proveedor = filas[0].compras_proveedores
  const revertido = filas.every((a) => a.anulada_fecha)
  // Sólo un acto conjunto se revierte entero desde aquí (sección 29.7); las aplicaciones individuales conservan su circuito.
  let accion = null
  if (!revertido && filas[0].operacion.tipo === TIPO_CONFIRMACION_CONJUNTA) {
    accion = await habilitacionDe(db, { permiso: 'confeccionar' }, { usuarioId: contexto.usuarioId, empresaId: contexto.empresaId, usuarios: contexto.global ?? prismaGlobal })
    if (accion) accion.restituciones = restitucionesDe(aplicaciones)
  }
  return {
    id,
    accion,
    proveedor: { razon_social: proveedor.razon_social, cuit: proveedor.cuit || null },
    fecha: aplicaciones[0].fecha,
    estado: revertido ? 'REVERTIDO' : 'VIGENTE',
    importe: importe(filas.reduce((total, a) => total.plus(a.importe), new Prisma.Decimal(0))),
    aplicaciones,
  }
}
