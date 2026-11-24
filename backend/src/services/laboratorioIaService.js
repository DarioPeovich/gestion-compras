import { hash } from 'node:crypto'

import { COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION } from '../schemas/comprasDocumentoV2.schema.js'
import { crearDocumentStorage } from './documentStorage.js'
import { DocumentosComprasError, validarDocumentoId } from './documentosComprasService.js'
import { construirEvidenciaIntegral } from './interpretacionIntegralFacturaService.js'
import { buscarProveedorUnicoPorCuit } from './resolucionDocumentoComprasService.js'

// Laboratorio IA (Etapa 1): contexto documental y matching de artículos SES de una factura, para
// revisar lo que más adelante recibiría una interpretación integral con IA. SÓLO LECTURA: únicamente
// findMany/findUnique sobre compras_documentos (con su proveedor local), en la base de la empresa
// autenticada. No sincroniza, no confirma, no aprende, no llama a la IA ni ejecuta OCR, y no exige
// estado PENDIENTE (a diferencia de GET /revision). No expone precios de costo históricos.
// La Etapa 2 lee además el PDF original del almacenamiento documental de la empresa (sólo lectura).

export const ESTADOS_LABORATORIO_IA = Object.freeze(['PENDIENTE', 'PROCESADO'])
const MAXIMO_LISTADO = 200

const SELECT_DOCUMENTO = {
  id: true,
  estado: true,
  pdf_nombre_original: true,
  pdf_page_count: true,
  pdf_sha256: true,
  json_schema_version: true,
  datos_json: true,
  ocr_fecha: true,
  ocr_proveedor: true,
  ocr_modelo: true,
  created_at: true,
  procesado_at: true,
  proveedor: { select: { id: true, razon_social: true, cuit: true } },
}

// Límite de OpenAI para un archivo enviado en una solicitud de la Responses API (50 MB).
export const MAXIMO_BYTES_PDF_LABORATORIO = 50 * 1024 * 1024
const CABECERA_PDF = Buffer.from('%PDF-')
const MENSAJE_PDF_NO_DISPONIBLE = 'El PDF original del documento no está disponible; la consulta PDF + JSON no se ejecutó'
const pdfNoDisponible = (detalle) => new DocumentosComprasError(`${MENSAJE_PDF_NO_DISPONIBLE} (${detalle})`, 422, 'PDF_NO_DISPONIBLE')

const leerHasta = async (stream, maximo) => {
  const partes = []
  let total = 0
  try {
    for await (const parte of stream) {
      total += parte.length
      if (total > maximo) throw pdfNoDisponible('supera los 50 MB que admite la IA')
      partes.push(parte)
    }
  } finally {
    stream.destroy?.()
  }
  return Buffer.concat(partes, total)
}

const objeto = (valor) => (valor != null && typeof valor === 'object' && !Array.isArray(valor) ? valor : null)
const arreglo = (valor) => (Array.isArray(valor) ? valor : [])

const comprobanteDe = (datos) => ({
  categoria: datos?.tipoDocumento?.categoriaExtraida ?? null,
  letra: datos?.tipoDocumento?.letraExtraida ?? null,
  puntoVenta: datos?.encabezado?.puntoVenta ?? null,
  numero: datos?.encabezado?.numero ?? null,
  fechaEmision: datos?.encabezado?.fechaEmision ?? null,
  moneda: datos?.encabezado?.moneda ?? null,
  total: datos?.totalesExtraidos?.total ?? null,
})

const proveedorDe = (documento, datos) => ({
  id: documento.proveedor?.id ?? null,
  razonSocial: documento.proveedor?.razon_social ?? null,
  cuit: documento.proveedor?.cuit ?? null,
  razonSocialImpresa: datos?.proveedorExtraido?.razonSocial ?? null,
  cuitImpreso: datos?.proveedorExtraido?.cuitObservado ?? datos?.proveedorExtraido?.cuit ?? null,
})

const resumen = (documento) => {
  const datos = objeto(documento.datos_json)
  return {
    id: documento.id,
    estado: documento.estado,
    versionOcr: documento.json_schema_version ?? null,
    pdfNombreOriginal: documento.pdf_nombre_original ?? null,
    createdAt: documento.created_at,
    procesadoAt: documento.procesado_at ?? null,
    proveedor: proveedorDe(documento, datos),
    comprobante: comprobanteDe(datos),
  }
}

// Matching tal como está en el documento: la resolución de artículo de cada renglón (no la Cantidad
// SES ni la economía, que serán resultados a inferir).
const matchingDe = (datos) => arreglo(datos?.lineas).map((linea) => {
  const resolucion = objeto(linea?.resolucionArticulo)
  return {
    numeroLinea: linea?.numeroLinea ?? null,
    tipoLinea: linea?.tipoLinea ?? null,
    descripcion: linea?.extraido?.descripcion ?? null,
    codigoProveedor: linea?.extraido?.codigoProveedor ?? null,
    unidad: linea?.extraido?.unidad ?? null,
    cantidad: linea?.extraido?.cantidad ?? null,
    resolucionArticulo: resolucion == null ? null : {
      estado: resolucion.estado ?? null,
      articuloId: resolucion.articuloId ?? null,
      codigoSes: resolucion.codigoSes ?? null,
      descripcionSes: resolucion.descripcionSes ?? null,
      esCombustible: typeof resolucion.esCombustible === 'boolean' ? resolucion.esCombustible : null,
      origenMatch: resolucion.origenMatch ?? null,
    },
  }
})

