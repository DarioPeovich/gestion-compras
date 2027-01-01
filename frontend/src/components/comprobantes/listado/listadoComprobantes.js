// Criterios y presentación del listado de comprobantes (documento 04, «Consulta de comprobantes registrados»).

export const PERIODO_PERSONALIZADO = 'personalizado'
export const PERIODOS = Object.freeze([
  { id: 'hoy', etiqueta: 'Hoy' },
  { id: 'ultimos7', etiqueta: 'Últimos 7 días' },
  { id: 'ultimos30', etiqueta: 'Últimos 30 días' },
  { id: 'esteMes', etiqueta: 'Este mes' },
  { id: 'mesAnterior', etiqueta: 'Mes anterior' },
  { id: 'todas', etiqueta: 'Todas las fechas' },
  { id: PERIODO_PERSONALIZADO, etiqueta: 'Personalizado' },
])
export const TAMANOS_PAGINA = Object.freeze([10, 25, 50])

// Fecha de calendario local; nunca toISOString, que correría el día según la hora.
const iso = (fecha) => [
  fecha.getFullYear(),
  String(fecha.getMonth() + 1).padStart(2, '0'),
  String(fecha.getDate()).padStart(2, '0'),
].join('-')

export const rangoPeriodo = (periodo, ahora = new Date()) => {
  const anio = ahora.getFullYear()
  const mes = ahora.getMonth()
  const dia = ahora.getDate()
  const hoy = iso(ahora)
  const rangos = {
    hoy: () => [hoy, hoy],
    ultimos7: () => [iso(new Date(anio, mes, dia - 6)), hoy],
    ultimos30: () => [iso(new Date(anio, mes, dia - 29)), hoy],
    esteMes: () => [iso(new Date(anio, mes, 1)), iso(new Date(anio, mes + 1, 0))],
    mesAnterior: () => [iso(new Date(anio, mes - 1, 1)), iso(new Date(anio, mes, 0))],
    todas: () => ['', ''],
  }
  if (!rangos[periodo]) return null
  const [desde, hasta] = rangos[periodo]()
  return { desde, hasta }
}

export const filtrosIniciales = (ahora = new Date()) => ({
  periodo: 'ultimos30',
  ...rangoPeriodo('ultimos30', ahora),
  proveedor: '',
  tipoId: '',
  numero: '',
})

export const ORDEN_INICIAL = Object.freeze({ orden: 'registracion', direccion: 'desc' })

export const criteriosIniciales = (ahora = new Date()) => ({
  filtros: filtrosIniciales(ahora),
  ...ORDEN_INICIAL,
  pagina: 1,
  porPagina: TAMANOS_PAGINA[0],
})

// La pestaña principal reúne comprobantes, órdenes y anticipos: parte de la fecha descendente y ofrece «Últimos ingresados» (ORDEN_INICIAL,
// que Remitos conserva como inicial).
export const ORDEN_COMPROBANTES = Object.freeze({ orden: 'emision', direccion: 'desc' })
export const criteriosComprobantes = (ahora = new Date()) => ({ ...criteriosIniciales(ahora), ...ORDEN_COMPROBANTES })

// Valores del filtro Tipo que no salen del catálogo de comprobantes.
export const TIPOS_PAGO = Object.freeze([
  { id: 'orden_pago', descripcion: 'Orden de Pago' },
  { id: 'anticipo', descripcion: 'Anticipo' },
])

// El mismo ID puede existir en las dos fuentes: la fila y su detalle se identifican por origen e ID.
export const rutaDetalle = ({ origen, id }) => (origen === 'pago' ? `/comprobantes/pagos/${id}` : `/comprobantes/${id}`)

// Seleccionar un período completa las fechas; «Personalizado» conserva las que haya.
export const elegirPeriodo = (filtros, periodo, ahora = new Date()) => ({
  ...filtros,
  periodo,
  ...rangoPeriodo(periodo, ahora),
})

