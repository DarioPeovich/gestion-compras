import {
  calcularAjustePrecisionNeto,
  decimalAString6,
  decimalDesde,
} from '../utils/decimalDocumentos.js'
import { inicializarActualizacionCosto } from '../utils/actualizacionCostoComprobante.js'
import { evaluarInterpretacionDescuentos } from '../utils/descuentosComercialesAbsorbidos.js'
import { prepararPeriodoFiscal } from '../utils/periodoFiscal.js'
import { packCompraPrecargado } from './packCompraArticulo.js'
import {
  construirConceptosPieFactura,
  importeMaterialPie,
} from './conceptosPieFactura.js'
import {
  ADVERTENCIA_CONTINGENCIA,
  MODO_PRECARGA_CONTINGENCIA,
  cantidadConfirmadaContingencia,
  documentoEnContingencia,
  pendienteRenglonContingencia,
  resolverPieContingencia,
} from './adaptadorDocumentoContingencia.js'

const SCHEMA_VERSIONS_SOPORTADAS = new Set([
  'compras_documento_v1',
  'compras_documento_v2',
])
export const MONEDA_SOPORTADA = 'ARS'
const TOLERANCIA_ALICUOTA = 0.0001
// Destinos tributarios de SES cuyos importes viajan en las líneas. Su identidad local (tributo y rol)
// la decide sólo la configuración de la empresa validada por el backend (destinosTributarios de
// GET /tributos); un ID local nunca significa un destino por sí mismo.
const DESTINOS_TRIBUTARIOS_LINEA = Object.freeze([
  ['IMP_INTERNO', (item) => item.es_combustible !== true && Number(item.importe_imp_interno) > 0],
  ['ICL', (item) => item.es_combustible === true && Number(item.importe_icl) > 0],
  ['IDC', (item) => item.es_combustible === true && Number(item.importe_idc) > 0],
])

const destinoTributarioConfigurado = (destinosTributarios, destino) => {
  const entrada = destinosTributarios?.[destino]
  return entrada?.estado === 'CONFIGURADO'
    && Number.isSafeInteger(entrada.tributoSesId) && entrada.tributoSesId > 0
    && Number.isSafeInteger(entrada.tributosRolesID) && entrada.tributosRolesID > 0
    ? { tributoSesId: entrada.tributoSesId, tributosRolesID: entrada.tributosRolesID }
    : null
}

const mismaIdentidadTributaria = (tributo, configuracion) => configuracion != null
  && tributo.tributoSesId === configuracion.tributoSesId
  && tributo.tributosRolesID === configuracion.tributosRolesID

// ¿El documento tiene un pie V2 confirmado vigente? Decide el adaptador (sin caer nunca a V1).
export const tienePieV2Vigente = (datos) => datos?.interpretacionPieV2?.vigente != null

export class AdaptadorDocumentoComprobanteError extends Error {
  constructor(codigo, message, detalle = {}) {
    super(message)
    this.name = 'AdaptadorDocumentoComprobanteError'
    this.codigo = codigo
    this.detalle = detalle
  }
}

export const error = (codigo, message, detalle) => {
  throw new AdaptadorDocumentoComprobanteError(codigo, message, detalle)
}

export const numeroDecimal = (valor, campo, { minimo = null } = {}) => {
  if (valor == null || valor === '') error('DATO_DOCUMENTAL_INCOMPLETO', `${campo} no está informado`)
  const numero = Number(valor)
  if (!Number.isFinite(numero) || (minimo != null && numero < minimo)) {
    error('DATO_DOCUMENTAL_INVALIDO', `${campo} no es un decimal válido`, { campo, valor })
  }
  return numero
}

const cantidadSesConfirmada = (linea) => {
  const resolucion = linea.resolucionCantidad
  const cantidad = resolucion?.cantidadSesConfirmada
  if (
    resolucion?.estado !== 'CONFIRMADA'
    || typeof cantidad !== 'string'
    || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(cantidad)
    || !/[1-9]/.test(cantidad)
  ) {
    error('CANTIDAD_SES_NO_CONFIRMADA',
      `La línea ${linea.numeroLinea} requiere una Cantidad SES positiva y válida confirmada en Review`,
      { numeroLinea: linea.numeroLinea })
  }
  // Frontera de transporte del formulario actual; no calcula ni infiere cantidad.
  return Number(cantidad)
}

const destinoEconomicoConfirmado = (linea, campo, valorConfirmado) => {
  const destino = linea.resolucionEconomica?.[campo]
  const valor = destino?.[valorConfirmado]
  if (destino?.estado !== 'CONFIRMADA' || typeof valor !== 'string') {
    error(
      'RESOLUCION_ECONOMICA_NO_CONFIRMADA',
      `La línea ${linea.numeroLinea} requiere ${campo} confirmado en Review`,
      { numeroLinea: linea.numeroLinea, campo },
    )
  }
  return valor
}

const economiaArticuloV2 = (linea) => ({
  precio: numeroDecimal(
    destinoEconomicoConfirmado(linea, 'precioCosto', 'valorUnitarioSesConfirmado'),
    `lineas[${linea.numeroLinea}].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado`,
    { minimo: 0 },
  ),
  ajustePrecisionNeto: destinoEconomicoConfirmado(
    linea,
    'ajustePrecisionNeto',
    'valorConfirmado',
  ),
})

const economiaConcepto = (linea) => {
  const campoPrecio = `lineas[${linea.numeroLinea}].precioUnitarioFinal`
  const precioDocumental = linea.extraido.precioUnitarioFinal
  if (precioDocumental !== null && precioDocumental !== undefined && precioDocumental !== '') {
    const precio = numeroDecimal(precioDocumental, campoPrecio, { minimo: 0 })
    return {
      precio,
      ajustePrecisionNeto: linea.extraido.netoLinea === null
        || linea.extraido.netoLinea === undefined
        ? '0.000000'
        : calcularAjustePrecisionNeto({
            cantidad: linea.extraido.cantidad,
            precioCosto: precioDocumental,
            netoLinea: linea.extraido.netoLinea,
          }),
    }
  }

  if (linea.extraido.netoLinea === null || linea.extraido.netoLinea === undefined) {
    numeroDecimal(precioDocumental, campoPrecio, { minimo: 0 })
  }
  numeroDecimal(
    linea.extraido.netoLinea,
    `lineas[${linea.numeroLinea}].netoLinea`,
    { minimo: 0 },
  )
  const precioCanonico = decimalAString6(
    decimalDesde(linea.extraido.netoLinea, 'netoLinea')
      .dividedBy(decimalDesde(linea.extraido.cantidad, 'cantidad')),
  )
  return {
    precio: Number(precioCanonico),
    ajustePrecisionNeto: calcularAjustePrecisionNeto({
      cantidad: linea.extraido.cantidad,
      precioCosto: precioCanonico,
      netoLinea: linea.extraido.netoLinea,
    }),
  }
}

const economiaConceptoV2 = (linea) => ({
  precio: numeroDecimal(
    destinoEconomicoConfirmado(linea, 'precioCosto', 'valorUnitarioSesConfirmado'),
    `lineas[${linea.numeroLinea}].resolucionEconomica.precioCosto.valorUnitarioSesConfirmado`,
    { minimo: 0 },
  ),
  ajustePrecisionNeto: destinoEconomicoConfirmado(
    linea,
    'ajustePrecisionNeto',
    'valorConfirmado',
  ),
})

