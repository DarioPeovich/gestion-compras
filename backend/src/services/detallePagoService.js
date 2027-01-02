// Consulta de una Orden de Pago o un anticipo (documento 14, sección 29). Sólo lectura: entrega lo registrado y sus vínculos existentes,
// sin reconstruir los que falten ni exigir permisos operativos. La empresa la determina la base recibida.
import prismaGlobal from '../config/prismaGlobal.js'
import { habilitacionDe, restitucionesDe } from './accionesAnulacionService.js'
import { INCLUIR_VINCULOS, presentarAplicaciones } from './aplicacionesConsultaService.js'
import { interpretarId, nombreRegistrado } from './detalleComprobanteService.js'
import { TIPO_CONFIRMACION_CONJUNTA } from './tiposOperacion.js'

const importe = (valor) => (valor == null ? null : valor.toFixed())
const dia = (valor) => (valor == null ? null : valor.toISOString().slice(0, 10))

// Devuelve null cuando no existe en la base de la empresa o es un pago anterior sin estado.
export const consultarDetallePago = async (db, idSolicitado, { empresaId, usuarioId, global = prismaGlobal } = {}) => {
  const id = interpretarId(idSolicitado, 'El pago solicitado no es válido.')
  const pago = await db.compras_pagos.findFirst({
    where: { id, estado: { in: ['EJECUTADA', 'ANULADA'] } },
    include: {
      compras_proveedores: { select: { razon_social: true, cuit: true } },
      tesoreria: { select: { nombre: true } },
      operacion: { select: { tipo: true } },
      compras_pagos_medios: { include: { cuenta: { select: { nombre: true } } }, orderBy: { id: 'asc' } },
      movimientos: { include: { cuenta: { select: { nombre: true, tesoreria_id: true } } }, orderBy: { id: 'asc' } },
    },
  })
  if (!pago) return null

  // La confirmación conjunta agrupa por su operación, incluidas las aplicaciones de créditos; las demás órdenes y el anticipo, por el pago.
  const conjunta = pago.operacion?.tipo === TIPO_CONFIRMACION_CONJUNTA
  const aplicaciones = await db.compras_cc_aplicaciones.findMany({
    where: conjunta ? { operacion_id: pago.operacion_id } : { pago_id: id },
    include: INCLUIR_VINCULOS,
    orderBy: { id: 'asc' },
  })

  const usuarios = [...new Set([pago.operador_usuario_id, pago.anulacion_usuario_id].filter(Boolean))]
  const nombres = new Map(await Promise.all(usuarios.map(async (usuario) => [usuario, await nombreRegistrado(global, usuario, empresaId)])))

  const presentadas = await presentarAplicaciones(db, aplicaciones, { empresaId, global })

  // La acción (sección 29.7) sólo se informa sobre una orden o un anticipo ejecutado y al operador que hoy podría realizarla.
  const egresos = pago.movimientos.filter((m) => m.clase === 'EGRESO')
  let accion = null
  if (pago.estado === 'EJECUTADA') {
    accion = await habilitacionDe(db, { permiso: 'ejecutar', cuentas: egresos.map((m) => m.cuenta) }, { usuarioId, empresaId, usuarios: global })
    if (accion && pago.es_anticipo && presentadas.some((a) => !a.reversion)) {
      accion.bloqueo = 'El anticipo tiene aplicaciones vigentes. Primero se revierten desde su acto de origen, enlazado en el historial.'
    }
    if (accion) accion.restituciones = restitucionesDe(pago.es_anticipo ? [] : presentadas, { pagoId: pago.id, egresos })
  }

  return {
    id: pago.id,
    // Identidad de la confirmación conjunta: con ella se anula el acto completo.
    confirmacionId: conjunta ? pago.operacion_id : null,
    accion,
    anticipo: pago.es_anticipo === true,
    estado: pago.estado,
    punto_venta: pago.punto_venta,
    numero_comprobante: pago.numero,
    fecha: dia(pago.fecha),
    registrado_el: pago.created_at.toISOString(),
    operador: nombres.get(pago.operador_usuario_id) ?? null,
    proveedor: { razon_social: pago.compras_proveedores.razon_social, cuit: pago.compras_proveedores.cuit || null },
    tesoreria: pago.tesoreria?.nombre ?? null,
    importe: importe(pago.importe_total),
    disponible: pago.es_anticipo ? importe(pago.saldo) : null,
    observaciones: pago.observaciones || null,
    medios: pago.compras_pagos_medios.map((m) => ({
      id: m.id, medio: m.medio, cuenta: m.cuenta?.nombre ?? null, referencia: m.referencia || null, importe: importe(m.importe),
    })),
    aplicaciones: presentadas,
    movimientos: pago.movimientos.map((m) => ({
      id: m.id, clase: m.clase, sentido: m.sentido, fecha: dia(m.fecha_efectiva), cuenta: m.cuenta.nombre, concepto: m.concepto, importe: importe(m.importe),
    })),
    anulacion: pago.estado === 'ANULADA' ? {
      tipo: pago.anulacion_tipo, fecha: dia(pago.anulacion_fecha), motivo: pago.anulacion_motivo,
      usuario: nombres.get(pago.anulacion_usuario_id) ?? null,
    } : null,
  }
}
