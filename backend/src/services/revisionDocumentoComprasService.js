import { huellasEvidenciaRenglones } from '../utils/clasificacionRenglonesConfirmada.js'
import { Prisma } from '@prisma/client'

import {
  buscarArticuloMapeado,
  resolverDatosDocumentoCompras,
} from './resolucionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../utils/documentoComprasValidator.js'
import { normalizarDescripcionProveedor } from '../utils/normalizacionArticulosProveedor.js'
import {
  evaluarInterpretacionDescuentos,
  interpretacionDescuentosEstructuraValida,
} from '../utils/descuentosComercialesAbsorbidos.js'
import {
  conceptoRequiereResolucionEconomicaV2,
  componerReglasEconomicas,
  leerReglasEconomicasActivas,
  leerReglasEconomicasDocumentales,
  prepararRevisionEconomica,
  prepararResolucionesEconomicas,
  validarReglasEconomicasTransitorias,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'
import { obtenerTiposIva } from './ivaTiposService.js'
import {
  aDecimalSeguro,
  crearServicioInterpretacionContextual,
  documentoTieneEvidenciaDeColumnas,
  renglonesNegativos,
  verificarPropuestaContextual,
} from './interpretacionEconomicaContextualService.js'
import {
  IAContextualPublicaError,
  consultarIAConGuarda,
  ejecutarCicloConGuardaIA,
  empresaHabilitadaParaIAContextual,
  empresaHabilitadaParaIAIntegral,
  guardaIAContextualProceso,
  guardaYaOcupadaPorCiclo,
  registradorIAConsola,
} from './iaContextualOperacion.js'
import {
  ejecutarCicloEconomiaV3,
  obtenerCicloEconomiaV3Config,
  obtenerReviewV3EconomiaHabilitado,
} from './cicloAutocorreccionEconomiaService.js'
import {
  adjuntarObservabilidadEconomia,
  registradorEconomiaConsola,
  telemetriaEconomiaV2,
} from './observabilidadEconomiaService.js'
import {
  documentoComprasListoParaCompletarEnIngreso,
  documentoComprasListoParaRegistrar,
} from './listoParaRegistrarDocumentoComprasService.js'
import { construirEvidenciaIntegral, crearServicioInterpretacionIntegral } from './interpretacionIntegralFacturaService.js'
import {
  ESTADOS_INTERPRETACION_INTEGRAL,
  ReverificacionIntegralError,
  aplicarCorreccionesPieIntegral,
  construirBorradorIntegral,
  construirHuellaInsumosIntegral,
  decisionesPortablesIntegral,
  documentoBaseInterpretacionIntegral,
  evaluarProyeccionIntegral,
  leerTributosLocalesIntegral,
  proyeccionRequiereCatalogoIva,
  proyectarRespuestaIntegral,
  respuestaDesdeDecisionesIntegrales,
  respuestaIntegralNoAplicable,
  validarPayloadInterpretacionIntegral,
  validarPayloadReverificacionIntegral,
} from './verificacionInterpretacionIntegralService.js'
import { cargarCatalogoTributarioEmpresa } from './catalogoTributarioEmpresaService.js'
import { construirEvidenciaEtapa, crearServicioInterpretacionEtapas } from './interpretacionEtapasReviewService.js'
import {
  ESTADOS_ETAPA_IA,
  decisionesOperadorEtapa,
  maestrosEtapa,
  prepararDocumentoEtapa,
  tributosLogicosRespuestaPie,
  validarPayloadEtapa,
  verificarRespuestaEtapa,
} from './verificacionEtapasReviewService.js'
import { rolTributarioSoportadoPorCalculo } from './calculoComprobanteComprasService.js'
import { escrituraPieV2Habilitada } from '../config/pieV2Config.js'
import { reconstruirDecisionesPieV2 } from '../domain/interpretacionPie/persistenciaPieV2.js'
import { resolverInterpretacionPerfilRevision } from './interpretacionPerfilRevisionService.js'

const UUID_VALIDO = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const MAXIMO_CANDIDATOS = 5
const LIMITE_PRESELECCION = 250
const UMBRAL_SIMILITUD = 0.28

export class RevisionDocumentoComprasError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'RevisionDocumentoComprasError'
    this.status = status
  }
}

const validarDocumentoId = (id) => {
  if (typeof id !== 'string' || !UUID_VALIDO.test(id)) {
    throw new RevisionDocumentoComprasError('El ID de Documento no es válido', 400)
  }
  return id.toLowerCase()
}

const validarNumeroLinea = (valor) => {
  const texto = String(valor ?? '')
  const numero = Number(texto)
  if (!/^\d+$/.test(texto) || !Number.isSafeInteger(numero) || numero <= 0) {
    throw new RevisionDocumentoComprasError('El número de línea no es válido', 400)
  }
  return numero
}

const validarProveedorId = (valor) => {
  if (valor == null || valor === '') return null
  const texto = String(valor)
  const numero = Number(texto)
  if (!/^\d+$/.test(texto) || !Number.isSafeInteger(numero) || numero <= 0) {
    throw new RevisionDocumentoComprasError('El ID de Proveedor no es válido', 400)
  }
  return numero
}

const cargarDocumentoRevisable = async (db, id) => {
  const documentoId = validarDocumentoId(id)
  const documento = await db.compras_documentos.findUnique({
    where: { id: documentoId },
    select: {
      id: true,
      estado: true,
      pdf_nombre_original: true,
      pdf_page_count: true,
      datos_json: true,
      json_schema_version: true,
      updated_at: true,
    },
  })

  if (!documento) throw new RevisionDocumentoComprasError('Documento no encontrado', 404)
  if (documento.estado !== 'PENDIENTE') {
    throw new RevisionDocumentoComprasError('El documento ya fue procesado', 409)
  }
  if (documento.datos_json == null) {
    throw new RevisionDocumentoComprasError('El documento todavía no fue extraído.', 409)
  }
  try {
    validarDocumentoCompras({
      datos: documento.datos_json,
      jsonSchemaVersion: documento.json_schema_version,
    })
  } catch {
    throw new RevisionDocumentoComprasError('El documento tiene un esquema incompatible', 409)
  }
  return documento
}

const codigoTipoSugerido = ({ categoriaExtraida, letraExtraida, codigoSesResuelto }) => {
  if (codigoSesResuelto) return codigoSesResuelto
  if (categoriaExtraida === 'REMITO') return 'RtoCmp'
  if (!['A', 'B', 'C'].includes(letraExtraida)) return null
  const prefijos = {
    FACTURA: 'FacCmp_',
    NOTA_CREDITO: 'NCCmp_',
    NOTA_DEBITO: 'NDCmp_',
  }
  const prefijo = prefijos[categoriaExtraida]
  return prefijo ? `${prefijo}${letraExtraida}` : null
}

const sugerirTipo = async (db, tipoDocumento) => {
  const codigo = codigoTipoSugerido(tipoDocumento)
  if (!codigo) return null
  const coincidencias = await db.compras_comprobantes_tipo.findMany({
    where: { descrip_abrev: codigo },
    select: { id: true, descripcion: true, descrip_abrev: true, letra: true, cbte_fiscal: true },
    orderBy: { id: 'asc' },
    take: 2,
  })
  if (coincidencias.length !== 1) return null
  const tipo = coincidencias[0]
  return {
    estado: 'SUGERIDO',
    origen: 'TIPO_Y_LETRA_EXACTOS',
    tipo: {
      id: tipo.id,
      descripcion: tipo.descripcion,
      descripAbrev: tipo.descrip_abrev,
      letra: tipo.letra,
      cbteFiscal: tipo.cbte_fiscal,
    },
  }
}

const proyectarProveedor = (proveedor) => proveedor == null ? null : ({
  id: proveedor.id,
  razonSocial: proveedor.razon_social,
  cuit: proveedor.cuit,
  condicionPago: proveedor.condicion_pago,
  diasPago: proveedor.dias_pago,
  email: proveedor.email,
  telefono: proveedor.telefono,
  direccion: proveedor.direccion,
  semanticaCantidadDefault: proveedor.semantica_cantidad_default,
})

