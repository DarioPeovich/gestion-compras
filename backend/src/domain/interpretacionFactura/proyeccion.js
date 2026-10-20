import { decimalAString6 } from '../../utils/decimalCompras.js'
import {
  ENCABEZADO_DESCUENTO_ASOCIADO,
  crearGrupoDescuentos,
  evaluarInterpretacionDescuentos,
} from '../../utils/descuentosComercialesAbsorbidos.js'
import { evaluarCantidadDocumentoCompras } from '../../utils/evaluadorCantidadDocumentoCompras.js'
import { pieFacturaListoParaRegistrar } from '../../utils/pieFacturaDocumentoCompras.js'
import {
  aplicarVistaDerivadaPie,
  asociarSiguienteArticulo,
  celdaDetalle,
  conceptosPieDocumento,
  decimalPositivoOpcional,
  esConceptoNegativo,
  lineasOrdenadas,
} from './documento.js'
import {
  CATEGORIA_FACTURA,
  VERSION_CONTRATO_INTERPRETACION_FACTURA,
  normalizarEncabezado,
  objetoPlano,
} from './normalizacion.js'
import { CLAVE_DESCUENTO_ASOCIADO, encabezadosReferenciadosPorRegla, referenciasOperacionalesPerfil } from './perfil.js'
import { validarYNormalizarPropuesta } from './propuesta.js'
import { exigirReferenciasExistentes } from './verificacion.js'

const DESTINOS = ['PRECIO_COSTO', 'IMP_INTERNO', 'ICL', 'IDC']

// Dependencias LOCALES (de la empresa), siempre inyectadas y opcionales. Sin ellas la parte que las
// necesita queda pendiente; nunca se inventa un valor ni se aplica un default silencioso.
//   obtenerMaestroLinea({ numeroLinea, linea }) -> { packVenta, unidadesPorPresentacion? } | null
//     maestro SES del artículo ya asociado a la línea (packVenta y, si existe, unidades por
//     presentación del maestro proveedor-artículo), como decimales positivos.
//   resolverTributoLogico({ tributoLogico }) -> { tributoSesId, tributosRolesID } | null
//     traducción local de la clave lógica portable al tributo y rol tributario SES de la empresa.

const diagnostico = (codigo, mensaje, renglones = []) => ({ codigo, mensaje, renglones })

// Sustituye cada clave lógica de columna por el encabezado real que consume el evaluador actual.
const compilarRegla = (regla, columnas) => {
  const traducir = (encabezado) => (encabezado === CLAVE_DESCUENTO_ASOCIADO
    ? ENCABEZADO_DESCUENTO_ASOCIADO
    : columnas[encabezado].encabezadoObservado)
  if (typeof regla.encabezado === 'string') return { ...regla, encabezado: traducir(regla.encabezado) }
  return {
    ...regla,
    tokens: regla.tokens.map((token) => (typeof token.encabezado === 'string'
      ? { ...token, encabezado: traducir(token.encabezado) }
      : { ...token })),
  }
}

