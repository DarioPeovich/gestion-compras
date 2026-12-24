// Consulta individual de un comprobante definitivamente registrado (documento 04, «Consulta individual»). Sólo lectura: entrega lo
// persistido, sin recalcular importes, sincronizar maestros, consultar Gestión Ventas ni leer el catálogo tributario de WinDev.
import prismaGlobal from '../config/prismaGlobal.js'
import { ConsultaComprobantesError, WHERE_COMPROBANTES_CONSULTABLES } from './listadoComprobantesService.js'

const MAX_ID = 2147483647
const ROLES = new Map([[1, 'Impuesto'], [2, 'Percepción'], [3, 'Retención']])
const DESTINOS = new Map([['ICL', 'ICL'], ['IDC', 'IDC'], ['IMP_INTERNO', 'Impuesto interno']])

export const interpretarId = (valor, mensaje = 'El comprobante solicitado no es válido.') => {
  const id = /^\d+$/.test(String(valor ?? '')) ? Number(valor) : 0
  if (id < 1 || id > MAX_ID) throw new ConsultaComprobantesError(mensaje)
  return id
}

const importe = (valor) => (valor == null ? null : String(valor))
const fechaNegocio = (valor) => (valor == null ? null : valor.toISOString().slice(0, 10))

const SELECCION = Object.freeze({
  id: true,
  fecha: true,
  fecha_vto: true,
  periodo_fiscal: true,
  created_at: true,
  creado_por_usuario_id: true,
  punto_venta: true,
  numero_comprobante: true,
  subtotal: true,
  neto_gravado: true,
  neto_no_gravado: true,
  neto_exento: true,
  iva_total: true,
  total: true,
  saldo: true,
  observaciones: true,
  compras_proveedores: { select: { razon_social: true, cuit: true } },
  compras_documento: { select: { id: true } },
  compras_comprobantes_tipo: { select: { descripcion: true, descrip_abrev: true, cbte_fiscal: true } },
  compras_comprobantes_detalle: {
    select: {
      id: true, articulo_codigo: true, articulo_descrip: true, cantidad: true, precio_costo: true, importe_linea: true,
      alicuota_iva: true, importe_iva: true, importe_icl: true, importe_idc: true, importe_imp_interno: true,
    },
    orderBy: { id: 'asc' },
  },
  compras_comprobantes_iva_detalle: {
    select: { id: true, alicuota: true, base_imponible: true, importe_iva: true },
    orderBy: [{ alicuota: 'asc' }, { id: 'asc' }],
  },
  compras_comprobantes_tributos_detalle: {
    select: { id: true, tributo_id: true, tributos_roles_id: true, base_imponible: true, importe: true },
    orderBy: { id: 'asc' },
  },
})

// El nombre de un tributo sólo sale de la configuración de la propia empresa (destinos e identidades tributarias). Los IDs no tienen
// significado por sí mismos: sin una única coincidencia, el tributo se informa sin nombre. Los registros sin rol se identifican por tributo.
const describirTributos = async (db, filas) => {
  if (filas.length === 0) return []
  const [destinos, identidades] = await Promise.all([
    db.compras_tributos_destino_empresa.findMany({ select: { destino: true, tributo_ses_id: true, tributos_roles_id: true } }),
    db.compras_tributos_identidad_empresa.findMany({
      where: { activo: true },
      select: { clase: true, impuesto: true, jurisdiccion: true, tributo_ses_id: true, tributos_roles_id: true },
    }),
  ])
  return filas.map((fila) => {
    const coincide = (item) => item.tributo_ses_id === fila.tributo_id
      && (fila.tributos_roles_id == null || item.tributos_roles_id === fila.tributos_roles_id)
    const nombres = new Set([
      ...destinos.filter(coincide).map((item) => DESTINOS.get(item.destino)),
      ...identidades.filter(coincide).map((item) => [
        item.impuesto ?? item.clase,
        item.jurisdiccion ? `jurisdicción ${item.jurisdiccion}` : null,
      ].filter(Boolean).join(' · ')),
    ].filter(Boolean))
    return {
      id: fila.id,
      codigo: fila.tributo_id,
      nombre: nombres.size === 1 ? [...nombres][0] : null,
      clase: ROLES.get(fila.tributos_roles_id) ?? null,
      base: importe(fila.base_imponible),
      importe: importe(fila.importe),
    }
  })
}

