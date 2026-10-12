import { construirDocumentoIntegral } from './interpretacionIntegralFixtures.mjs'

// Fixtures genéricos de una propuesta integral PARCIAL corregible: cinco tributos del pie en tres
// identidades portables (C_TX_A, C_TX_B, C_TX_C), un concepto que la IA clasifica como un
// estructural ya informado (repite el IVA) y una aparición vinculada a un tributo.
// 10 × 100 = 1000 de neto, IVA 210, tributos del pie 19 y total 1229.

export const DOC_REVERIFICACION = '44444444-4444-4444-8444-444444444444'
export const ACTUALIZADO_REVERIFICACION = new Date('2026-10-11T10:00:00.000Z')
export const MAESTROS_REVERIFICACION = [{
  hfsql_articulos_id: 301, imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
  alicuota_iva: '21.00', extra: { es_combustible: false },
}]
export const claveConceptoPie = (indice) => `tributosGlobalesExtraidos:${indice}`

export const documentoReverificacion = () => construirDocumentoIntegral({
  columnas: [
    { orden: 1, encabezado: 'COL A', economica: false, semanticaOcr: 'CANTIDAD' },
    { orden: 2, encabezado: 'COL B', economica: false, semanticaOcr: 'DESCRIPCION' },
    { orden: 3, encabezado: 'COL C', economica: true, semanticaOcr: 'PRECIO_UNITARIO_FINAL' },
    { orden: 4, encabezado: 'COL D', economica: true, semanticaOcr: 'NETO_LINEA' },
  ],
  lineas: [{ numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto R', cantidad: '10', neto: '1000.00', celdas: { 1: '10', 2: 'Producto R', 3: '100.00', 4: '1000.00' } }],
  neto: '1000.00', iva: '210.00', total: '1229.00',
  tributosGlobales: [
    ['TX A', '5.00'], ['TX A', '5.00'], ['TX B', '3.00'], ['TX B', '2.00'], ['TX C', '4.00'], ['IMP V', '210.00'],
  ].map(([codigoObservado, importe]) => ({ codigoObservado, descripcionObservada: null, baseImponible: null, alicuota: null, importe })),
  apariciones: [[1, 'NETO', '1000.00', 'NETO_GRAVADO'], [2, 'IVA', '210.00', 'IVA_TOTAL'], [3, 'TX C', '4.00'], [4, 'TOTAL', '1229.00', 'TOTAL_COMPROBANTE']],
})

export const respuestaReverificacion = () => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  ambiguedades: [],
  controles: [{ descripcion: 'cálculo propio de la IA: 987654.32', valor: '987654.32' }],
  columnas: [
    { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'DESCRIPCION' },
    { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_FINAL' }, { ordenColumna: 4, semantica: 'NETO_LINEA' },
  ],
  cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
  renglones: [{ numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null }],
  reglas: {
    precioCosto: { estado: 'PROPUESTA', tokens: [{ tipo: 'COLUMNA', ordenColumna: 3, magnitud: 'UNITARIO_DOCUMENTAL' }] },
    impInterno: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    icl: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
    idc: { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null },
  },
  pie: {
    conceptos: [
      ...[0, 1, 2, 3, 4].map((indice) => ({ claveConcepto: claveConceptoPie(indice), clasificacion: 'TRIBUTO', conceptoEstructural: null })),
      { claveConcepto: claveConceptoPie(5), clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL' },
    ],
    apariciones: [
      { orden: 1, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: null },
      { orden: 2, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: null },
      { orden: 3, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: claveConceptoPie(4) },
      { orden: 4, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: null },
    ],
  },
})

// Base de sólo lectura: cualquier escritura se registra y falla.
export const crearDbReverificacion = (datos, { actualizado = ACTUALIZADO_REVERIFICACION } = {}) => {
  const escrituras = []
  const escribir = (nombre) => async () => { escrituras.push(nombre); throw new Error(`escritura ${nombre}`) }
  return {
    escrituras,
    compras_documentos: {
      findUnique: async () => ({ id: DOC_REVERIFICACION, estado: 'PENDIENTE', datos_json: structuredClone(datos), json_schema_version: 'compras_documento_v2', updated_at: actualizado }),
      update: escribir('documento.update'), updateMany: escribir('documento.updateMany'),
    },
    compras_proveedores: { findFirst: async ({ where }) => (where.id === 7 ? { id: 7 } : null) },
    compras_articulos_cache: { findMany: async () => MAESTROS_REVERIFICACION },
    compras_tributos_mapeo_proveedor: { findFirst: async () => null, upsert: escribir('mapeoTributario.upsert') },
    compras_interpretacion_economica_proveedor: { findMany: async () => [], create: escribir('regla.create') },
  }
}