export const crearLaboratorioIaService = ({
  crearStorage = () => crearDocumentStorage(),
  buscarProveedorPorCuit = buscarProveedorUnicoPorCuit,
} = {}) => {
  // Si el documento no tiene proveedor asociado (compras_documentos.proveedor_id nulo), se identifica por CUIT exacto
  // con el mismo resolver que usa Review V2: sólo con UNA coincidencia activa. Sin ella queda sin proveedor (lo resuelve el
  // operador). Sólo lectura: no persiste la asociación. La base es la de la empresa autenticada.
  const resolverProveedorPorCuit = async ({ db, documento, datos }) => {
    if (documento.proveedor != null) return null
    const cuit = datos?.proveedorExtraido?.cuit ?? datos?.proveedorExtraido?.cuitObservado ?? null
    const proveedorId = await buscarProveedorPorCuit(db, cuit)
    if (proveedorId == null) return null
    return db.compras_proveedores.findUnique({ where: { id: proveedorId }, select: { id: true, razon_social: true, cuit: true } })
  }

  return {
  listarDocumentos: async ({ db }) => {
    const documentos = await db.compras_documentos.findMany({
      where: { estado: { in: [...ESTADOS_LABORATORIO_IA] } },
      orderBy: { created_at: 'desc' },
      take: MAXIMO_LISTADO,
      select: SELECT_DOCUMENTO,
    })
    return documentos.map(resumen)
  },

  obtenerContexto: async ({ db, id }) => {
    const documentoId = validarDocumentoId(id)
    const documento = await db.compras_documentos.findUnique({ where: { id: documentoId }, select: SELECT_DOCUMENTO })
    if (!documento || !ESTADOS_LABORATORIO_IA.includes(documento.estado)) {
      throw new DocumentosComprasError('Documento no encontrado', 404)
    }
    const datos = objeto(documento.datos_json)
    const proveedorResuelto = await resolverProveedorPorCuit({ db, documento, datos })
    return {
      documento: {
        ...resumen(proveedorResuelto == null ? documento : { ...documento, proveedor: proveedorResuelto }),
        // Procedencia de `proveedor.id`: PERSISTIDO (compras_documentos.proveedor_id) o INFERIDO_POR_CUIT (resolución temporal por CUIT, no guardada); null si no hay proveedor.
        proveedorOrigen: documento.proveedor != null ? 'PERSISTIDO' : (proveedorResuelto != null ? 'INFERIDO_POR_CUIT' : null),
        pdfPaginas: documento.pdf_page_count ?? null,
        pdfSha256: documento.pdf_sha256 ?? null,
        ocr: { fecha: documento.ocr_fecha ?? null, proveedor: documento.ocr_proveedor ?? null, modelo: documento.ocr_modelo ?? null },
      },
      // Sin OCR no hay evidencia ni matching: el laboratorio lo informa, nunca lo reconstruye.
      evidencia: datos == null ? null : construirEvidenciaIntegral(datos).evidenciaDocumental,
      ocrV2: documento.json_schema_version === COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      matching: datos == null ? [] : matchingDe(datos),
    }
  },

  // PDF original del documento, tal como está en el almacenamiento documental de la empresa
  // autenticada (la clave sale de la base de esa empresa; el navegador no aporta rutas ni nombres).
  // Sólo lectura: no se mueve, modifica ni borra. Debe ser un PDF y su sha256 debe coincidir con el
  // registrado al subirlo; si no, la consulta multimodal no se ejecuta.
  leerPdfOriginal: async ({ db, empresaId, id }) => {
    const documentoId = validarDocumentoId(id)
    const documento = await db.compras_documentos.findUnique({
      where: { id: documentoId },
      select: { id: true, estado: true, pdf_storage_key: true, pdf_nombre_original: true, pdf_page_count: true, pdf_sha256: true },
    })
    if (!documento || !ESTADOS_LABORATORIO_IA.includes(documento.estado)) {
      throw new DocumentosComprasError('Documento no encontrado', 404)
    }
    if (typeof documento.pdf_sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(documento.pdf_sha256)) {
      throw pdfNoDisponible('el documento no tiene registrado el hash del PDF')
    }
    let bytes
    try {
      bytes = await leerHasta(await crearStorage().openReadStream({ empresaId, storageKey: documento.pdf_storage_key }), MAXIMO_BYTES_PDF_LABORATORIO)
    } catch (error) {
      if (error instanceof DocumentosComprasError) throw error
      throw pdfNoDisponible(error?.code === 'FILE_NOT_FOUND' ? 'el archivo no existe en el almacenamiento' : 'no se pudo leer del almacenamiento')
    }
    if (bytes.length === 0 || !bytes.subarray(0, CABECERA_PDF.length).equals(CABECERA_PDF)) {
      throw pdfNoDisponible('el archivo almacenado no es un PDF')
    }
    const sha256 = hash('sha256', bytes)
    if (sha256 !== documento.pdf_sha256.toLowerCase()) {
      throw pdfNoDisponible('el archivo almacenado no coincide con el hash registrado')
    }
    return {
      documentoId: documento.id,
      bytes,
      nombre: documento.pdf_nombre_original ?? null,
      sha256,
      paginas: documento.pdf_page_count ?? null,
      tamanoBytes: bytes.length,
    }
  },
  }
}

const laboratorioIaService = crearLaboratorioIaService()
export default laboratorioIaService
