import { VERSION_ENTRADA_LABORATORIO_IA } from './contratoInterpretacionIntegral.js'

// Laboratorio IA — Etapa 2: entrada de la interpretación integral (pura, sin I/O). Separa lo OBSERVADO
// en el documento (evidencia OCR tal como fue leída) de lo CONOCIDO POR SES (artículo asociado a cada
// renglón y sus datos maestros, con su procedencia). Nunca incluye resoluciones ni economía confirmada
// de Review, perfiles o fórmulas aprendidas, precios de costo, impuestos ni utilidades del maestro
// (provienen de compras anteriores), IDs internos del documento ni datos de autenticación. Lo que
// falta queda en null: no se inventa.

const textoONulo = (valor) => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null)
const positivoONulo = (valor) => {
  const numero = Number(valor)
  return valor == null || valor === '' || !Number.isFinite(numero) || numero <= 0 ? null : String(valor)
}
const booleanoONulo = (valor) => (typeof valor === 'boolean' ? valor : null)

// Lista blanca de la ficha de WinDev. Excluye a propósito precio_costo, precio_costo_proveedor,
// utilidades, imp_interno_*, imp_transf_comb, imp_dioxido_carbono y fecha_ultima_compra.
// `incluirCostoReferencia` (por omisión false: el costo NUNCA viaja): sólo la variante experimental PROMPT_8.7 lo activa y agrega el precio de costo
// neto unitario de SES (precio_costo de la ficha viva de WinDev/HFSQL, sin pasar por el caché PostgreSQL) como referencia económica orientativa.
export const maestroDesdeFicha = (ficha, { incluirCostoReferencia = false } = {}) => {
  if (ficha == null || typeof ficha !== 'object') return { procedencia: 'MAESTRO_SES', disponible: false }
  return {
    procedencia: 'MAESTRO_SES',
    disponible: true,
    descripcion: textoONulo(ficha.descripcion),
    rubro: textoONulo(ficha.rubro),
    subrubro: textoONulo(ficha.sub_rubro ?? ficha.subrubro),
    esCombustible: booleanoONulo(ficha.es_combustible),
    alicuotaIva: ficha.alicuota_iva == null || ficha.alicuota_iva === '' || !Number.isFinite(Number(ficha.alicuota_iva))
      ? null
      : String(ficha.alicuota_iva),
    unidadesPorPackVenta: positivoONulo(ficha.pack_cantidad),
    unidadesPorPackCompra: positivoONulo(ficha.pack_compra),
    relacionConProveedor: booleanoONulo(ficha.relacion_existe),
    codigoProveedorEnMaestro: textoONulo(ficha.artic_proveed_id),
    ...(incluirCostoReferencia ? { precioCostoUnitarioReferenciaSes: positivoONulo(ficha.precio_costo) } : {}),
  }
}

// `contexto`: el de laboratorioIaService.obtenerContexto. `matching`: el efectivo que eligió el
// operador ([{ numeroLinea, articuloId | null }], con sus correcciones locales). `fichas`: Map
// articuloId → ficha de WinDev (o null si no se pudo leer).
export const construirEntradaLaboratorioIa = ({ contexto, matching, fichas = new Map(), incluirCostoReferencia = false }) => {
  const { documento, evidencia } = contexto
  const original = new Map(contexto.matching.map((renglon) => [renglon.numeroLinea, renglon]))
  const elegido = new Map(matching.map(({ numeroLinea, articuloId }) => [numeroLinea, articuloId]))
  return {
    version: VERSION_ENTRADA_LABORATORIO_IA,
    observadoEnDocumento: {
      comprobante: {
        tipo: documento.comprobante.categoria,
        letra: documento.comprobante.letra,
        puntoVenta: documento.comprobante.puntoVenta,
        numero: documento.comprobante.numero,
        fechaEmision: documento.comprobante.fechaEmision,
        moneda: documento.comprobante.moneda,
        proveedorImpreso: { razonSocial: documento.proveedor.razonSocialImpresa, cuit: documento.proveedor.cuitImpreso },
      },
      columnas: evidencia.columnas,
      renglones: evidencia.renglones.map((renglon) => ({
        ...renglon,
        codigoImpreso: original.get(renglon.numeroLinea)?.codigoProveedor ?? null,
      })),
      pie: evidencia.pie,
    },
    conocidoPorSes: {
      articulosPorRenglon: evidencia.renglones.map(({ numeroLinea }) => {
        const articuloId = elegido.get(numeroLinea) ?? null
        if (articuloId == null) return { numeroLinea, articuloSesId: null, origenAsociacion: null, maestro: null }
        const resolucion = original.get(numeroLinea)?.resolucionArticulo
        return {
          numeroLinea,
          articuloSesId: articuloId,
          origenAsociacion: resolucion?.articuloId === articuloId ? 'DOCUMENTO' : 'CORRECCION_OPERADOR',
          maestro: maestroDesdeFicha(fichas.get(articuloId), { incluirCostoReferencia }),
        }
      }),
    },
  }
}