const redondear3 = (valor) => Math.round(valor * 1000) / 1000

export const calcularImportesItemPrecarga = (item) => {
  const cantidad = Number(item.cantidad)
  const precio = Number(item.precio_costo)
  const neto = redondear3(cantidad * precio)
  const esCombustible = item.es_combustible === true
  const iclUnit = esCombustible ? Number(item.icl_unit || 0) : 0
  const idcUnit = esCombustible ? Number(item.idc_unit || 0) : 0
  const impInternoUnit = esCombustible ? 0 : Number(item.imp_interno_monto || 0)

  return {
    importe_linea: neto,
    importe_iva: redondear3((neto * Number(item.alicuota_iva || 0)) / 100),
    importe_icl: redondear3(iclUnit * cantidad),
    importe_idc: redondear3(idcUnit * cantidad),
    importe_imp_interno: redondear3(
      (esCombustible ? iclUnit + idcUnit : impInternoUnit) * cantidad,
    ),
  }
}

const categoriaPorCodigo = (codigo) => {
  if (codigo === 'RtoCmp') return 'Remito'
  if (codigo === 'NDInt_Cmp') return 'Nota de Débito Interna'
  if (codigo === 'NCInt_Cmp') return 'Nota de Crédito Interna'
  if (codigo.startsWith('FacCmp_')) return 'Factura'
  if (codigo.startsWith('NCCmp_')) return 'Nota de Crédito'
  if (codigo.startsWith('NDCmp_')) return 'Nota de Débito'
  return null
}

export const resolverTipo = (datos, tiposComprobante) => {
  const codigo = datos.tipoDocumento.codigoSesResuelto
  const coincidencias = tiposComprobante.filter((tipo) => tipo.descrip_abrev === codigo)
  if (coincidencias.length !== 1) {
    error('TIPO_SES_NO_RESOLUBLE', 'El tipo documental no tiene una coincidencia SES única', { codigo })
  }
  const categoria = categoriaPorCodigo(codigo)
  if (!categoria) error('TIPO_SES_NO_SOPORTADO', 'El tipo SES no pertenece a una categoría soportada', { codigo })
  return { categoria, tipoId: coincidencias[0].id, codigoSes: codigo, ficha: coincidencias[0] }
}

const resolverIva = (linea, ficha, tiposIva) => {
  if (linea.tipoLinea === 'CONCEPTO' && linea.resolucionEconomica != null) {
    const resolucion = linea.resolucionEconomica.iva
    if (resolucion?.estado !== 'CONFIRMADA'
      || !Number.isSafeInteger(resolucion.ivaTipoIdConfirmado)
      || typeof resolucion.alicuotaConfirmada !== 'string') {
      error(
        'RESOLUCION_ECONOMICA_NO_CONFIRMADA',
        `La línea ${linea.numeroLinea} requiere IVA confirmado en Review`,
        { numeroLinea: linea.numeroLinea, campo: 'iva' },
      )
    }
    const coincidencias = tiposIva.filter(
      (tipo) => Number(tipo.ivaTiposID) === resolucion.ivaTipoIdConfirmado
        && Math.abs(Number(tipo.alicuota) - Number(resolucion.alicuotaConfirmada))
          <= TOLERANCIA_ALICUOTA,
    )
    if (coincidencias.length !== 1) {
      error('IVA_NO_RESOLUBLE', 'El IVA confirmado del concepto no coincide con el catálogo SES', {
        numeroLinea: linea.numeroLinea,
      })
    }
    return {
      iva_tipo_id: String(coincidencias[0].ivaTiposID),
      alicuota_iva: Number(coincidencias[0].alicuota),
    }
  }
  const observada = linea.extraido.ivaAlicuota
  if (observada != null && observada !== '') {
    const alicuota = numeroDecimal(observada, `lineas[${linea.numeroLinea}].ivaAlicuota`, { minimo: 0 })
    const coincidencias = tiposIva.filter(
      (tipo) => Math.abs(Number(tipo.alicuota) - alicuota) <= TOLERANCIA_ALICUOTA,
    )
    if (coincidencias.length !== 1) {
      error('IVA_NO_RESOLUBLE', 'La alícuota documental no tiene una coincidencia IVA única', {
        numeroLinea: linea.numeroLinea,
        alicuota,
      })
    }
    return {
      iva_tipo_id: String(coincidencias[0].ivaTiposID),
      alicuota_iva: Number(coincidencias[0].alicuota),
    }
  }

  const ivaTipoId = ficha?.IvaTiposID ?? ficha?.iva_tipos_id
  const coincidencias = tiposIva.filter(
    (tipo) => String(tipo.ivaTiposID) === String(ivaTipoId ?? ''),
  )
  if (coincidencias.length !== 1) {
    error('IVA_NO_RESOLUBLE', 'La línea no permite determinar un tipo IVA vigente', {
      numeroLinea: linea.numeroLinea,
    })
  }
  return {
    iva_tipo_id: String(coincidencias[0].ivaTiposID),
    alicuota_iva: Number(coincidencias[0].alicuota),
  }
}

// Cuando el documento informa una única fila de IVA sin imprimir su tasa, la alícuota se completa
// desde los renglones gravados ya resueltos (ficha SES o tasa documental de la línea), sólo si
// todos determinan el mismo tipo de IVA. Nunca se infiere por importe / base ni se persiste.
const alicuotaIvaDesdeRenglones = ({ datos, items, indice }) => {
  if ((datos.ivaExtraido ?? []).length !== 1) return null
  const gravados = items.filter((item) => Number(item.alicuota_iva) > 0)
  const tipos = new Map(gravados.map((item) => [String(item.iva_tipo_id), Number(item.alicuota_iva)]))
  if (gravados.length === 0 || tipos.size !== 1) {
    error('IVA_ALICUOTA_NO_DETERMINABLE',
      'El IVA documental no informa su alícuota y los renglones gravados no determinan una única alícuota SES',
      { indice, alicuotasRenglones: [...new Set(tipos.values())] })
  }
  return [...tipos.values()][0]
}

const baseImponibleIvaDocumental = ({ datos, fila, indice }) => {
  const importe = numeroDecimal(fila.importe, `ivaExtraido[${indice}].importe`, { minimo: 0 })
  if (importe === 0) return 0
  if (fila.baseImponible != null && fila.baseImponible !== '') {
    return numeroDecimal(fila.baseImponible, `ivaExtraido[${indice}].baseImponible`, { minimo: 0 })
  }
  const filasMateriales = (datos.ivaExtraido ?? []).filter((item, itemIndice) => (
    numeroDecimal(item.importe, `ivaExtraido[${itemIndice}].importe`, { minimo: 0 }) !== 0
  ))
  if ((datos.ivaExtraido ?? []).length === 1 || filasMateriales.length === 1) {
    return numeroDecimal(
      datos.totalesExtraidos?.netoGravado,
      `ivaExtraido[${indice}].baseImponible`,
      { minimo: 0 },
    )
  }
  error(
    'IVA_BASE_NO_DETERMINABLE',
    'Una fila material de IVA no informa su base imponible y el documento contiene varias alícuotas',
    { indice },
  )
}