// ── Líneas: Cantidad SES y presentación con el evaluador de cantidad existente ──
const proyectarLineas = async ({ perfil, columnas, datos, obtenerMaestroLinea }) => {
  const articulos = lineasOrdenadas(datos).filter((linea) => linea.tipoLinea === 'ARTICULO')
  const semanticaCantidad = perfil.cantidad.semantica
  const ordenUnidades = perfil.cantidad.columnaUnidadesPorPresentacion === null
    ? null
    : columnas[perfil.cantidad.columnaUnidadesPorPresentacion].ordenColumna
  const lineas = []
  const pendientesPorMotivo = new Map()
  const pendiente = (motivo, numeroLinea) => {
    pendientesPorMotivo.set(motivo, [...(pendientesPorMotivo.get(motivo) ?? []), numeroLinea])
  }

  for (const linea of articulos) {
    if (semanticaCantidad === 'OTRA') {
      pendiente('REQUIERE_REVISION_OPERADOR', linea.numeroLinea)
      continue
    }
    const maestro = typeof obtenerMaestroLinea === 'function'
      ? await obtenerMaestroLinea({ numeroLinea: linea.numeroLinea, linea })
      : null
    const packVenta = decimalPositivoOpcional(maestro?.packVenta)
    if (packVenta === null) {
      pendiente('MAESTRO_LOCAL_NO_DISPONIBLE', linea.numeroLinea)
      continue
    }
    let presentacion = null
    let unidadesPorPresentacion = null
    if (semanticaCantidad === 'PRESENTACION') {
      const delDocumento = decimalPositivoOpcional(celdaDetalle(linea, ordenUnidades)?.valorDecimal)
      const delMaestro = decimalPositivoOpcional(maestro?.unidadesPorPresentacion)
      unidadesPorPresentacion = delDocumento ?? delMaestro
      if (unidadesPorPresentacion === null) {
        pendiente('UNIDADES_POR_PRESENTACION_NO_DISPONIBLES', linea.numeroLinea)
        continue
      }
      presentacion = {
        unidadesPorPresentacion: decimalAString6(unidadesPorPresentacion),
        packVenta: decimalAString6(packVenta),
        origen: delDocumento !== null ? 'COLUMNA_DOCUMENTO' : 'MAESTRO_PROVEEDOR_ARTICULO',
      }
    }
    const resultado = evaluarCantidadDocumentoCompras({
      cantidadDocumental: linea.extraido?.cantidad,
      semanticaCantidad,
      packVenta: decimalAString6(packVenta),
      packCompra: null,
      unidadesPorPresentacion: unidadesPorPresentacion === null ? null : decimalAString6(unidadesPorPresentacion),
      relacionProveedorDisponible: false,
    })
    if (resultado.estado !== 'PROPUESTA') {
      pendiente(resultado.motivo ?? 'CANTIDAD_AMBIGUA', linea.numeroLinea)
      continue
    }
    lineas.push({ numeroLinea: linea.numeroLinea, cantidadSes: resultado.cantidadSesPropuesta, presentacion })
  }

  const advertencias = [...pendientesPorMotivo].map(([motivo, renglones]) => diagnostico(
    'CANTIDAD_SES_PENDIENTE', `Cantidad SES pendiente: ${motivo}`, renglones,
  ))
  return { lineas, advertencias, completa: pendientesPorMotivo.size === 0 }
}

// ── Agrupaciones: semántica estructural de la estrategia, validada con el módulo existente ──
const proyectarAgrupaciones = ({ perfil, datos, reglaUsaDescuento }) => {
  const estrategia = perfil.asociacionRenglones.estrategia
  const negativos = lineasOrdenadas(datos).filter(esConceptoNegativo).map((linea) => linea.numeroLinea)
  const sinNegativos = () => (reglaUsaDescuento
    ? {
        agrupaciones: null,
        pendiente: true,
        bloqueos: [diagnostico('REGLA_REQUIERE_AGRUPACION',
          'La regla usa el descuento comercial asociado, pero el documento no tiene descuentos negativos para asociar.')],
        advertencias: [],
      }
    : { agrupaciones: null, pendiente: false, bloqueos: [], advertencias: [] })

  if (estrategia === 'NINGUNA') return { agrupaciones: null, pendiente: false, bloqueos: [], advertencias: [] }
  if (negativos.length === 0) return sinNegativos()
  if (estrategia === 'DESCUENTO_NEGATIVO_ASOCIADO') {
    return {
      agrupaciones: null,
      pendiente: true,
      bloqueos: [],
      advertencias: [diagnostico('AGRUPACION_REQUIERE_DECISION',
        'La estrategia del perfil no permite demostrar a qué artículo pertenece cada descuento.', negativos)],
    }
  }
  // DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO
  const { porArticulo, sinArticulo } = asociarSiguienteArticulo(datos)
  if (sinArticulo.length > 0) {
    return {
      agrupaciones: null,
      pendiente: true,
      bloqueos: [diagnostico('AGRUPACION_NO_UNIVOCA',
        'Hay descuentos negativos que no siguen inmediatamente a un artículo.', sinArticulo)],
      advertencias: [],
    }
  }
  const agrupaciones = {
    version: 1,
    grupos: [...porArticulo].map(([articulo, absorbidos]) => crearGrupoDescuentos(datos, articulo, absorbidos, 'PERFIL')),
  }
  const evaluacion = evaluarInterpretacionDescuentos(datos, agrupaciones)
  if (evaluacion.invalidos.length > 0) {
    return {
      agrupaciones: null,
      pendiente: true,
      bloqueos: evaluacion.invalidos.map((grupo) => diagnostico('AGRUPACION_INVALIDA',
        `La asociación no supera la verificación de descuentos: ${grupo.motivo}`,
        [grupo.articuloNumeroLinea, ...(grupo.absorbidos ?? [])].filter(Number.isSafeInteger))),
      advertencias: [],
    }
  }
  return { agrupaciones, pendiente: false, bloqueos: [], advertencias: [] }
}