const proyectarSugerenciaArticulo = (lineaOriginal, lineaResuelta) => {
  if (lineaOriginal.tipoLinea === 'CONCEPTO') {
    return { numeroLinea: lineaOriginal.numeroLinea, tipoLinea: 'CONCEPTO', sugerencia: null }
  }
  const resolucion = lineaResuelta.resolucionArticulo
  return {
    numeroLinea: lineaOriginal.numeroLinea,
    tipoLinea: 'ARTICULO',
    sugerencia: resolucion.estado === 'RESUELTO'
      ? {
          estado: 'SUGERIDO',
          origen: resolucion.origenMatch,
          articulo: {
            articuloId: resolucion.articuloId,
            codigoSes: resolucion.codigoSes,
            descripcion: resolucion.descripcionSes,
          },
        }
      : null,
  }
}

const proveedorIdPersistido = (datos) => {
  const proveedorId = datos.proveedorResuelto?.proveedorId
  return datos.proveedorResuelto?.estado === 'RESUELTO'
    && Number.isSafeInteger(proveedorId)
    && proveedorId > 0
    ? proveedorId
    : null
}

const validarInterpretacionDescuentosTransitoria = (interpretacion) => {
  if (interpretacion === undefined || interpretacion === null) return null
  if (!interpretacionDescuentosEstructuraValida(interpretacion)) {
    throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
  }
  return structuredClone(interpretacion)
}

const validarPayloadEconomiaTransitoria = (payload) => {
  const clavesPermitidas = new Set([
    'proveedorId', 'reglasEconomicas', 'packsCompraOperacionales', 'contextoOperacional',
    'interpretacionDetalle', 'interpretacionDescuentos', 'ivaConceptos',
  ])
  if (payload == null || typeof payload !== 'object' || Array.isArray(payload)
    || !Object.hasOwn(payload, 'proveedorId')
    || !Object.hasOwn(payload, 'reglasEconomicas')
    || Object.keys(payload).some((clave) => !clavesPermitidas.has(clave))
    || (payload.packsCompraOperacionales !== undefined
      && !Array.isArray(payload.packsCompraOperacionales))) {
    throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
  }
  const vistos = new Set()
  const proveedorId = validarProveedorId(payload.proveedorId)
  if (proveedorId == null) {
    throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
  }
  const packsCompraOperacionales = (payload.packsCompraOperacionales ?? []).map((item) => {
    if (item == null || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).sort().join(',') !== 'numeroLinea,packCompra'
      || !Number.isSafeInteger(item.numeroLinea) || item.numeroLinea <= 0
      || typeof item.packCompra !== 'string'
      || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(item.packCompra)
      || !/[1-9]/.test(item.packCompra)
      || vistos.has(item.numeroLinea)) {
      throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
    }
    vistos.add(item.numeroLinea)
    return { ...item }
  })
  let contextoOperacional = null
  if (payload.contextoOperacional !== undefined) {
    const contexto = payload.contextoOperacional
    if (contexto == null || typeof contexto !== 'object' || Array.isArray(contexto)
      || Object.keys(contexto).sort().join(',') !== 'articulos,semanticaCantidad'
      || !['PACK', 'UNIDADES', 'PRESENTACION', 'OTRA'].includes(contexto.semanticaCantidad)
      || !Array.isArray(contexto.articulos)) {
      throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
    }
    const lineasVistas = new Set()
    contextoOperacional = {
      semanticaCantidad: contexto.semanticaCantidad,
      articulos: contexto.articulos.map((item) => {
        const firma = Object.keys(item ?? {}).sort().join(',')
        const firmaLegacy = firma === 'articuloId,cantidadSesConfirmada,esCombustible,numeroLinea'
        const firmaV2 = firma === 'articuloId,cantidadSesConfirmada,esCombustible,numeroLinea,origenPresentacion,packVenta,unidadesPorPresentacion'
        if (item == null || typeof item !== 'object' || Array.isArray(item)
          || (!firmaLegacy && !firmaV2)
          || !Number.isSafeInteger(item.numeroLinea) || item.numeroLinea <= 0
          || !Number.isSafeInteger(item.articuloId) || item.articuloId <= 0
          || ![true, false, null].includes(item.esCombustible)
          || typeof item.cantidadSesConfirmada !== 'string'
          || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(item.cantidadSesConfirmada)
          || !/[1-9]/.test(item.cantidadSesConfirmada)
          || (firmaV2 && ![null, 'COLUMNA_DOCUMENTO', 'MAESTRO_PROVEEDOR_ARTICULO', 'OPERADOR']
            .includes(item.origenPresentacion))
          || (firmaV2 && item.unidadesPorPresentacion !== null
            && (typeof item.unidadesPorPresentacion !== 'string'
              || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(item.unidadesPorPresentacion)
              || !/[1-9]/.test(item.unidadesPorPresentacion)))
          || (firmaV2 && item.packVenta !== null
            && (typeof item.packVenta !== 'string'
              || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(item.packVenta)
              || !/[1-9]/.test(item.packVenta)))
          || (firmaV2 && !(
            (item.origenPresentacion === null
              && item.unidadesPorPresentacion === null && item.packVenta === null)
            || (item.origenPresentacion !== null
              && item.unidadesPorPresentacion !== null && item.packVenta !== null)
          ))
          || lineasVistas.has(item.numeroLinea)) {
          throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
        }
        lineasVistas.add(item.numeroLinea)
        return firmaV2 ? { ...item } : {
          ...item,
          unidadesPorPresentacion: null,
          packVenta: null,
          origenPresentacion: null,
        }
      }),
    }
  }
  // Alícuotas de IVA de conceptos decididas por el operador (transitorias hasta confirmar).
  if (payload.ivaConceptos !== undefined && !Array.isArray(payload.ivaConceptos)) {
    throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
  }
  const ivaConceptosDecididos = new Map()
  for (const item of payload.ivaConceptos ?? []) {
    if (item == null || typeof item !== 'object' || Array.isArray(item)
      || Object.keys(item).sort().join(',') !== 'alicuota,numeroLinea'
      || !Number.isSafeInteger(item.numeroLinea) || item.numeroLinea <= 0
      || ivaConceptosDecididos.has(item.numeroLinea)
      || typeof item.alicuota !== 'string' || !/^(?:0|[1-9]\d{0,7})\.\d{6}$/.test(item.alicuota)) {
      throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
    }
    ivaConceptosDecididos.set(item.numeroLinea, item.alicuota)
  }
  return {
    proveedorId,
    ivaConceptosDecididos,
    reglasEconomicasTransitorias: validarReglasEconomicasTransitorias(payload.reglasEconomicas),
    packsCompraOperacionales,
    contextoOperacional,
    interpretacionDetalle: validarInterpretacionDetalle(payload.interpretacionDetalle),
    interpretacionDescuentos: validarInterpretacionDescuentosTransitoria(payload.interpretacionDescuentos),
  }
}

const SEMANTICAS_COLUMNA_DETALLE = new Set([
  'CODIGO', 'CANTIDAD', 'DESCRIPCION', 'UNIDAD', 'UNIDADES_POR_PRESENTACION',
  'PRECIO_UNITARIO_LISTA', 'DESCUENTO_PORCENTAJE',
  'DESCUENTO_IMPORTE', 'PRECIO_UNITARIO_FINAL', 'NETO_LINEA', 'IMPORTE_TOTAL_LINEA',
  'IVA_ALICUOTA', 'IVA_IMPORTE', 'TRIBUTO_LINEA',
])

const invalidaEvaluacion = () => {
  throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
}

// Interpretación de columnas decidida en el Paso 2 del Wizard (todavía no persistida): semántica
// por columna económica y netoLinea por línea, exactamente como los recibirá confirmar-revision.
const validarInterpretacionDetalle = (interpretacion) => {
  if (interpretacion === undefined) return null
  if (interpretacion == null || typeof interpretacion !== 'object' || Array.isArray(interpretacion)
    || Object.keys(interpretacion).sort().join(',') !== 'columnas,lineas'
    || !Array.isArray(interpretacion.columnas) || !Array.isArray(interpretacion.lineas)) {
    invalidaEvaluacion()
  }
  const ordenes = new Set()
  const columnas = interpretacion.columnas.map((columna) => {
    if (columna == null || typeof columna !== 'object' || Array.isArray(columna)
      || Object.keys(columna).sort().join(',') !== 'ordenColumna,semantica'
      || !Number.isSafeInteger(columna.ordenColumna) || ordenes.has(columna.ordenColumna)
      || (columna.semantica !== null && !SEMANTICAS_COLUMNA_DETALLE.has(columna.semantica))) {
      invalidaEvaluacion()
    }
    ordenes.add(columna.ordenColumna)
    return { ...columna }
  })
  const numeros = new Set()
  const lineas = interpretacion.lineas.map((linea) => {
    if (linea == null || typeof linea !== 'object' || Array.isArray(linea)
      || Object.keys(linea).sort().join(',') !== 'netoLinea,numeroLinea'
      || !Number.isSafeInteger(linea.numeroLinea) || numeros.has(linea.numeroLinea)
      || (linea.netoLinea !== null
        && (typeof linea.netoLinea !== 'string' || !/^-?\d+(?:\.\d+)?$/.test(linea.netoLinea)))) {
      invalidaEvaluacion()
    }
    numeros.add(linea.numeroLinea)
    return { ...linea }
  })
  return { columnas, lineas }
}