const crearIvaFiscalV2 = ({ datos, tiposIva, items }) => (datos.ivaExtraido ?? []).map((fila, indice) => {
  const alicuotaSes = fila.alicuota == null || fila.alicuota === ''
    ? alicuotaIvaDesdeRenglones({ datos, items, indice })
    : null
  const alicuota = alicuotaSes ?? numeroDecimal(fila.alicuota, `ivaExtraido[${indice}].alicuota`, { minimo: 0 })
  const coincidencias = tiposIva.filter(
    (tipo) => Math.abs(Number(tipo.alicuota) - alicuota) <= TOLERANCIA_ALICUOTA,
  )
  if (coincidencias.length !== 1) {
    error('IVA_NO_RESOLUBLE', 'El IVA documental no tiene una coincidencia SES única', { indice, alicuota })
  }
  return {
    _uid: `iva-documental-${indice}`,
    iva_tipo_id: String(coincidencias[0].ivaTiposID),
    alicuota: Number(coincidencias[0].alicuota),
    base_imponible: baseImponibleIvaDocumental({ datos, fila, indice }),
    importe_iva: numeroDecimal(fila.importe, `ivaExtraido[${indice}].importe`, { minimo: 0 }),
    _importeEditado: true,
  }
})

const normalizarTexto = (valor) => String(valor ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toUpperCase()

const clasificarTributo = (tributo) => {
  const codigo = normalizarTexto(tributo.codigoObservado)
  const descripcion = normalizarTexto(tributo.descripcionObservada)
  if (codigo === 'ITC' || codigo === 'ICL') return 'ICL'
  if (codigo === 'IDC') return 'IDC'
  if (codigo === 'IMPUESTO INTERNO' || descripcion === 'IMPUESTO INTERNO') return 'IMPUESTO_INTERNO'
  return null
}

const clasificarPercepcionGlobal = (tributo) => {
  const texto = `${normalizarTexto(tributo.codigoObservado)} ${normalizarTexto(tributo.descripcionObservada)}`
  if (/\bIIBB\b/.test(texto) || texto.includes('INGRESOS BRUTOS') || texto.includes('INGRESOS BURTOS')) {
    return 'IIBB'
  }
  if (texto.includes('MUNICIP')) return 'MUNICIPAL'
  return null
}

const resolverPercepcionesGlobales = (datos) => {
  const acumular = (tributos) => tributos.reduce((resultado, tributo) => {
    const clasificacion = clasificarPercepcionGlobal(tributo)
    if (!clasificacion) return resultado
    resultado[clasificacion] += numeroDecimal(tributo.importe, 'tributoGlobal.importe', { minimo: 0 })
    return resultado
  }, { IIBB: 0, MUNICIPAL: 0 })

  const detalladas = acumular(datos.tributosGlobalesExtraidos)
  const totales = acumular(datos.totalesExtraidos.tributosTotalesExtraidos)
  return {
    iibb: detalladas.IIBB || totales.IIBB,
    munic: detalladas.MUNICIPAL || totales.MUNICIPAL,
  }
}

// Catálogo tributario de la empresa activa indexado por identidad (tributo y rol). Lanza ante
// identidades repetidas o inválidas. Compartido por la precarga histórica y la de Review V2.
export const indexarCatalogosTributarios = ({ tributos, tributosRoles }) => {
  const catalogoPorId = new Map()
  for (const tributo of Array.isArray(tributos) ? tributos : []) {
    const id = tributo?.tributosSubTablaID
    if (!Number.isSafeInteger(id) || id <= 0 || catalogoPorId.has(id)) {
      error('CATALOGO_TRIBUTOS_INVALIDO', 'El catálogo SES de tributos no tiene identidades únicas')
    }
    catalogoPorId.set(id, tributo)
  }
  const rolesPorId = new Map()
  for (const rol of Array.isArray(tributosRoles) ? tributosRoles : []) {
    const id = rol?.tributosRolesID
    if (!Number.isSafeInteger(id) || id <= 0 || typeof rol?.nombre !== 'string'
      || !rol.nombre.trim() || rolesPorId.has(id)) {
      error('CATALOGO_ROLES_TRIBUTARIOS_INVALIDO', 'El catálogo SES de roles tributarios no tiene identidades únicas')
    }
    rolesPorId.set(id, rol)
  }
  return { catalogoPorId, rolesPorId }
}

// Un destino con importe en las líneas exige su identidad empresarial: sin ella no se puede saber
// qué concepto del pie es el mismo tributo, y nunca se inventa un cero ni un ID.
export const destinosTributariosEnLineas = ({ items, destinosTributarios }) => {
  const destinosEnLineas = []
  for (const [destino, presente] of DESTINOS_TRIBUTARIOS_LINEA) {
    if (!items.some(presente)) continue
    const configuracion = destinoTributarioConfigurado(destinosTributarios, destino)
    if (!configuracion) {
      error('DESTINO_TRIBUTARIO_NO_CONFIGURADO',
        'Falta configurar el destino tributario de la empresa para un impuesto calculado en las líneas', { destino })
    }
    destinosEnLineas.push(configuracion)
  }
  return destinosEnLineas
}

// Importe del pie representable como Decimal(14,6) (lo exige el registro).
export const exigirImportePieRepresentable = (importe, claveConcepto) => {
  const partesImporte = /^-?(\d+)(?:\.(\d+))?$/.exec(String(importe ?? '').trim())
  const enteros = partesImporte?.[1].replace(/^0+/, '').length || 1
  const decimales = (partesImporte?.[2] ?? '').replace(/0+$/, '').length
  if (!partesImporte || enteros > 8 || decimales > 6) {
    error('PIE_FACTURA_NO_REPRESENTABLE', 'Un importe del pie no es representable como Decimal(14,6)', { claveConcepto })
  }
}

// Tributo del pie con su identidad local (tributo y rol del catálogo vigente de la empresa).
export const crearTributoPrecarga = ({
  claveConcepto, tributoSesId, tributosRolesID, importe, codigoObservado, descripcionObservada, catalogoPorId, rolesPorId, destinosEnLineas,
}) => {
  if (!Number.isSafeInteger(tributoSesId) || tributoSesId <= 0) {
    error('TRIBUTO_SES_NO_REPRESENTABLE', 'Una resolución tributaria no contiene un ID SES válido', { claveConcepto })
  }
  const catalogo = catalogoPorId.get(tributoSesId)
  if (!catalogo) {
    error('TRIBUTO_SES_NO_REPRESENTABLE', 'El tributo resuelto no existe en el catálogo SES vigente', { claveConcepto, tributoSesId })
  }
  if (!Number.isSafeInteger(tributosRolesID) || tributosRolesID <= 0) {
    error('ROL_TRIBUTARIO_NO_REPRESENTABLE', 'Una resolución tributaria no contiene un rol SES válido', { claveConcepto })
  }
  const rol = rolesPorId.get(tributosRolesID)
  if (!rol) {
    error('ROL_TRIBUTARIO_NO_REPRESENTABLE', 'El rol tributario resuelto no existe en el catálogo SES vigente', { claveConcepto, tributosRolesID })
  }
  const tributo = {
    claveConcepto,
    tributoSesId,
    tributosSubTablaID: catalogo.tributosSubTablaID,
    tributosRolesID,
    rolNombre: rol.nombre,
    importe,
    codigoObservado,
    descripcionObservada,
    tributosTablaID: catalogo.tributosTablaID,
    tributoNombre: catalogo.tributoNombre,
    tributoNombreAbrev: catalogo.tributoNombreAbrev,
    tributoAfipId: catalogo.tributoAfipId,
    tributoTablaDescripcion: catalogo.tributoTablaDescripcion,
    representadoEnLineas: false,
  }
  tributo.representadoEnLineas = destinosEnLineas.some((configuracion) => mismaIdentidadTributaria(tributo, configuracion))
  return tributo
}

// Pie del camino histórico (resoluciones V1 posicionales). Fuera del circuito de documentos con un pie V2
// vigente: esos documentos se preparan con adaptadorRevisionV2Comprobante.js.
const resolverPieFacturaV2 = ({ datos, items, tributos, tributosRoles, destinosTributarios }) => {
  const { catalogoPorId, rolesPorId } = indexarCatalogosTributarios({ tributos, tributosRoles })
  const destinosEnLineas = destinosTributariosEnLineas({ items, destinosTributarios })

  const conceptosEstructurales = []
  const tributosResueltos = []
  const tributosAdicionales = []
  const conceptos = construirConceptosPieFactura(datos)
  const claveTotal = 'ESTRUCTURAL:TOTAL_COMPROBANTE'
  const totalCanonico = conceptos.find((concepto) => concepto.claveConcepto === claveTotal)
  const resolucionesTotal = (Array.isArray(datos.resolucionesPieFactura)
    ? datos.resolucionesPieFactura : []).filter((resolucion) => (
    resolucion?.conceptoEstructural === 'TOTAL_COMPROBANTE'
  ))
  if (totalCanonico?.resolucion?.tipoResolucion !== 'ESTRUCTURAL'
    || totalCanonico.resolucion.conceptoEstructural !== 'TOTAL_COMPROBANTE'
    || totalCanonico.resolucion.tributoSesId !== null
    || resolucionesTotal.length !== 1
    || resolucionesTotal[0].claveConcepto !== claveTotal) {
    error('TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO',
      'El Total Final Documental no está confirmado de forma inequívoca')
  }
  for (const concepto of conceptos) {
    const resolucion = concepto.resolucion
    if (resolucion == null || resolucion.tipoResolucion === 'INFORMACION_ADICIONAL') continue
    exigirImportePieRepresentable(concepto.importe, concepto.claveConcepto)
    if (resolucion.tipoResolucion === 'ESTRUCTURAL') {
      conceptosEstructurales.push({
        claveConcepto: concepto.claveConcepto,
        conceptoEstructural: resolucion.conceptoEstructural,
        importe: concepto.importe,
        origenDocumental: concepto.origenDocumental,
      })
      continue
    }
    const tributoSesId = resolucion.tributoSesId
    const tributosRolesID = resolucion.tributosRolesID
    if (!importeMaterialPie(concepto.importe)
      && (!Number.isSafeInteger(tributoSesId) || !Number.isSafeInteger(tributosRolesID))) {
      continue
    }
    const tributo = crearTributoPrecarga({
      claveConcepto: concepto.claveConcepto,
      tributoSesId,
      tributosRolesID,
      importe: concepto.importe,
      codigoObservado: concepto.codigoObservado,
      descripcionObservada: concepto.descripcionObservada,
      catalogoPorId,
      rolesPorId,
      destinosEnLineas,
    })
    tributosResueltos.push(tributo)
    if (!tributo.representadoEnLineas) tributosAdicionales.push(tributo)
  }

  return {
    conceptosEstructurales,
    tributosResueltos,
    tributosAdicionales,
    totalFinalDocumental: totalCanonico.importe,
  }
}

const tributosUnitarios = ({ linea, cantidad, esCombustible, advertencias }) => {
  const reconocidos = { ICL: [], IDC: [], IMPUESTO_INTERNO: [] }
  for (const tributo of linea.extraido.tributosExtraidos) {
    const clasificacion = clasificarTributo(tributo)
    if (clasificacion) reconocidos[clasificacion].push(tributo)
    else advertencias.push({
      codigo: 'TRIBUTO_LINEA_NO_ADAPTADO',
      numeroLinea: linea.numeroLinea,
      mensaje: 'Un tributo de línea no tiene traducción funcional V1.',
      tributo,
    })
  }

  for (const [clasificacion, encontrados] of Object.entries(reconocidos)) {
    if (encontrados.length > 1) {
      error('TRIBUTO_LINEA_AMBIGUO', `La línea contiene más de un tributo ${clasificacion}`, {
        numeroLinea: linea.numeroLinea,
      })
    }
  }

  const unitario = (tributo) => tributo
    ? redondear3(numeroDecimal(tributo.importe, 'tributo.importe', { minimo: 0 }) / cantidad)
    : 0

  if (!esCombustible && (reconocidos.ICL.length || reconocidos.IDC.length)) {
    advertencias.push({
      codigo: 'TRIBUTO_INCOMPATIBLE_CON_ARTICULO',
      numeroLinea: linea.numeroLinea,
      mensaje: 'El documento informa ITC/ICL o IDC para una ficha SES no combustible.',
    })
  }
  if (esCombustible && reconocidos.IMPUESTO_INTERNO.length) {
    advertencias.push({
      codigo: 'TRIBUTO_INCOMPATIBLE_CON_ARTICULO',
      numeroLinea: linea.numeroLinea,
      mensaje: 'El Impuesto Interno documental no se aplica automáticamente a un combustible.',
    })
  }

  return {
    icl_unit: esCombustible ? unitario(reconocidos.ICL[0]) : 0,
    idc_unit: esCombustible ? unitario(reconocidos.IDC[0]) : 0,
    imp_interno_monto: esCombustible ? 0 : unitario(reconocidos.IMPUESTO_INTERNO[0]),
  }
}

// Camino CONTINGENCIA: exige sólo las decisiones seguras que Review confirmó (tipo, proveedor,
// matching de cada artículo, conceptos NO_APLICA). La economía no se exige ni se interpreta.
const validarDocumentoContingenciaParaPrecarga = (datos) => {
  if (datos?.schemaVersion !== 'compras_documento_v2') {
    error('SCHEMA_DOCUMENTAL_NO_SOPORTADO', 'La contingencia sólo se admite para documentos OCR v2')
  }
  if (datos.tipoDocumento?.estadoResolucion !== 'RESUELTO' || !datos.tipoDocumento.codigoSesResuelto) {
    error('DOCUMENTO_NO_RESUELTO', 'El tipo documental no está resuelto')
  }
  if (datos.proveedorResuelto?.estado !== 'RESUELTO'
    || !Number.isInteger(datos.proveedorResuelto.proveedorId) || datos.proveedorResuelto.proveedorId <= 0) {
    error('DOCUMENTO_NO_RESUELTO', 'El proveedor documental no está resuelto')
  }
  if (!Array.isArray(datos.lineas) || datos.lineas.length === 0) error('DOCUMENTO_SIN_LINEAS', 'El documento no contiene líneas')
  for (const linea of datos.lineas) {
    if (linea.tipoLinea === 'ARTICULO' && (linea.resolucionArticulo?.estado !== 'RESUELTO'
      || !Number.isInteger(linea.resolucionArticulo.articuloId) || linea.resolucionArticulo.articuloId <= 0)) {
      error('DOCUMENTO_NO_RESUELTO', 'Una línea de artículo no está resuelta', { numeroLinea: linea.numeroLinea })
    }
    if (linea.tipoLinea === 'CONCEPTO' && linea.resolucionArticulo?.estado !== 'NO_APLICA') {
      error('DOCUMENTO_NO_RESUELTO', 'Una línea concepto no está marcada como NO_APLICA', { numeroLinea: linea.numeroLinea })
    }
  }
}

export const validarDocumentoResueltoParaPrecarga = (datos) => {
  if (documentoEnContingencia(datos)) {
    validarDocumentoContingenciaParaPrecarga(datos)
    return
  }
  if (!SCHEMA_VERSIONS_SOPORTADAS.has(datos?.schemaVersion)) {
    error('SCHEMA_DOCUMENTAL_NO_SOPORTADO', 'La versión del documento no está soportada')
  }
  if (
    datos.tipoDocumento?.estadoResolucion !== 'RESUELTO'
    || !datos.tipoDocumento.codigoSesResuelto
  ) error('DOCUMENTO_NO_RESUELTO', 'El tipo documental no está resuelto')
  if (
    datos.proveedorResuelto?.estado !== 'RESUELTO'
    || !Number.isInteger(datos.proveedorResuelto.proveedorId)
    || datos.proveedorResuelto.proveedorId <= 0
  ) error('DOCUMENTO_NO_RESUELTO', 'El proveedor documental no está resuelto')
  if (!Array.isArray(datos.lineas) || datos.lineas.length === 0) {
    error('DOCUMENTO_SIN_LINEAS', 'El documento no contiene líneas')
  }
  for (const linea of datos.lineas) {
    if (linea.tipoLinea === 'ARTICULO' && (
      linea.resolucionArticulo?.estado !== 'RESUELTO'
      || !Number.isInteger(linea.resolucionArticulo.articuloId)
      || linea.resolucionArticulo.articuloId <= 0
    )) error('DOCUMENTO_NO_RESUELTO', 'Una línea de artículo no está resuelta', { numeroLinea: linea.numeroLinea })
    if (datos.schemaVersion === 'compras_documento_v2' && linea.tipoLinea === 'ARTICULO') {
      economiaArticuloV2(linea)
    }
    if (linea.tipoLinea === 'CONCEPTO' && linea.resolucionArticulo?.estado !== 'NO_APLICA') {
      error('DOCUMENTO_NO_RESUELTO', 'Una línea concepto no está marcada como NO_APLICA', { numeroLinea: linea.numeroLinea })
    }
  }
}

export const cargarContextoSesDocumento = async ({
  datos,
  cargarProveedorPorId,
  cargarArticuloPorId,
}) => {
  validarDocumentoResueltoParaPrecarga(datos)
  if (typeof cargarProveedorPorId !== 'function' || typeof cargarArticuloPorId !== 'function') {
    error('CARGADOR_READ_ONLY_INVALIDO', 'Los cargadores SES read-only son obligatorios')
  }
  const proveedorId = datos.proveedorResuelto.proveedorId
  const idsArticulos = [...new Set(datos.lineas
    .filter((linea) => linea.tipoLinea === 'ARTICULO')
    .map((linea) => linea.resolucionArticulo.articuloId))]

  const [proveedor, fichas] = await Promise.all([
    cargarProveedorPorId(proveedorId),
    Promise.all(idsArticulos.map(async (articuloId) => [
      articuloId,
      await cargarArticuloPorId({ proveedorId, articuloId }),
    ])),
  ])
  if (!proveedor || Number(proveedor.id) !== proveedorId) {
    error('PROVEEDOR_SES_NO_CARGABLE', 'No se pudo cargar la ficha SES del proveedor')
  }
  const articulosPorId = Object.fromEntries(fichas)
  for (const articuloId of idsArticulos) {
    const ficha = articulosPorId[articuloId]
    if (!ficha || Number(ficha.articulos_id) !== articuloId) {
      error('ARTICULO_SES_NO_CARGABLE', 'No se pudo cargar una ficha SES de artículo', { articuloId })
    }
  }
  return { proveedor, articulosPorId }
}

const resolverPeriodo = (datos, ahora, advertencias) => {
  const resolucion = prepararPeriodoFiscal({
    periodoFiscal: datos.encabezado.periodoFiscal,
    fechaEmision: datos.encabezado.fechaEmision,
    ahora,
  })
  if (resolucion.requiereOperador) {
    advertencias.push({
      codigo: 'PERIODO_FISCAL_REQUIERE_OPERADOR',
      mensaje: 'El período fiscal documental no está entre las opciones vigentes.',
      valorDocumental: datos.encabezado.periodoFiscal,
    })
  }
  return resolucion.seleccionado
}

const resolverCodigoArticulo = (ficha) => ficha.cod_ses ?? ficha.codigo_ses
  ?? ficha.codigoSES ?? ficha.codSES ?? ficha.cod_proveedor ?? ficha.codigo_proveedor
  ?? ficha.codigoProveedor ?? ficha.codProveedor ?? ficha.cod_barras ?? null

// Valor confirmado en Review si existe y es válido; si no, null (pendiente). Nunca lanza.
const confirmadoOpcional = (obtener) => {
  try {
    return obtener()
  } catch (falla) {
    if (falla instanceof AdaptadorDocumentoComprobanteError) return null
    throw falla
  }
}

const crearPrecargaContingencia = ({
  documento, datos, tiposComprobante, tiposIva, proveedor, articulosPorId, tributos, tributosRoles, generarUid, ahora,
}) => {
  const tipo = resolverTipo(datos, tiposComprobante)
  const advertencias = [{ codigo: 'REVISION_EN_CONTINGENCIA', mensaje: ADVERTENCIA_CONTINGENCIA }]
  const uids = new Set()
  const pendientesItems = []
  const items = datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO').map((linea) => {
    const ficha = articulosPorId?.[linea.resolucionArticulo.articuloId]
    if (!ficha || Number(ficha.articulos_id) !== linea.resolucionArticulo.articuloId) {
      error('ARTICULO_SES_INCONSISTENTE', 'La ficha SES no coincide con el artículo resuelto', { numeroLinea: linea.numeroLinea })
    }
    const esCombustible = typeof linea.resolucionArticulo.esCombustible === 'boolean'
      ? linea.resolucionArticulo.esCombustible
      : ficha.es_combustible
    if (typeof esCombustible !== 'boolean') {
      error('ARTICULO_SES_INCOMPLETO', 'La ficha SES no informa si el artículo es combustible', { numeroLinea: linea.numeroLinea })
    }
    const pendientes = []
    const cantidad = cantidadConfirmadaContingencia(linea)
    if (cantidad === null) pendientes.push('cantidad')
    // Sólo una economía confirmada legítimamente en Review; nunca el precio impreso.
    const economia = confirmadoOpcional(() => economiaArticuloV2(linea))
    if (economia === null) pendientes.push('precio_costo')
    const tributosConfirmados = economia === null ? null : confirmadoOpcional(() => (esCombustible
      ? {
          icl_unit: Number(destinoEconomicoConfirmado(linea, 'icl', 'valorUnitarioSesConfirmado')),
          idc_unit: Number(destinoEconomicoConfirmado(linea, 'idc', 'valorUnitarioSesConfirmado')),
          imp_interno_monto: 0,
        }
      : {
          icl_unit: 0,
          idc_unit: 0,
          imp_interno_monto: Number(destinoEconomicoConfirmado(linea, 'impInterno', 'valorUnitarioSesConfirmado')),
        }))
    const tributosLinea = tributosConfirmados ?? (esCombustible
      ? { icl_unit: null, idc_unit: null, imp_interno_monto: 0 }
      : { icl_unit: 0, idc_unit: 0, imp_interno_monto: null })
    if (tributosConfirmados === null) pendientes.push(...(esCombustible ? ['icl_unit', 'idc_unit'] : ['imp_interno_monto']))
    const iva = confirmadoOpcional(() => resolverIva(linea, ficha, tiposIva))
    if (iva === null) pendientes.push('iva_tipo_id')
    const uid = String(generarUid(linea))
    if (!uid || uids.has(uid)) error('UID_LINEA_INVALIDO', 'El generador produjo un _uid vacío o repetido')
    uids.add(uid)
    const base = {
      _uid: uid,
      hfsql_articulos_id: ficha.articulos_id,
      descripcion: ficha.descripcion,
      cod_barras: ficha.cod_barras ?? null,
      pack_cantidad: ficha.pack_cantidad,
      pack_compra: ficha.pack_compra,
      cod_proveedor: ficha.cod_proveedor ?? ficha.codigo_proveedor ?? ficha.codigoProveedor ?? ficha.codProveedor ?? null,
      codigoProveedor: linea.extraido.codigoProveedor,
      actualizarCodigoProveedor: linea.actualizacionArticuloProveedor?.actualizarCodigoProveedor === true,
      ...packCompraPrecargado(linea.actualizacionArticuloProveedor, ficha),
      cod_ses: ficha.cod_ses ?? ficha.codigo_ses ?? ficha.codigoSES ?? ficha.codSES ?? ficha.articulos_id,
      articulo_codigo: resolverCodigoArticulo(ficha),
      cantidad,
      precio_costo_original: Number(ficha.precio_costo ?? 0),
      precio_costo: economia?.precio ?? null,
      ajuste_precision_neto: economia?.ajustePrecisionNeto ?? '0.000000',
      // Nunca se activa automáticamente en contingencia.
      actualizar_costo: false,
      iva_tipo_id: iva?.iva_tipo_id ?? '',
      alicuota_iva: iva?.alicuota_iva ?? null,
      es_combustible: esCombustible,
      ...tributosLinea,
      _pendientesContingencia: pendientes,
      _numeroLineaDocumento: linea.numeroLinea,
    }
    if (pendientes.length > 0) {
      pendientesItems.push({ numeroLinea: linea.numeroLinea, uid, descripcion: ficha.descripcion, campos: [...pendientes] })
    }
    return pendientes.length > 0
      ? { ...base, importe_linea: null, importe_iva: null, importe_icl: null, importe_idc: null, importe_imp_interno: null }
      : { ...base, ...calcularImportesItemPrecarga(base) }
  })
  const pendientesRenglones = datos.lineas
    .filter((linea) => linea.tipoLinea === 'CONCEPTO')
    .map((linea) => pendienteRenglonContingencia(datos, linea))
  const pie = resolverPieContingencia({ datos, tributos, tributosRoles, error })
  const pendientesPie = [...pie.pendientes]
  const ivaFilas = confirmadoOpcional(() => crearIvaFiscalV2({ datos, tiposIva, items }))
  if (ivaFilas === null) {
    pendientesPie.push({ claveConcepto: 'IVA', descripcion: 'IVA del comprobante', importe: datos.totalesExtraidos?.iva ?? null, motivo: 'IVA_NO_DETERMINABLE' })
  }
  return {
    origen: 'DOCUMENTO_COMPRAS',
    modo: MODO_PRECARGA_CONTINGENCIA,
    documentoId: documento.id,
    tipo,
    proveedor: { proveedorId: proveedor.id, ficha: proveedor },
    formulario: {
      categoria: tipo.categoria,
      tipoId: String(tipo.tipoId),
      proveedorId: String(proveedor.id),
      proveedorSeleccionado: proveedor,
      puntoVenta: datos.encabezado.puntoVenta == null ? '' : String(datos.encabezado.puntoVenta),
      nroComprobante: datos.encabezado.numero == null ? '' : String(datos.encabezado.numero),
      fecha: datos.encabezado.fechaEmision ?? '',
      fechaVto: datos.encabezado.fechaVencimiento ?? '',
      periodoFiscal: resolverPeriodo(datos, ahora, advertencias),
      modoIngreso: 'detallado',
      items,
      ivaFilas: ivaFilas ?? [],
      pieOtros: pie.pieOtros,
      pieFiscalOrigen: { iva: (ivaFilas ?? []).length > 0, ...pie.pieFiscalOrigen },
      tributosAdicionales: pie.tributosAdicionales,
      referenciasEstructurales: pie.conceptosEstructurales,
      totalManual: numeroDecimal(pie.totalFinalDocumental, 'totalFinalDocumental', { minimo: 0 }),
      motivo: datos.encabezado.motivo ?? '',
      actualizarStock: false,
      sucursalId: '',
      depositoId: '',
    },
    metadataDocumental: {
      modo: MODO_PRECARGA_CONTINGENCIA,
      advertenciaContingencia: ADVERTENCIA_CONTINGENCIA,
      resultadoRevision: structuredClone(datos.resultadoRevision),
      pendientesContingencia: { items: pendientesItems, renglones: pendientesRenglones, pie: pendientesPie },
      // Catálogo tributario de la empresa activa: el ingreso sólo puede elegir tributos y roles de aquí.
      catalogoTributario: {
        tributos: structuredClone(Array.isArray(tributos) ? tributos : []),
        roles: structuredClone(Array.isArray(tributosRoles) ? tributosRoles : []),
      },
      decisionesReutilizadas: {
        tipo: datos.tipoDocumento.codigoSesResuelto,
        proveedorId: datos.proveedorResuelto.proveedorId,
        articulos: items.length,
        cantidadesConfirmadas: items.filter((item) => item.cantidad !== null).map((item) => item._numeroLineaDocumento),
      },
      moneda: datos.encabezado.moneda ?? MONEDA_SOPORTADA,
      totales: structuredClone(datos.totalesExtraidos),
      ivaExtraido: structuredClone(datos.ivaExtraido),
      tributosGlobalesExtraidos: structuredClone(datos.tributosGlobalesExtraidos),
      schemaVersion: datos.schemaVersion,
      resolucionesPieFactura: structuredClone(datos.resolucionesPieFactura ?? []),
      tributosPieResueltos: structuredClone(pie.tributosResueltos),
      renglonesAbsorbidos: [],
      unidadesPorLinea: Object.fromEntries(datos.lineas.map((linea) => [linea.numeroLinea, linea.extraido.unidad])),
      advertenciasOrigen: structuredClone(datos.advertencias),
    },
    advertencias,
  }
}

