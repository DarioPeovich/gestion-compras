import { construirConceptosPieFactura, importeMaterialPie } from './conceptosPieFactura.js'

// Precarga de NuevoComprobante para un documento cuya Review el operador cerró en CONTINGENCIA.
//
// Review conservó sólo decisiones seguras (tipo, proveedor, matching, cantidades confirmadas,
// decisiones del pie). Este camino NO interpreta economía: lo que no está confirmado llega como
// pendiente (null), nunca como cero ni como valor impreso. Los renglones que no son artículos con
// matching (conceptos, descuentos sin asociar) no se convierten en ítems: se informan como
// pendientes para que el operador los resuelva con las herramientas generales de NuevoComprobante.
// El registro recalcula y valida todo en el backend.

export const MODO_PRECARGA_CONTINGENCIA = 'CONTINGENCIA'
export const ADVERTENCIA_CONTINGENCIA = 'La interpretación económica de este documento está incompleta. '
  + 'Completá y revisá las cantidades, los costos y los impuestos pendientes antes de registrar. '
  + 'No se actualizarán costos automáticamente.'

export const documentoEnContingencia = (datos) => (
  datos?.resultadoRevision?.estado === MODO_PRECARGA_CONTINGENCIA
  && datos.resultadoRevision.confirmadoPorOperador === true
)

const decimalPositivo6 = (valor) => typeof valor === 'string'
  && /^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(valor) && /[1-9]/.test(valor)

export const cantidadConfirmadaContingencia = (linea) => (
  linea.resolucionCantidad?.estado === 'CONFIRMADA' && decimalPositivo6(linea.resolucionCantidad.cantidadSesConfirmada)
    ? Number(linea.resolucionCantidad.cantidadSesConfirmada)
    : null
)

const celdasObservadas = (datos, linea) => {
  const encabezados = new Map((datos.estructuraColumnasDetalle ?? []).map((c) => [c.ordenColumna, c.encabezadoObservado]))
  return (linea.extraido?.valoresColumnasDetalleObservados ?? [])
    .filter((celda) => celda?.valorObservado != null && String(celda.valorObservado).trim() !== '')
    .map((celda) => ({ encabezado: encabezados.get(celda.ordenColumna) ?? null, valor: celda.valorObservado }))
}

const esNegativo = (valor) => {
  const numero = Number(valor)
  return valor != null && valor !== '' && Number.isFinite(numero) && numero < 0
}

// Renglón documental que no puede representarse como ítem sin interpretar su economía.
export const pendienteRenglonContingencia = (datos, linea) => ({
  numeroLinea: linea.numeroLinea,
  descripcion: String(linea.extraido?.descripcion ?? '').trim() || `Renglón ${linea.numeroLinea}`,
  cantidadImpresa: linea.extraido?.cantidad ?? null,
  importeImpreso: linea.extraido?.netoLinea ?? null,
  motivo: esNegativo(linea.extraido?.netoLinea) ? 'DESCUENTO_SIN_ASOCIAR' : 'CONCEPTO_SIN_RESOLVER',
  evidencia: celdasObservadas(datos, linea),
})

// Pie: sólo tributos con resolución local confirmada (tributo y rol presentes en el catálogo de la
// empresa activa); lo demás material queda pendiente. Ningún ID se interpreta por su número: cada
// tributo resuelto viaja como tributo adicional con su ID y rol locales, y los campos históricos del
// pie (ICL, IDC, Imp. Interno, IIBB, Municipal) empiezan en cero sin representar tributos.
export const resolverPieContingencia = ({ datos, tributos = [], tributosRoles = [], error }) => {
  const catalogo = new Map((Array.isArray(tributos) ? tributos : []).map((t) => [t?.tributosSubTablaID, t]))
  const roles = new Map((Array.isArray(tributosRoles) ? tributosRoles : []).map((r) => [r?.tributosRolesID, r]))
  const conceptos = construirConceptosPieFactura(datos)
  const total = conceptos.find((concepto) => concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE')
  if (total?.resolucion?.tipoResolucion !== 'ESTRUCTURAL' || total.resolucion.conceptoEstructural !== 'TOTAL_COMPROBANTE') {
    error('TOTAL_FINAL_DOCUMENTAL_NO_CONFIRMADO', 'El total impreso del comprobante no está confirmado en Review')
  }
  const tributosResueltos = []
  const conceptosEstructurales = []
  const pendientes = []
  for (const concepto of conceptos) {
    const resolucion = concepto.resolucion
    if (concepto.claveConcepto === 'ESTRUCTURAL:TOTAL_COMPROBANTE') continue
    if (resolucion?.tipoResolucion === 'INFORMACION_ADICIONAL') continue
    if (resolucion?.tipoResolucion === 'ESTRUCTURAL') {
      conceptosEstructurales.push({
        claveConcepto: concepto.claveConcepto, conceptoEstructural: resolucion.conceptoEstructural, importe: concepto.importe,
      })
      continue
    }
    const tributo = resolucion?.tipoResolucion === 'TRIBUTO_SES' ? catalogo.get(resolucion.tributoSesId) : null
    const rol = resolucion?.tipoResolucion === 'TRIBUTO_SES' ? roles.get(resolucion.tributosRolesID) : null
    if (tributo && rol) {
      tributosResueltos.push({
        claveConcepto: concepto.claveConcepto,
        tributoSesId: resolucion.tributoSesId,
        tributosSubTablaID: tributo.tributosSubTablaID,
        tributosRolesID: resolucion.tributosRolesID,
        rolNombre: rol.nombre,
        importe: concepto.importe,
        codigoObservado: concepto.codigoObservado ?? null,
        descripcionObservada: concepto.descripcionObservada ?? null,
        tributosTablaID: tributo.tributosTablaID,
        tributoNombre: tributo.tributoNombre,
        tributoNombreAbrev: tributo.tributoNombreAbrev,
        tributoAfipId: tributo.tributoAfipId,
        tributoTablaDescripcion: tributo.tributoTablaDescripcion,
        representadoEnLineas: false,
      })
      continue
    }
    // Un concepto estructural sin resolución lo cubre el IVA y el total documental; un concepto
    // posicional material sin resolución (o con un tributo sin ID local vigente) queda pendiente.
    if (concepto.claveConcepto.startsWith('ESTRUCTURAL:') || !importeMaterialPie(concepto.importe)) continue
    pendientes.push({
      claveConcepto: concepto.claveConcepto,
      descripcion: concepto.descripcionObservada ?? concepto.codigoObservado ?? concepto.claveConcepto,
      importe: concepto.importe,
      motivo: resolucion?.tipoResolucion === 'TRIBUTO_SES' ? 'TRIBUTO_SIN_ID_LOCAL' : 'CONCEPTO_PIE_SIN_RESOLVER',
    })
  }
  return {
    totalFinalDocumental: total.importe,
    conceptosEstructurales,
    tributosResueltos,
    tributosAdicionales: tributosResueltos.map((tributo) => ({ ...tributo, origen: 'REVIEW' })),
    pieOtros: { icl: 0, idc: 0, imp_interno: 0, iibb: 0, munic: 0 },
    pieFiscalOrigen: { icl: false, idc: false, imp_interno: false },
    pendientes,
  }
}
