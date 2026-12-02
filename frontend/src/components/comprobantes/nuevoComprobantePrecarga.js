import { normalizarAjusteItem } from './nuevoComprobanteAjuste.js'

export class NuevoComprobantePrecargaError extends Error {
  constructor(codigo, message) {
    super(message)
    this.name = 'NuevoComprobantePrecargaError'
    this.codigo = codigo
  }
}

const errorPrecarga = (codigo, mensaje) => {
  throw new NuevoComprobantePrecargaError(codigo, mensaje)
}

const texto = (valor) => String(valor ?? '')

const numeroFinito = (valor) => Number.isFinite(Number(valor))

const fechaIsoValida = (valor) => {
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto(valor))
  if (!coincidencia) return false
  const [, anio, mes, dia] = coincidencia.map(Number)
  const fecha = new Date(Date.UTC(anio, mes - 1, dia))
  return fecha.getUTCFullYear() === anio
    && fecha.getUTCMonth() === mes - 1
    && fecha.getUTCDate() === dia
}

const resolverFechaVencimiento = ({ categoria, tipo, fecha, fechaVto }) => {
  if (fechaVto.trim() || categoria !== 'Factura' || !tipo.cbte_fiscal) return fechaVto
  return fechaIsoValida(fecha) ? fecha : fechaVto
}

