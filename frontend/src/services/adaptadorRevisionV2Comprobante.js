import { decimalAString6, decimalDesde } from '../utils/decimalDocumentos.js'
import {
  MONEDA_SOPORTADA,
  crearItemsDocumento,
  crearTributoPrecarga,
  destinosTributariosEnLineas,
  ensamblarDtoPrecarga,
  error,
  exigirImportePieRepresentable,
  indexarCatalogosTributarios,
  resolverTipo,
  tienePieV2Vigente,
  validarDocumentoResueltoParaPrecarga,
} from './adaptadorDocumentoComprobante.js'

// Review V2 confirmado → DTO de hidratación que NuevoComprobante ya consume (mismo contrato que la
// precarga histórica: origen, documentoId, tipo, proveedor, formulario, metadataDocumental, advertencias).
//
// Consume SÓLO información V2 confirmada:
//   ítems   las líneas confirmadas en Review (artículo, Cantidad SES, resolución económica, IVA y tributos
//           por línea), un ítem por renglón físico: nunca se consolidan renglones del mismo artículo, y la
//           selección inicial de Act.Precio es la regla vigente de NuevoComprobante (inicializarActualizacionCosto),
//           que no elige entre renglones del mismo artículo con precios distintos;
//   pie     el resultado VERIFICADO del vigente `interpretacionPieV2` (decisiones OPERADOR o PERFIL_LOCAL):
//           componentes neto/IVA, tributos globales con su par local (tributo y rol) ya resuelto y el total
//           ancla. Nunca resolucionesPieFactura, claves posicionales legacy ni la compatibilidad V1.
// Transporta resultados: no reinterpreta la factura ni repite fórmulas del verificador. Lo que falta o no
// es inequívoco se rechaza con un motivo V2 (AdaptadorDocumentoComprobanteError); nada se inventa.

const TOLERANCIA_ALICUOTA = 0.0001
const ORIGENES_CONFIRMADOS = new Set(['OPERADOR', 'PERFIL_LOCAL'])
const ESTRUCTURALES = Object.freeze([
  ['NETO_GRAVADO', 'NETO_GRAVADO'],
  ['NETO_NO_GRAVADO', 'NETO_NO_GRAVADO'],
  ['EXENTO', 'EXENTO'],
  ['IVA_TOTAL', 'IVA'],
])
const ORIGEN_DOCUMENTAL_PIE_V2 = 'interpretacionPieV2'

const sumar = (observaciones) => observaciones
  .reduce((total, { valorNumerico }) => total.plus(decimalDesde(valorNumerico, 'valorNumerico')), decimalDesde('0'))

// El vigente confirmado (el backend ya lo validó al persistirlo; acá se exige de nuevo lo que se usa).
const resultadoPieV2Confirmado = (datos) => {
  const resultado = datos?.interpretacionPieV2?.vigente?.resultado
  const verificacion = resultado?.verificacionV2
  const confirmado = resultado?.apto === true
    && verificacion?.estado === 'VERIFICADA'
    && ['pendientes', 'incoherencias', 'contradicciones'].every((lista) => Array.isArray(verificacion[lista]) && verificacion[lista].length === 0)
    && Array.isArray(resultado.ambiguedades) && resultado.ambiguedades.length === 0
    && Array.isArray(resultado.observaciones)
    && resultado.observaciones.every(({ material, decision, decisionValida }) => (
      !material || (decision != null && decisionValida === true && ORIGENES_CONFIRMADOS.has(decision.origen))))
    && Array.isArray(resultado.tributosGlobales)
    && Array.isArray(resultado.seleccionesTributarias) && resultado.seleccionesTributarias.every(({ estado }) => estado === 'APLICADA')
  if (!confirmado) {
    error('PIE_V2_NO_CONFIRMADO', 'El pie del comprobante no tiene una interpretación V2 confirmada y verificada.')
  }
  return resultado
}