// ── Pie: el perfil interpreta los conceptos observados; luego se reutilizan los contratos actuales ──
const idPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0
const tieneImporte = (concepto) => typeof concepto?.valorDecimal === 'string' && concepto.valorDecimal.trim() !== ''
const importeMaterial = (concepto) => tieneImporte(concepto) && /[1-9]/.test(concepto.valorDecimal)

// 1. Interpreta, por etiqueta normalizada, los conceptos de conceptosPieObservados que el OCR dejó
//    sin semántica. Una etiqueta sin importe no crea obligación y no se interpreta.
const interpretarPieObservado = ({ perfil, datos }) => {
  const porEtiqueta = new Map(perfil.pie.conceptos.map((concepto) => [concepto.etiqueta, concepto]))
  const etiquetasPosicionales = new Set(conceptosPieDocumento(datos)
    .filter((concepto) => concepto.conceptoEstructural === null)
    .map((concepto) => concepto.etiqueta))
  const pieObservado = []
  const bloqueos = []
  for (const observado of Array.isArray(datos?.conceptosPieObservados) ? datos.conceptosPieObservados : []) {
    const declarado = porEtiqueta.get(normalizarEncabezado(observado?.etiquetaObservada))
    if (declarado === undefined || !tieneImporte(observado) || !Number.isSafeInteger(observado.orden)) continue
    if (declarado.clasificacion === 'ESTRUCTURAL') {
      if (observado.semantica === declarado.conceptoEstructural) continue // el OCR ya lo interpretó igual
      if (observado.semantica != null) {
        bloqueos.push(diagnostico('PIE_SEMANTICA_EN_CONFLICTO',
          `El concepto observado ${observado.orden} tiene semántica ${observado.semantica} y el perfil declara ${declarado.conceptoEstructural}`))
        continue
      }
      pieObservado.push({
        orden: observado.orden, clasificacion: 'ESTRUCTURAL',
        conceptoEstructural: declarado.conceptoEstructural, tributoLogico: null,
      })
    } else if (declarado.clasificacion === 'INFORMACION_ADICIONAL') {
      pieObservado.push({
        orden: observado.orden, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, tributoLogico: null,
      })
    } else {
      pieObservado.push({
        orden: observado.orden, clasificacion: 'TRIBUTO', conceptoEstructural: null, tributoLogico: declarado.tributoLogico,
      })
      // El contrato actual sólo resuelve tributos sobre claves posicionales existentes; nunca se
      // inventa una. La interpretación se conserva y el bloqueo lo explicita.
      if (importeMaterial(observado) && !etiquetasPosicionales.has(declarado.etiqueta)) {
        bloqueos.push(diagnostico('TRIBUTO_OBSERVADO_SIN_CLAVE_POSICIONAL',
          `El tributo ${declarado.tributoLogico} (concepto observado ${observado.orden}) no tiene una clave posicional en el pie para resolverlo.`))
      }
    }
  }
  return { pieObservado, bloqueos }
}

