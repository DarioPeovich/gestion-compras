import { Prisma } from '@prisma/client'

import {
  buscarArticuloMapeado,
  resolverDatosDocumentoCompras,
} from './resolucionDocumentoComprasService.js'
import { validarDocumentoCompras } from '../utils/documentoComprasValidator.js'
import { normalizarDescripcionProveedor } from '../utils/normalizacionArticulosProveedor.js'
import {
  conceptoRequiereResolucionEconomicaV2,
  leerReglasEconomicasActivas,
  prepararRevisionEconomica,
  prepararResolucionesEconomicas,
  validarReglasEconomicasTransitorias,
} from './resolucionEconomicaRevisionDocumentoComprasService.js'
import { obtenerTiposIva } from './ivaTiposService.js'
import { documentoComprasListoParaRegistrar } from './listoParaRegistrarDocumentoComprasService.js'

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

const validarPayloadEconomiaTransitoria = (payload) => {
  const clavesPermitidas = new Set([
    'proveedorId', 'reglasEconomicas', 'packsCompraOperacionales', 'contextoOperacional',
    'interpretacionDetalle',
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
  return {
    proveedorId,
    reglasEconomicasTransitorias: validarReglasEconomicasTransitorias(payload.reglasEconomicas),
    packsCompraOperacionales,
    contextoOperacional,
    interpretacionDetalle: validarInterpretacionDetalle(payload.interpretacionDetalle),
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

export const crearRevisionDocumentoComprasService = ({
  preseleccionar = preseleccionarArticulos,
  cargarTiposIva = obtenerTiposIva,
} = {}) => ({
  obtenerRevision: async ({ db, id, windevApiUrl }) => {
    const documento = await cargarDocumentoRevisable(db, id)
    const sugerencias = await crearSugerenciasRevision(db, documento.datos_json)
    const proveedorId = sugerencias.proveedor?.proveedor?.id ?? null
    const requiereCatalogoIva = documento.datos_json.schemaVersion === 'compras_documento_v2'
      && documento.datos_json.lineas.some(conceptoRequiereResolucionEconomicaV2)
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
      },
      datos: documento.datos_json,
      sugerencias,
      propuestasEconomicas: preparacionEconomica.propuestasEconomicas,
      reglasEconomicasProveedor: preparacionEconomica.reglasEconomicasProveedor,
      reglasEconomicasDocumentales: preparacionEconomica.reglasEconomicasDocumentales,
      reglasEconomicasHistoricas: preparacionEconomica.reglasEconomicasHistoricas,
      reglasEconomicas: preparacionEconomica.reglasEconomicas,
      conciliacionEconomica: preparacionEconomica.conciliacionEconomica,
    }
  },

  evaluarEconomiaRevision: async ({ db, id, payload, windevApiUrl }) => {
    const {
      proveedorId, reglasEconomicasTransitorias, packsCompraOperacionales, contextoOperacional,
      interpretacionDetalle,
    } =
      validarPayloadEconomiaTransitoria(payload)
    const documento = await cargarDocumentoRevisable(db, id)
    if (documento.datos_json.schemaVersion !== 'compras_documento_v2') {
      throw new RevisionDocumentoComprasError(
        'La evaluación económica sólo está disponible para documentos OCR v2',
        409,
      )
    }
    const proveedorActivo = await db.compras_proveedores.findFirst({
      where: { id: proveedorId, activo: true },
      select: { id: true },
    })
    if (!proveedorActivo) {
      throw new RevisionDocumentoComprasError('Proveedor no encontrado o inactivo', 404)
    }
    const datosEvaluacion = aplicarContextoOperacionalEconomia(
      aplicarPacksCompraOperacionales(
        aplicarInterpretacionDetalle(documento.datos_json, interpretacionDetalle),
        packsCompraOperacionales,
      ),
      contextoOperacional,
    )
    const tiposIva = datosEvaluacion.lineas.some(conceptoRequiereResolucionEconomicaV2)
      ? await cargarTiposIva({ windevApiUrl })
      : []
    const propuestasEconomicas = await prepararResolucionesEconomicas({
      db,
      datos: datosEvaluacion,
      proveedorId,
      reglasEconomicasTransitorias,
      tiposIva,
    })
    return { propuestasEconomicas }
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
    if (linea.tipoLinea !== 'ARTICULO') {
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