// Pie del DTO desde el resultado V2: referencias estructurales, tributos (con identidad local) y total.
export const resolverPieRevisionV2 = ({ datos, items, tributos, tributosRoles, destinosTributarios }) => {
  const resultado = resultadoPieV2Confirmado(datos)
  const { catalogoPorId, rolesPorId } = indexarCatalogosTributarios({ tributos, tributosRoles })
  const destinosEnLineas = destinosTributariosEnLineas({ items, destinosTributarios })
  const materiales = resultado.observaciones.filter(({ material }) => material)
  const anclas = materiales.filter(({ decision }) => decision.rol === 'TOTAL')
  if (anclas.length !== 1) {
    error('PIE_V2_TOTAL_NO_CONFIRMADO', 'El pie V2 confirmado no identifica un único Total Final Documental.')
  }
  const [ancla] = anclas
  exigirImportePieRepresentable(ancla.valorNumerico, 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  const componentes = materiales.filter(({ decision }) => decision.rol === 'COMPONENTE')
  const delConcepto = (concepto) => componentes.filter(({ decision }) => decision.concepto === concepto)

  const conceptosEstructurales = []
  for (const [conceptoEstructural, concepto] of ESTRUCTURALES) {
    if (delConcepto(concepto).length === 0) continue
    const importe = decimalAString6(sumar(delConcepto(concepto)))
    exigirImportePieRepresentable(importe, `ESTRUCTURAL:${conceptoEstructural}`)
    conceptosEstructurales.push({ claveConcepto: `ESTRUCTURAL:${conceptoEstructural}`, conceptoEstructural, importe, origenDocumental: ORIGEN_DOCUMENTAL_PIE_V2 })
  }
  conceptosEstructurales.push({
    claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', importe: ancla.valorNumerico, origenDocumental: ORIGEN_DOCUMENTAL_PIE_V2,
  })

  // Cada tributo global del pie es un componente TRIBUTO con su par local ya resuelto en Review.
  const tributosDelPie = delConcepto('TRIBUTO')
  const resolucionPorId = new Map(resultado.tributosGlobales.map((tributo) => [tributo.id, tributo]))
  const tributosResueltos = []
  const tributosAdicionales = []
  for (const observacion of tributosDelPie) {
    const resolucion = resolucionPorId.get(observacion.id)
    if (resolucion?.estado !== 'RESUELTO') {
      error('PIE_V2_TRIBUTO_SIN_RESOLUCION', 'Un tributo del pie V2 no tiene su tributo y rol locales resueltos.', { id: observacion.id })
    }
    exigirImportePieRepresentable(observacion.valorNumerico, `${ORIGEN_DOCUMENTAL_PIE_V2}:${observacion.id}`)
    const tributo = crearTributoPrecarga({
      claveConcepto: `${ORIGEN_DOCUMENTAL_PIE_V2}:${observacion.id}`,
      tributoSesId: resolucion.tributoSesId,
      tributosRolesID: resolucion.tributosRolesID,
      importe: observacion.valorNumerico,
      codigoObservado: null,
      descripcionObservada: observacion.etiquetaImpresa,
      catalogoPorId,
      rolesPorId,
      destinosEnLineas,
    })
    tributosResueltos.push(tributo)
    if (!tributo.representadoEnLineas) tributosAdicionales.push(tributo)
  }
  const netoGravado = delConcepto('NETO_GRAVADO').length === 0 ? null : decimalAString6(sumar(delConcepto('NETO_GRAVADO')))
  return {
    pieFactura: { conceptosEstructurales, tributosResueltos, tributosAdicionales, totalFinalDocumental: ancla.valorNumerico },
    componentesIva: delConcepto('IVA'),
    netoGravado,
  }
}

const tipoIvaUnico = (tiposIva, alicuota, detalle) => {
  const coincidencias = tiposIva.filter((tipo) => Math.abs(Number(tipo.alicuota) - alicuota) <= TOLERANCIA_ALICUOTA)
  if (coincidencias.length !== 1) error('IVA_NO_RESOLUBLE', 'El IVA del pie V2 no tiene una coincidencia SES única', detalle)
  return coincidencias[0]
}

// Alícuota de un IVA del pie que no la declaró: la de los renglones gravados ya resueltos, sólo si todos
// determinan el mismo tipo de IVA (nunca por importe / base).
const alicuotaDesdeItems = (items, indice) => {
  const gravados = items.filter((item) => Number(item.alicuota_iva) > 0)
  const tipos = new Map(gravados.map((item) => [String(item.iva_tipo_id), Number(item.alicuota_iva)]))
  if (gravados.length === 0 || tipos.size !== 1) {
    error('IVA_ALICUOTA_NO_DETERMINABLE',
      'El IVA del pie V2 no informa su alícuota y los renglones gravados no determinan una única alícuota SES', { indice })
  }
  return [...tipos.values()][0]
}

// Filas fiscales de IVA: una por alícuota, con el importe de los componentes IVA confirmados. La base es la
// impresa para esa alícuota en la evidencia documental (misma alícuota y mismo importe que el pie V2) o,
// con una única alícuota, el neto gravado confirmado del pie V2. Si no, no es determinable.
const crearIvaFiscalRevisionV2 = ({ datos, tiposIva, items, componentesIva, netoGravado }) => {
  const grupos = new Map()
  for (const componente of componentesIva) {
    const clave = componente.decision.alicuotaIva ?? null
    grupos.set(clave, [...(grupos.get(clave) ?? []), componente])
  }
  const filas = [...grupos]
  if (filas.length > 1 && grupos.has(null)) {
    error('IVA_ALICUOTA_NO_DETERMINABLE', 'Un IVA del pie V2 sin alícuota convive con otras alícuotas')
  }
  return filas.map(([alicuotaDecidida, componentes], indice) => {
    const importe = sumar(componentes)
    const alicuota = alicuotaDecidida == null ? alicuotaDesdeItems(items, indice) : Number(alicuotaDecidida)
    const tipo = tipoIvaUnico(tiposIva, alicuota, { indice, alicuota })
    const impresas = (Array.isArray(datos.ivaExtraido) ? datos.ivaExtraido : []).filter((fila) => (
      fila?.baseImponible != null && fila.baseImponible !== '' && fila.alicuota != null && fila.alicuota !== ''
      && Math.abs(Number(fila.alicuota) - Number(tipo.alicuota)) <= TOLERANCIA_ALICUOTA
      && fila.importe != null && decimalDesde(fila.importe, 'ivaExtraido.importe').equals(importe)))
    let base
    if (impresas.length === 1) base = Number(impresas[0].baseImponible)
    else if (filas.length === 1 && netoGravado != null) base = Number(netoGravado)
    else {
      error('IVA_BASE_NO_DETERMINABLE',
        'Una alícuota de IVA del pie V2 no tiene una base imponible determinable', { indice, alicuota: Number(tipo.alicuota) })
    }
    return {
      _uid: `iva-documental-${indice}`,
      iva_tipo_id: String(tipo.ivaTiposID),
      alicuota: Number(tipo.alicuota),
      base_imponible: base,
      importe_iva: Number(decimalAString6(importe)),
      _importeEditado: true,
    }
  })
}

export const crearDtoNuevoComprobanteDesdeRevisionV2 = ({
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
  if (datos?.schemaVersion !== 'compras_documento_v2' || !tienePieV2Vigente(datos)) {
    error('PIE_V2_NO_CONFIRMADO', 'El pie del comprobante no tiene una interpretación V2 confirmada y verificada.')
  }
  validarDocumentoResueltoParaPrecarga(datos)
  if (!documento?.id) error('DOCUMENTO_INVALIDO', 'La metadata del documento no contiene id')
  const moneda = datos.encabezado.moneda
  if (moneda != null && moneda !== MONEDA_SOPORTADA) {
    error('MONEDA_NO_SOPORTADA', `La moneda ${moneda} no está soportada por el formulario actual`)
  }
  if (!proveedor || Number(proveedor.id) !== datos.proveedorResuelto.proveedorId) {
    error('PROVEEDOR_SES_INCONSISTENTE', 'La ficha SES no coincide con el proveedor resuelto')
  }
  const tipo = resolverTipo(datos, tiposComprobante)
  const advertencias = []
  const { items, renglonesAbsorbidos } = crearItemsDocumento({ datos, articulosPorId, tiposIva, generarUid, advertencias })
  const { pieFactura, componentesIva, netoGravado } = resolverPieRevisionV2({ datos, items, tributos, tributosRoles, destinosTributarios })
  const ivaFiscal = crearIvaFiscalRevisionV2({ datos, tiposIva, items, componentesIva, netoGravado })
  return ensamblarDtoPrecarga({
    documento, datos, tipo, proveedor, items, renglonesAbsorbidos, pieFactura, ivaFiscal, destinosTributarios, advertencias, ahora,
    // Procedencia del pie (NuevoComprobante no la interpreta).
    metadataExtra: { origenPie: 'PIE_V2_VIGENTE' },
  })
}