const aplicarInterpretacionDetalle = (datos, interpretacion) => {
  if (interpretacion == null) return datos
  const semanticaPorOrden = new Map(interpretacion.columnas.map((c) => [c.ordenColumna, c.semantica]))
  const netoPorLinea = new Map(interpretacion.lineas.map((l) => [l.numeroLinea, l.netoLinea]))
  const columnasExistentes = new Set((datos.estructuraColumnasEconomicas ?? []).map((c) => c.ordenColumna))
  if ([...semanticaPorOrden.keys()].some((orden) => !columnasExistentes.has(orden))
    || [...netoPorLinea.keys()].some((numero) => !datos.lineas.some(
      (linea) => linea.numeroLinea === numero && linea.tipoLinea === 'ARTICULO',
    ))) {
    invalidaEvaluacion()
  }
  return {
    ...datos,
    estructuraColumnasEconomicas: datos.estructuraColumnasEconomicas.map((columna) => (
      semanticaPorOrden.has(columna.ordenColumna)
        ? { ...columna, semantica: semanticaPorOrden.get(columna.ordenColumna) }
        : columna
    )),
    lineas: datos.lineas.map((linea) => (
      netoPorLinea.has(linea.numeroLinea)
        ? { ...linea, extraido: { ...linea.extraido, netoLinea: netoPorLinea.get(linea.numeroLinea) } }
        : linea
    )),
  }
}

const aplicarPacksCompraOperacionales = (datos, packs) => {
  const porLinea = new Map(packs.map((item) => [item.numeroLinea, item.packCompra]))
  for (const numeroLinea of porLinea.keys()) {
    if (!datos.lineas.some((linea) => linea.numeroLinea === numeroLinea && linea.tipoLinea === 'ARTICULO')) {
      throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
    }
  }
  return {
    ...datos,
    lineas: datos.lineas.map((linea) => porLinea.has(linea.numeroLinea) ? {
      ...linea,
      actualizacionArticuloProveedor: {
        ...linea.actualizacionArticuloProveedor,
        packCompra: porLinea.get(linea.numeroLinea),
        usarPackCompra: true,
        actualizarPackCompra:
          linea.actualizacionArticuloProveedor?.actualizarPackCompra === true,
        actualizarCodigoProveedor:
          linea.actualizacionArticuloProveedor?.actualizarCodigoProveedor === true,
      },
    } : linea),
  }
}

const aplicarContextoOperacionalEconomia = (datos, contexto) => {
  if (contexto == null) return datos
  const porLinea = new Map(contexto.articulos.map((item) => [item.numeroLinea, item]))
  for (const numeroLinea of porLinea.keys()) {
    if (!datos.lineas.some((linea) => linea.numeroLinea === numeroLinea && linea.tipoLinea === 'ARTICULO')) {
      throw new RevisionDocumentoComprasError('La evaluación económica transitoria no es válida', 400)
    }
  }
  return {
    ...datos,
    resolucionCantidadDocumento: {
      ...datos.resolucionCantidadDocumento,
      semanticaCantidad: contexto.semanticaCantidad,
    },
    lineas: datos.lineas.map((linea) => {
      const item = porLinea.get(linea.numeroLinea)
      if (item == null) return linea
      return {
        ...linea,
        resolucionArticulo: {
          ...linea.resolucionArticulo,
          estado: 'RESUELTO',
          articuloId: item.articuloId,
          esCombustible: item.esCombustible,
        },
        resolucionCantidad: {
          ...linea.resolucionCantidad,
          estado: 'CONFIRMADA',
          cantidadSesConfirmada: item.cantidadSesConfirmada,
          origen: 'OPERADOR',
          motivo: null,
        },
        ...(item.unidadesPorPresentacion == null ? {} : {
          resolucionPresentacion: {
            estado: 'CONFIRMADA',
            unidadesPorPresentacion: item.unidadesPorPresentacion,
            packVenta: item.packVenta,
            origen: item.origenPresentacion,
          },
        }),
      }
    }),
  }
}

const crearSugerenciasRevision = async (db, datos) => {
  const proveedorPersistido = proveedorIdPersistido(datos)
  const [tipo, resolucion] = await Promise.all([
    sugerirTipo(db, datos.tipoDocumento),
    resolverDatosDocumentoCompras({
      db,
      datos,
      proveedorIdPreferido: proveedorPersistido,
    }),
  ])
  const proveedorId = proveedorPersistido ?? resolucion.proveedorId
  const proveedor = proveedorId == null
    ? null
    : await db.compras_proveedores.findFirst({
        where: { id: proveedorId, activo: true },
        select: {
          id: true,
          razon_social: true,
          cuit: true,
          condicion_pago: true,
          dias_pago: true,
          email: true,
          telefono: true,
          direccion: true,
          semantica_cantidad_default: true,
        },
      })

  return {
    tipo,
    proveedor: proveedor == null
      ? null
      : {
          estado: 'SUGERIDO',
          origen: proveedorPersistido == null ? 'CUIT_EXACTO' : 'RESOLUCION_PERSISTIDA',
          proveedor: proyectarProveedor(proveedor),
        },
    lineas: datos.lineas.map((linea, index) => proyectarSugerenciaArticulo(
      linea,
      linea.resolucionArticulo?.estado === 'RESUELTO'
        ? linea
        : resolucion.datos.lineas[index],
    )),
  }
}

const trigramas = (texto) => {
  const preparado = `  ${texto} `
  const resultado = new Set()
  for (let i = 0; i <= preparado.length - 3; i += 1) resultado.add(preparado.slice(i, i + 3))
  return resultado
}

const coeficienteDice = (a, b) => {
  const izquierda = trigramas(a)
  const derecha = trigramas(b)
  if (izquierda.size === 0 || derecha.size === 0) return 0
  let comunes = 0
  for (const valor of izquierda) if (derecha.has(valor)) comunes += 1
  return (2 * comunes) / (izquierda.size + derecha.size)
}

const similitudTokens = (a, b) => {
  const izquierda = new Set(a.split(/[^A-Z0-9]+/).filter(Boolean))
  const derecha = new Set(b.split(/[^A-Z0-9]+/).filter(Boolean))
  if (izquierda.size === 0 || derecha.size === 0) return 0
  let comunes = 0
  for (const valor of izquierda) if (derecha.has(valor)) comunes += 1
  return comunes / new Set([...izquierda, ...derecha]).size
}

export const calcularSimilitudDescripcion = (consulta, candidato) => {
  const izquierda = normalizarDescripcionProveedor(consulta)
  const derecha = normalizarDescripcionProveedor(candidato)
  if (!izquierda || !derecha) return 0
  if (izquierda === derecha) return 1
  return (coeficienteDice(izquierda, derecha) * 0.75) + (similitudTokens(izquierda, derecha) * 0.25)
}

const preseleccionarArticulos = async (db, descripcion) => {
  const normalizada = normalizarDescripcionProveedor(descripcion)
  const tokens = normalizada
    .split(/[^A-Z0-9]+/)
    .filter((token) => token.length >= 3)
    .sort((a, b) => b.length - a.length || a.localeCompare(b))
    .slice(0, 6)
  if (!normalizada || tokens.length === 0) return []

  const prefijos = [...new Set(tokens.map((token) => token.slice(0, Math.min(4, token.length))))]
  const descripcionSql = Prisma.sql`regexp_replace(translate(upper(descripcion), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '\\s+', ' ', 'g')`
  const condiciones = prefijos.map((prefijo) => Prisma.sql`${descripcionSql} LIKE ${`%${prefijo}%`}`)

  return db.$queryRaw(Prisma.sql`
    SELECT hfsql_articulos_id, descripcion, cod_barras
    FROM compras_articulos_cache
    WHERE ${Prisma.join(condiciones, ' OR ')}
    ORDER BY hfsql_articulos_id ASC
    LIMIT ${LIMITE_PRESELECCION}
  `)
}

