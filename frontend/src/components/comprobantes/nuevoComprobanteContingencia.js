// Ingreso de un documento cuya Review se cerró en CONTINGENCIA (lógica pura, sin React).
//
// Los ítems traen en `_pendientesContingencia` los campos que Review no confirmó (cantidad, precio,
// IVA, tributos de línea). Esos campos llegan en null y no se muestran como cero. Sólo una edición
// del operador los completa; los cálculos siguen siendo los generales de NuevoComprobante. No se
// puede registrar mientras falte alguno, ni sin revisar los renglones y conceptos del pie que no se
// pudieron representar. Actualizar costo nunca se activa solo.
//
// Tributos del pie: cada uno viaja con el tributo y el rol del catálogo de la empresa activa,
// elegidos por el operador o confirmados en Review. Ningún ID se supone ni se deduce de un número,
// un nombre o un texto; los campos históricos IIBB/Municipal no son fuente tributaria aquí.

export const MODO_CONTINGENCIA = 'CONTINGENCIA'

export const ETIQUETAS_CAMPO_PENDIENTE = Object.freeze({
  cantidad: 'cantidad',
  precio_costo: 'costo',
  iva_tipo_id: 'IVA',
  imp_interno_monto: 'impuesto interno',
  icl_unit: 'ICL',
  idc_unit: 'IDC',
})

export const ETIQUETAS_MOTIVO_PENDIENTE = Object.freeze({
  DESCUENTO_SIN_ASOCIAR: 'Descuento sin asociar a un artículo',
  CONCEPTO_SIN_RESOLVER: 'Concepto sin resolver',
  TRIBUTO_SIN_ID_LOCAL: 'Tributo sin correspondencia en SES',
  CONCEPTO_PIE_SIN_RESOLVER: 'Concepto del pie sin resolver',
  IVA_NO_DETERMINABLE: 'IVA del comprobante sin determinar',
})

export const esIngresoContingencia = (datosIniciales) => datosIniciales?.modo === MODO_CONTINGENCIA

export const campoPendiente = (item, campo) => Array.isArray(item?._pendientesContingencia)
  && item._pendientesContingencia.includes(campo)

// La edición del operador (nunca un cambio programático del control) completa el campo pendiente.
export const completarCampoContingencia = (item, campo, sourceInfo) => {
  if (!campoPendiente(item, campo) || sourceInfo?.source === 'prop') return item
  return { ...item, _pendientesContingencia: item._pendientesContingencia.filter((actual) => actual !== campo) }
}

export const itemsConPendientes = (items) => (Array.isArray(items) ? items : [])
  .filter((item) => Array.isArray(item?._pendientesContingencia) && item._pendientesContingencia.length > 0)

export const pendientesRenglonesYPie = (metadata) => {
  const pendientes = metadata?.pendientesContingencia
  return [
    ...(Array.isArray(pendientes?.renglones) ? pendientes.renglones : []),
    ...(Array.isArray(pendientes?.pie) ? pendientes.pie : []),
  ]
}

// ── Tributos del pie con el catálogo de la empresa activa ──────────────────────────────────────

const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

export const catalogoTributarioContingencia = (metadata) => ({
  tributos: Array.isArray(metadata?.catalogoTributario?.tributos) ? metadata.catalogoTributario.tributos : [],
  roles: Array.isArray(metadata?.catalogoTributario?.roles) ? metadata.catalogoTributario.roles : [],
})

const tributoDelCatalogo = (catalogo, id) => catalogo.tributos.find((tributo) => tributo?.tributosSubTablaID === id)
const rolDelCatalogo = (catalogo, id) => catalogo.roles.find((rol) => rol?.tributosRolesID === id)

// Fila nueva del editor: sin tributo, sin rol y sin importe hasta que el operador los elija.
export const crearTributoContingencia = (uid) => ({
  claveConcepto: `operador:${uid}`,
  origen: 'OPERADOR',
  tributoSesId: null,
  tributosSubTablaID: null,
  tributosRolesID: null,
  rolNombre: '',
  tributoNombre: '',
  tributoNombreAbrev: '',
  importe: null,
  representadoEnLineas: false,
})