// El operador sólo se informa si la identidad registrada pertenece a la empresa autenticada. Sin ella, el dato queda ausente.
export const nombreRegistrado = async (global, usuarioId, empresaId) => {
  if (!usuarioId || !empresaId) return null
  const usuario = await global.sesUsuario.findFirst({
    where: { id: usuarioId, empresaId },
    select: { apellido: true, nombre: true, login: true },
  })
  if (!usuario) return null
  const completo = [usuario.apellido, usuario.nombre].map((parte) => String(parte ?? '').trim()).filter(Boolean).join(', ')
  return completo || usuario.login
}

// Documento archivado vinculado a un comprobante consultable; null si no está disponible o no tiene documento.
export const buscarDocumentoDeComprobante = async (db, idSolicitado) => {
  const id = interpretarId(idSolicitado)
  const comprobante = await db.compras_comprobantes.findFirst({
    where: { id, ...WHERE_COMPROBANTES_CONSULTABLES },
    select: { compras_documento: { select: { id: true } } },
  })
  return comprobante?.compras_documento?.id ?? null
}

// Devuelve null cuando el comprobante no existe en la base de la empresa o no es consultable.
export const consultarDetalleComprobante = async (db, idSolicitado, { empresaId, global = prismaGlobal } = {}) => {
  const id = interpretarId(idSolicitado)
  const comprobante = await db.compras_comprobantes.findFirst({
    where: { id, ...WHERE_COMPROBANTES_CONSULTABLES },
    select: SELECCION,
  })
  if (!comprobante) return null

  const { compras_proveedores: proveedor, compras_comprobantes_tipo: tipo } = comprobante
  const [operador, tributos] = await Promise.all([
    nombreRegistrado(global, comprobante.creado_por_usuario_id, empresaId),
    describirTributos(db, comprobante.compras_comprobantes_tributos_detalle),
  ])

  return {
    id: comprobante.id,
    tipo: tipo.descripcion,
    tipo_codigo: tipo.descrip_abrev,
    fiscal: tipo.cbte_fiscal,
    tiene_documento: comprobante.compras_documento != null,
    punto_venta: comprobante.punto_venta,
    numero_comprobante: comprobante.numero_comprobante,
    proveedor: { razon_social: proveedor.razon_social, cuit: proveedor.cuit || null },
    fecha: fechaNegocio(comprobante.fecha),
    fecha_vto: fechaNegocio(comprobante.fecha_vto),
    periodo_fiscal: comprobante.periodo_fiscal || null,
    registrado_el: comprobante.created_at.toISOString(),
    operador,
    observaciones: comprobante.observaciones || null,
    importes: Object.fromEntries(['subtotal', 'neto_gravado', 'neto_no_gravado', 'neto_exento', 'iva_total', 'total', 'saldo']
      .map((campo) => [campo, importe(comprobante[campo])])),
    items: comprobante.compras_comprobantes_detalle.map((item) => ({
      id: item.id,
      codigo: item.articulo_codigo || null,
      descripcion: item.articulo_descrip,
      cantidad: importe(item.cantidad),
      precio_costo: importe(item.precio_costo),
      importe: importe(item.importe_linea),
      alicuota_iva: importe(item.alicuota_iva),
      iva: importe(item.importe_iva),
      icl: importe(item.importe_icl),
      idc: importe(item.importe_idc),
      imp_interno: importe(item.importe_imp_interno),
    })),
    iva: comprobante.compras_comprobantes_iva_detalle.map((fila) => ({
      id: fila.id,
      alicuota: importe(fila.alicuota),
      base: importe(fila.base_imponible),
      importe: importe(fila.importe_iva),
    })),
    tributos,
  }
}
