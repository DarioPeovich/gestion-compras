// Listado operativo de comprobantes registrados (documento 04, «Consulta de comprobantes registrados»). Sólo lectura sobre la base PostgreSQL
// de la empresa: no sincroniza maestros, no consulta Gestión Ventas, no recalcula importes ni inicia reconciliaciones.
import { Prisma } from '@prisma/client'

export class ConsultaComprobantesError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConsultaComprobantesError'
    this.status = 400
  }
}

// Facturas, Notas de Crédito, Notas de Débito fiscales y notas internas de compras_comprobantes. Los remitos quedan fuera.
export const FILTRO_TIPOS_LISTADO = Object.freeze({
  OR: [
    { descrip_abrev: { startsWith: 'FacCmp_' } },
    { descrip_abrev: { startsWith: 'NCCmp_' } },
    { descrip_abrev: { startsWith: 'NDCmp_' } },
    { descrip_abrev: { in: ['NDInt_Cmp', 'NCInt_Cmp'] } },
  ],
})

// Definitivamente registrados (documento 05, sección 15). Los PENDIENTE sólo se informan en el aviso.
export const CONDICION_DEFINITIVOS = Object.freeze({
  estado: 'CONFIRMADO',
  estado_integracion: { in: ['APLICADA', 'NO_REQUIERE'] },
})

// Criterio común al listado y a la consulta individual.
export const WHERE_COMPROBANTES_CONSULTABLES = Object.freeze({
  ...CONDICION_DEFINITIVOS,
  compras_comprobantes_tipo: { is: FILTRO_TIPOS_LISTADO },
})

const MAX_PUNTO_VENTA = 32767
const MAX_NUMERO = 2147483647
const MAX_ID = 2147483647
export const TAMANOS_PAGINA = Object.freeze([10, 25, 50])

const ORDENES = Object.freeze(['registracion', 'emision', 'tipo', 'numero', 'proveedor', 'total'])

const texto = (valor) => (typeof valor === 'string' ? valor.trim() : '')

