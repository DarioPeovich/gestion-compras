import { crearRevisionDocumentoComprasService } from '../../src/services/revisionDocumentoComprasService.js'
import { CASOS_INTEGRALES } from './interpretacionIntegralFixtures.mjs'

// Verificación SES REAL de la etapa ECONOMIA (interpretarEtapa con una respuesta de IA simulada) sobre el
// caso "precio menos impuesto interno". Base de las pruebas de Review V3 (clasificador y retroalimentación).

export const caso = CASOS_INTEGRALES.precioMenosImpuestoInterno
export const DOC = '55555555-5555-4555-8555-555555555555'

// Base de sólo lectura: toda escritura queda registrada en `escrituras` y falla.
export const crearDb = (datos, maestros) => {
  const escrituras = []
  const escribir = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({ id: DOC, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: new Date('2026-10-22T10:00:00Z') }),
      update: escribir('documento.update'), updateMany: escribir('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null), update: escribir('proveedor.update') },
    compras_articulos_cache: { findMany: async () => maestros },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null, upsert: escribir('mapeoTributario.upsert') },
    compras_interpretacion_economica_proveedor: { findMany: async () => [], create: escribir('regla.create'), upsert: escribir('regla.upsert') },
  }
}
export const COLUMNAS_CONFIRMADAS = [
  { ordenColumna: 1, semantica: 'CANTIDAD', tributo: null },
  { ordenColumna: 2, semantica: 'DESCRIPCION', tributo: null },
  { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA', tributo: null },
  { ordenColumna: 4, semantica: 'TRIBUTO_LINEA', tributo: { destino: 'IMP_INTERNO', magnitud: 'UNITARIO_DOCUMENTAL' } },
  { ordenColumna: 5, semantica: 'NETO_LINEA', tributo: null },
]
export const payloadEconomia = (cantidad = CANTIDAD_CONFIRMADA) => ({
  etapa: 'ECONOMIA', proveedorId: 7, articulos: caso.articulos, clasificacionRenglones: [], columnas: COLUMNAS_CONFIRMADAS, cantidad,
})
export const CANTIDAD_CONFIRMADA = { semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null, lineas: [{ numeroLinea: 1, cantidadSes: '6.000000' }] }
export const col = (ordenColumna, magnitud = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', ordenColumna, magnitud })
export const op = (valor) => ({ tipo: 'OPERADOR', valor })
export const precio = (...tokens) => ({ estado: 'PROPUESTA', tokens })
export const respuestaEconomia = (cambios = {}) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  precioCosto: precio(col(3), op('-'), col(4)),
  impInterno: { estado: 'COLUMNA', ordenColumna: 4, magnitud: 'UNITARIO_DOCUMENTAL' },
  icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  renglonesNoArticulo: [],
  explicacion: 'El precio impreso incluye el impuesto interno.',
  ambiguedades: [],
  ...cambios,
})

export const verificar = async ({ respuesta = respuestaEconomia(), documento, maestros = caso.maestros, cantidad = CANTIDAD_CONFIRMADA } = {}) => {
  const datos = documento ?? await caso.documento()
  const servicio = crearRevisionDocumentoComprasService({
    empresaHabilitadaIA: () => true,
    registrarIA: () => {},
    cargarTiposIva: async () => [{ ivaTiposID: 5, alicuota: '21.00' }],
    interpretacionEtapas: { consultarIA: async () => ({ respuesta: structuredClone(respuesta), metadatos: null }) },
    // Verifica UNA respuesta: camino V2, independiente del entorno del proceso.
    reviewV3EconomiaHabilitado: () => false,
  })
  return servicio.interpretarEtapa({
    db: crearDb(datos, maestros),
    id: DOC,
    payload: payloadEconomia(cantidad),
    empresaId: '603a6243-4c30-469d-a321-0f06fa0dbe7f',
    usuarioId: 'u',
    windevApiUrl: 'http://windev.test/',
  })
}