export const editarFecha = (filtros, campo, valor) => ({ ...filtros, [campo]: valor, periodo: PERIODO_PERSONALIZADO })

// Fija el rango de un período relativo a la fecha del momento; un rango personalizado se conserva.
export const recargarCriterios = (criterios, ahora = new Date()) => ({
  ...criterios,
  filtros: elegirPeriodo(criterios.filtros, criterios.filtros.periodo, ahora),
})

// Lleva a los campos el rango recién aplicado, sin pisar lo que el operador esté editando y aún no buscó.
export const sincronizarBorrador = (borrador, aplicados) => (
  borrador.periodo === aplicados.periodo && aplicados.periodo !== PERIODO_PERSONALIZADO
    ? { ...borrador, desde: aplicados.desde, hasta: aplicados.hasta }
    : borrador
)

export const COLUMNAS = Object.freeze([
  { orden: 'emision', etiqueta: 'Fecha', primera: 'desc' },
  { orden: 'tipo', etiqueta: 'Tipo', primera: 'asc' },
  { orden: 'numero', etiqueta: 'Número', primera: 'desc' },
  { orden: 'proveedor', etiqueta: 'Proveedor', primera: 'asc' },
  { orden: 'total', etiqueta: 'Total', primera: 'desc', numerica: true },
])

export const ordenarPor = (criterios, orden) => {
  const direccion = criterios.orden === orden
    ? (criterios.direccion === 'asc' ? 'desc' : 'asc')
    : COLUMNAS.find((columna) => columna.orden === orden).primera
  return { ...criterios, orden, direccion, pagina: 1 }
}

export const describirOrden = ({ orden, direccion }, columnas = COLUMNAS) => {
  const columna = columnas.find((item) => item.orden === orden)
  if (!columna) return 'Últimos ingresados'
  return `${columna.etiqueta} (${direccion === 'asc' ? 'ascendente' : 'descendente'})`
}

export const parametrosConsulta = (criterios) => {
  const { filtros } = criterios
  const parametros = {
    desde: filtros.desde,
    hasta: filtros.hasta,
    proveedor: filtros.proveedor.trim(),
    tipo_id: filtros.tipoId,
    numero: filtros.numero.trim(),
    orden: criterios.orden,
    direccion: criterios.direccion,
    pagina: String(criterios.pagina),
    por_pagina: String(criterios.porPagina),
  }
  return Object.fromEntries(Object.entries(parametros).filter(([, valor]) => valor !== ''))
}

const NOTAS_INTERNAS = Object.freeze(['NDInt_Cmp', 'NCInt_Cmp'])
const PREFIJO_CUATRO = Object.freeze([...NOTAS_INTERNAS, 'OrdPago'])

export const esTipoDelListado = ({ descrip_abrev: abreviatura = '' }) => (
  /^(FacCmp_|NCCmp_|NDCmp_)/.test(abreviatura) || NOTAS_INTERNAS.includes(abreviatura)
)

export const formatearFecha = (fecha) => {
  const [anio, mes, dia] = String(fecha).slice(0, 10).split('-')
  return `${dia}/${mes}/${anio}`
}

// Las notas internas y las órdenes de pago usan el mismo formato que su alta (prefijo de cuatro dígitos).
export const formatearNumero = (puntoVenta, numero, tipoCodigo) => (
  `${String(puntoVenta).padStart(PREFIJO_CUATRO.includes(tipoCodigo) ? 4 : 5, '0')}-${String(numero).padStart(8, '0')}`
)

export const formatearImporte = (valor) => `$ ${Number(valor).toLocaleString('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`

// Los criterios vigentes sobreviven al paso por Nuevo comprobante. Sólo en memoria y sólo para el mismo usuario y empresa.
let recordado = null
export const recordarCriterios = (clave, criterios) => { recordado = { clave, criterios } }
export const criteriosRecordados = (clave, ahora = new Date()) => (
  recordado?.clave === clave ? recordado.criterios : criteriosComprobantes(ahora)
)