// 2. Sobre la vista derivada, resuelve los conceptos que construye el contrato actual.
const proyectarPie = async ({ perfil, datos, resolverTributoLogico }) => {
  const porEtiqueta = new Map(perfil.pie.conceptos.map((concepto) => [concepto.etiqueta, concepto]))
  const interpretacion = interpretarPieObservado({ perfil, datos })
  const vista = aplicarVistaDerivadaPie(datos, interpretacion.pieObservado)
  const resoluciones = []
  const bloqueos = [...interpretacion.bloqueos]
  for (const concepto of conceptosPieDocumento(vista)) {
    if (concepto.conceptoEstructural !== null) {
      // Identidad estructural canónica del contrato actual.
      resoluciones.push({
        claveConcepto: concepto.claveConcepto,
        conceptoEstructural: concepto.conceptoEstructural,
        tipoResolucion: 'ESTRUCTURAL',
        tributoSesId: null,
      })
      continue
    }
    if (!concepto.material) continue // una fila sin importe o con cero no crea obligación
    const declarado = porEtiqueta.get(concepto.etiqueta)
    if (declarado === undefined) {
      bloqueos.push(diagnostico('PIE_CONCEPTO_NO_DECLARADO', `Concepto del pie no declarado: ${concepto.etiqueta || concepto.claveConcepto}`))
      continue
    }
    if (declarado.clasificacion === 'INFORMACION_ADICIONAL') {
      resoluciones.push({
        claveConcepto: concepto.claveConcepto,
        conceptoEstructural: null,
        tipoResolucion: 'INFORMACION_ADICIONAL',
        tributoSesId: null,
        tributosRolesID: null,
      })
    } else if (declarado.clasificacion === 'ESTRUCTURAL') {
      if (declarado.conceptoEstructural === 'TOTAL_COMPROBANTE') {
        bloqueos.push(diagnostico('PIE_TOTAL_NO_CANONICO', `El total no puede resolverse sobre ${concepto.claveConcepto}`))
        continue
      }
      resoluciones.push({
        claveConcepto: concepto.claveConcepto,
        conceptoEstructural: declarado.conceptoEstructural,
        tipoResolucion: 'ESTRUCTURAL',
        tributoSesId: null,
      })
    } else {
      const traduccion = typeof resolverTributoLogico === 'function'
        ? await resolverTributoLogico({ tributoLogico: declarado.tributoLogico })
        : null
      if (!objetoPlano(traduccion) || !idPositivo(traduccion.tributoSesId) || !idPositivo(traduccion.tributosRolesID)) {
        bloqueos.push(diagnostico('TRIBUTO_LOGICO_SIN_CORRESPONDENCIA',
          `El tributo ${declarado.tributoLogico} no tiene correspondencia local para ${concepto.claveConcepto}`))
        continue
      }
      resoluciones.push({
        claveConcepto: concepto.claveConcepto,
        conceptoEstructural: null,
        tipoResolucion: 'TRIBUTO_SES',
        tributoSesId: traduccion.tributoSesId,
        tributosRolesID: traduccion.tributosRolesID,
      })
    }
  }
  // Sólo deja de estar pendiente si el contrato actual de "pie listo para registrar" acepta la
  // vista derivada con estas resoluciones.
  const listo = bloqueos.length === 0
    && pieFacturaListoParaRegistrar({ ...vista, resolucionesPieFactura: resoluciones })
  const advertencias = listo || bloqueos.length > 0
    ? []
    : [diagnostico('PIE_NO_LISTO', 'Las resoluciones del pie no alcanzan para registrar el comprobante.')]
  return {
    resolucionesPie: resoluciones,
    pieObservado: interpretacion.pieObservado,
    bloqueos,
    advertencias,
    completo: listo,
  }
}