// Selección explícita por ID dentro del catálogo activo; un ID ajeno al catálogo deja la fila vacía.
export const seleccionarTributoContingencia = (tributo, catalogo, valor) => {
  const id = valor === '' || valor == null ? null : Number(valor)
  const entrada = idPositivo(id) ? tributoDelCatalogo(catalogo, id) : null
  return {
    ...tributo,
    tributoSesId: entrada ? id : null,
    tributosSubTablaID: entrada ? id : null,
    tributoNombre: entrada?.tributoNombre ?? '',
    tributoNombreAbrev: entrada?.tributoNombreAbrev ?? '',
    tributosTablaID: entrada?.tributosTablaID ?? null,
    tributoAfipId: entrada?.tributoAfipId ?? null,
    tributoTablaDescripcion: entrada?.tributoTablaDescripcion ?? null,
  }
}

export const seleccionarRolContingencia = (tributo, catalogo, valor) => {
  const id = valor === '' || valor == null ? null : Number(valor)
  const rol = idPositivo(id) ? rolDelCatalogo(catalogo, id) : null
  return { ...tributo, tributosRolesID: rol ? id : null, rolNombre: rol?.nombre ?? '' }
}

// Mensaje que bloquea el registro por un tributo incompleto o ajeno al catálogo activo, o null.
export const validarTributosContingencia = ({ tributosAdicionales, catalogo, pieOtros }) => {
  if (Number(pieOtros?.iibb ?? 0) !== 0 || Number(pieOtros?.munic ?? 0) !== 0) {
    return 'En este ingreso los tributos se informan eligiendo el tributo y el rol del catálogo.'
  }
  const filas = Array.isArray(tributosAdicionales) ? tributosAdicionales : []
  for (const [indice, tributo] of filas.entries()) {
    const fila = `El tributo ${indice + 1}`
    if (!idPositivo(tributo?.tributoSesId)) return `${fila} no tiene un tributo del catálogo seleccionado.`
    if (!tributoDelCatalogo(catalogo, tributo.tributoSesId)) return `${fila} no existe en el catálogo de tributos de esta empresa.`
    if (!idPositivo(tributo.tributosRolesID)) return `${fila} no tiene un rol seleccionado.`
    if (!rolDelCatalogo(catalogo, tributo.tributosRolesID)) return `${fila} tiene un rol que no existe en el catálogo de esta empresa.`
    const importe = Number(tributo.importe)
    if (tributo.importe == null || tributo.importe === '' || !Number.isFinite(importe) || importe <= 0) {
      return `${fila} debe tener un importe mayor que cero.`
    }
  }
  return null
}

// Mensaje que bloquea el registro, o null si el ingreso en contingencia puede registrarse.
export const validarIngresoContingencia = ({
  items, metadata, pendientesRevisados, tributosAdicionales = [], pieOtros = {},
}) => {
  const conPendientes = itemsConPendientes(items)
  if (conPendientes.length > 0) {
    return `Completá los datos pendientes de ${conPendientes.length === 1 ? '1 ítem' : `${conPendientes.length} ítems`} antes de registrar.`
  }
  if ((Array.isArray(items) ? items : []).some((item) => !(Number(item.cantidad) > 0) || item.precio_costo == null)) {
    return 'Cada ítem debe tener una cantidad mayor que cero y un costo informado.'
  }
  const tributos = validarTributosContingencia({
    tributosAdicionales, catalogo: catalogoTributarioContingencia(metadata), pieOtros,
  })
  if (tributos) return tributos
  if (pendientesRenglonesYPie(metadata).length > 0 && pendientesRevisados !== true) {
    return 'Confirmá que revisaste los renglones y conceptos del pie que no se pudieron precargar.'
  }
  return null
}

// Serializa sólo tributos completos (tributo, rol e importe); el resto ya bloqueó el registro.
export const tributosIngresoContingencia = ({ tributosAdicionales }) => (Array.isArray(tributosAdicionales) ? tributosAdicionales : [])
  .filter((tributo) => idPositivo(tributo?.tributoSesId) && idPositivo(tributo?.tributosRolesID)
    && Number.isFinite(Number(tributo.importe)) && Number(tributo.importe) > 0)
  .map((tributo) => ({
    tributo_id: tributo.tributoSesId, tributos_roles_id: tributo.tributosRolesID, importe: Number(tributo.importe),
  }))