// Precarga histórica (documentos V1 y documentos V2 confirmados sin pie V2). Los documentos con un pie
// V2 vigente usan crearDtoNuevoComprobanteDesdeRevisionV2 (adaptadorRevisionV2Comprobante.js).
export const crearPrecargaComprobanteDesdeDocumento = ({
  documento,
  datos,
  tiposComprobante,
  tiposIva,
  proveedor,
  articulosPorId,
  tributos = [],
  tributosRoles = [],
  destinosTributarios = null,
  generarUid = (linea) => `documento-${documento.id}-linea-${linea.numeroLinea}`,
  ahora = new Date(),
}) => {
  validarDocumentoResueltoParaPrecarga(datos)
  if (!documento?.id) error('DOCUMENTO_INVALIDO', 'La metadata del documento no contiene id')
  const moneda = datos.encabezado.moneda
  if (moneda != null && moneda !== MONEDA_SOPORTADA) {
    error('MONEDA_NO_SOPORTADA', `La moneda ${moneda} no está soportada por el formulario actual`)
  }
  if (!proveedor || Number(proveedor.id) !== datos.proveedorResuelto.proveedorId) {
    error('PROVEEDOR_SES_INCONSISTENTE', 'La ficha SES no coincide con el proveedor resuelto')
  }
  // Camino explícito para una Review cerrada en CONTINGENCIA; el contrato estricto sigue abajo.
  if (documentoEnContingencia(datos)) {
    return crearPrecargaContingencia({
      documento, datos, tiposComprobante, tiposIva, proveedor, articulosPorId, tributos, tributosRoles, generarUid, ahora,
    })
  }

  // Un documento con pie V2 vigente se prepara exclusivamente desde ese resultado verificado
  // (adaptadorRevisionV2Comprobante.js): nunca se reinterpreta con resoluciones V1 posicionales.
  if (tienePieV2Vigente(datos)) {
    error('PIE_V2_REQUIERE_ADAPTADOR_V2', 'El documento tiene un pie V2 confirmado: se prepara con el adaptador de Review V2')
  }
  const tipo = resolverTipo(datos, tiposComprobante)
  const advertencias = []
  const { items, renglonesAbsorbidos } = crearItemsDocumento({ datos, articulosPorId, tiposIva, generarUid, advertencias })
  const pieFactura = datos.schemaVersion === 'compras_documento_v2'
    ? resolverPieFacturaV2({ datos, items, tributos, tributosRoles, destinosTributarios })
    : null
  const ivaFiscal = datos.schemaVersion === 'compras_documento_v2'
    ? crearIvaFiscalV2({ datos, tiposIva, items })
    : []
  return ensamblarDtoPrecarga({
    documento, datos, tipo, proveedor, items, renglonesAbsorbidos, pieFactura, ivaFiscal, destinosTributarios, advertencias, ahora,
  })
}

