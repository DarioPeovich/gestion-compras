import { validarDocumentoCompras, actualizacionArticuloProveedorValida } from '../utils/documentoComprasValidator.js'
import {
  normalizarCodigoProveedor,
  normalizarDescripcionProveedor,
} from '../utils/normalizacionArticulosProveedor.js'
import { motivoClasificacionRenglonesInvalida } from '../utils/clasificacionRenglonesConfirmada.js'
import {
  ESTADOS_RESULTADO_REVISION,
  crearResultadoRevision,
  resultadoRevisionValido,
  totalDocumentalConfirmado,
} from '../utils/resultadoRevision.js'
import { decimalAString6, decimalDesde } from '../utils/decimalCompras.js'
import {
  ESTADOS_DECISION_CONFIRMADA,
  evaluarPieObservadoConfirmado,
  evaluarSnapshotColumnasConfirmado,
  proyectarColumnasConfirmadasParaEvaluacion,
} from '../utils/decisionesInterpretacionRevision.js'
import {
  evaluarInterpretacionDescuentos,
  reglaReferenciaDescuentoAsociado,
} from '../utils/descuentosComercialesAbsorbidos.js'
import {
  conciliarEconomiaDocumentoCompras,
  componerReglasEconomicas,
  conceptoRequiereResolucionEconomicaV2,
  confirmarPropuestaEconomica,
  leerCapasEconomicasDocumentales,
  leerReglasEconomicasActivas,
  materializarPropuestaEconomicaInequivoca,
  obtenerEsCombustibleMaestro,
  prepararResolucionesEconomicasConMaestros,
  validarReglasEconomicasTransitorias,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'
import { obtenerTiposIva } from './ivaTiposService.js'
import {
  documentoComprasListoParaCompletarEnIngreso,
  documentoComprasListoParaRegistrar,
} from './listoParaRegistrarDocumentoComprasService.js'
import { crearAprendizajePerfilInterpretacionFactura } from './perfilInterpretacionFacturaLocalService.js'
import { fetchWinDev } from './windevHttp.js'
import { cargarCatalogoTributarioEmpresa } from './catalogoTributarioEmpresaService.js'
import {
  decisionesPerfilPersistidasPieV2,
  protegerPieV2EnConfirmacionCliente,
  protegerPieV2EnConfirmacionV2,
} from '../domain/interpretacionPie/persistenciaPieV2.js'
import { leerPerfilPieV2Compatible } from './perfilPieV2Service.js'
import { tributosResueltosPieV2 } from '../domain/interpretacionPie/salidaPieV2.js'
import { PieV2Error } from '../domain/interpretacionPie/erroresPieV2.js'
import { escrituraPieV2Habilitada } from '../config/pieV2Config.js'
import { construirEntradaPieV2 } from '../domain/interpretacionPie/entrada/entradaPieV2.js'
import {
  confirmarInterpretacionPieV2,
  exigirEvidenciaPersistidaPieV2,
  maestrosPieV2,
  prepararConfirmacionPieV2,
  revalidarConfiguracionPieV2,
  validarSolicitudPieV2,
} from './confirmacionPieV2Service.js'
import { rolTributarioSoportadoPorCalculo } from './calculoComprobanteComprasService.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ORIGENES_SELECCION = new Set(['MAPPING_EXISTENTE', 'FUZZY', 'BUSQUEDA_MANUAL'])

// Tributos del pie que la confirmación persistiría: todas las resoluciones TRIBUTO_SES del documento
// (también las incompletas, que se rechazan; tributosConfirmadosPortables las omitiría). Se toman de
// la forma estructurada del documento, nunca de un texto.
const tributosSesConfirmados = (datos) => (Array.isArray(datos?.resolucionesPieFactura) ? datos.resolucionesPieFactura : [])
  .filter((resolucion) => resolucion?.tipoResolucion === 'TRIBUTO_SES')

// Autoridad tributaria al confirmar: cada tributo y rol del catálogo actual de la empresa y un rol
// que el cálculo sepa registrar. Sin interpretar qué es cada tributo.
const validarTributosSesContraCatalogo = (tributos, catalogo) => {
  for (const resolucion of tributos) {
    if (!enteroPositivo(resolucion.tributoSesId) || !enteroPositivo(resolucion.tributosRolesID)) {
      errorPayload('Un tributo confirmado del pie no tiene tributo y rol completos')
    }
    if (!catalogo.tributos.has(resolucion.tributoSesId)) {
      errorPayload('Un tributo confirmado del pie no existe en el catálogo de tributos de la empresa')
    }
    if (!catalogo.roles.has(resolucion.tributosRolesID)) {
      errorPayload('Un tributo confirmado del pie usa un rol que no existe en el catálogo de la empresa')
    }
    if (!rolTributarioSoportadoPorCalculo(resolucion.tributosRolesID)) {
      errorPayload('Un tributo confirmado del pie usa un rol que no puede registrarse en el comprobante')
    }
  }
}
const CLAVES_PAYLOAD = ['articulosConfirmados', 'datos', 'proveedorConfirmado', 'tipoConfirmado', 'updatedAt']

// Alícuota de IVA de un concepto decidida por el operador: viaja en su confirmación económica (IVA de
// origen OPERADOR) y SES la vuelve a verificar con el evaluador antes de aceptarla.
const ivaConceptosDecididosConfirmados = (conceptos) => new Map(conceptos
  .filter((item) => item.resolucionEconomica?.iva?.origen === 'OPERADOR'
    && typeof item.resolucionEconomica.iva.alicuotaConfirmada === 'string')
  .map((item) => [item.numeroLinea, item.resolucionEconomica.iva.alicuotaConfirmada]))
const SEMANTICAS_CANTIDAD = new Set(['UNIDADES', 'PACK'])
const SEMANTICAS_CANTIDAD_V2 = new Set(['UNIDADES', 'PRESENTACION', 'OTRA'])
const ORIGENES_PRESENTACION = new Set([
  'COLUMNA_DOCUMENTO', 'MAESTRO_PROVEEDOR_ARTICULO', 'OPERADOR',
])
const RESOLUCION_NO_APLICA = Object.freeze({
  estado: 'NO_APLICA',
  articuloId: null,
  codigoSes: null,
  descripcionSes: null,
  esCombustible: null,
  origenMatch: null,
})

// Una agrupación propuesta por un perfil (origen PERFIL) que el operador confirma se persiste como
// decisión del operador: PERFIL nunca se guarda en interpretacionDescuentosConfirmada.
const agrupacionesConfirmadasPorOperador = (datos) => {
  const interpretacion = datos?.interpretacionDescuentosConfirmada
  if (!Array.isArray(interpretacion?.grupos)
    || !interpretacion.grupos.some((grupo) => grupo?.origen === 'PERFIL')) return datos
  return {
    ...datos,
    interpretacionDescuentosConfirmada: {
      ...interpretacion,
      grupos: interpretacion.grupos.map((grupo) => (grupo?.origen === 'PERFIL' ? { ...grupo, origen: 'OPERADOR' } : grupo)),
    },
  }
}

// `codigo` es INTERNO (no forma parte de la respuesta de confirmar-revision): distingue el estado del
// documento y la concurrencia para quien reutiliza el armado (la preparación del pie v2).
export const CODIGOS_RECHAZO_REVISION = Object.freeze({
  DOCUMENTO_NO_ENCONTRADO: 'DOCUMENTO_NO_ENCONTRADO',
  DOCUMENTO_NO_REVISABLE: 'DOCUMENTO_NO_REVISABLE',
  DOCUMENTO_MODIFICADO: 'DOCUMENTO_MODIFICADO',
})

export class ConfirmacionRevisionDocumentoComprasError extends Error {
  constructor(message, status, codigo = null) {
    super(message)
    this.name = 'ConfirmacionRevisionDocumentoComprasError'
    this.status = status
    this.codigo = codigo
  }
}

const errorPayload = (mensaje = 'La confirmación de revisión no es válida') => {
  throw new ConfirmacionRevisionDocumentoComprasError(mensaje, 400)
}

const enteroPositivo = (valor) => Number.isSafeInteger(valor) && valor > 0

const normalizarCantidadSes = (valor) => {
  try {
    const decimal = decimalDesde(valor, 'cantidadSesConfirmada')
    if (!decimal.greaterThan(0) || decimal.decimalPlaces() > 6 || !decimal.abs().lessThan('100000000')) {
      errorPayload('La Cantidad SES debe ser positiva y representable')
    }
    return decimalAString6(decimal)
  } catch (error) {
    if (error instanceof ConfirmacionRevisionDocumentoComprasError) throw error
    errorPayload('La Cantidad SES debe ser un decimal válido')
  }
}

const validarResolucionCantidadLinea = (resolucion) => {
  if (!validarClavesExactas(resolucion, [
    'cantidadSesConfirmada',
    'cantidadSesPropuesta',
    'estado',
    'motivo',
    'origen',
  ]) || resolucion.estado !== 'CONFIRMADA' || !['EVALUADOR', 'OPERADOR'].includes(resolucion.origen)) {
    errorPayload('La resolución de Cantidad SES no es válida')
  }
  const confirmada = normalizarCantidadSes(resolucion.cantidadSesConfirmada)
  const propuesta = resolucion.cantidadSesPropuesta == null
    ? null
    : normalizarCantidadSes(resolucion.cantidadSesPropuesta)
  if (resolucion.origen === 'EVALUADOR' && propuesta !== confirmada) {
    errorPayload('La Cantidad SES automática no coincide con su propuesta')
  }
  if (resolucion.motivo !== null) errorPayload('Una Cantidad SES confirmada no puede ser ambigua')
  return { ...resolucion, cantidadSesPropuesta: propuesta, cantidadSesConfirmada: confirmada }
}

const validarResolucionPresentacion = (resolucion) => {
  if (!validarClavesExactas(resolucion, [
    'estado', 'origen', 'packVenta', 'unidadesPorPresentacion',
  ]) || resolucion.estado !== 'CONFIRMADA'
    || !ORIGENES_PRESENTACION.has(resolucion.origen)) {
    errorPayload('La resolución de Presentación (Pack) no es válida')
  }
  return {
    estado: 'CONFIRMADA',
    unidadesPorPresentacion: normalizarCantidadSes(resolucion.unidadesPorPresentacion),
    packVenta: normalizarCantidadSes(resolucion.packVenta),
    origen: resolucion.origen,
  }
}

const validarIdDocumento = (id) => {
  if (typeof id !== 'string' || !UUID_VALIDO.test(id)) errorPayload('El ID de Documento no es válido')
  return id.toLowerCase()
}

const objetoPlano = (valor) => valor != null && typeof valor === 'object' && !Array.isArray(valor)

const validarClavesExactas = (objeto, claves) => {
  if (!objetoPlano(objeto)) return false
  const recibidas = Object.keys(objeto).sort()
  return recibidas.length === claves.length && recibidas.every((clave, indice) => clave === claves[indice])
}

const validarPayload = (payload) => {
  const tieneResolucionCantidad = objetoPlano(payload)
    && Object.hasOwn(payload, 'resolucionCantidadDocumento')
  const tieneReglasEconomicas = objetoPlano(payload)
    && Object.hasOwn(payload, 'reglasEconomicasTransitorias')
  const tieneConceptosEconomicos = objetoPlano(payload)
    && Object.hasOwn(payload, 'conceptosEconomicosConfirmados')
  const tieneSalida = objetoPlano(payload) && Object.hasOwn(payload, 'salidaRevision')
  const tienePieV2 = objetoPlano(payload) && Object.hasOwn(payload, 'pieV2')
  if (!validarClavesExactas(
    payload,
    [
      ...CLAVES_PAYLOAD,
      ...(tieneResolucionCantidad ? ['resolucionCantidadDocumento'] : []),
      ...(tieneReglasEconomicas ? ['reglasEconomicasTransitorias'] : []),
      ...(tieneConceptosEconomicos ? ['conceptosEconomicosConfirmados'] : []),
      ...(tieneSalida ? ['salidaRevision'] : []),
      ...(tienePieV2 ? ['pieV2'] : []),
    ].sort(),
  )) errorPayload()
  // Salida CONTINGENCIA: sólo por decisión expresa del operador, con motivos cerrados. Sin
  // economía: ni resoluciones económicas, ni conceptos económicos, ni reglas.
  const salida = tieneSalida ? payload.salidaRevision : null
  if (salida !== null && !(validarClavesExactas(salida, ['estado', 'motivosContingencia'])
    && resultadoRevisionValido({
      version: 1, estado: salida.estado, confirmadoPorOperador: true, motivosContingencia: salida.motivosContingencia,
    })
    && salida.estado === ESTADOS_RESULTADO_REVISION.CONTINGENCIA)) {
    errorPayload('La salida de la revisión no es válida')
  }
  const contingencia = salida !== null
  // Pie v2 (R2): opcional, nunca en contingencia, con forma exacta en todos los niveles.
  if (tienePieV2 && contingencia) throw new PieV2Error('PIE_V2_CONTINGENCIA_NO_PERMITIDA')
  const pieV2 = tienePieV2 ? validarSolicitudPieV2(payload.pieV2) : null
  if (contingencia && ((tieneConceptosEconomicos && payload.conceptosEconomicosConfirmados?.length !== 0)
    || (tieneReglasEconomicas && Object.keys(payload.reglasEconomicasTransitorias ?? {}).length !== 0))) {
    errorPayload('Una revisión en contingencia no confirma economía')
  }
  const fechaVersion = new Date(payload.updatedAt)
  if (
    typeof payload.updatedAt !== 'string'
    || Number.isNaN(fechaVersion.getTime())
    || fechaVersion.toISOString() !== payload.updatedAt
  ) errorPayload()
  if (!objetoPlano(payload.datos)) errorPayload()
  if (!validarClavesExactas(payload.tipoConfirmado, ['codigoSes', 'tipoId'])) errorPayload()
  if (!enteroPositivo(payload.tipoConfirmado.tipoId) || typeof payload.tipoConfirmado.codigoSes !== 'string') errorPayload()
  if (!validarClavesExactas(payload.proveedorConfirmado, ['proveedorId'])) errorPayload()
  if (!enteroPositivo(payload.proveedorConfirmado.proveedorId)) errorPayload()
  if (!Array.isArray(payload.articulosConfirmados)) errorPayload()
  if (tieneConceptosEconomicos && !Array.isArray(payload.conceptosEconomicosConfirmados)) {
    errorPayload()
  }
  let resolucionCantidadDocumento = null
  if (tieneResolucionCantidad) {
    const resolucion = payload.resolucionCantidadDocumento
    const legacy = validarClavesExactas(
      resolucion, ['guardarComoDefaultProveedor', 'semanticaCantidad'],
    ) && SEMANTICAS_CANTIDAD.has(resolucion.semanticaCantidad)
      && typeof resolucion.guardarComoDefaultProveedor === 'boolean'
    const version2 = validarClavesExactas(resolucion, [
      'ordenColumnaUnidadesPorPresentacion', 'semanticaCantidad', 'version',
    ]) && resolucion.version === 2
      && SEMANTICAS_CANTIDAD_V2.has(resolucion.semanticaCantidad)
      && (resolucion.ordenColumnaUnidadesPorPresentacion === null
        || enteroPositivo(resolucion.ordenColumnaUnidadesPorPresentacion))
      && (resolucion.semanticaCantidad === 'PRESENTACION'
        || resolucion.ordenColumnaUnidadesPorPresentacion === null)
    if (!legacy && !version2) errorPayload('La resolución de cantidad del documento no es válida')
    resolucionCantidadDocumento = { ...resolucion }
  }

  const lineas = new Set()
  const articulosConfirmados = payload.articulosConfirmados.map((confirmacion) => {
    if (!objetoPlano(confirmacion)) errorPayload()
    const clavesBase = ['articuloId', 'numeroLinea', 'origenSeleccion', 'reemplazoMappingAceptado', 'resolucionCantidad']
    const tieneEsCombustible = Object.hasOwn(confirmacion, 'esCombustible')
    const tieneActualizacion = Object.hasOwn(confirmacion, 'actualizacionArticuloProveedor')
    const tieneResolucionEconomica = Object.hasOwn(confirmacion, 'resolucionEconomica')
    const tieneResolucionPresentacion = Object.hasOwn(confirmacion, 'resolucionPresentacion')
    const clavesEsperadas = [
      ...clavesBase,
      ...(tieneEsCombustible ? ['esCombustible'] : []),
      ...(tieneActualizacion ? ['actualizacionArticuloProveedor'] : []),
      ...(tieneResolucionEconomica ? ['resolucionEconomica'] : []),
      ...(tieneResolucionPresentacion ? ['resolucionPresentacion'] : []),
    ]
    if (!validarClavesExactas(confirmacion, clavesEsperadas.sort())) errorPayload()
    // En contingencia la Cantidad SES puede quedar pendiente (null) y nunca viaja economía.
    const cantidadPendiente = contingencia && confirmacion.resolucionCantidad === null
    if (contingencia && (tieneResolucionEconomica || (cantidadPendiente && tieneResolucionPresentacion))) {
      errorPayload('Una revisión en contingencia sólo confirma decisiones seguras')
    }
    if (!enteroPositivo(confirmacion.numeroLinea) || !enteroPositivo(confirmacion.articuloId)) errorPayload()
    if (!ORIGENES_SELECCION.has(confirmacion.origenSeleccion)) errorPayload()
    if (typeof confirmacion.reemplazoMappingAceptado !== 'boolean') errorPayload()
    if (tieneEsCombustible && confirmacion.esCombustible !== null
      && typeof confirmacion.esCombustible !== 'boolean') {
      errorPayload('El tipo fiscal confirmado del artículo no es válido')
    }
    if (tieneActualizacion && !actualizacionArticuloProveedorValida(
      confirmacion.actualizacionArticuloProveedor,
    )) errorPayload('La decisión sobre código de proveedor o Pack Compra no es válida')
    const actualizarCodigoProveedor = tieneActualizacion
      ? confirmacion.actualizacionArticuloProveedor.actualizarCodigoProveedor
      : false
    if (typeof actualizarCodigoProveedor !== 'boolean') {
      errorPayload('La decisión sobre el código de proveedor debe ser booleana')
    }
    if (lineas.has(confirmacion.numeroLinea)) errorPayload('Existe una línea de artículo duplicada')
    lineas.add(confirmacion.numeroLinea)
    return {
      ...confirmacion,
      actualizacionArticuloProveedor: tieneActualizacion
        ? { ...confirmacion.actualizacionArticuloProveedor } : { actualizarCodigoProveedor },
      resolucionCantidad: cantidadPendiente ? null : validarResolucionCantidadLinea(confirmacion.resolucionCantidad),
      ...(tieneResolucionPresentacion
        ? {
            resolucionPresentacion: validarResolucionPresentacion(
              confirmacion.resolucionPresentacion,
            ),
          }
        : {}),
      esCombustible: tieneEsCombustible ? confirmacion.esCombustible : null,
      ...(tieneResolucionEconomica
        ? { resolucionEconomica: structuredClone(confirmacion.resolucionEconomica) }
        : {}),
    }
  })
  if (!contingencia && resolucionCantidadDocumento?.version === 2
    && resolucionCantidadDocumento.semanticaCantidad === 'PRESENTACION'
    && articulosConfirmados.some((linea) => linea.resolucionPresentacion == null)) {
    errorPayload('Todas las líneas deben resolver su Presentación (Pack)')
  }
  const lineasConcepto = new Set()
  const conceptosEconomicosConfirmados = (payload.conceptosEconomicosConfirmados ?? [])
    .map((confirmacion) => {
      if (!validarClavesExactas(confirmacion, ['numeroLinea', 'resolucionEconomica'])
        || !enteroPositivo(confirmacion.numeroLinea)
        || !objetoPlano(confirmacion.resolucionEconomica)
        || lineasConcepto.has(confirmacion.numeroLinea)) {
        errorPayload('La confirmación económica de conceptos no es válida')
      }
      lineasConcepto.add(confirmacion.numeroLinea)
      return {
        numeroLinea: confirmacion.numeroLinea,
        resolucionEconomica: structuredClone(confirmacion.resolucionEconomica),
      }
    })
  let reglasEconomicasTransitorias = {}
  if (tieneReglasEconomicas) {
    try {
      reglasEconomicasTransitorias = validarReglasEconomicasTransitorias(
        payload.reglasEconomicasTransitorias,
      )
    } catch {
      errorPayload('Las reglas económicas transitorias no son válidas')
    }
  }
  return {
    ...payload,
    articulosConfirmados,
    conceptosEconomicosConfirmados,
    contingencia,
    pieV2,
    motivosContingencia: contingencia ? [...salida.motivosContingencia] : [],
    fechaVersion,
    resolucionCantidadDocumento,
    reglasEconomicasTransitorias,
  }
}

const validarJson = (datos, jsonSchemaVersion, mensaje, status = 400, codigo = null) => {
  try {
    validarDocumentoCompras({ datos, jsonSchemaVersion })
  } catch {
    throw new ConfirmacionRevisionDocumentoComprasError(mensaje, status, codigo)
  }
}

const codigoTipoEsperado = ({ categoriaExtraida, letraExtraida }) => {
  if (categoriaExtraida === 'REMITO') return 'RtoCmp'
  const prefijos = {
    FACTURA: 'FacCmp_',
    NOTA_CREDITO: 'NCCmp_',
    NOTA_DEBITO: 'NDCmp_',
  }
  const prefijo = prefijos[categoriaExtraida]
  return prefijo && ['A', 'B', 'C'].includes(letraExtraida) ? `${prefijo}${letraExtraida}` : null
}

// Los renglones confirmados deben ser los persistidos, en el mismo orden. Su clasificación sólo
// puede diferir de la documental mediante el contrato clasificacionRenglonesConfirmada, con la
// huella vigente de la evidencia persistida (utils/clasificacionRenglonesConfirmada.js).
const validarEstructuraLineas = (datosPersistidos, datosConfirmados) => {
  const motivo = motivoClasificacionRenglonesInvalida({ datosPersistidos, datosConfirmados })
  if (motivo === 'HUELLA_OBSOLETA') {
    throw new ConfirmacionRevisionDocumentoComprasError(
      'La evidencia de un renglón reclasificado cambió. Volvé a revisar su clasificación.',
      409,
    )
  }
  if (motivo !== null) errorPayload('Las líneas del documento no coinciden con la revisión')
}

const origenMatchFinal = (origenSeleccion, mapping) => {
  if (origenSeleccion === 'FUZZY') return 'BUSQUEDA_APROXIMADA'
  if (origenSeleccion === 'BUSQUEDA_MANUAL') return 'SELECCION_OPERADOR'
  return mapping
}

const datosMapping = (linea, proveedorId) => {
  if (linea.extraido.codigoProveedor != null) {
    const normalizado = normalizarCodigoProveedor(linea.extraido.codigoProveedor)
    if (!normalizado) errorPayload('El código de proveedor de una línea no es válido')
    return {
      modelo: 'compras_articulos_mapeo_codigo_proveedor',
      clave: { proveedor_id: proveedorId, codigo_normalizado: normalizado },
      origen: 'CODIGO_PROVEEDOR',
      data: {
        proveedor_id: proveedorId,
        codigo_proveedor: linea.extraido.codigoProveedor,
        codigo_normalizado: normalizado,
      },
    }
  }

  const normalizada = normalizarDescripcionProveedor(linea.extraido.descripcion)
  if (!normalizada) errorPayload('La descripción de una línea no es válida')
  return {
    modelo: 'compras_articulos_mapeo_descripcion_proveedor',
    clave: { proveedor_id: proveedorId, descripcion_normalizada: normalizada },
    origen: 'DESCRIPCION_APRENDIDA',
    data: {
      proveedor_id: proveedorId,
      descripcion_proveedor: linea.extraido.descripcion,
      descripcion_normalizada: normalizada,
    },
  }
}

// Mapping de artículo de una línea: decide con lo leído y produce, si corresponde, el efecto de
// aprendizaje (crear o actualizar), que entrega al escritor en este mismo punto del armado. Lo que el
// mismo armado ya asoció para una clave (`asociados`) prevalece sobre la lectura: en la confirmación
// equivale a releer la escritura anterior de la misma transacción y en la simulación la reproduce sin
// escribir (dos renglones con la misma clave conservan la semántica secuencial).
const resolverMappingArticulo = async ({
  lector, escritor, asociados, planEfectos, linea, confirmacion, proveedorId, usuarioId, fecha,
}) => {
  const definicion = datosMapping(linea, proveedorId)
  const leido = await lector[definicion.modelo].findFirst({
    where: definicion.clave,
    select: { id: true, hfsql_articulos_id: true },
  })
  const claveAsociada = `${definicion.modelo}:${JSON.stringify(definicion.clave)}`
  const existente = asociados.get(claveAsociada) ?? leido

  if (confirmacion.origenSeleccion === 'MAPPING_EXISTENTE') {
    if (!existente || existente.hfsql_articulos_id !== confirmacion.articuloId) {
      throw new ConfirmacionRevisionDocumentoComprasError(
        'La asociación aprendida cambió. Volvé a cargar la revisión.',
        409,
      )
    }
    return definicion.origen
  }

  if (existente?.hfsql_articulos_id === confirmacion.articuloId) return definicion.origen
  if (existente && !confirmacion.reemplazoMappingAceptado) {
    throw new ConfirmacionRevisionDocumentoComprasError(
      'Existe una asociación aprendida diferente para esta línea.',
      409,
    )
  }
  const efecto = existente
    ? {
        tipo: EFECTOS_REVISION.ACTUALIZAR_MAPPING_ARTICULO,
        modelo: definicion.modelo,
        // Una fila creada por un efecto anterior del mismo armado se identifica por ese efecto (en la
        // simulación no hay id: nada se escribió).
        id: existente.id ?? null,
        efectoCreador: existente.efectoCreador ?? null,
        data: { hfsql_articulos_id: confirmacion.articuloId, confirmado_por: usuarioId, actualizado_en: fecha },
      }
    : {
        tipo: EFECTOS_REVISION.CREAR_MAPPING_ARTICULO,
        modelo: definicion.modelo,
        data: {
          ...definicion.data,
          hfsql_articulos_id: confirmacion.articuloId,
          confirmado_por: usuarioId,
          creado_en: fecha,
          actualizado_en: fecha,
        },
      }
  planEfectos.push(efecto)
  const resultado = await escritor.ejecutar(efecto)
  asociados.set(claveAsociada, existente
    ? { ...existente, hfsql_articulos_id: confirmacion.articuloId }
    : { id: resultado?.id ?? null, hfsql_articulos_id: confirmacion.articuloId, efectoCreador: planEfectos.length - 1 })
  return definicion.origen
}

const construirUrlArticuloPorId = (windevApiUrl, proveedorHfsqlId, articuloId) => {
  const url = new URL(windevApiUrl)
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/apicompras/articulos/por-id/${proveedorHfsqlId}/${articuloId}`
  return url.toString()
}

// El contrato de WinDev para "por-id" no es el de `articulosSyncService.mapearArticuloWinDev`
// (usa `articulos_id` en vez de `hfsql_articulos_id`, no trae `fecha_actualizacion`): no encaja,
// así que no se reutiliza esa función. Se proyectan únicamente los campos que consume la
// confirmación (resolucionArticulo, Evaluator y conciliación) — no se arma una fila de caché.
const proyectarMaestroWinDev = (articulo) => {
  if (!articulo || typeof articulo !== 'object' || !enteroPositivo(articulo.articulos_id)) return null
  return {
    hfsql_articulos_id: articulo.articulos_id,
    descripcion: typeof articulo.descripcion === 'string' ? articulo.descripcion : '',
    imp_interno_monto: articulo.imp_interno_monto ?? null,
    imp_transf_comb: articulo.imp_transf_comb ?? null,
    imp_dioxido_carbono: articulo.imp_dioxido_carbono ?? null,
    alicuota_iva: articulo.alicuota_iva ?? null,
    extra: typeof articulo.es_combustible === 'boolean' ? { es_combustible: articulo.es_combustible } : null,
  }
}

const buscarArticuloPorIdEnWinDev = async ({ windevApiUrl, proveedorHfsqlId, articuloId, fetchImpl }) => {
  try {
    const response = await fetchImpl(construirUrlArticuloPorId(windevApiUrl, proveedorHfsqlId, articuloId))
    if (!response.ok) return null
    const data = await response.json()
    return proyectarMaestroWinDev(Array.isArray(data) ? data[0] : data)
  } catch {
    return null
  }
}

// Hidrata los maestros de artículo necesarios para confirmar: prioriza compras_articulos_cache
// y, sólo para los IDs confirmados que faltan ahí, busca el artículo por ID directamente en
// WinDev/HFSQL de la empresa actual (caso: artículo dado de alta en WinDev durante la misma
// factura, todavía no sincronizado al caché). Se ejecuta antes de abrir la transacción de
// persistencia: nunca mantiene una transacción PostgreSQL abierta durante esta llamada externa.
// No escribe en compras_articulos_cache (la política de sincronización queda fuera de esta tarea).
const resolverMaestrosArticulosConfirmados = async ({
  db, windevApiUrl, proveedorId, idsArticulo, fetchImpl,
}) => {
  const cacheados = await db.compras_articulos_cache.findMany({
    where: { hfsql_articulos_id: { in: idsArticulo } },
    select: {
      hfsql_articulos_id: true,
      descripcion: true,
      imp_interno_monto: true,
      imp_transf_comb: true,
      imp_dioxido_carbono: true,
      alicuota_iva: true,
      extra: true,
    },
  })
  const maestrosPorId = new Map(cacheados.map((articulo) => [articulo.hfsql_articulos_id, articulo]))
  const faltantes = idsArticulo.filter((articuloId) => !maestrosPorId.has(articuloId))
  if (faltantes.length === 0 || !windevApiUrl) return maestrosPorId

  const proveedor = await db.compras_proveedores.findUnique({
    where: { id: proveedorId },
    select: { hfsql_proveedores_id: true },
  })
  const proveedorHfsqlId = Number(proveedor?.hfsql_proveedores_id)
  if (!Number.isInteger(proveedorHfsqlId) || proveedorHfsqlId <= 0) return maestrosPorId

  const encontrados = await Promise.all(faltantes.map((articuloId) => buscarArticuloPorIdEnWinDev({
    windevApiUrl, proveedorHfsqlId, articuloId, fetchImpl,
  })))
  for (const articulo of encontrados) {
    if (articulo) maestrosPorId.set(articulo.hfsql_articulos_id, articulo)
  }
  return maestrosPorId
}

const revalidarDuplicado = async ({ tx, datos, proveedorId, tipoId }) => {
  const { puntoVenta, numero } = datos.encabezado
  if (!enteroPositivo(puntoVenta) || !enteroPositivo(numero)) {
    errorPayload('Punto de venta y número son obligatorios para confirmar la revisión')
  }
  const esRemito = datos.tipoDocumento.categoriaExtraida === 'REMITO'
  const existente = esRemito
    ? await tx.compras_remitos.findUnique({
        where: {
          proveedor_id_punto_venta_numero_remito: {
            proveedor_id: proveedorId,
            punto_venta: puntoVenta,
            numero_remito: numero,
          },
        },
        select: { id: true },
      })
    : await tx.compras_comprobantes.findFirst({
        where: {
          proveedor_id: proveedorId,
          comprobante_tipo_id: tipoId,
          punto_venta: puntoVenta,
          numero_comprobante: numero,
        },
        select: { id: true },
      })
  if (existente) {
    throw new ConfirmacionRevisionDocumentoComprasError(
      esRemito
        ? 'Ya existe un remito con el mismo proveedor, punto de venta y número'
        : 'El comprobante ya está registrado',
      409,
    )
  }
}

// Cierre de Review en CONTINGENCIA (decisión expresa del operador). Persiste sólo decisiones
// seguras: tipo, proveedor, matching (cuyos mappings ya se aprendieron), clasificación confirmada,
// cantidad/presentación donde estén confirmadas, decisiones del pie y evidencia documental. Quita
// toda economía no confirmada (resoluciones, reglas documentales, asociaciones de descuentos) y no
// aprende perfiles ni reglas económicas. El documento queda PENDIENTE y listo para completar en
// ingreso, nunca listo para registrar.
const confirmarContingencia = async ({
  tx, documento, documentoId, datosFinales, entrada, proveedorId, usuarioId, fecha,
}) => {
  const datos = { ...datosFinales }
  delete datos.interpretacionEconomicaConfirmada
  delete datos.interpretacionDescuentosConfirmada
  datos.lineas = datos.lineas.map((linea) => {
    const copia = { ...linea }
    delete copia.resolucionEconomica
    return copia
  })
  // Decisiones documentales no económicas: se conservan sólo si siguen vigentes.
  if (evaluarSnapshotColumnasConfirmado(datos).estado !== ESTADOS_DECISION_CONFIRMADA.VIGENTE) {
    delete datos.interpretacionColumnasDetalleConfirmada
  }
  if (evaluarPieObservadoConfirmado(datos).estado !== ESTADOS_DECISION_CONFIRMADA.VIGENTE) {
    delete datos.interpretacionPieObservadoConfirmada
  }
  if (totalDocumentalConfirmado(datos) === null) {
    errorPayload('Confirmá el total impreso del comprobante antes de continuar en el ingreso')
  }
  datos.resultadoRevision = crearResultadoRevision(ESTADOS_RESULTADO_REVISION.CONTINGENCIA, entrada.motivosContingencia)
  validarJson(datos, documento.json_schema_version, 'La revisión confirmada no cumple el contrato documental')
  const listoParaCompletarEnIngreso = documentoComprasListoParaCompletarEnIngreso({
    jsonSchemaVersion: documento.json_schema_version, datos,
  })
  if (!listoParaCompletarEnIngreso) errorPayload('La revisión no conserva lo necesario para completar el ingreso')

  const actualizado = await tx.compras_documentos.updateMany({
    where: { id: documentoId, estado: 'PENDIENTE', updated_at: documento.updated_at, json_updated_at: documento.json_updated_at },
    data: {
      datos_json: datos,
      proveedor_id: proveedorId,
      json_updated_at: fecha,
      json_updated_by_usuario_id: usuarioId,
      updated_at: fecha,
    },
  })
  if (actualizado.count !== 1) {
    throw new ConfirmacionRevisionDocumentoComprasError(
      'El documento fue modificado. Volvé a cargar la revisión.',
      409,
      CODIGOS_RECHAZO_REVISION.DOCUMENTO_MODIFICADO,
    )
  }
  return {
    documento: {
      id: documentoId,
      estado: 'PENDIENTE',
      updatedAt: fecha,
      proveedorId,
      listoParaRegistrar: false,
      listoParaCompletarEnIngreso,
      resultadoRevision: datos.resultadoRevision,
    },
    datos,
    propuestasEconomicas: [],
    conciliacionEconomica: null,
  }
}

// ───────────────────── Núcleo compartido: confirmación y preparación read-only ─────────────────────
// El armado de la revisión confirmada es UNO solo y lo usan la confirmación (R2) y la preparación del
// pie v2 sin escrituras. Se separa en:
//   validarEntradaRevision     payload validado (forma exacta) y agrupaciones del operador
//   prepararLecturasRevision   lecturas previas fuera de la transacción (maestros, tipos de IVA,
//                              catálogo y configuración del pie v2): el único HTTP del armado
//   planificarRevision         lecturas con `lector`, rechazos y transformación determinística hasta
//                              la economía final; cada efecto lateral se agrega a `planEfectos` y se
//                              entrega a `escritor` en el mismo punto en que se produce
//   crearEscritorRevision      ejecución real de esos efectos (sólo la usa la confirmación)
// La escritura del documento, la materialización del pie v2 y el aprendizaje del perfil no son parte
// del armado: los hace sólo la confirmación, después de él.

export const EFECTOS_REVISION = Object.freeze({
  ACTUALIZAR_SEMANTICA_CANTIDAD_PROVEEDOR: 'ACTUALIZAR_SEMANTICA_CANTIDAD_PROVEEDOR',
  ACTUALIZAR_MAPPING_ARTICULO: 'ACTUALIZAR_MAPPING_ARTICULO',
  CREAR_MAPPING_ARTICULO: 'CREAR_MAPPING_ARTICULO',
})

export const validarEntradaRevision = (payload) => {
  const entrada = validarPayload(payload)
  entrada.datos = agrupacionesConfirmadasPorOperador(entrada.datos)
  return entrada
}

export const validarIdDocumentoRevision = (id) => validarIdDocumento(id)

export const prepararLecturasRevision = async ({
  db, entrada, modoPieV2, windevApiUrl, fetchImpl, cargarTiposIva, cargarCatalogoTributario,
}) => {
  const idsArticulo = [...new Set(entrada.articulosConfirmados.map((item) => item.articuloId))]
  const maestrosPorId = await resolverMaestrosArticulosConfirmados({
    db,
    windevApiUrl,
    proveedorId: entrada.proveedorConfirmado.proveedorId,
    idsArticulo,
    fetchImpl,
  })
  const ivaConceptosDecididos = ivaConceptosDecididosConfirmados(entrada.conceptosEconomicosConfirmados)
  const tiposIva = !entrada.contingencia && entrada.datos?.schemaVersion === 'compras_documento_v2'
    && (ivaConceptosDecididos.size > 0 || entrada.datos.lineas.some((linea) => conceptoRequiereResolucionEconomicaV2(
      linea,
      evaluarInterpretacionDescuentos(entrada.datos).absorbidos,
    )))
    ? await cargarTiposIva({ windevApiUrl, fetchImpl })
    : []
  // Catálogo tributario actual de la empresa: se carga y valida antes de abrir la transacción (sin
  // HTTP dentro de ella) y sólo si la confirmación persiste algún TRIBUTO_SES. Un rechazo o un
  // catálogo no disponible (503) ocurre antes de cualquier escritura.
  // En el camino v2 el catálogo se carga siempre (estricto) junto con la configuración portable de la
  // empresa; las resoluciones del pie que envía el cliente no se usan (salen de la compatibilidad v1
  // del resultado v2), así que tampoco se validan.
  const preparacionPieV2 = modoPieV2
    ? await prepararConfirmacionPieV2({ db, windevApiUrl, cargarCatalogoTributario })
    : null
  const tributosSes = modoPieV2 ? [] : tributosSesConfirmados(entrada.datos)
  const catalogoTributario = modoPieV2
    ? preparacionPieV2.catalogo
    : tributosSes.length === 0 ? null : await cargarCatalogoTributario({ windevApiUrl })
  if (catalogoTributario !== null) validarTributosSesContraCatalogo(tributosSes, catalogoTributario)
  return { idsArticulo, maestrosPorId, ivaConceptosDecididos, tiposIva, preparacionPieV2, catalogoTributario }
}

export const planificarRevision = async ({
  lector, escritor, documentoId, entrada, lecturas, modoPieV2, usuarioId, ahora,
}) => {
  const { idsArticulo, maestrosPorId, ivaConceptosDecididos, tiposIva, catalogoTributario } = lecturas
  const planEfectos = []
  const documento = await lector.compras_documentos.findUnique({
    where: { id: documentoId },
    select: {
      id: true,
      estado: true,
      datos_json: true,
      json_schema_version: true,
      updated_at: true,
      // Token interno: la escritura exige que tampoco haya cambiado (la Verificación Documental lo
      // actualiza sin cambiar updated_at). El contrato público sigue siendo updatedAt.
      json_updated_at: true,
    },
  })
  if (!documento) throw new ConfirmacionRevisionDocumentoComprasError('Documento no encontrado', 404, CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_ENCONTRADO)
  if (documento.estado !== 'PENDIENTE') {
    throw new ConfirmacionRevisionDocumentoComprasError('El documento ya fue procesado', 409, CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_REVISABLE)
  }
  if (documento.datos_json == null) {
    throw new ConfirmacionRevisionDocumentoComprasError('El documento todavía no fue extraído.', 409, CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_REVISABLE)
  }
  validarJson(
    documento.datos_json,
    documento.json_schema_version,
    'El documento tiene un esquema incompatible',
    409,
    CODIGOS_RECHAZO_REVISION.DOCUMENTO_NO_REVISABLE,
  )
  if (documento.updated_at.getTime() !== entrada.fechaVersion.getTime()) {
    throw new ConfirmacionRevisionDocumentoComprasError(
      'El documento fue modificado. Volvé a cargar la revisión.',
      409,
      CODIGOS_RECHAZO_REVISION.DOCUMENTO_MODIFICADO,
    )
  }

  // Pie v2 (R1): esta confirmación (v1 o contingencia) no escribe pie v2. Con un vigente se bloquea
  // (PIE_V2_VIGENTE); el cliente no puede fabricar, reemplazar ni eliminar el bloque ni una naturaleza
  // del neto confirmada. Lo persistido se restaura tal cual en los datos finales.
  // Camino v2 (R2): un vigente no bloquea (se reconfirma), el cliente nunca envía el bloque, las
  // naturalezas del neto sólo vienen de lo persistido y la evidencia documental debe ser la persistida.
  const proteccionPieV2 = modoPieV2
    ? protegerPieV2EnConfirmacionV2({ persistidos: documento.datos_json, confirmados: entrada.datos })
    : null
  if (modoPieV2) exigirEvidenciaPersistidaPieV2({ persistidos: documento.datos_json, confirmados: entrada.datos })
  const restaurarPieV2 = modoPieV2
    ? proteccionPieV2.restaurar
    : protegerPieV2EnConfirmacionCliente({ persistidos: documento.datos_json, confirmados: entrada.datos })
  validarJson(
    entrada.datos,
    documento.json_schema_version,
    'Los datos corregidos del documento no son válidos',
  )
  validarEstructuraLineas(documento.datos_json, entrada.datos)

  const codigoEsperado = codigoTipoEsperado(entrada.datos.tipoDocumento)
  if (!codigoEsperado || entrada.tipoConfirmado.codigoSes !== codigoEsperado) {
    errorPayload('El tipo confirmado no es coherente con el documento')
  }
  const tipo = await lector.compras_comprobantes_tipo.findUnique({
    where: { id: entrada.tipoConfirmado.tipoId },
    select: { id: true, descrip_abrev: true },
  })
  if (!tipo || tipo.descrip_abrev !== entrada.tipoConfirmado.codigoSes) {
    throw new ConfirmacionRevisionDocumentoComprasError('Tipo de comprobante no encontrado', 409)
  }

  const proveedorId = entrada.proveedorConfirmado.proveedorId
  const proveedor = await lector.compras_proveedores.findFirst({
    where: { id: proveedorId, activo: true },
    select: { id: true, cuit: true },
  })
  if (!proveedor) {
    throw new ConfirmacionRevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 409)
  }

  if (entrada.resolucionCantidadDocumento?.version !== 2
    && entrada.resolucionCantidadDocumento?.guardarComoDefaultProveedor === true) {
    const efecto = {
      tipo: EFECTOS_REVISION.ACTUALIZAR_SEMANTICA_CANTIDAD_PROVEEDOR,
      proveedorId: proveedor.id,
      semanticaCantidad: entrada.resolucionCantidadDocumento.semanticaCantidad,
    }
    planEfectos.push(efecto)
    await escritor.ejecutar(efecto)
  }

  await revalidarDuplicado({
    tx: lector,
    datos: entrada.datos,
    proveedorId,
    tipoId: tipo.id,
  })

  const confirmaciones = new Map(entrada.articulosConfirmados.map((item) => [item.numeroLinea, item]))
  const confirmacionesConcepto = new Map(entrada.conceptosEconomicosConfirmados.map(
    (item) => [item.numeroLinea, item],
  ))
  const articulosEsperados = entrada.datos.lineas.filter((linea) => linea.tipoLinea === 'ARTICULO')
  if (confirmaciones.size !== articulosEsperados.length) {
    errorPayload('Todos los artículos deben estar confirmados')
  }
  for (const numeroLinea of confirmaciones.keys()) {
    const linea = entrada.datos.lineas.find((item) => item.numeroLinea === numeroLinea)
    if (!linea || linea.tipoLinea !== 'ARTICULO') errorPayload('La línea confirmada no es válida')
    const confirmacion = confirmaciones.get(numeroLinea)
    if (
      confirmacion.actualizacionArticuloProveedor.actualizarCodigoProveedor
      && !normalizarCodigoProveedor(linea.extraido.codigoProveedor)
    ) {
      errorPayload('La línea debe tener un código de proveedor documental para guardarlo')
    }
  }
  for (const numeroLinea of confirmacionesConcepto.keys()) {
    const linea = entrada.datos.lineas.find((item) => item.numeroLinea === numeroLinea)
    if (!linea || linea.tipoLinea !== 'CONCEPTO') {
      errorPayload('La línea económica confirmada no es un concepto válido')
    }
  }

  if (maestrosPorId.size !== idsArticulo.length) {
    throw new ConfirmacionRevisionDocumentoComprasError('Uno o más artículos no existen', 409)
  }
  const articulosPorId = maestrosPorId

  const reglasEconomicasPersistidas = documento.json_schema_version === 'compras_documento_v2'
    ? await leerReglasEconomicasActivas({ db: lector, proveedorId })
    : {}
  if (documento.json_schema_version !== 'compras_documento_v2'
    && Object.keys(entrada.reglasEconomicasTransitorias).length > 0) {
    errorPayload('Las reglas económicas transitorias sólo se admiten para documentos OCR v2')
  }
  const capasEconomicasDocumentales = documento.json_schema_version === 'compras_documento_v2'
    ? leerCapasEconomicasDocumentales(documento.datos_json, proveedorId)
    : { reglasDocumento: {}, reglasHistoricas: {} }
  const reglasEconomicasDocumentales = componerReglasEconomicas(
    capasEconomicasDocumentales.reglasHistoricas,
    capasEconomicasDocumentales.reglasDocumento,
  )
  const reglasEconomicas = componerReglasEconomicas(
    reglasEconomicasPersistidas,
    reglasEconomicasDocumentales,
    entrada.reglasEconomicasTransitorias,
  )

  const fecha = ahora()
  const asociados = new Map()
  const lineasFinales = []
  for (const linea of entrada.datos.lineas) {
    if (linea.tipoLinea === 'CONCEPTO') {
      // Un concepto (también un artículo reclasificado como concepto) no conserva decisiones
      // propias de artículo.
      const lineaConcepto = { ...linea }
      delete lineaConcepto.actualizacionArticuloProveedor
      delete lineaConcepto.resolucionEconomica
      delete lineaConcepto.resolucionCantidad
      delete lineaConcepto.resolucionPresentacion
      lineasFinales.push({ ...lineaConcepto, resolucionArticulo: { ...RESOLUCION_NO_APLICA } })
      continue
    }
    const confirmacion = confirmaciones.get(linea.numeroLinea)
    const articulo = articulosPorId.get(confirmacion.articuloId)
    const origenMapping = await resolverMappingArticulo({
      lector,
      escritor,
      asociados,
      planEfectos,
      linea,
      confirmacion,
      proveedorId,
      usuarioId,
      fecha,
    })
    const lineaPersistida = documento.datos_json.lineas.find(
      (actual) => actual.numeroLinea === linea.numeroLinea,
    )
    const resolucionCantidadSinCambios = lineaPersistida?.resolucionCantidad != null
      && lineaPersistida.resolucionCantidad.estado === confirmacion.resolucionCantidad?.estado
      && lineaPersistida.resolucionCantidad.cantidadSesPropuesta === confirmacion.resolucionCantidad?.cantidadSesPropuesta
      && lineaPersistida.resolucionCantidad.cantidadSesConfirmada === confirmacion.resolucionCantidad?.cantidadSesConfirmada
      && lineaPersistida.resolucionCantidad.origen === confirmacion.resolucionCantidad?.origen
      && lineaPersistida.resolucionCantidad.motivo === confirmacion.resolucionCantidad?.motivo
    const resolucionPresentacionSinCambios = JSON.stringify(
      lineaPersistida?.resolucionPresentacion ?? null,
    ) === JSON.stringify(confirmacion.resolucionPresentacion ?? null)
    const evidenciaEconomicaSinCambios = JSON.stringify(lineaPersistida?.extraido)
      === JSON.stringify(linea.extraido)
    const packCompraPersistido = lineaPersistida?.actualizacionArticuloProveedor
    const packCompraConfirmado = confirmacion.actualizacionArticuloProveedor
    const packCompraSinCambios = packCompraPersistido?.usarPackCompra
      === packCompraConfirmado.usarPackCompra
      && (packCompraConfirmado.usarPackCompra !== true
        || packCompraPersistido?.packCompra === packCompraConfirmado.packCompra)
    const conservarResolucionEconomica = !entrada.contingencia
      && !Object.hasOwn(confirmacion, 'resolucionEconomica')
      && Object.keys(entrada.reglasEconomicasTransitorias).length === 0
      && lineaPersistida?.resolucionEconomica != null
      && lineaPersistida.resolucionArticulo?.articuloId === confirmacion.articuloId
      && resolucionCantidadSinCambios
      && resolucionPresentacionSinCambios
      && evidenciaEconomicaSinCambios
      && packCompraSinCambios
    const lineaFinal = {
      ...linea,
      resolucionArticulo: {
        estado: 'RESUELTO',
        articuloId: articulo.hfsql_articulos_id,
        codigoSes: String(articulo.hfsql_articulos_id),
        descripcionSes: articulo.descripcion,
        esCombustible: typeof confirmacion.esCombustible === 'boolean'
          ? confirmacion.esCombustible
          : obtenerEsCombustibleMaestro(articulo),
        origenMatch: origenMatchFinal(confirmacion.origenSeleccion, origenMapping),
      },
      actualizacionArticuloProveedor: {
        ...confirmacion.actualizacionArticuloProveedor,
      },
      ...(confirmacion.resolucionCantidad == null ? {} : { resolucionCantidad: confirmacion.resolucionCantidad }),
      ...(confirmacion.resolucionPresentacion == null
        ? {} : { resolucionPresentacion: confirmacion.resolucionPresentacion }),
    }
    if (confirmacion.resolucionCantidad == null) delete lineaFinal.resolucionCantidad
    if (conservarResolucionEconomica) {
      lineaFinal.resolucionEconomica = structuredClone(lineaPersistida.resolucionEconomica)
    } else {
      delete lineaFinal.resolucionEconomica
    }
    lineasFinales.push(lineaFinal)
  }

  const datosFinales = restaurarPieV2({
    ...entrada.datos,
    tipoDocumento: {
      ...entrada.datos.tipoDocumento,
      codigoSesResuelto: tipo.descrip_abrev,
      estadoResolucion: 'RESUELTO',
    },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId },
    lineas: lineasFinales,
  })
  if (entrada.resolucionCantidadDocumento != null) {
    datosFinales.resolucionCantidadDocumento = entrada.resolucionCantidadDocumento.version === 2
      ? { ...entrada.resolucionCantidadDocumento }
      : { semanticaCantidad: entrada.resolucionCantidadDocumento.semanticaCantidad }
  }
  delete datosFinales.interpretacionEconomicaConfirmada
  if (modoPieV2) {
    // v2: el pie lo interpreta el resultado verificado; ni las resoluciones v1 del cliente ni la
    // interpretación observada v1 forman parte del documento final.
    delete datosFinales.resolucionesPieFactura
    delete datosFinales.interpretacionPieObservadoConfirmada
  }
  // Defensa: el documento final persiste exactamente los tributos ya validados.
  const tributosFinales = tributosSesConfirmados(datosFinales)
  if (tributosFinales.length > 0) {
    if (catalogoTributario === null) errorPayload('La confirmación cambió sus tributos del pie durante la validación')
    validarTributosSesContraCatalogo(tributosFinales, catalogoTributario)
  }
  const base = {
    documento, proveedor, proveedorId, fecha, datosFinales, planEfectos, proteccionPieV2, articulosPorId,
    // Versión de los datos leída (para la huella del pie v2); nunca se modifica acá.
    contextoVersionDatos: documento.json_updated_at instanceof Date ? documento.json_updated_at.toISOString() : null,
  }
  if (entrada.contingencia) return { ...base, contingencia: true }

  // La salida RESUELTO reemplaza una CONTINGENCIA anterior (contrato sólo V2).
  if (documento.json_schema_version === 'compras_documento_v2') {
    datosFinales.resultadoRevision = crearResultadoRevision(ESTADOS_RESULTADO_REVISION.RESUELTO)
  } else {
    delete datosFinales.resultadoRevision
  }
  // Una agrupación de descuentos inválida u obsoleta no se persiste ni se ignora en silencio:
  // el operador debe reconfirmarla o desasociar el renglón.
  const descuentosAgrupados = evaluarInterpretacionDescuentos(datosFinales)
  if (descuentosAgrupados.invalidos.length > 0) {
    errorPayload('Las asociaciones de descuentos comerciales ya no son válidas')
  }
  const reglasDocumentalesV2 = componerReglasEconomicas(
    capasEconomicasDocumentales.reglasDocumento,
    entrada.reglasEconomicasTransitorias,
  )
  // Una regla que referencia la columna sintética de descuento asociado no puede persistirse sin
  // una agrupación vigente que la materialice (por ejemplo, una regla documental heredada).
  const reglasAPersistir = [
    ...Object.values(reglasDocumentalesV2),
    ...Object.values(capasEconomicasDocumentales.snapshotHistorico?.reglas ?? {}),
  ]
  if (descuentosAgrupados.absorbidos.size === 0
    && reglasAPersistir.some(reglaReferenciaDescuentoAsociado)) {
    errorPayload('La regla de Precio de costo referencia un descuento asociado inexistente')
  }
  if (Object.keys(reglasDocumentalesV2).length > 0
    || capasEconomicasDocumentales.snapshotHistorico != null) {
    datosFinales.interpretacionEconomicaConfirmada = {
      version: 2,
      reglas: validarReglasEconomicasTransitorias(reglasDocumentalesV2),
      ...(capasEconomicasDocumentales.snapshotHistorico == null ? {} : {
        snapshotHistorico: structuredClone(capasEconomicasDocumentales.snapshotHistorico),
      }),
    }
  }
  let propuestasEconomicas = []
  if (documento.json_schema_version === 'compras_documento_v2') {
    const datosEvaluacionEconomica = proyectarColumnasConfirmadasParaEvaluacion(datosFinales)
    propuestasEconomicas = prepararResolucionesEconomicasConMaestros({
      datos: datosEvaluacionEconomica,
      reglasEconomicas,
      maestrosPorId: articulosPorId,
      tiposIva,
      ivaConceptosDecididos,
    })
    const propuestasPorLinea = new Map(propuestasEconomicas.map((item) => [item.numeroLinea, item]))
    for (const linea of datosFinales.lineas) {
      if (linea.tipoLinea !== 'ARTICULO') continue
      const confirmacion = confirmaciones.get(linea.numeroLinea)
      const propuesta = propuestasPorLinea.get(linea.numeroLinea)
      if (Object.hasOwn(confirmacion, 'resolucionEconomica')) {
        const resolucionEconomica = confirmarPropuestaEconomica({
          propuesta,
          confirmacion: confirmacion.resolucionEconomica,
        })
        if (resolucionEconomica == null) {
          errorPayload('La confirmación económica no coincide con la propuesta vigente')
        }
        linea.resolucionEconomica = resolucionEconomica
        continue
      }
      if (linea.resolucionEconomica != null) continue
      const resolucionEconomica = materializarPropuestaEconomicaInequivoca(propuesta)
      if (resolucionEconomica != null) linea.resolucionEconomica = resolucionEconomica
    }
    for (const linea of datosFinales.lineas) {
      const conIvaDecidido = linea.tipoLinea === 'CONCEPTO' && ivaConceptosDecididos.has(linea.numeroLinea)
        && !descuentosAgrupados.absorbidos.has(linea.numeroLinea)
      if (!conIvaDecidido && !conceptoRequiereResolucionEconomicaV2(linea, descuentosAgrupados.absorbidos)) continue
      const confirmacion = confirmacionesConcepto.get(linea.numeroLinea)
      if (confirmacion == null) {
        errorPayload(`El concepto “${linea.extraido?.descripcion || `línea ${linea.numeroLinea}`}” requiere confirmación económica`)
      }
      const resolucionEconomica = confirmarPropuestaEconomica({
        propuesta: propuestasPorLinea.get(linea.numeroLinea),
        confirmacion: confirmacion.resolucionEconomica,
      })
      if (resolucionEconomica == null) {
        errorPayload('La confirmación económica del concepto no coincide con la propuesta vigente')
      }
      linea.resolucionEconomica = resolucionEconomica
    }
  }
  return {
    ...base,
    contingencia: false,
    reglasEconomicas,
    propuestasEconomicas,
    // Maestros que lee P2 (artículos resueltos de los datos con la economía final).
    maestrosPieV2: maestrosPieV2({ datos: datosFinales, maestrosPorId: articulosPorId }),
  }
}

// Escritor real de los efectos del armado: las mismas escrituras que la confirmación hacía en línea,
// en el mismo orden y dentro de su transacción.
export const crearEscritorRevision = (tx) => ({
  ejecutar: async (efecto) => {
    if (efecto.tipo === EFECTOS_REVISION.ACTUALIZAR_SEMANTICA_CANTIDAD_PROVEEDOR) {
      return tx.compras_proveedores.update({
        where: { id: efecto.proveedorId },
        data: { semantica_cantidad_default: efecto.semanticaCantidad },
      })
    }
    if (efecto.tipo === EFECTOS_REVISION.ACTUALIZAR_MAPPING_ARTICULO) {
      return tx[efecto.modelo].update({ where: { id: efecto.id }, data: efecto.data })
    }
    if (efecto.tipo === EFECTOS_REVISION.CREAR_MAPPING_ARTICULO) {
      return tx[efecto.modelo].create({ data: efecto.data })
    }
    throw new TypeError(`Efecto de revisión desconocido: ${efecto.tipo}`)
  },
})

export const crearConfirmacionRevisionDocumentoComprasService = ({
  ahora = () => new Date(),
  fetchImpl = fetchWinDev,
  cargarTiposIva = obtenerTiposIva,
  aprendizajePerfil = crearAprendizajePerfilInterpretacionFactura(),
  cargarCatalogoTributario = cargarCatalogoTributarioEmpresa,
  escrituraPieV2 = escrituraPieV2Habilitada,
  // Sólo las pruebas lo reemplazan (para observar la entrada exacta de P2); en producción es P2.
  construirEntradaPieV2Impl = construirEntradaPieV2,
} = {}) => ({
  confirmarRevision: async ({ db, id, usuarioId, payload, windevApiUrl, empresaId = null }) => {
    const documentoId = validarIdDocumento(id)
    // Pie v2 (R2): sin la habilitación de la empresa se rechaza en forma cerrada; nunca se degrada en
    // silencio a v1 ni se escribe o aprende nada.
    if (objetoPlano(payload) && Object.hasOwn(payload, 'pieV2') && escrituraPieV2(empresaId) !== true) {
      throw new PieV2Error('PIE_V2_NO_HABILITADO')
    }
    const entrada = validarEntradaRevision(payload)
    const confirmaPieV2 = entrada.pieV2 !== null
    const lecturas = await prepararLecturasRevision({
      db, entrada, modoPieV2: confirmaPieV2, windevApiUrl, fetchImpl, cargarTiposIva, cargarCatalogoTributario,
    })
    const { preparacionPieV2, catalogoTributario } = lecturas

    return db.$transaction(async (tx) => {
      const armado = await planificarRevision({
        lector: tx,
        escritor: crearEscritorRevision(tx),
        documentoId,
        entrada,
        lecturas,
        modoPieV2: confirmaPieV2,
        usuarioId,
        ahora,
      })
      const { documento, proveedor, proveedorId, fecha, datosFinales, articulosPorId } = armado
      if (armado.contingencia) {
        return confirmarContingencia({
          tx, documento, documentoId, datosFinales, entrada, proveedorId, usuarioId, fecha,
        })
      }
      const { reglasEconomicas, propuestasEconomicas } = armado
      if (confirmaPieV2) {
        // Pie v2: P2 → P1 sobre los datos con su economía final confirmada, con las decisiones del
        // operador y la configuración leída antes de la transacción. Huella de la versión leída.
        // Pie aprendido: el MISMO perfil que vio el operador (la referencia la valida
        // confirmarInterpretacionPieV2) y las decisiones aprendidas ya confirmadas en el documento.
        const perfilPieV2 = entrada.pieV2.perfil == null
          ? null
          : await leerPerfilPieV2Compatible({ db: tx, datos: datosFinales, proveedorId })
        const confirmacionPieV2 = confirmarInterpretacionPieV2({
          datos: datosFinales,
          perfilPieV2,
          persistidas: decisionesPerfilPersistidasPieV2(armado.proteccionPieV2.bloque),
          maestros: armado.maestrosPieV2,
          configuracionTributos: preparacionPieV2.configuracionTributos,
          catalogoTributario: preparacionPieV2.catalogoTributario,
          solicitud: entrada.pieV2,
          contexto: { documentoId, versionDatos: armado.contextoVersionDatos },
          bloque: armado.proteccionPieV2.bloque,
          fecha: fecha.toISOString(),
          usuarioId,
          construirEntrada: construirEntradaPieV2Impl,
        })
        // Defensa: los tributos globales resueltos del pie v2 existen en el catálogo y el cálculo sabe
        // registrarlos. El documento final no lleva resoluciones v1 del pie: la salida es el vigente v2.
        try {
          validarTributosSesContraCatalogo(tributosResueltosPieV2(confirmacionPieV2.resultado), catalogoTributario)
        } catch {
          throw new PieV2Error('PIE_V2_NO_CONFIRMABLE')
        }
        await revalidarConfiguracionPieV2({ tx, configuraciones: confirmacionPieV2.configuracionesUsadas })
        datosFinales.interpretacionPieV2 = confirmacionPieV2.interpretacionPieV2
      }
      validarJson(
        datosFinales,
        documento.json_schema_version,
        'La revisión confirmada no cumple el contrato documental',
      )
      // Las decisiones de interpretación las materializa Review. Si el documento tiene columnas
      // identificables o conceptos impresos materiales, el contrato correspondiente es obligatorio y
      // debe cubrirlo exactamente: sin él no hay prueba de aceptación del operador. Nunca se
      // completa ni se corrige desde la semántica OCR. Sin nada que decidir, no se exige.
      if (documento.json_schema_version === 'compras_documento_v2') {
        const columnas = evaluarSnapshotColumnasConfirmado(datosFinales).estado
        if (columnas === ESTADOS_DECISION_CONFIRMADA.AUSENTE) {
          errorPayload('Falta la interpretación confirmada de las columnas del detalle')
        }
        if (columnas === ESTADOS_DECISION_CONFIRMADA.NO_VIGENTE) {
          errorPayload('La interpretación confirmada de las columnas del detalle no coincide con la revisión')
        }
        // En v2 la aceptación del operador sobre el pie es el resultado v2 verificado (no se exige la
        // interpretación observada v1, que el resultado final no conserva).
        const pieObservado = confirmaPieV2 ? null : evaluarPieObservadoConfirmado(datosFinales).estado
        if (pieObservado === ESTADOS_DECISION_CONFIRMADA.AUSENTE) {
          errorPayload('Falta la interpretación confirmada de los conceptos impresos del pie')
        }
        if (pieObservado === ESTADOS_DECISION_CONFIRMADA.NO_VIGENTE) {
          errorPayload('La interpretación confirmada de los conceptos del pie no coincide con la revisión')
        }
      }
      const conciliacionEconomica = documento.json_schema_version === 'compras_documento_v2'
        ? conciliarEconomiaDocumentoCompras({ datos: datosFinales, maestrosPorId: articulosPorId })
        : null

      const actualizado = await tx.compras_documentos.updateMany({
        where: { id: documentoId, estado: 'PENDIENTE', updated_at: documento.updated_at, json_updated_at: documento.json_updated_at },
        data: {
          datos_json: datosFinales,
          proveedor_id: proveedorId,
          json_updated_at: fecha,
          json_updated_by_usuario_id: usuarioId,
          updated_at: fecha,
        },
      })
      if (actualizado.count !== 1) {
        throw new ConfirmacionRevisionDocumentoComprasError(
          'El documento fue modificado. Volvé a cargar la revisión.',
          409,
          CODIGOS_RECHAZO_REVISION.DOCUMENTO_MODIFICADO,
        )
      }

      // Aprendizaje del perfil de Factura: sólo tras la confirmación exitosa y dentro de la misma
      // transacción. NO_APRENDIBLE no impide confirmar; un error de persistencia revierte todo.
      await aprendizajePerfil.aprender({
        tx,
        datos: datosFinales,
        jsonSchemaVersion: documento.json_schema_version,
        reglasEconomicas,
        proveedorId,
        cuitProveedor: proveedor.cuit ?? null,
        documentoId,
        usuarioId,
        fecha,
        // v2: las resoluciones del pie son la compatibilidad v1 de un resultado v2; no generan mapping
        // tributario por proveedor ni asociaciones etiqueta → tributo en el perfil.
        ...(confirmaPieV2 ? { omitirAprendizajeTributarioPieV1: true } : {}),
      })

      return {
        documento: {
          id: documentoId,
          estado: 'PENDIENTE',
          updatedAt: fecha,
          proveedorId,
          listoParaRegistrar: documentoComprasListoParaRegistrar({
            jsonSchemaVersion: documento.json_schema_version,
            datos: datosFinales,
          }),
          listoParaCompletarEnIngreso: false,
          resultadoRevision: datosFinales.resultadoRevision ?? null,
        },
        datos: datosFinales,
        propuestasEconomicas,
        conciliacionEconomica,
      }
    })
  },
})

const confirmacionRevisionDocumentoComprasService = crearConfirmacionRevisionDocumentoComprasService()
export default confirmacionRevisionDocumentoComprasService