const validarItem = (item, tiposIva, indice) => {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no es válido`)
  }
  if (!texto(item._uid).trim()) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no contiene _uid`)
  }
  if (!numeroFinito(item.hfsql_articulos_id)) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no contiene una identidad SES válida`)
  }
  // Un ingreso en contingencia puede traer campos pendientes en null: sólo esos y sólo en null.
  const pendientes = new Set(Array.isArray(item._pendientesContingencia) ? item._pendientesContingencia : [])
  const pendienteNulo = (campo) => pendientes.has(campo) && item[campo] === null
  if (!texto(item.descripcion).trim()
    || (!pendienteNulo('cantidad') && (!numeroFinito(item.cantidad) || Number(item.cantidad) <= 0))) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} contiene datos incompletos`)
  }
  if ((!pendienteNulo('precio_costo') && !numeroFinito(item.precio_costo)) || !numeroFinito(item.precio_costo_original)) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} contiene precios inválidos`)
  }
  if (!pendientes.has('iva_tipo_id') && !tiposIva.some((tipo) => String(tipo.ivaTiposID) === texto(item.iva_tipo_id))) {
    errorPrecarga('IVA_INVALIDO', `El IVA del item ${indice + 1} no existe en el catálogo SES`)
  }
  if (typeof item.actualizar_costo !== 'boolean') {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no define actualizar_costo`)
  }
  if (typeof item.actualizarCodigoProveedor !== 'boolean') {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no define actualizarCodigoProveedor`)
  }
}

const validarTributoAdicional = (tributo, indice) => {
  if (!tributo || typeof tributo !== 'object' || Array.isArray(tributo)
    || !Number.isSafeInteger(tributo.tributoSesId) || tributo.tributoSesId <= 0
    || !Number.isSafeInteger(tributo.tributosRolesID) || tributo.tributosRolesID <= 0
    || !texto(tributo.rolNombre).trim()
    || !numeroFinito(tributo.importe) || Number(tributo.importe) < 0
    || !texto(tributo.tributoNombre).trim()) {
    errorPrecarga('TRIBUTO_INVALIDO', `El tributo adicional ${indice + 1} no es válido`)
  }
}

export const prepararDatosInicialesNuevoComprobante = ({
  datosIniciales,
  categorias,
  tiposTodos,
  tiposIva,
}) => {
  if (datosIniciales == null) return null

  const formulario = datosIniciales.formulario
  if (!formulario || typeof formulario !== 'object' || Array.isArray(formulario)) {
    errorPrecarga('PRECARGA_INVALIDA', 'Los datos iniciales no contienen un formulario válido')
  }

  const categoria = texto(formulario.categoria)
  const configCategoria = categorias[categoria]
  if (!configCategoria) {
    errorPrecarga('CATEGORIA_INVALIDA', 'La categoría inicial no está soportada')
  }

  const tipoId = texto(formulario.tipoId)
  const tipo = tiposTodos.find((candidato) => String(candidato.id) === tipoId)
  if (!tipo || !configCategoria.filtroTipo?.(tipo)) {
    errorPrecarga('TIPO_INVALIDO', 'El tipo inicial no existe o no pertenece a la categoría indicada')
  }

  const proveedorId = texto(formulario.proveedorId)
  const proveedorSeleccionado = formulario.proveedorSeleccionado
  if (
    !proveedorId
    || !proveedorSeleccionado
    || typeof proveedorSeleccionado !== 'object'
    || String(proveedorSeleccionado.id) !== proveedorId
  ) {
    errorPrecarga('PROVEEDOR_INVALIDO', 'El proveedor inicial no contiene una ficha SES válida')
  }

  if (!Array.isArray(formulario.items)) {
    errorPrecarga('ITEMS_INVALIDOS', 'Los items iniciales no son válidos')
  }
  const uids = new Set()
  formulario.items.forEach((item, indice) => {
    validarItem(item, tiposIva, indice)
    const uid = texto(item._uid)
    if (uids.has(uid)) errorPrecarga('UID_REPETIDO', 'Los items iniciales contienen _uid repetidos')
    uids.add(uid)
  })

  if (formulario.modoIngreso !== 'detallado') {
    errorPrecarga('MODO_INGRESO_INVALIDO', 'La precarga sólo admite ingreso detallado')
  }
  if (!numeroFinito(formulario.totalManual) || Number(formulario.totalManual) < 0) {
    errorPrecarga('TOTAL_INVALIDO', 'El total inicial no es válido')
  }
  const pieOtros = formulario.pieOtros ?? {}
  if (
    !numeroFinito(pieOtros.iibb ?? 0)
    || Number(pieOtros.iibb ?? 0) < 0
    || !numeroFinito(pieOtros.munic ?? 0)
    || Number(pieOtros.munic ?? 0) < 0
  ) {
    errorPrecarga('PERCEPCION_INVALIDA', 'Las percepciones iniciales no son válidas')
  }
  const tributosAdicionales = formulario.tributosAdicionales ?? []
  if (!Array.isArray(tributosAdicionales)) {
    errorPrecarga('TRIBUTOS_INVALIDOS', 'Los tributos adicionales iniciales no son válidos')
  }
  if (datosIniciales.modo === 'CONTINGENCIA') {
    tributosAdicionales.forEach((tributo, indice) => {
      if (!tributo || typeof tributo !== 'object' || Array.isArray(tributo)
        || !texto(tributo.claveConcepto).trim()
        || !numeroFinito(tributo.importe) || Number(tributo.importe) <= 0) {
        errorPrecarga('TRIBUTO_INVALIDO', `El tributo pendiente ${indice + 1} no es válido`)
      }
    })
  } else {
    tributosAdicionales.forEach(validarTributoAdicional)
  }

  const fecha = texto(formulario.fecha)
  const fechaVto = resolverFechaVencimiento({
    categoria,
    tipo,
    fecha,
    fechaVto: texto(formulario.fechaVto),
  })

  return {
    categoria,
    tipoId,
    proveedorId,
    proveedorSeleccionado: { ...proveedorSeleccionado },
    puntoVenta: texto(formulario.puntoVenta),
    nroComprobante: texto(formulario.nroComprobante),
    fecha,
    fechaVto,
    periodoFiscal: texto(formulario.periodoFiscal),
    modoIngreso: formulario.modoIngreso,
    items: formulario.items.map(normalizarAjusteItem),
    ivaFilas: Array.isArray(formulario.ivaFilas)
      ? formulario.ivaFilas.map((fila) => ({ ...fila }))
      : [],
    pieOtros: {
      icl: Number(pieOtros.icl ?? 0),
      idc: Number(pieOtros.idc ?? 0),
      imp_interno: Number(pieOtros.imp_interno ?? 0),
      iibb: Number(pieOtros.iibb ?? 0),
      munic: Number(pieOtros.munic ?? 0),
    },
    netosFiscales: {
      noGravado: Math.max(0, Number(formulario.netosFiscales?.noGravado) || 0),
      exento: Math.max(0, Number(formulario.netosFiscales?.exento) || 0),
    },
    pieFiscalOrigen: { ...(formulario.pieFiscalOrigen ?? {}) },
    tributosAdicionales: tributosAdicionales.map((tributo) => ({ ...tributo })),
    referenciasEstructurales: Array.isArray(formulario.referenciasEstructurales)
      ? formulario.referenciasEstructurales.map((referencia) => ({ ...referencia }))
      : [],
    totalManual: Number(formulario.totalManual ?? 0),
    motivo: texto(formulario.motivo),
    actualizarStock: formulario.actualizarStock === true,
    sucursalId: texto(formulario.sucursalId),
    depositoId: texto(formulario.depositoId),
  }
}