// Ítems del comprobante desde las líneas confirmadas en Review: un ítem por renglón físico (nunca se
// consolidan renglones del mismo artículo); los descuentos absorbidos no son ítems. Compartido por la
// precarga histórica y la de Review V2. Devuelve los ítems SIN la selección inicial de Act.Precio.
export const crearItemsDocumento = ({ datos, articulosPorId, tiposIva, generarUid, advertencias }) => {
  const uids = new Set()
  // Los descuentos comerciales asociados a un artículo ya están incorporados en su Precio de costo
  // confirmado: permanecen en datos.lineas como evidencia, pero no son ítems del comprobante.
  const renglonesAbsorbidos = evaluarInterpretacionDescuentos(datos).absorbidos
  const items = datos.lineas.filter((linea) => !renglonesAbsorbidos.has(linea.numeroLinea)).map((linea) => {
    const cantidad = linea.tipoLinea === 'ARTICULO'
      ? cantidadSesConfirmada(linea)
      : numeroDecimal(linea.extraido.cantidad, `lineas[${linea.numeroLinea}].cantidad`, { minimo: Number.MIN_VALUE })
    const economiaArticuloResuelta = datos.schemaVersion === 'compras_documento_v2'
      && linea.tipoLinea === 'ARTICULO'
      ? economiaArticuloV2(linea)
      : null
    const economiaConceptoResuelta = datos.schemaVersion === 'compras_documento_v2'
      && linea.tipoLinea === 'CONCEPTO'
      && linea.resolucionEconomica != null
      ? economiaConceptoV2(linea)
      : null
    const economia = economiaArticuloResuelta ?? economiaConceptoResuelta ?? (linea.tipoLinea === 'CONCEPTO'
      ? economiaConcepto(linea)
      : {
          precio: numeroDecimal(
            linea.extraido.precioUnitarioFinal,
            `lineas[${linea.numeroLinea}].precioUnitarioFinal`,
            { minimo: 0 },
          ),
          ajustePrecisionNeto: linea.extraido.netoLinea === null
            || linea.extraido.netoLinea === undefined
            ? '0.000000'
            : calcularAjustePrecisionNeto({
                cantidad: linea.extraido.cantidad,
                precioCosto: linea.extraido.precioUnitarioFinal,
                netoLinea: linea.extraido.netoLinea,
              }),
        })
    const precio = economia.precio
    const ajustePrecisionNeto = economia.ajustePrecisionNeto
    const ficha = linea.tipoLinea === 'ARTICULO'
      ? articulosPorId?.[linea.resolucionArticulo.articuloId]
      : null
    if (linea.tipoLinea === 'ARTICULO' && (
      !ficha || Number(ficha.articulos_id) !== linea.resolucionArticulo.articuloId
    )) error('ARTICULO_SES_INCONSISTENTE', 'La ficha SES no coincide con el artículo resuelto', { numeroLinea: linea.numeroLinea })
    if (linea.tipoLinea === 'ARTICULO' && typeof ficha.es_combustible !== 'boolean') {
      error('ARTICULO_SES_INCOMPLETO', 'La ficha SES no informa si el artículo es combustible', {
        numeroLinea: linea.numeroLinea,
      })
    }
    if (linea.tipoLinea === 'CONCEPTO' && !String(linea.extraido.descripcion ?? '').trim()) {
      error('CONCEPTO_DOCUMENTAL_INCOMPLETO', 'Una línea concepto no tiene descripción', {
        numeroLinea: linea.numeroLinea,
      })
    }

    const esCombustible = linea.tipoLinea === 'ARTICULO' && (
      datos.schemaVersion === 'compras_documento_v2'
        ? linea.resolucionArticulo.esCombustible === true
        : ficha.es_combustible === true
    )
    const iva = resolverIva(linea, ficha, tiposIva)
    const tributos = economiaConceptoResuelta != null
      ? { icl_unit: 0, idc_unit: 0, imp_interno_monto: 0 }
      : economiaArticuloResuelta == null
      ? tributosUnitarios({ linea, cantidad, esCombustible, advertencias })
      : esCombustible
        ? {
            icl_unit: numeroDecimal(
              destinoEconomicoConfirmado(linea, 'icl', 'valorUnitarioSesConfirmado'),
              `lineas[${linea.numeroLinea}].resolucionEconomica.icl.valorUnitarioSesConfirmado`,
              { minimo: 0 },
            ),
            idc_unit: numeroDecimal(
              destinoEconomicoConfirmado(linea, 'idc', 'valorUnitarioSesConfirmado'),
              `lineas[${linea.numeroLinea}].resolucionEconomica.idc.valorUnitarioSesConfirmado`,
              { minimo: 0 },
            ),
            imp_interno_monto: 0,
          }
        : {
            icl_unit: 0,
            idc_unit: 0,
            imp_interno_monto: numeroDecimal(
              destinoEconomicoConfirmado(linea, 'impInterno', 'valorUnitarioSesConfirmado'),
              `lineas[${linea.numeroLinea}].resolucionEconomica.impInterno.valorUnitarioSesConfirmado`,
              { minimo: 0 },
            ),
          }
    const uid = String(generarUid(linea))
    if (!uid || uids.has(uid)) error('UID_LINEA_INVALIDO', 'El generador produjo un _uid vacío o repetido')
    uids.add(uid)

    if (linea.extraido.unidad) advertencias.push({
      codigo: 'UNIDAD_NO_REPRESENTADA',
      numeroLinea: linea.numeroLinea,
      mensaje: 'La unidad documental se conserva como metadata, pero el formulario no la representa.',
    })

    const base = {
      _uid: uid,
      hfsql_articulos_id: linea.tipoLinea === 'CONCEPTO' ? -99 : ficha.articulos_id,
      descripcion: linea.tipoLinea === 'CONCEPTO'
        ? String(linea.extraido.descripcion ?? '').trim()
        : ficha.descripcion,
      cod_barras: linea.tipoLinea === 'CONCEPTO' ? null : ficha.cod_barras ?? null,
      pack_cantidad: linea.tipoLinea === 'CONCEPTO' ? null : ficha.pack_cantidad,
      pack_compra: linea.tipoLinea === 'CONCEPTO' ? null : ficha.pack_compra,
      cod_proveedor: linea.tipoLinea === 'CONCEPTO' ? null : (
        ficha.cod_proveedor ?? ficha.codigo_proveedor ?? ficha.codigoProveedor
        ?? ficha.codProveedor ?? null
      ),
      codigoProveedor: linea.tipoLinea === 'CONCEPTO' ? null : linea.extraido.codigoProveedor,
      actualizarCodigoProveedor: linea.tipoLinea === 'ARTICULO'
        && linea.actualizacionArticuloProveedor?.actualizarCodigoProveedor === true,
      ...(linea.tipoLinea === 'ARTICULO' ? packCompraPrecargado(linea.actualizacionArticuloProveedor, ficha) : {}),
      cod_ses: linea.tipoLinea === 'CONCEPTO' ? null : (
        ficha.cod_ses ?? ficha.codigo_ses ?? ficha.codigoSES ?? ficha.codSES
        ?? ficha.articulos_id
      ),
      articulo_codigo: linea.tipoLinea === 'CONCEPTO' ? null : resolverCodigoArticulo(ficha),
      cantidad,
      precio_costo_original: linea.tipoLinea === 'CONCEPTO' ? 0 : Number(ficha.precio_costo ?? 0),
      precio_costo: precio,
      ajuste_precision_neto: ajustePrecisionNeto,
      actualizar_costo: false,
      ...iva,
      es_combustible: esCombustible,
      ...tributos,
    }
    return { ...base, ...calcularImportesItemPrecarga(base) }
  })

  return { items, renglonesAbsorbidos }
}