// Pie no proyectado: la sección no se aprendió (`perfil.pie === null`) o se resuelve por otro camino
// (`proyectarPie: false`, p. ej. el pie v2). Queda pendiente, sin resoluciones ni interpretación.
const pieNoProyectado = () => ({
  resolucionesPie: [],
  pieObservado: [],
  bloqueos: [],
  advertencias: [diagnostico('PIE_NO_PROYECTADO', 'El pie no se interpreta desde el perfil: queda pendiente.')],
  completo: false,
})

// Proyecta un perfil COMPATIBLE a la propuesta concreta del documento. Es la ÚNICA proyección
// perfil → propuesta: no depende del origen del perfil (LOCAL/GLOBAL), que sólo se anota. Una
// parte sólo deja de estar pendiente cuando quedó proyectada y validada con los contratos
// determinísticos existentes. No calcula costos: eso sigue siendo del evaluador de Review.
export const proyectarPerfilEnPropuesta = async ({
  perfil, columnas, datos, origen, dependenciasLocales = {}, proyectarPie: conPie = true,
}) => {
  const sinResolver = [...referenciasOperacionalesPerfil(perfil).keys()].filter((encabezado) => !columnas[encabezado])
  if (sinResolver.length > 0) {
    throw new TypeError(`Sólo se proyecta un perfil compatible: faltan ${sinResolver.join(', ')}`)
  }
  const reglasEconomicas = {}
  for (const destino of DESTINOS) {
    if (perfil.reglas[destino] !== undefined) {
      reglasEconomicas[destino] = compilarRegla(perfil.reglas[destino], columnas)
    }
  }
  const reglaUsaDescuento = DESTINOS.some((destino) => (
    encabezadosReferenciadosPorRegla(perfil.reglas[destino]).includes(CLAVE_DESCUENTO_ASOCIADO)
  ))

  const lineas = await proyectarLineas({
    perfil, columnas, datos, obtenerMaestroLinea: dependenciasLocales.obtenerMaestroLinea,
  })
  const agrupaciones = proyectarAgrupaciones({ perfil, datos, reglaUsaDescuento })
  const pie = conPie && perfil.pie !== null
    ? await proyectarPie({ perfil, datos, resolverTributoLogico: dependenciasLocales.resolverTributoLogico })
    : pieNoProyectado()

  const pendientes = []
  if (!lineas.completa) pendientes.push('LINEAS')
  if (agrupaciones.pendiente) pendientes.push('AGRUPACIONES')
  if (!pie.completo) pendientes.push('PIE')

  const propuesta = validarYNormalizarPropuesta({
    version: VERSION_CONTRATO_INTERPRETACION_FACTURA,
    categoria: CATEGORIA_FACTURA,
    origen,
    confirmada: false,
    columnasDetalle: perfil.columnas
      .filter((columna) => columnas[columna.encabezado])
      .map((columna) => ({
        ordenColumna: columnas[columna.encabezado].ordenColumna,
        semantica: columna.semantica,
      })),
    resolucionCantidadDocumento: {
      version: 2,
      semanticaCantidad: perfil.cantidad.semantica,
      ordenColumnaUnidadesPorPresentacion: perfil.cantidad.columnaUnidadesPorPresentacion === null
        ? null
        : columnas[perfil.cantidad.columnaUnidadesPorPresentacion].ordenColumna,
    },
    reglasEconomicas,
    lineas: lineas.lineas,
    agrupaciones: agrupaciones.agrupaciones,
    resolucionesPie: pie.resolucionesPie,
    pieObservado: pie.pieObservado,
    pendientes,
    advertencias: [...lineas.advertencias, ...agrupaciones.advertencias, ...pie.advertencias],
    bloqueos: [...agrupaciones.bloqueos, ...pie.bloqueos],
  })
  return exigirReferenciasExistentes(propuesta, datos)
}
