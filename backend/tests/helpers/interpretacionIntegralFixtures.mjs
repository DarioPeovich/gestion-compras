import { crearDocumentoV2DesdeFixture } from './comprasDocumentoV2Sintetico.mjs'

// Documentos V2 sintéticos con la FORMA de los formatos estudiados en los experimentos integrales
// (precio menos impuesto interno, cantidad por presentación, combustible con ITC/IDC por total de
// línea y descuentos negativos asociados). Son genéricos: no llevan nombres de proveedor.

const decimal = (valor) => (typeof valor === 'string' && /^-?\d+(?:\.\d+)?$/.test(valor) ? valor : null)
const celdas = (valores, ordenes) => ordenes.map((orden) => ({
  ordenColumna: orden,
  valorObservado: valores[orden] ?? null,
  valorDecimal: decimal(valores[orden] ?? null),
}))

export const construirDocumentoIntegral = async ({
  columnas, lineas, neto, iva, total, tributosGlobales = [], apariciones = [],
}) => {
  const datos = await crearDocumentoV2DesdeFixture()
  const economicas = columnas.filter((columna) => columna.economica)
  datos.estructuraColumnasDetalle = columnas.map((columna) => ({
    ordenColumna: columna.orden, encabezadoObservado: columna.encabezado, semantica: columna.semanticaOcr ?? null,
  }))
  datos.estructuraColumnasEconomicas = economicas.map((columna) => ({
    ordenColumna: columna.orden,
    encabezadoGrupoObservado: null,
    encabezadoObservado: columna.encabezado,
    semantica: columna.semanticaOcr ?? null,
    clasificacionSemantica: 'DIRECTA',
    fundamento: null,
  }))
  datos.lineas = lineas.map((linea) => ({
    numeroLinea: linea.numeroLinea,
    tipoLinea: linea.tipo,
    extraido: {
      codigoProveedor: null,
      descripcion: linea.descripcion,
      unidad: null,
      cantidad: linea.cantidad ?? null,
      precioUnitarioLista: null,
      descuentoPorcentaje: null,
      descuentoImporte: null,
      precioUnitarioFinal: null,
      netoLinea: linea.neto ?? null,
      importeTotalLinea: null,
      ivaAlicuota: '21.00',
      ivaImporte: null,
      tributosExtraidos: [],
      valoresEconomicosObservados: celdas(linea.celdas, economicas.map((columna) => columna.orden)),
      valoresColumnasDetalleObservados: celdas(linea.celdas, columnas.map((columna) => columna.orden)),
    },
    resolucionArticulo: {
      estado: linea.tipo === 'CONCEPTO' ? 'NO_APLICA' : 'PENDIENTE',
      articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
    },
  }))
  datos.ivaExtraido = [{ alicuota: '21.00', baseImponible: neto, importe: iva }]
  datos.tributosGlobalesExtraidos = tributosGlobales
  datos.totalesExtraidos = {
    netoGravado: neto, netoNoGravado: null, exento: null, iva, tributosTotalesExtraidos: [], total,
  }
  datos.conceptosPieObservados = apariciones.map(([orden, etiquetaObservada, valor, semantica = null]) => ({
    orden, etiquetaObservada, valorObservado: valor, valorDecimal: decimal(valor), semantica,
  }))
  datos.verificacionDocumental = { confirmada: true }
  return datos
}