// DTO de hidratación de NuevoComprobante (contrato vigente). `pieFactura` e `ivaFiscal` son los del pie
// confirmado (histórico o V2); `metadataExtra` agrega procedencia sin cambiar el contrato.
export const ensamblarDtoPrecarga = ({
  documento, datos, tipo, proveedor, items, renglonesAbsorbidos, pieFactura, ivaFiscal, destinosTributarios, advertencias, ahora, metadataExtra = {},
}) => {
  const moneda = datos.encabezado.moneda
  const totales = datos.totalesExtraidos
  // Valor documental del pie por destino: los tributos resueltos con la identidad que la empresa
  // configuró para ese destino (nunca una suma calculada de las líneas).
  const tributosDelDestino = (destino) => (pieFactura?.tributosResueltos ?? []).filter((tributo) => (
    mismaIdentidadTributaria(tributo, destinoTributarioConfigurado(destinosTributarios, destino))))
  const totalTributoFiscal = (destino) => tributosDelDestino(destino)
    .reduce((total, tributo) => total + Number(tributo.importe), 0)
  const tieneTributoFiscal = (destino) => tributosDelDestino(destino).length > 0
  const totalManual = numeroDecimal(
    pieFactura?.totalFinalDocumental ?? totales.total,
    'totalesExtraidos.total',
    { minimo: 0 },
  )
  const pieOtros = datos.schemaVersion === 'compras_documento_v2'
    ? {
        icl: totalTributoFiscal('ICL'),
        idc: totalTributoFiscal('IDC'),
        imp_interno: totalTributoFiscal('IMP_INTERNO'),
        iibb: 0,
        munic: 0,
      }
    : resolverPercepcionesGlobales(datos)
  if (datos.schemaVersion !== 'compras_documento_v2') for (const [campo, codigo] of [
    ['netoNoGravado', 'NETO_NO_GRAVADO_NO_REPRESENTADO'],
    ['exento', 'EXENTO_NO_REPRESENTADO'],
  ]) {
    if (totales[campo] != null && Number(totales[campo]) !== 0) advertencias.push({
      codigo,
      mensaje: `${campo} no tiene un estado específico en el formulario actual.`,
      valorDocumental: totales[campo],
    })
  }
  if (datos.schemaVersion !== 'compras_documento_v2'
    && (datos.tributosGlobalesExtraidos.length || totales.tributosTotalesExtraidos.length)) {
    advertencias.push({
      codigo: 'TRIBUTOS_GLOBALES_NO_DISTRIBUIDOS',
      mensaje: 'Los tributos globales se conservan para conciliación y no se distribuyen entre líneas.',
    })
  }

  return {
    origen: 'DOCUMENTO_COMPRAS',
    documentoId: documento.id,
    tipo,
    proveedor: { proveedorId: proveedor.id, ficha: proveedor },
    formulario: {
      categoria: tipo.categoria,
      tipoId: String(tipo.tipoId),
      proveedorId: String(proveedor.id),
      proveedorSeleccionado: proveedor,
      puntoVenta: datos.encabezado.puntoVenta == null ? '' : String(datos.encabezado.puntoVenta),
      nroComprobante: datos.encabezado.numero == null ? '' : String(datos.encabezado.numero),
      fecha: datos.encabezado.fechaEmision ?? '',
      fechaVto: datos.encabezado.fechaVencimiento ?? '',
      periodoFiscal: resolverPeriodo(datos, ahora, advertencias),
      modoIngreso: 'detallado',
      items: inicializarActualizacionCosto(items),
      ivaFilas: ivaFiscal,
      pieOtros,
      pieFiscalOrigen: {
        iva: ivaFiscal.length > 0,
        icl: tieneTributoFiscal('ICL'),
        idc: tieneTributoFiscal('IDC'),
        imp_interno: tieneTributoFiscal('IMP_INTERNO'),
      },
      tributosAdicionales: pieFactura?.tributosAdicionales ?? [],
      referenciasEstructurales: pieFactura?.conceptosEstructurales ?? [],
      totalManual,
      motivo: datos.encabezado.motivo ?? '',
      actualizarStock: false,
      sucursalId: '',
      depositoId: '',
    },
    metadataDocumental: {
      moneda: moneda ?? MONEDA_SOPORTADA,
      totales: structuredClone(totales),
      ivaExtraido: structuredClone(datos.ivaExtraido),
      tributosGlobalesExtraidos: structuredClone(datos.tributosGlobalesExtraidos),
      schemaVersion: datos.schemaVersion,
      resolucionesPieFactura: structuredClone(datos.resolucionesPieFactura ?? []),
      tributosPieResueltos: structuredClone(pieFactura?.tributosResueltos ?? []),
      renglonesAbsorbidos: [...renglonesAbsorbidos].sort((a, b) => a - b),
      unidadesPorLinea: Object.fromEntries(datos.lineas.map((linea) => [
        linea.numeroLinea,
        linea.extraido.unidad,
      ])),
      advertenciasOrigen: structuredClone(datos.advertencias),
      ...metadataExtra,
    },
    advertencias,
  }
}
