import { COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION } from '../schemas/comprasDocumentoV2.schema.js'
import { DocumentosComprasError, validarDocumentoId } from './documentosComprasService.js'
import { construirEvidenciaIntegral } from './interpretacionIntegralFacturaService.js'

// Laboratorio IA (Etapa 1): contexto documental y matching de artículos SES de una factura, para
// revisar lo que más adelante recibiría una interpretación integral con IA. SÓLO LECTURA: únicamente
// findMany/findUnique sobre compras_documentos (con su proveedor local), en la base de la empresa
// autenticada. No sincroniza, no confirma, no aprende, no llama a la IA ni ejecuta OCR, y no exige
// estado PENDIENTE (a diferencia de GET /revision). No expone precios de costo históricos.

export const ESTADOS_LABORATORIO_IA = Object.freeze(['PENDIENTE', 'PROCESADO'])
const MAXIMO_LISTADO = 200

const SELECT_DOCUMENTO = {
  id: true,
  estado: true,
  pdf_nombre_original: true,
  pdf_page_count: true,
  json_schema_version: true,
  datos_json: true,
  ocr_fecha: true,
  ocr_proveedor: true,
  ocr_modelo: true,
  created_at: true,
  procesado_at: true,
  proveedor: { select: { id: true, razon_social: true, cuit: true } },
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

export const crearLaboratorioIaService = () => ({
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
    return {
      documento: {
        ...resumen(documento),
        pdfPaginas: documento.pdf_page_count ?? null,
        ocr: { fecha: documento.ocr_fecha ?? null, proveedor: documento.ocr_proveedor ?? null, modelo: documento.ocr_modelo ?? null },
      },
      // Sin OCR no hay evidencia ni matching: el laboratorio lo informa, nunca lo reconstruye.
      evidencia: datos == null ? null : construirEvidenciaIntegral(datos).evidenciaDocumental,
      ocrV2: documento.json_schema_version === COMPRAS_DOCUMENTO_V2_SCHEMA_VERSION,
      matching: datos == null ? [] : matchingDe(datos),
    }
  },
})

const laboratorioIaService = crearLaboratorioIaService()
export default laboratorioIaService
