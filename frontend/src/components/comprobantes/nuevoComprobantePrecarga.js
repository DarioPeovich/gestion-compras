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
  if (!texto(item.descripcion).trim() || !numeroFinito(item.cantidad) || Number(item.cantidad) <= 0) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} contiene datos incompletos`)
  }
  if (!numeroFinito(item.precio_costo) || !numeroFinito(item.precio_costo_original)) {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} contiene precios inválidos`)
  }
  if (!tiposIva.some((tipo) => String(tipo.ivaTiposID) === texto(item.iva_tipo_id))) {
    errorPrecarga('IVA_INVALIDO', `El IVA del item ${indice + 1} no existe en el catálogo SES`)
  }
  if (typeof item.actualizar_costo !== 'boolean') {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no define actualizar_costo`)
  }
  if (typeof item.actualizarCodigoProveedor !== 'boolean') {
    errorPrecarga('ITEM_INVALIDO', `El item ${indice + 1} no define actualizarCodigoProveedor`)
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

  return {
    categoria,
    tipoId,
    proveedorId,
    proveedorSeleccionado: { ...proveedorSeleccionado },
    puntoVenta: texto(formulario.puntoVenta),
    nroComprobante: texto(formulario.nroComprobante),
    fecha: texto(formulario.fecha),
    fechaVto: texto(formulario.fechaVto),
    periodoFiscal: texto(formulario.periodoFiscal),
    modoIngreso: formulario.modoIngreso,
    items: formulario.items.map(normalizarAjusteItem),
    pieOtros: {
      iibb: Number(pieOtros.iibb ?? 0),
      munic: Number(pieOtros.munic ?? 0),
    },
    totalManual: Number(formulario.totalManual ?? 0),
    motivo: texto(formulario.motivo),
    actualizarStock: formulario.actualizarStock === true,
    sucursalId: texto(formulario.sucursalId),
    depositoId: texto(formulario.depositoId),
  }
}