const proyectarCandidato = (articulo) => ({
  articuloId: articulo.hfsql_articulos_id,
  codigoSes: String(articulo.hfsql_articulos_id),
  descripcion: articulo.descripcion,
  codBarras: articulo.cod_barras,
})

const proyectarMapeoExacto = (numeroLinea, resolucion) => ({
  numeroLinea,
  articuloId: resolucion.articuloId,
  codigoSes: resolucion.codigoSes,
  descripcion: resolucion.descripcionSes,
  origenMatch: resolucion.origenMatch,
})

// Parte común de la evaluación económica transitoria y de la sugerencia contextual: valida el
// payload, carga el documento V2 revisable, comprueba el proveedor y aplica sobre una copia las
// interpretaciones transitorias del operador. No escribe en la base.
const prepararEvaluacionTransitoria = async ({ db, id, payload, mensajeNoV2 }) => {
  const entrada = validarPayloadEconomiaTransitoria(payload)
  const documento = await cargarDocumentoRevisable(db, id)
  if (documento.datos_json.schemaVersion !== 'compras_documento_v2') {
    throw new RevisionDocumentoComprasError(mensajeNoV2, 409)
  }
  const proveedorActivo = await db.compras_proveedores.findFirst({
    where: { id: entrada.proveedorId, activo: true },
    select: { id: true },
  })
  if (!proveedorActivo) {
    throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
  }
  const datosBase = aplicarContextoOperacionalEconomia(
    aplicarPacksCompraOperacionales(
      aplicarInterpretacionDetalle(documento.datos_json, entrada.interpretacionDetalle),
      entrada.packsCompraOperacionales,
    ),
    entrada.contextoOperacional,
  )
  return { ...entrada, documento, datosBase }
}

const calcularPropuestasEconomicas = async ({
  db, datosEvaluacion, proveedorId, reglasEconomicasTransitorias, cargarTiposIva, windevApiUrl,
  ivaConceptosDecididos = new Map(),
}) => {
  const descuentosAgrupados = evaluarInterpretacionDescuentos(datosEvaluacion)
  if (descuentosAgrupados.invalidos.length > 0) {
    throw new RevisionDocumentoComprasError(
      'Las asociaciones de descuentos comerciales ya no son válidas',
      400,
    )
  }
  const tiposIva = ivaConceptosDecididos.size > 0 || datosEvaluacion.lineas.some((linea) => conceptoRequiereResolucionEconomicaV2(
    linea,
    descuentosAgrupados.absorbidos,
  ))
    ? await cargarTiposIva({ windevApiUrl })
    : []
  return prepararResolucionesEconomicas({
    db,
    datos: datosEvaluacion,
    proveedorId,
    reglasEconomicasTransitorias,
    tiposIva,
    ivaConceptosDecididos,
  })
}

const respuestaSinSugerencia = (estado, codigo, mensaje) => ({
  estado,
  aplicable: false,
  interpretacionIA: null,
  verificacion: { grupos: [], cobertura: null, descuentosSinAsociar: [] },
  interpretacionDescuentos: null,
  reglaPrecioCosto: null,
  propuestasEconomicas: [],
  bloqueos: [{ codigo, mensaje, renglones: [] }],
  advertencias: [],
})


// ── Interpretación integral: pasos compartidos por la sugerencia (con IA) y la reverificación (sin IA) ──

// Documento V2 pendiente, con Verificación Documental confirmada y proveedor activo; devuelve el
// documento base que ve la IA y que SES proyecta.
const prepararDocumentoIntegral = async ({ db, id, entrada, solicitudInvalida }) => {
  const documento = await cargarDocumentoRevisable(db, id)
  if (documento.datos_json.schemaVersion !== 'compras_documento_v2') {
    throw new RevisionDocumentoComprasError(
      'La interpretación integral sólo está disponible para documentos OCR v2', 409,
    )
  }
  if (documento.datos_json.verificacionDocumental?.confirmada !== true) {
    throw new RevisionDocumentoComprasError(
      'La Verificación Documental debe estar confirmada antes de interpretar el documento', 409,
    )
  }
  const proveedorActivo = await db.compras_proveedores.findFirst({
    where: { id: entrada.proveedorId, activo: true },
    select: { id: true },
  })
  if (!proveedorActivo) throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
  let datos
  try {
    datos = documentoBaseInterpretacionIntegral(documento.datos_json, entrada.articulos)
  } catch {
    throw solicitudInvalida()
  }
  return { documento, datos }
}

const NO_APLICABLE_SIN_COLUMNAS = Object.freeze([{
  codigo: 'DOCUMENTO_SIN_COLUMNAS_DETALLE',
  mensaje: 'El documento no conserva las celdas del detalle necesarias para interpretarlo',
  renglones: [],
}])

const cargarMaestrosIntegral = async (db, articulos) => {
  const ids = [...new Set([...articulos.values()].map((articulo) => articulo.articuloId))]
  const maestros = ids.length === 0 ? [] : await db.compras_articulos_cache.findMany({
    where: { hfsql_articulos_id: { in: ids } },
    select: {
      hfsql_articulos_id: true,
      imp_interno_monto: true,
      imp_transf_comb: true,
      imp_dioxido_carbono: true,
      alicuota_iva: true,
      extra: true,
    },
  })
  return new Map(maestros.map((articulo) => [articulo.hfsql_articulos_id, articulo]))
}

// Evaluadores SES, conciliación y estado de un paso ya proyectado. Una propuesta PARCIAL
// representable vuelve con su borrador corregible; APLICABLE y NO_APLICABLE no lo llevan.
const evaluarPasoIntegral = async ({
  db, paso, documento, proveedorId, maestrosPorId, metadatos, cargarTiposIva, windevApiUrl, borrador,
}) => {
  const tiposIva = proyeccionRequiereCatalogoIva(paso.proyeccion)
    ? await cargarTiposIva({ windevApiUrl })
    : []
  // Reglas que la confirmación compondrá debajo de las propuestas (proveedor y capas documentales
  // persistidas): si alguna gobierna un destino que la IA no contempló, la propuesta no es integral.
  const reglasVigentes = componerReglasEconomicas(
    await leerReglasEconomicasActivas({ db, proveedorId }),
    leerReglasEconomicasDocumentales(documento.datos_json, proveedorId),
  )
  const resultado = evaluarProyeccionIntegral({
    proyeccion: paso.proyeccion, maestrosPorId, tiposIva, metadatos, reglasVigentes,
  })
  if (resultado.estado !== ESTADOS_INTERPRETACION_INTEGRAL.PARCIAL || resultado.propuesta === null) return resultado
  return {
    ...resultado,
    borrador: construirBorradorIntegral({ ...borrador, corregibles: paso.proyeccion.corregibles }),
  }
}

// Estado del pie v2 persistido para reabrir Review. Las decisiones salen exclusivamente de
// reconstruirDecisionesPieV2 (vacías si no hay bloque o no hay vigente). datos.interpretacionPieV2
// sigue en la respuesta tal cual: la bandera nunca oculta lo persistido.
const estadoPieV2 = (datos) => {
  const bloque = datos?.interpretacionPieV2 ?? null
  const vigente = bloque?.vigente ?? null
  return {
    vigente: vigente !== null,
    confirmadaEn: vigente?.confirmadaEn ?? null,
    confirmadaPorUsuarioId: vigente?.confirmadaPorUsuarioId ?? null,
    decisiones: reconstruirDecisionesPieV2(bloque),
  }
}

const metadatosPublicosEtapa = (metadatos) => ({
  modelo: typeof metadatos?.modelo === 'string' ? metadatos.modelo : null,
  razonamiento: typeof metadatos?.razonamiento === 'string' ? metadatos.razonamiento : null,
  duracionMs: Number.isFinite(metadatos?.duracionMs) ? metadatos.duracionMs : null,
})