const columna = (orden, encabezado, economica = false, semanticaOcr = null) => ({ orden, encabezado, economica, semanticaOcr })
const col = (ordenColumna, magnitud) => ({ tipo: 'COLUMNA', ordenColumna, magnitud })
const op = (valor) => ({ tipo: 'OPERADOR', valor })
const maestro = { estado: 'MAESTRO_SES', ordenColumna: null, magnitud: null }
const tributoColumna = (ordenColumna, magnitud) => ({ estado: 'COLUMNA', ordenColumna, magnitud })
const respuestaBase = (partes) => ({
  estado: 'RESUELTO',
  requiereOperador: false,
  ambiguedades: [],
  controles: [],
  pie: { conceptos: [], apariciones: [] },
  ...partes,
})
const articuloLocal = (numeroLinea, articuloId, extra = {}) => ({
  numeroLinea, articuloId, esCombustible: false, packVenta: '1.000000', unidadesPorPresentacion: null, ...extra,
})
const maestroCache = (id, extra = {}) => ({
  hfsql_articulos_id: id, imp_interno_monto: '0.000000', imp_transf_comb: null, imp_dioxido_carbono: null,
  alicuota_iva: '21.00', extra: { es_combustible: false }, ...extra,
})

export const CASOS_INTEGRALES = {
  // PRECIO incluye el impuesto interno; además el pie repite la etiqueta SUBTOTAL y trae una percepción.
  precioMenosImpuestoInterno: {
    documento: () => construirDocumentoIntegral({
      columnas: [
        columna(1, 'CANT', false, 'CANTIDAD'), columna(2, 'DESCRIPCION', false, 'DESCRIPCION'),
        columna(3, 'PRECIO', true, 'PRECIO_UNITARIO_LISTA'), columna(4, 'IMP INT', true, 'TRIBUTO_LINEA'),
        columna(5, 'IMPORTE', true, 'NETO_LINEA'),
      ],
      lineas: [{
        numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto A', cantidad: '6', neto: '6000.00',
        celdas: { 1: '6', 2: 'Producto A', 3: '1200.00', 4: '200.00', 5: '6000.00' },
      }],
      neto: '6000.00', iva: '1260.00', total: '8580.00',
      tributosGlobales: [{ codigoObservado: 'PERC IIBB', descripcionObservada: null, baseImponible: null, alicuota: null, importe: '120.00' }],
      apariciones: [
        [1, 'SUBTOTAL', '6000.00'], [2, 'SUBTOTAL', '1200.00'], [3, 'IVA 21%', '1260.00', 'IVA_TOTAL'],
        [4, 'PERC IIBB', '120.00'], [5, 'TOTAL', '8580.00', 'TOTAL_COMPROBANTE'],
      ],
    }),
    respuesta: () => respuestaBase({
      columnas: [
        { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'DESCRIPCION' },
        { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA' }, { ordenColumna: 4, semantica: 'TRIBUTO_LINEA' },
        { ordenColumna: 5, semantica: 'NETO_LINEA' },
      ],
      cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
      renglones: [{ numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null }],
      reglas: {
        precioCosto: { estado: 'PROPUESTA', tokens: [col(3, 'UNITARIO_DOCUMENTAL'), op('-'), col(4, 'UNITARIO_DOCUMENTAL')] },
        impInterno: tributoColumna(4, 'UNITARIO_DOCUMENTAL'), icl: maestro, idc: maestro,
      },
      pie: {
        conceptos: [{ claveConcepto: 'tributosGlobalesExtraidos:0', clasificacion: 'TRIBUTO', conceptoEstructural: null }],
        apariciones: [
          { orden: 1, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO', claveConcepto: null },
          { orden: 2, clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null, claveConcepto: null },
          { orden: 3, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'IVA_TOTAL', claveConcepto: 'ESTRUCTURAL:IVA_TOTAL' },
          { orden: 4, clasificacion: 'TRIBUTO', conceptoEstructural: null, claveConcepto: 'tributosGlobalesExtraidos:0' },
          { orden: 5, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE', claveConcepto: null },
        ],
      },
      controles: [
        { descripcion: 'neto = 6 × (1200 − 200)', valor: '6000.00' },
        { descripcion: 'precio de costo unitario', valor: '1000.00' },
      ],
    }),
    articulos: [articuloLocal(1, 101)],
    maestros: [maestroCache(101)],
    mapeosTributarios: [{ tributo_logico: 'C_PERC_IIBB', tributos_subtabla_id: 6, tributos_roles_id: 2 }],
  },

  // Cantidad impresa en presentaciones (columna UxB) y precio por unidad SES.
  cantidadPorPresentacion: {
    documento: () => construirDocumentoIntegral({
      columnas: [
        columna(1, 'Cantidad', false, 'CANTIDAD'), columna(2, 'UxB'), columna(3, 'Descripción', false, 'DESCRIPCION'),
        columna(4, 'Pr. Unit.', true, 'PRECIO_UNITARIO_LISTA'), columna(5, 'Imp. Int.', true, 'TRIBUTO_LINEA'),
        columna(6, 'Importe', true, 'NETO_LINEA'),
      ],
      lineas: [
        {
          numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto B1', cantidad: '1', neto: '27271.90',
          celdas: { 1: '1', 2: '10', 3: 'Producto B1', 4: '2727.19', 5: '0.00', 6: '27271.90' },
        },
        {
          numeroLinea: 2, tipo: 'ARTICULO', descripcion: 'Producto B2', cantidad: '2', neto: '10907.04',
          celdas: { 1: '2', 2: '12', 3: 'Producto B2', 4: '454.46', 5: '0.00', 6: '10907.04' },
        },
      ],
      neto: '38178.94', iva: '8017.58', total: '46196.52',
    }),
    respuesta: () => respuestaBase({
      columnas: [
        { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'UNIDADES_POR_PRESENTACION' },
        { ordenColumna: 3, semantica: 'DESCRIPCION' }, { ordenColumna: 4, semantica: 'PRECIO_UNITARIO_LISTA' },
        { ordenColumna: 5, semantica: 'TRIBUTO_LINEA' }, { ordenColumna: 6, semantica: 'NETO_LINEA' },
      ],
      cantidad: { semantica: 'PRESENTACION', ordenColumnaUnidadesPorPresentacion: 2 },
      renglones: [
        { numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null },
        { numeroLinea: 2, rol: 'ARTICULO', articuloAsociado: null },
      ],
      reglas: {
        precioCosto: { estado: 'PROPUESTA', tokens: [col(4, 'UNITARIO_SES')] },
        impInterno: tributoColumna(5, 'UNITARIO_SES'), icl: maestro, idc: maestro,
      },
      controles: [{ descripcion: 'cantidad SES renglón 2', valor: '24' }],
    }),
    articulos: [articuloLocal(1, 102), articuloLocal(2, 103)],
    maestros: [maestroCache(102), maestroCache(103)],
    mapeosTributarios: [],
  },

  // Combustible: ITC e IDC impresos como total del renglón.
  combustibleTotalLinea: {
    documento: () => construirDocumentoIntegral({
      columnas: [
        columna(1, 'DESCRIPCIÓN', false, 'DESCRIPCION'), columna(2, 'CANT/UNI', false, 'CANTIDAD'),
        columna(3, 'PRECIO/UNI', true, 'PRECIO_UNITARIO_LISTA'), columna(4, 'IMPORTE', true, 'NETO_LINEA'),
        columna(5, '%IVA', true, 'IVA_ALICUOTA'), columna(6, 'IVA', true, 'IVA_IMPORTE'),
        columna(7, 'ITC', true, 'TRIBUTO_LINEA'), columna(8, 'IDC', true, 'TRIBUTO_LINEA'),
      ],
      lineas: [{
        numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Combustible C', cantidad: '1000', neto: '1500.00',
        celdas: { 1: 'Combustible C', 2: '1000', 3: '1.500', 4: '1500.00', 5: '21.00', 6: '315.00', 7: '300.00', 8: '50.00' },
      }],
      neto: '1500.00', iva: '315.00', total: '2165.00',
    }),
    respuesta: () => respuestaBase({
      columnas: [
        { ordenColumna: 1, semantica: 'DESCRIPCION' }, { ordenColumna: 2, semantica: 'CANTIDAD' },
        { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA' }, { ordenColumna: 4, semantica: 'NETO_LINEA' },
        { ordenColumna: 5, semantica: 'IVA_ALICUOTA' }, { ordenColumna: 6, semantica: 'IVA_IMPORTE' },
        { ordenColumna: 7, semantica: 'TRIBUTO_LINEA' }, { ordenColumna: 8, semantica: 'TRIBUTO_LINEA' },
      ],
      cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
      renglones: [{ numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null }],
      reglas: {
        precioCosto: { estado: 'PROPUESTA', tokens: [col(3, 'UNITARIO_DOCUMENTAL')] },
        impInterno: maestro, icl: tributoColumna(7, 'TOTAL_LINEA'), idc: tributoColumna(8, 'TOTAL_LINEA'),
      },
      controles: [{ descripcion: 'ITC por litro', valor: '0.30' }],
    }),
    articulos: [articuloLocal(1, 104, { esCombustible: true })],
    maestros: [maestroCache(104, { imp_transf_comb: '0.100000', imp_dioxido_carbono: '0.010000', extra: { es_combustible: true } })],
    mapeosTributarios: [],
  },

  // Descuentos negativos impresos como renglones propios, asociados a su artículo.
  descuentosAsociados: {
    documento: () => construirDocumentoIntegral({
      columnas: [
        columna(1, 'Cant', false, 'CANTIDAD'), columna(2, 'Descripción', false, 'DESCRIPCION'),
        columna(3, 'P.Unit', true, 'PRECIO_UNITARIO_LISTA'), columna(4, 'Importe', true, 'NETO_LINEA'),
      ],
      lineas: [
        { numeroLinea: 1, tipo: 'ARTICULO', descripcion: 'Producto D1', cantidad: '6', neto: '7376.34', celdas: { 1: '6', 2: 'Producto D1', 3: '1229.39', 4: '7376.34' } },
        { numeroLinea: 2, tipo: 'CONCEPTO', descripcion: 'Bonificación', neto: '-1069.56', celdas: { 2: 'Bonificación', 4: '-1069.56' } },
        { numeroLinea: 3, tipo: 'ARTICULO', descripcion: 'Producto D2', cantidad: '36', neto: '22916.16', celdas: { 1: '36', 2: 'Producto D2', 3: '636.56', 4: '22916.16' } },
        { numeroLinea: 4, tipo: 'CONCEPTO', descripcion: 'Bonificación', neto: '-2979.00', celdas: { 2: 'Bonificación', 4: '-2979.00' } },
      ],
      neto: '26243.94', iva: '5511.23', total: '31755.17',
    }),
    respuesta: () => respuestaBase({
      columnas: [
        { ordenColumna: 1, semantica: 'CANTIDAD' }, { ordenColumna: 2, semantica: 'DESCRIPCION' },
        { ordenColumna: 3, semantica: 'PRECIO_UNITARIO_LISTA' }, { ordenColumna: 4, semantica: 'NETO_LINEA' },
      ],
      cantidad: { semantica: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null },
      renglones: [
        { numeroLinea: 1, rol: 'ARTICULO', articuloAsociado: null },
        { numeroLinea: 2, rol: 'DESCUENTO_COMERCIAL', articuloAsociado: 1 },
        { numeroLinea: 3, rol: 'ARTICULO', articuloAsociado: null },
        { numeroLinea: 4, rol: 'DESCUENTO_COMERCIAL', articuloAsociado: 3 },
      ],
      reglas: {
        precioCosto: {
          estado: 'PROPUESTA',
          tokens: [col(4, 'TOTAL_LINEA'), op('-'), { tipo: 'DESCUENTO_ASOCIADO', magnitud: 'TOTAL_LINEA' }],
        },
        impInterno: maestro, icl: maestro, idc: maestro,
      },
      controles: [{ descripcion: 'neto renglón 1', valor: '6306.7799' }],
    }),
    articulos: [articuloLocal(1, 105), articuloLocal(3, 106)],
    maestros: [maestroCache(105), maestroCache(106)],
    mapeosTributarios: [],
  },
}