const leerFecha = (valor, nombre) => {
  const cadena = texto(valor)
  if (!cadena) return null
  // Fecha de negocio (columna DATE): medianoche UTC, sin desplazamientos horarios.
  const fecha = new Date(`${cadena}T00:00:00.000Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cadena) || Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== cadena) {
    throw new ConsultaComprobantesError(`La fecha ${nombre} no es válida.`)
  }
  return fecha
}

const leerEntero = (valor, predeterminado) => {
  const cadena = texto(valor)
  if (!cadena) return predeterminado
  return /^\d+$/.test(cadena) ? Number(cadena) : Number.NaN
}

// «123» busca por número de comprobante; «3-123» (con o sin ceros) por punto de venta y número. Un lado vacío no restringe.
export const interpretarNumero = (valor) => {
  const cadena = texto(valor)
  if (!cadena) return {}
  const partes = /^(\d*)\s*-\s*(\d*)$/.exec(cadena)
  const [puntoVenta, numero] = partes ? [partes[1], partes[2]] : ['', cadena]
  if (!/^\d*$/.test(numero) || (!puntoVenta && !numero)
    || Number(puntoVenta) > MAX_PUNTO_VENTA || Number(numero) > MAX_NUMERO) {
    throw new ConsultaComprobantesError('Ingresá el número como 123 o como punto de venta y número (00001-00000123).')
  }
  return {
    ...(puntoVenta ? { punto_venta: Number(puntoVenta) } : {}),
    ...(numero ? { numero_comprobante: Number(numero) } : {}),
  }
}

export const interpretarConsulta = (query = {}) => {
  const desde = leerFecha(query.desde, 'Desde')
  const hasta = leerFecha(query.hasta, 'Hasta')
  if (desde && hasta && desde > hasta) {
    throw new ConsultaComprobantesError('La fecha Desde no puede ser posterior a la fecha Hasta.')
  }

  const tipoId = leerEntero(query.tipo_id, null)
  if (Number.isNaN(tipoId) || tipoId > MAX_ID) throw new ConsultaComprobantesError('El tipo de comprobante no es válido.')

  const orden = texto(query.orden) || 'registracion'
  const direccion = texto(query.direccion) || 'desc'
  if (!ORDENES.includes(orden) || !['asc', 'desc'].includes(direccion)) {
    throw new ConsultaComprobantesError('El ordenamiento solicitado no es válido.')
  }

  const pagina = leerEntero(query.pagina, 1)
  const porPagina = leerEntero(query.por_pagina, TAMANOS_PAGINA[0])
  if (!Number.isSafeInteger(pagina) || pagina < 1 || !TAMANOS_PAGINA.includes(porPagina)) {
    throw new ConsultaComprobantesError('La paginación solicitada no es válida.')
  }

  return {
    desde, hasta, tipoId, orden, direccion, pagina, porPagina,
    proveedor: texto(query.proveedor),
    numero: interpretarNumero(query.numero),
  }
}

const soloDigitos = (valor) => String(valor ?? '').replace(/\D/g, '')

// Razón social o CUIT sobre los proveedores locales. El CUIT se compara sin guiones, se haya cargado o escrito de cualquiera de las dos formas.
export const condicionProveedor = async (db, termino) => {
  const porRazonSocial = { compras_proveedores: { razon_social: { contains: termino, mode: 'insensitive' } } }
  const digitos = soloDigitos(termino)
  if (digitos.length < 2 || !/^[\d\s.-]+$/.test(termino)) return porRazonSocial

  const proveedores = await db.compras_proveedores.findMany({
    where: { cuit: { not: null } },
    select: { id: true, cuit: true },
  })
  const ids = proveedores.filter(({ cuit }) => soloDigitos(cuit).includes(digitos)).map(({ id }) => id)
  return { OR: [porRazonSocial, { proveedor_id: { in: ids } }] }
}

const SELECCION = Object.freeze({
  id: true,
  fecha: true,
  punto_venta: true,
  numero_comprobante: true,
  total: true,
  compras_proveedores: { select: { razon_social: true } },
  compras_comprobantes_tipo: { select: { descripcion: true, descrip_abrev: true } },
})

const presentarPendiente = (comprobante) => ({
  id: comprobante.id,
  fecha: comprobante.fecha.toISOString().slice(0, 10),
  tipo: comprobante.compras_comprobantes_tipo.descripcion,
  tipo_codigo: comprobante.compras_comprobantes_tipo.descrip_abrev,
  punto_venta: comprobante.punto_venta,
  numero_comprobante: comprobante.numero_comprobante,
  proveedor: comprobante.compras_proveedores.razon_social,
  total: String(comprobante.total),
})

// ── Listado unificado (documento 14, sección 29): comprobantes y pagos se leen de sus tablas y se ordenan y paginan juntos ──

// Valores de `tipo_id` propios de los pagos; los demás son IDs de compras_comprobantes_tipo.
export const TIPOS_PAGO = Object.freeze({ orden_pago: false, anticipo: true })

const ORDENES_UNIDOS = Object.freeze({
  registracion: ['registrado'],
  emision: ['fecha'],
  tipo: ['tipo'],
  numero: ['punto_venta', 'numero'],
  proveedor: ['proveedor'],
  total: ['total'],
})

const patron = (termino) => `%${termino.replace(/[\\%_]/g, '\\$&')}%`

// Misma regla que condicionProveedor: razón social y, si el término parece un CUIT, sus dígitos sin guiones.
const filtroProveedor = (termino) => {
  const porRazonSocial = Prisma.sql`p.razon_social ILIKE ${patron(termino)}`
  const digitos = soloDigitos(termino)
  if (digitos.length < 2 || !/^[\d\s.-]+$/.test(termino)) return porRazonSocial
  return Prisma.sql`(${porRazonSocial} OR regexp_replace(COALESCE(p.cuit, ''), '[^0-9]', '', 'g') LIKE ${patron(digitos)})`
}

const conjuntoUnido = ({ desde, hasta, tipoId, tipoPago, proveedor, numero }) => {
  const comunes = (columnas) => [
    ...(desde ? [Prisma.sql`${columnas.fecha} >= ${desde.toISOString().slice(0, 10)}::date`] : []),
    ...(hasta ? [Prisma.sql`${columnas.fecha} <= ${hasta.toISOString().slice(0, 10)}::date`] : []),
    ...(numero.punto_venta === undefined ? [] : [Prisma.sql`${columnas.puntoVenta} = ${numero.punto_venta}`]),
    ...(numero.numero_comprobante === undefined ? [] : [Prisma.sql`${columnas.numero} = ${numero.numero_comprobante}`]),
    ...(proveedor ? [filtroProveedor(proveedor)] : []),
  ]
  const fuentes = []
  if (tipoPago === null) {
    const condiciones = [
      Prisma.sql`c.estado = 'CONFIRMADO'`,
      Prisma.sql`c.estado_integracion IN ('APLICADA', 'NO_REQUIERE')`,
      Prisma.sql`(starts_with(t.descrip_abrev, 'FacCmp_') OR starts_with(t.descrip_abrev, 'NCCmp_') OR starts_with(t.descrip_abrev, 'NDCmp_')
        OR t.descrip_abrev IN ('NDInt_Cmp', 'NCInt_Cmp'))`,
      ...(tipoId ? [Prisma.sql`c.comprobante_tipo_id = ${tipoId}`] : []),
      ...comunes({ fecha: Prisma.sql`c.fecha`, puntoVenta: Prisma.sql`c.punto_venta`, numero: Prisma.sql`c.numero_comprobante` }),
    ]
    fuentes.push(Prisma.sql`
      SELECT 'comprobante' AS origen, c.id, c.fecha, c.created_at AS registrado, t.descripcion::text AS tipo, t.descrip_abrev::text AS tipo_codigo,
        c.punto_venta::int AS punto_venta, c.numero_comprobante AS numero, p.razon_social::text AS proveedor, c.total::numeric AS total, false AS anulado
      FROM compras_comprobantes c
      JOIN compras_comprobantes_tipo t ON t.id = c.comprobante_tipo_id
      JOIN compras_proveedores p ON p.id = c.proveedor_id
      WHERE ${Prisma.join(condiciones, ' AND ')}`)
  }
  if (!tipoId) {
    // Los pagos sin estado son anteriores a la Orden de Pago y quedan fuera.
    const condiciones = [
      Prisma.sql`g.estado IN ('EJECUTADA', 'ANULADA')`,
      ...(tipoPago === null ? [] : [Prisma.sql`COALESCE(g.es_anticipo, false) = ${tipoPago}`]),
      ...comunes({ fecha: Prisma.sql`g.fecha`, puntoVenta: Prisma.sql`g.punto_venta`, numero: Prisma.sql`g.numero` }),
    ]
    fuentes.push(Prisma.sql`
      SELECT 'pago' AS origen, g.id, g.fecha, g.created_at AT TIME ZONE 'UTC' AS registrado,
        CASE WHEN g.es_anticipo THEN 'Anticipo' ELSE 'Orden de Pago' END AS tipo, 'OrdPago' AS tipo_codigo,
        g.punto_venta::int AS punto_venta, g.numero AS numero, p.razon_social::text AS proveedor, g.importe_total::numeric AS total,
        g.estado = 'ANULADA' AS anulado
      FROM compras_pagos g
      JOIN compras_proveedores p ON p.id = g.proveedor_id
      WHERE ${Prisma.join(condiciones, ' AND ')}`)
  }
  return Prisma.join(fuentes, ' UNION ALL ')
}

const presentar = (fila) => ({
  origen: fila.origen,
  id: fila.id,
  fecha: fila.fecha.toISOString().slice(0, 10),
  tipo: fila.tipo,
  tipo_codigo: fila.tipo_codigo,
  punto_venta: fila.punto_venta,
  numero_comprobante: fila.numero,
  proveedor: fila.proveedor,
  total: String(fila.total),
  anulado: fila.anulado,
})

export const consultarListadoComprobantes = async (db, query) => {
  const pedido = texto(query.tipo_id)
  const tipoPago = Object.hasOwn(TIPOS_PAGO, pedido) ? TIPOS_PAGO[pedido] : null
  // Sin orden pedido rige la fecha descendente: de emisión en comprobantes y del pago en órdenes y anticipos.
  const criterios = interpretarConsulta({ ...query, tipo_id: tipoPago === null ? query.tipo_id : '', orden: texto(query.orden) || 'emision' })
  const { orden, direccion, pagina, porPagina } = criterios

  const conjunto = conjuntoUnido({ ...criterios, tipoPago })
  const [recuento] = await db.$queryRaw`SELECT COUNT(*)::int AS total FROM (${conjunto}) AS unidos`
  const { total } = recuento
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina))
  const paginaEfectiva = Math.min(pagina, totalPaginas)

  // Columnas y sentido salen de listas cerradas. El desempate identifica cada fila por origen e ID.
  const sentido = direccion === 'asc' ? 'ASC' : 'DESC'
  const porCriterio = ORDENES_UNIDOS[orden].map((columna) => `${columna} ${sentido}`)
  const ordenamiento = Prisma.raw([...porCriterio, 'registrado DESC', 'origen ASC', 'id DESC'].join(', '))

  const [filas, pendientes] = await Promise.all([
    db.$queryRaw`SELECT * FROM (${conjunto}) AS unidos ORDER BY ${ordenamiento} LIMIT ${porPagina} OFFSET ${(paginaEfectiva - 1) * porPagina}`,
    // El aviso no depende de los filtros del listado.
    db.compras_comprobantes.findMany({
      where: { estado_integracion: 'PENDIENTE' },
      select: SELECCION,
      orderBy: { id: 'asc' },
    }),
  ])

  return {
    data: filas.map(presentar),
    paginacion: { pagina: paginaEfectiva, por_pagina: porPagina, total, total_paginas: totalPaginas },
    pendientes: pendientes.map(presentarPendiente),
  }
}