// Datos de verificación de ECONOMIA (maestros, catálogo de IVA y reglas vigentes), comunes a V2 y V3.
const cargarContextoVerificacionEconomia = async ({ db, documento, base, entrada, cargarTiposIva, windevApiUrl }) => {
  const maestrosPorId = await cargarMaestrosIntegral(db, entrada.articulos)
  const tiposIva = base.lineas.some((linea) => linea.tipoLinea === 'CONCEPTO')
    ? await cargarTiposIva({ windevApiUrl })
    : []
  const reglasVigentes = componerReglasEconomicas(
    await leerReglasEconomicasActivas({ db, proveedorId: entrada.proveedorId }),
    leerReglasEconomicasDocumentales(documento.datos_json, entrada.proveedorId),
  )
  return { maestrosPorId, tiposIva, reglasVigentes }
}

// Review V3 — etapa ECONOMIA: ciclo acotado de hasta dos inferencias (ver cicloAutocorreccionEconomiaService).
// Todo el ciclo ocupa una sola entrada de la guarda del documento; cada inferencia conserva el
// registro y la traducción de errores de V2. Los datos de verificación (maestros, IVA, reglas) se leen
// una vez, después de la primera inferencia como en V2, y se reutilizan. Devuelve el resultado
// verificado elegido con el contrato HTTP de V2 más el campo aditivo `observabilidadEconomia`.
const interpretarEconomiaConAutocorreccion = async ({
  db, documento, base, entrada, evidencia, id, empresaId, usuarioId, windevApiUrl,
  interpretacionEtapas, guardaIA, registrarIA, cargarTiposIva, configCicloEconomiaV3, registrarObservabilidadEconomia, ahora,
}) => ejecutarCicloConGuardaIA({ guardaIA, registrarIA, empresaId, usuarioId, documentoId: id }, async () => {
  let contextoVerificacion = null
  const cargarContextoVerificacion = async () => {
    if (contextoVerificacion === null) {
      contextoVerificacion = await cargarContextoVerificacionEconomia({ db, documento, base, entrada, cargarTiposIva, windevApiUrl })
    }
    return contextoVerificacion
  }
  const { presupuestoMs, minimoSegundoIntentoMs } = configCicloEconomiaV3()
  const { resultado, telemetria } = await ejecutarCicloEconomiaV3({
    consultar: ({ retroalimentacion, plazoMaximoMs }) => consultarIAConGuarda({
      interpretacionContextual: {
        consultarIA: () => interpretacionEtapas.consultarIA({
          etapa: 'ECONOMIA', evidencia, ...(retroalimentacion === null ? {} : { retroalimentacion, plazoMaximoMs }),
        }),
      },
      guardaIA: guardaYaOcupadaPorCiclo, registrarIA, datos: base, empresaId, usuarioId, documentoId: id,
    }),
    verificar: async ({ respuesta, metadatos }) => verificarRespuestaEtapa({
      etapa: 'ECONOMIA', base, entrada, respuesta, metadatos: metadatosPublicosEtapa(metadatos), ...(await cargarContextoVerificacion()),
    }),
    presupuestoMs,
    minimoSegundoIntentoMs,
    ahora,
  })
  return adjuntarObservabilidadEconomia({
    resultado, telemetria, registrar: registrarObservabilidadEconomia, empresaId, usuarioId, documentoId: id,
  })
})

