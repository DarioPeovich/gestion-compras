// Listado operativo de comprobantes registrados (documento 04, «Consulta de comprobantes registrados»). Sólo lectura sobre la base PostgreSQL
// de la empresa: no sincroniza maestros, no consulta Gestión Ventas, no recalcula importes ni inicia reconciliaciones.

export class ConsultaComprobantesError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ConsultaComprobantesError'
    this.status = 400
  }
}

// Facturas, Notas de Crédito, Notas de Débito fiscales y notas internas. Los remitos y las órdenes de pago quedan fuera.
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

const ORDENES = Object.freeze({
  registracion: (direccion) => [{ created_at: direccion }],
  emision: (direccion) => [{ fecha: direccion }],
  tipo: (direccion) => [{ compras_comprobantes_tipo: { descripcion: direccion } }],
  numero: (direccion) => [{ punto_venta: direccion }, { numero_comprobante: direccion }],
  proveedor: (direccion) => [{ compras_proveedores: { razon_social: direccion } }],
  total: (direccion) => [{ total: direccion }],
})
// Desempate estable: con criterios iguales, primero lo último ingresado.
const DESEMPATE = [{ created_at: 'desc' }, { id: 'desc' }]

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
  if (!Object.hasOwn(ORDENES, orden) || !['asc', 'desc'].includes(direccion)) {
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

const presentar = (comprobante) => ({
  id: comprobante.id,
  fecha: comprobante.fecha.toISOString().slice(0, 10),
  tipo: comprobante.compras_comprobantes_tipo.descripcion,
  tipo_codigo: comprobante.compras_comprobantes_tipo.descrip_abrev,
  punto_venta: comprobante.punto_venta,
  numero_comprobante: comprobante.numero_comprobante,
  proveedor: comprobante.compras_proveedores.razon_social,
  total: String(comprobante.total),
})

export const consultarListadoComprobantes = async (db, query) => {
  const { desde, hasta, tipoId, orden, direccion, pagina, porPagina, proveedor, numero } = interpretarConsulta(query)

  const where = {
    ...WHERE_COMPROBANTES_CONSULTABLES,
    ...numero,
    ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    ...(tipoId ? { comprobante_tipo_id: tipoId } : {}),
    ...(proveedor ? { AND: [await condicionProveedor(db, proveedor)] } : {}),
  }

  const total = await db.compras_comprobantes.count({ where })
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina))
  const paginaEfectiva = Math.min(pagina, totalPaginas)

  const [filas, pendientes] = await Promise.all([
    db.compras_comprobantes.findMany({
      where,
      select: SELECCION,
      orderBy: [...ORDENES[orden](direccion), ...DESEMPATE],
      skip: (paginaEfectiva - 1) * porPagina,
      take: porPagina,
    }),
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
    pendientes: pendientes.map(presentar),
  }
}
