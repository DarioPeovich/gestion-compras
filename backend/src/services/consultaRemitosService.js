// Consulta de Remitos registrados (documento 04, «Consulta de Remitos»). Sólo lectura sobre la base PostgreSQL de la empresa: no consulta
// Gestión Ventas, no modifica estados ni stock.
import prismaGlobal from '../config/prismaGlobal.js'
import { interpretarId, nombreRegistrado } from './detalleComprobanteService.js'
import { ConsultaComprobantesError, condicionProveedor, interpretarConsulta } from './listadoComprobantesService.js'

// Registración definitiva: el alta crea el remito sin stock y sólo lo conserva si Gestión Ventas confirma la actualización.
export const WHERE_REMITOS_CONSULTABLES = Object.freeze({ estado: 'CONFIRMADO', stock_actualizado: true })

const ORDENES = Object.freeze({
  registracion: (direccion) => [{ created_at: direccion }],
  emision: (direccion) => [{ fecha: direccion }],
  numero: (direccion) => [{ punto_venta: direccion }, { numero_remito: direccion }],
  proveedor: (direccion) => [{ compras_proveedores: { razon_social: direccion } }],
})
const DESEMPATE = [{ created_at: 'desc' }, { id: 'desc' }]

const fechaNegocio = (valor) => valor.toISOString().slice(0, 10)

export const consultarListadoRemitos = async (db, query = {}) => {
  // Mismas reglas de período, número, proveedor y paginación que el listado de comprobantes.
  const { desde, hasta, orden, direccion, pagina, porPagina, proveedor, numero } = interpretarConsulta(query)
  if (!Object.hasOwn(ORDENES, orden)) throw new ConsultaComprobantesError('El ordenamiento solicitado no es válido.')

  const { numero_comprobante: numeroRemito, ...puntoVenta } = numero
  const where = {
    ...WHERE_REMITOS_CONSULTABLES,
    ...puntoVenta,
    ...(numeroRemito == null ? {} : { numero_remito: numeroRemito }),
    ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    ...(proveedor ? { AND: [await condicionProveedor(db, proveedor)] } : {}),
  }

  const total = await db.compras_remitos.count({ where })
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina))
  const paginaEfectiva = Math.min(pagina, totalPaginas)
  const filas = await db.compras_remitos.findMany({
    where,
    select: { id: true, fecha: true, punto_venta: true, numero_remito: true, compras_proveedores: { select: { razon_social: true } } },
    orderBy: [...ORDENES[orden](direccion), ...DESEMPATE],
    skip: (paginaEfectiva - 1) * porPagina,
    take: porPagina,
  })

  return {
    data: filas.map((remito) => ({
      id: remito.id,
      fecha: fechaNegocio(remito.fecha),
      punto_venta: remito.punto_venta,
      numero_remito: remito.numero_remito,
      proveedor: remito.compras_proveedores.razon_social,
    })),
    paginacion: { pagina: paginaEfectiva, por_pagina: porPagina, total, total_paginas: totalPaginas },
  }
}

const buscarRemito = (db, idSolicitado, select) => {
  const id = interpretarId(idSolicitado, 'El remito solicitado no es válido.')
  return db.compras_remitos.findFirst({ where: { id, ...WHERE_REMITOS_CONSULTABLES }, select })
}

// Documento archivado vinculado a un remito consultable; null si no está disponible o no tiene documento.
export const buscarDocumentoDeRemito = async (db, idSolicitado) => (
  (await buscarRemito(db, idSolicitado, { compras_documento: { select: { id: true } } }))?.compras_documento?.id ?? null
)

// Devuelve null cuando el remito no existe en la base de la empresa o no es consultable.
export const consultarDetalleRemito = async (db, idSolicitado, { empresaId, global = prismaGlobal } = {}) => {
  const remito = await buscarRemito(db, idSolicitado, {
    id: true,
    fecha: true,
    created_at: true,
    creado_por_usuario_id: true,
    punto_venta: true,
    numero_remito: true,
    deposito_id: true,
    observaciones: true,
    compras_proveedores: { select: { razon_social: true, cuit: true } },
    compras_documento: { select: { id: true } },
    compras_remitos_detalle: {
      select: { id: true, articulo_codigo: true, articulo_descrip: true, cantidad: true },
      orderBy: { id: 'asc' },
    },
  })
  if (!remito) return null
  const { compras_proveedores: proveedor } = remito

  return {
    id: remito.id,
    punto_venta: remito.punto_venta,
    numero_remito: remito.numero_remito,
    proveedor: { razon_social: proveedor.razon_social, cuit: proveedor.cuit || null },
    fecha: fechaNegocio(remito.fecha),
    registrado_el: remito.created_at.toISOString(),
    operador: await nombreRegistrado(global, remito.creado_por_usuario_id, empresaId),
    // Sólo se persiste el identificador; el nombre lo resuelve la pantalla si Gestión Ventas está disponible.
    deposito_id: remito.deposito_id,
    observaciones: remito.observaciones || null,
    tiene_documento: remito.compras_documento != null,
    items: remito.compras_remitos_detalle.map((item) => ({
      id: item.id,
      codigo: item.articulo_codigo || null,
      descripcion: item.articulo_descrip,
      cantidad: String(item.cantidad),
    })),
  }
}