export const crearRevisionDocumentoComprasService = ({
  preseleccionar = preseleccionarArticulos,
  cargarTiposIva = obtenerTiposIva,
  interpretacionContextual = crearServicioInterpretacionContextual(),
  interpretacionIntegral = crearServicioInterpretacionIntegral(),
  interpretacionEtapas = crearServicioInterpretacionEtapas(),
  empresaHabilitadaIA = empresaHabilitadaParaIAContextual,
  empresaHabilitadaIAIntegral = empresaHabilitadaParaIAIntegral,
  guardaIA = guardaIAContextualProceso,
  registrarIA = registradorIAConsola,
  cargarCatalogoTributario = cargarCatalogoTributarioEmpresa,
  escrituraPieV2 = escrituraPieV2Habilitada,
  resolverInterpretacionPerfil = resolverInterpretacionPerfilRevision,
  reviewV3EconomiaHabilitado = obtenerReviewV3EconomiaHabilitado,
  configCicloEconomiaV3 = obtenerCicloEconomiaV3Config,
  registrarObservabilidadEconomia = registradorEconomiaConsola,
  ahora = () => Date.now(),
} = {}) => ({
  obtenerRevision: async ({ db, id, windevApiUrl, empresaId = null }) => {
    const documento = await cargarDocumentoRevisable(db, id)
    const sugerencias = await crearSugerenciasRevision(db, documento.datos_json)
    const proveedorId = sugerencias.proveedor?.proveedor?.id ?? null
    const requiereCatalogoIva = documento.datos_json.schemaVersion === 'compras_documento_v2'
      && documento.datos_json.lineas.some((linea) => conceptoRequiereResolucionEconomicaV2(
        linea,
        evaluarInterpretacionDescuentos(documento.datos_json).absorbidos,
      ))
    const tiposIva = requiereCatalogoIva
      ? await cargarTiposIva({ windevApiUrl })
      : []
    const preparacionEconomica = proveedorId == null
      ? {
          reglasEconomicasProveedor: {}, reglasEconomicasDocumentales: {},
          reglasEconomicasHistoricas: {},
          reglasEconomicas: {}, propuestasEconomicas: [], conciliacionEconomica: null,
        }
      : await prepararRevisionEconomica({
          db,
          datos: documento.datos_json,
          proveedorId,
          tiposIva,
        })
    // Interpretación aprendida (perfil local del proveedor) o la confirmada del propio documento. Sólo
    // lectura, sin IA; el frontend la materializa como propuesta trazable (ver
    // interpretacionPerfilRevisionService.js).
    const interpretacionPerfil = await resolverInterpretacionPerfil({ db, datos: documento.datos_json, proveedorId })
    return {
      documento: {
        id: documento.id,
        updatedAt: documento.updated_at,
        nombreOriginal: documento.pdf_nombre_original,
        estado: documento.estado,
        pdfPageCount: documento.pdf_page_count,
        listoParaRegistrar: documentoComprasListoParaRegistrar({
          jsonSchemaVersion: documento.json_schema_version,
          datos: documento.datos_json,
        }),
        // Predicado separado: el documento se cerró en CONTINGENCIA y se completa en el ingreso.
        listoParaCompletarEnIngreso: documentoComprasListoParaCompletarEnIngreso({
          jsonSchemaVersion: documento.json_schema_version,
          datos: documento.datos_json,
        }),
        resultadoRevision: documento.datos_json?.resultadoRevision ?? null,
      },
      datos: documento.datos_json,
      sugerencias,
      // Huellas de la evidencia persistida: Review las declara al reclasificar un renglón.
      huellasEvidencia: huellasEvidenciaRenglones(documento.datos_json),
      propuestasEconomicas: preparacionEconomica.propuestasEconomicas,
      reglasEconomicasProveedor: preparacionEconomica.reglasEconomicasProveedor,
      reglasEconomicasDocumentales: preparacionEconomica.reglasEconomicasDocumentales,
      reglasEconomicasHistoricas: preparacionEconomica.reglasEconomicasHistoricas,
      reglasEconomicas: preparacionEconomica.reglasEconomicas,
      conciliacionEconomica: preparacionEconomica.conciliacionEconomica,
      // Capacidad operativa: sólo habilita ofrecer un análisis NUEVO; la interpretación ya
      // confirmada sigue visible y descartable aunque esté deshabilitada.
      // Capacidades separadas: la interpretación integral tiene su propia habilitación por empresa.
      capacidades: {
        interpretacionContextualIA: empresaHabilitadaIA(empresaId) === true,
        interpretacionIntegralIA: empresaHabilitadaIAIntegral(empresaId) === true,
        // Pie v2: sólo habilita una confirmación NUEVA; un vigente se lee igual con la bandera apagada.
        confirmacionPieV2: escrituraPieV2(empresaId) === true,
      },
      estadoPieV2: estadoPieV2(documento.datos_json),
      interpretacionPerfil,
    }
  },

  evaluarEconomiaRevision: async ({ db, id, payload, windevApiUrl }) => {
    const entrada = await prepararEvaluacionTransitoria({
      db,
      id,
      payload,
      mensajeNoV2: 'La evaluación económica sólo está disponible para documentos OCR v2',
    })
    const datosEvaluacion = entrada.interpretacionDescuentos == null
      ? entrada.datosBase
      : { ...entrada.datosBase, interpretacionDescuentosConfirmada: entrada.interpretacionDescuentos }
    const propuestasEconomicas = await calcularPropuestasEconomicas({
      db,
      datosEvaluacion,
      proveedorId: entrada.proveedorId,
      reglasEconomicasTransitorias: entrada.reglasEconomicasTransitorias,
      cargarTiposIva,
      windevApiUrl,
      ivaConceptosDecididos: entrada.ivaConceptosDecididos,
    })
    return { propuestasEconomicas }
  },

  // Sugerencia contextual de IA (sólo lectura): la IA propone qué renglones componen una misma
  // línea económica; SES verifica asociaciones, regla e importes y calcula los costos con su
  // evaluador. No persiste ni confirma nada: el operador decide si acepta la sugerencia.
  sugerirInterpretacionEconomica: async ({
    db, id, payload, windevApiUrl, empresaId = null, usuarioId = null,
  }) => {
    // Verificación autoritativa ANTES de cualquier otra tarea y de toda llamada al proveedor de IA.
    if (empresaHabilitadaIA(empresaId) !== true) throw new IAContextualPublicaError('IA_NO_HABILITADA')
    const entrada = await prepararEvaluacionTransitoria({
      db,
      id,
      payload,
      mensajeNoV2: 'La interpretación económica contextual sólo está disponible para documentos OCR v2',
    })
    const { datosBase: datos, documento } = entrada
    if (documento.datos_json.verificacionDocumental?.confirmada !== true) {
      throw new RevisionDocumentoComprasError(
        'La Verificación Documental debe estar confirmada antes de interpretar el documento',
        409,
      )
    }
    if (!documentoTieneEvidenciaDeColumnas(datos)) {
      return respuestaSinSugerencia(
        'NO_APLICABLE', 'DOCUMENTO_SIN_COLUMNAS_DETALLE',
        'El documento no conserva las celdas del detalle necesarias para interpretarlo',
      )
    }
    if (renglonesNegativos(datos).length === 0) {
      return respuestaSinSugerencia(
        'NO_APLICABLE', 'SIN_RENGLONES_NEGATIVOS',
        'El documento no tiene renglones negativos para asociar a un artículo',
      )
    }

    const { respuesta, metadatos } = await consultarIAConGuarda({
      interpretacionContextual, guardaIA, registrarIA, datos, empresaId, usuarioId, documentoId: id,
    })
    const verificacion = verificarPropuestaContextual({ datos, respuesta })
    const resultado = {
      estado: verificacion.estado,
      aplicable: false,
      interpretacionIA: { respuesta, ...metadatos },
      verificacion: {
        grupos: verificacion.grupos,
        cobertura: verificacion.cobertura,
        descuentosSinAsociar: verificacion.descuentosSinAsociar,
      },
      interpretacionDescuentos: null,
      reglaPrecioCosto: null,
      propuestasEconomicas: [],
      bloqueos: [...verificacion.bloqueos],
      advertencias: [...verificacion.advertencias],
    }
    if (verificacion.estado !== 'APLICABLE') return resultado

    // SES calcula los costos con su evaluador usando la interpretación y la regla canónica.
    const datosEvaluacion = {
      ...datos,
      interpretacionDescuentosConfirmada: verificacion.interpretacionDescuentos,
    }
    const propuestas = await calcularPropuestasEconomicas({
      db,
      datosEvaluacion,
      proveedorId: entrada.proveedorId,
      reglasEconomicasTransitorias: {
        ...entrada.reglasEconomicasTransitorias,
        PRECIO_COSTO: verificacion.reglaPrecioCosto,
      },
      cargarTiposIva,
      windevApiUrl,
    })
    const propuestasPorLinea = new Map(propuestas.map((propuesta) => [propuesta.numeroLinea, propuesta]))
    const lineasPorNumero = new Map(datos.lineas.map((linea) => [linea.numeroLinea, linea]))
    for (const grupo of verificacion.grupos.filter((g) => g.valido)) {
      const propuesta = propuestasPorLinea.get(grupo.articuloNumeroLinea)
      const ia = respuesta.lineasEconomicas.find((linea) => linea.idPropuesto === grupo.idPropuesto)
      if (propuesta?.estado !== 'PROPUESTA') {
        resultado.bloqueos.push({
          codigo: 'PROPUESTA_SES_NO_DISPONIBLE',
          mensaje: `SES no pudo calcular el costo del artículo asociado a ${grupo.idPropuesto}`,
          renglones: [grupo.articuloNumeroLinea],
        })
        continue
      }
      // Contraste informativo: SES es la autoridad; la IA sólo se compara cuando usó la misma cantidad.
      // Todo decimal de la IA se interpreta con parseo seguro: nunca puede provocar un error.
      const cantidadSes = lineasPorNumero.get(grupo.articuloNumeroLinea)?.resolucionCantidad?.cantidadSesConfirmada
      const precioSes = propuesta.resolucionEconomica.precioCosto.valorUnitarioSesPropuesto
      const importeSes = propuesta.resolucionEconomica.ajustePrecisionNeto.netoDocumental
      const cantidadSesDecimal = aDecimalSeguro(cantidadSes)
      const cantidadIA = aDecimalSeguro(ia?.cantidadSES)
      const precioIA = aDecimalSeguro(ia?.precioUnitarioNeto)
      const importeSesDecimal = aDecimalSeguro(importeSes)
      grupo.comparacionIA = {
        importeNetoIA: ia?.importeNeto ?? null,
        importeNetoSES: importeSes,
        precioUnitarioNetoIA: ia?.precioUnitarioNeto ?? null,
        precioUnitarioNetoSES: precioSes,
        comparable: false,
        coincide: null,
      }
      if (cantidadIA !== null && cantidadSesDecimal !== null && !cantidadIA.equals(cantidadSesDecimal)) {
        // SES sigue siendo la autoridad sobre la cantidad: la diferencia sólo se informa.
        resultado.advertencias.push({
          codigo: 'CANTIDAD_IA_SES_DIFERENTE',
          mensaje: `La Cantidad SES propuesta por la IA para ${grupo.idPropuesto} difiere de la confirmada en SES`,
          renglones: [grupo.articuloNumeroLinea],
        })
      } else if (precioIA !== null && cantidadIA !== null && cantidadSesDecimal !== null
        && importeSesDecimal !== null) {
        const diferencia = precioIA.times(cantidadSesDecimal).minus(importeSesDecimal).abs()
        grupo.comparacionIA.comparable = true
        grupo.comparacionIA.coincide = diferencia.lte(0.01)
        if (!grupo.comparacionIA.coincide) {
          resultado.bloqueos.push({
            codigo: 'DIFERENCIA_PRECIO_IA_SES',
            mensaje: `El precio unitario de la IA para ${grupo.idPropuesto} no coincide con el calculado por SES`,
            renglones: [grupo.articuloNumeroLinea],
          })
        }
      }
    }
    if (resultado.bloqueos.length > 0) {
      resultado.estado = 'PARCIAL'
      return resultado
    }
    return {
      ...resultado,
      aplicable: true,
      interpretacionDescuentos: verificacion.interpretacionDescuentos,
      reglaPrecioCosto: verificacion.reglaPrecioCosto,
      propuestasEconomicas: propuestas,
    }
  },

  // Interpretación INTEGRAL con IA (sólo lectura): la IA propone columnas, cantidad, renglones,
  // reglas y pie con enums y referencias; SES proyecta la propuesta sobre una copia del documento,
  // calcula con sus evaluadores y concilia. Devuelve una propuesta transitoria (APLICABLE_INTEGRAL,
  // PARCIAL o NO_APLICABLE) sin persistir ni confirmar nada. Los datos locales (maestro de cada
  // artículo asociado, mapping tributario de la empresa) nunca se envían a la IA. La inferencia usa
  // la configuración integral (900 s de SDK, transporte de 960 s): un proxy delante de Node debe
  // tolerar al menos ese tiempo.
  sugerirInterpretacionIntegral: async ({
    db, id, payload, windevApiUrl, empresaId = null, usuarioId = null,
  }) => {
    // Verificación autoritativa ANTES de cualquier otra tarea y de toda llamada al proveedor de IA.
    if (empresaHabilitadaIAIntegral(empresaId) !== true) throw new IAContextualPublicaError('IA_NO_HABILITADA')
    const solicitudInvalida = () => new RevisionDocumentoComprasError(
      'La solicitud de interpretación integral no es válida', 400,
    )
    let entrada
    try {
      entrada = validarPayloadInterpretacionIntegral(payload)
    } catch {
      throw solicitudInvalida()
    }
    const { documento, datos } = await prepararDocumentoIntegral({ db, id, entrada, solicitudInvalida })
    if (!documentoTieneEvidenciaDeColumnas(datos)) return respuestaIntegralNoAplicable(NO_APLICABLE_SIN_COLUMNAS)
    const maestrosPorId = await cargarMaestrosIntegral(db, entrada.articulos)

    const { respuesta, metadatos } = await consultarIAConGuarda({
      interpretacionContextual: interpretacionIntegral, guardaIA, registrarIA, datos, empresaId, usuarioId, documentoId: id,
    })
    // El mapping tributario sólo se consulta para lo que la IA clasificó como TRIBUTO.
    const paso = await proyectarRespuestaIntegral({
      datos,
      respuesta,
      articulos: entrada.articulos,
      leerTributosLocales: (tributosLogicos) => leerTributosLocalesIntegral({
        db, proveedorId: entrada.proveedorId, tributosLogicos,
      }),
    })
    if (paso.noAplicable) return respuestaIntegralNoAplicable(paso.noAplicable, metadatos)
    return evaluarPasoIntegral({
      db, paso, documento, proveedorId: entrada.proveedorId, maestrosPorId, metadatos, cargarTiposIva, windevApiUrl,
      borrador: {
        documentoId: documento.id,
        huellaInsumos: construirHuellaInsumosIntegral({
          documentoId: documento.id, actualizadoEn: documento.updated_at, evidencia: construirEvidenciaIntegral(datos),
          proveedorId: entrada.proveedorId, articulos: entrada.articulos,
        }),
        decisiones: decisionesPortablesIntegral(respuesta),
        respuesta,
      },
    })
  },

  // IA por etapas de Review (columnas, cantidad y presentación, economía del detalle). Una única
  // inferencia acotada, iniciada por el operador, con la evidencia verificada, los datos maestros y
  // las decisiones que el operador ya confirmó; SES verifica la propuesta con sus evaluadores y la
  // devuelve para que el operador la confirme o corrija. No escribe en la base. En ECONOMIA (Review
  // V3, con SES_REVIEW_V3_ECONOMIA_HABILITADO=true) puede haber un segundo y último intento de
  // autocorrección: ver interpretarEconomiaConAutocorreccion. Apagado, ECONOMIA es exactamente V2.
  interpretarEtapa: async ({ db, id, payload, windevApiUrl, empresaId = null, usuarioId = null }) => {
    if (empresaHabilitadaIA(empresaId) !== true) throw new IAContextualPublicaError('IA_NO_HABILITADA')
    const entrada = validarPayloadEtapa(payload)
    const documento = await cargarDocumentoRevisable(db, id)
    if (documento.datos_json.schemaVersion !== 'compras_documento_v2') {
      throw new RevisionDocumentoComprasError('La interpretación con IA sólo está disponible para documentos OCR v2', 409)
    }
    if (documento.datos_json.verificacionDocumental?.confirmada !== true) {
      throw new RevisionDocumentoComprasError(
        'La Verificación Documental debe estar confirmada antes de interpretar el documento', 409,
      )
    }
    const proveedorActivo = await db.compras_proveedores.findFirst({
      where: { id: entrada.proveedorId, activo: true },
      select: { id: true },
    })
    if (!proveedorActivo) throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
    const base = prepararDocumentoEtapa(documento.datos_json, entrada)
    if (!documentoTieneEvidenciaDeColumnas(base)) {
      return {
        etapa: entrada.etapa, estado: ESTADOS_ETAPA_IA.NO_APLICABLE, estadoIA: null, requiereOperadorIA: null,
        propuesta: null, calculos: null, explicaciones: [], ambiguedades: [],
        incoherencias: NO_APLICABLE_SIN_COLUMNAS.map((item) => ({ ...item, columnas: [] })),
        pendientes: [], contradicciones: [], metadatos: null,
      }
    }
    const evidencia = construirEvidenciaEtapa({
      etapa: entrada.etapa,
      datos: base,
      maestros: maestrosEtapa(base, entrada.articulos),
      decisiones: decisionesOperadorEtapa(base, entrada),
    })
    if (entrada.etapa === 'ECONOMIA' && reviewV3EconomiaHabilitado() === true) {
      return interpretarEconomiaConAutocorreccion({
        db, documento, base, entrada, evidencia, id, empresaId, usuarioId, windevApiUrl,
        interpretacionEtapas, guardaIA, registrarIA, cargarTiposIva, configCicloEconomiaV3, registrarObservabilidadEconomia, ahora,
      })
    }
    const inicio = ahora()
    const { respuesta, metadatos } = await consultarIAConGuarda({
      interpretacionContextual: { consultarIA: () => interpretacionEtapas.consultarIA({ etapa: entrada.etapa, evidencia }) },
      guardaIA, registrarIA, datos: base, empresaId, usuarioId, documentoId: id,
    })
    const metadatosPublicos = metadatosPublicosEtapa(metadatos)
    if (entrada.etapa === 'PIE') {
      const tributosLocales = await leerTributosLocalesIntegral({
        db,
        proveedorId: entrada.proveedorId,
        tributosLogicos: tributosLogicosRespuestaPie(base, respuesta),
      })
      return verificarRespuestaEtapa({
        etapa: 'PIE', base, entrada, respuesta, metadatos: metadatosPublicos, tributosLocales,
      })
    }
    if (entrada.etapa !== 'ECONOMIA') {
      return verificarRespuestaEtapa({ etapa: entrada.etapa, base, entrada, respuesta, metadatos: metadatosPublicos })
    }
    const resultado = verificarRespuestaEtapa({
      etapa: 'ECONOMIA', base, entrada, respuesta, metadatos: metadatosPublicos,
      ...(await cargarContextoVerificacionEconomia({ db, documento, base, entrada, cargarTiposIva, windevApiUrl })),
    })
    // Observabilidad V2: sólo lo que ya ocurrió (sin clasificar ni construir retroalimentación).
    return adjuntarObservabilidadEconomia({
      resultado, telemetria: telemetriaEconomiaV2({ metadatos, resultado, duracionMs: ahora() - inicio }),
      registrar: registrarObservabilidadEconomia, empresaId, usuarioId, documentoId: id,
    })
  },

  // Reverificación de un borrador integral corregido por el operador. Determinística y de sólo
  // lectura: no consulta a la IA, no usa la guarda de inferencias y no escribe. Repite la misma
  // verificación con las decisiones de la IA más las correcciones del operador (sólo sobre lo que
  // SES había bloqueado) y las selecciones de tributo/rol validadas contra el catálogo actual de la
  // empresa. Ningún cálculo anterior se reutiliza.
  verificarInterpretacionIntegral: async ({ db, id, payload, windevApiUrl, empresaId = null }) => {
    if (empresaHabilitadaIAIntegral(empresaId) !== true) throw new IAContextualPublicaError('IA_NO_HABILITADA')
    const entrada = validarPayloadReverificacionIntegral(payload)
    const { documento, datos } = await prepararDocumentoIntegral({
      db, id, entrada, solicitudInvalida: () => new ReverificacionIntegralError('La solicitud de reverificación no es válida'),
    })
    const huellaInsumos = construirHuellaInsumosIntegral({
      documentoId: documento.id, actualizadoEn: documento.updated_at, evidencia: construirEvidenciaIntegral(datos),
      proveedorId: entrada.proveedorId, articulos: entrada.articulos,
    })
    if (huellaInsumos !== entrada.huellaInsumos) {
      throw new ReverificacionIntegralError(
        'El documento, el proveedor o los artículos cambiaron desde el análisis. Volvé a analizar la factura.', 409,
      )
    }
    if (!documentoTieneEvidenciaDeColumnas(datos)) return respuestaIntegralNoAplicable(NO_APLICABLE_SIN_COLUMNAS)
    const original = respuestaDesdeDecisionesIntegrales(entrada.decisiones)
    const leerMappings = (tributosLogicos) => leerTributosLocalesIntegral({
      db, proveedorId: entrada.proveedorId, tributosLogicos,
    })
    const proyectar = (respuesta, leerTributosLocales = leerMappings) => proyectarRespuestaIntegral({
      datos, respuesta, articulos: entrada.articulos, leerTributosLocales,
    })
    const { tributosLocales, pieConceptos, pieApariciones } = entrada.correcciones

    // 1. Qué decisiones del pie son corregibles: las que SES bloqueó en las decisiones originales.
    const pasoOriginal = await proyectar(original)
    if (pasoOriginal.noAplicable) return respuestaIntegralNoAplicable(pasoOriginal.noAplicable)
    const corregibles = pasoOriginal.proyeccion.corregibles
    const conceptosCorregibles = new Set(corregibles.filter((item) => item.tipo === 'PIE_CONCEPTO').map((item) => item.claveConcepto))
    const aparicionesCorregibles = new Set(corregibles.filter((item) => item.tipo === 'PIE_APARICION').map((item) => item.orden))
    for (const correccion of pieConceptos) {
      if (!conceptosCorregibles.has(correccion.claveConcepto)) {
        throw new ReverificacionIntegralError(`El concepto ${correccion.claveConcepto} no tiene una decisión corregible`)
      }
    }
    for (const correccion of pieApariciones) {
      if (!aparicionesCorregibles.has(correccion.orden)) {
        throw new ReverificacionIntegralError(`La aparición ${correccion.orden} no tiene una decisión corregible`)
      }
    }
    const corregida = aplicarCorreccionesPieIntegral({ respuesta: original, pieConceptos, pieApariciones })

    // 2. Qué tributos siguen sin correspondencia local con las decisiones corregidas.
    const pasoCorregido = await proyectar(corregida)
    if (pasoCorregido.noAplicable) return respuestaIntegralNoAplicable(pasoCorregido.noAplicable)
    const tributosPendientes = new Set(pasoCorregido.proyeccion.corregibles
      .filter((item) => item.tipo === 'TRIBUTO_LOCAL').map((item) => item.tributoLogico))
    for (const seleccion of tributosLocales) {
      if (!tributosPendientes.has(seleccion.tributoLogico)) {
        throw new ReverificacionIntegralError(`El tributo ${seleccion.tributoLogico} no está pendiente de correspondencia local`)
      }
    }

    // 3. Selecciones del operador contra el catálogo actual de la empresa autenticada.
    const seleccionadas = new Map()
    if (tributosLocales.length > 0) {
      const catalogo = await cargarCatalogoTributario({ windevApiUrl })
      for (const seleccion of tributosLocales) {
        if (!catalogo.tributos.has(seleccion.tributoSesId)) {
          throw new ReverificacionIntegralError('El tributo elegido no existe en el catálogo de tributos de la empresa')
        }
        if (!catalogo.roles.has(seleccion.tributosRolesID)) {
          throw new ReverificacionIntegralError('El rol elegido no existe en el catálogo de roles tributarios de la empresa')
        }
        if (!rolTributarioSoportadoPorCalculo(seleccion.tributosRolesID)) {
          throw new ReverificacionIntegralError('El rol elegido no puede registrarse en el comprobante')
        }
        seleccionadas.set(seleccion.tributoLogico, {
          tributoSesId: seleccion.tributoSesId, tributosRolesID: seleccion.tributosRolesID,
        })
      }
    }

    // 4. Verificación completa con las decisiones corregidas y los tributos locales combinados.
    const paso = await proyectar(corregida, async (tributosLogicos) => {
      const locales = await leerMappings(tributosLogicos)
      for (const [tributoLogico, seleccion] of seleccionadas) {
        if (tributosLogicos.includes(tributoLogico)) locales.set(tributoLogico, seleccion)
      }
      return locales
    })
    if (paso.noAplicable) return respuestaIntegralNoAplicable(paso.noAplicable)
    const maestrosPorId = await cargarMaestrosIntegral(db, entrada.articulos)
    return evaluarPasoIntegral({
      db, paso, documento, proveedorId: entrada.proveedorId, maestrosPorId, metadatos: null, cargarTiposIva, windevApiUrl,
      borrador: {
        documentoId: documento.id,
        huellaInsumos,
        decisiones: decisionesPortablesIntegral(original),
        respuesta: corregida,
        correccionesOperador: entrada.correcciones,
      },
    })
  },

  obtenerReglasEconomicasProveedor: async ({ db, id, proveedorId: valorProveedor }) => {
    const documento = await cargarDocumentoRevisable(db, id)
    if (documento.datos_json.schemaVersion !== 'compras_documento_v2') {
      throw new RevisionDocumentoComprasError(
        'Las reglas económicas por proveedor sólo están disponibles para documentos OCR v2',
        409,
      )
    }
    const proveedorId = validarProveedorId(valorProveedor)
    if (proveedorId == null) {
      throw new RevisionDocumentoComprasError('El ID de Proveedor no es válido', 400)
    }
    const proveedorActivo = await db.compras_proveedores.findFirst({
      where: { id: proveedorId, activo: true },
      select: { id: true },
    })
    if (!proveedorActivo) {
      throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
    }
    return leerReglasEconomicasActivas({ db, proveedorId })
  },

  // Rematch exacto: al cambiar de proveedor dentro de una revisión ya abierta, reutiliza la
  // misma resolución por mapping (código proveedor, o descripción cuando no hay código) que ya
  // se aplica al extraer/cargar el documento. No escribe mappings ni el documento; es una
  // operación de sólo lectura equivalente, para el proveedor indicado, a la que ya corre en
  // resolverDatosDocumentoCompras/buscarArticuloMapeado.
  obtenerMapeosExactosProveedor: async ({ db, id, proveedorId: valorProveedor }) => {
    const documento = await cargarDocumentoRevisable(db, id)
    const proveedorId = validarProveedorId(valorProveedor)
    if (proveedorId == null) {
      throw new RevisionDocumentoComprasError('El ID de Proveedor no es válido', 400)
    }
    const proveedorActivo = await db.compras_proveedores.findFirst({
      where: { id: proveedorId, activo: true },
      select: { id: true },
    })
    if (!proveedorActivo) {
      throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
    }

    const lineasArticulo = documento.datos_json.lineas.filter(
      (linea) => linea.tipoLinea === 'ARTICULO',
    )
    const mapeos = []
    for (const linea of lineasArticulo) {
      const resolucion = await buscarArticuloMapeado({ db, proveedorId, linea })
      if (resolucion != null) mapeos.push(proyectarMapeoExacto(linea.numeroLinea, resolucion))
    }
    return mapeos
  },

  obtenerCandidatos: async ({ db, id, numeroLinea: valorLinea, proveedorId: valorProveedor }) => {
    const documento = await cargarDocumentoRevisable(db, id)
    const numeroLinea = validarNumeroLinea(valorLinea)
    const linea = documento.datos_json.lineas.find((item) => item.numeroLinea === numeroLinea)
    if (!linea) throw new RevisionDocumentoComprasError('Línea no encontrada', 404)
    // Un renglón que el OCR informó como concepto puede ser reclasificado como artículo por el
    // operador: sus sugerencias se ofrecen igual (sólo lectura).
    if (linea.tipoLinea !== 'ARTICULO' && linea.tipoLinea !== 'CONCEPTO') {
      throw new RevisionDocumentoComprasError('La línea no requiere asociación de artículo', 409)
    }

    const proveedorId = validarProveedorId(valorProveedor)
    if (proveedorId != null) {
      const proveedorActivo = await db.compras_proveedores.findFirst({
        where: { id: proveedorId, activo: true },
        select: { id: true },
      })
      if (!proveedorActivo) throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
    }

    const descripcion = normalizarDescripcionProveedor(linea.extraido.descripcion)
    if (!descripcion) return []
    const preseleccion = await preseleccionar(db, descripcion)
    return preseleccion
      .map((articulo) => ({ articulo, score: calcularSimilitudDescripcion(descripcion, articulo.descripcion) }))
      .filter(({ score }) => score >= UMBRAL_SIMILITUD)
      .sort((a, b) =>
        b.score - a.score
        || a.articulo.descripcion.localeCompare(b.articulo.descripcion, 'es')
        || a.articulo.hfsql_articulos_id - b.articulo.hfsql_articulos_id)
      .slice(0, MAXIMO_CANDIDATOS)
      .map(({ articulo }) => proyectarCandidato(articulo))
  },
})

const revisionDocumentoComprasService = crearRevisionDocumentoComprasService()
export default revisionDocumentoComprasService
