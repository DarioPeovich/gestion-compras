// Laboratorio IA — Etapa 2: factura con la forma de una factura OCR V2 real (columnas BULT, UxB, UND,
// PRECIO, IVA, DTO, IMP INT y TOTAL; el precio impreso incluye el impuesto interno y el IVA se imprime
// por unidad; un concepto de servicios; percepciones en cero), con sus importes y descripciones
// genéricas. `contextoFactura()` tiene la forma de laboratorioIaService.obtenerContexto y
// `respuestaCorrecta()` es una interpretación simulada coherente con el documento. `pdfFactura()` tiene
// la forma de laboratorioIaService.leerPdfOriginal (bytes simulados del PDF original y su hash).

import { createHash } from 'node:crypto'

import { pieImpuestoInterno } from './laboratorioIaPieVigente.mjs'

export const DOCUMENTO_ID = '494518be-e219-4cf8-b7bd-a7c4c2ae442c'

export const PDF_FACTURA = Buffer.from('%PDF-1.4\n% factura de prueba del laboratorio\n%%EOF\n')
export const PDF_FACTURA_SHA256 = createHash('sha256').update(PDF_FACTURA).digest('hex')
export const pdfFactura = () => ({
  documentoId: DOCUMENTO_ID, bytes: Buffer.from(PDF_FACTURA), nombre: 'factura.pdf', sha256: PDF_FACTURA_SHA256, paginas: 1, tamanoBytes: PDF_FACTURA.length,
})

const COLUMNAS = ['Codigo', 'DESCRIPCION', 'BULT', 'UxB', 'UND', 'PRECIO', 'IVA', 'DTO', 'IMP INT', 'TOTAL']
const impreso = (decimal) => {
  if (decimal == null) return null
  const [entero, fraccion = '00'] = decimal.split('.')
  return `$ ${entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${fraccion.padEnd(2, '0')}`
}

// numeroLinea, código, descripción, unidades, precio, IVA unitario, imp. int. unitario, total, artículo SES
export const RENGLONES = [
  [1, '290', 'SERVICIOS LOGISTICOS', '1', '2081.64', '437.14', '0.00', '2518.78', null],
  [2, '10111276', 'CIGARRILLOS A KS 20', '10', '4707.49', '218.58', '3666.62', '49260.76', 7703],
  [3, '10189530', 'CIGARRILLOS B 20', '10', '6132.60', '286.24', '4769.56', '64188.34', 7705],
  [4, '10111348', 'CIGARRILLOS C BOX 20', '10', '5610.06', '261.43', '4365.15', '58714.90', 7693],
  [5, '10136456', 'CIGARRILLOS D RED BOX 20', '20', '3472.40', '159.95', '2710.74', '72647.07', 12629],
  [6, '10200488', 'CIGARRILLOS E CONVERTIBLE KS 20', '10', '3187.38', '146.42', '2490.15', '33338.02', 7706],
]

const PIE = [
  ['SUBTOTAL', '60775.38'], ['Perc.IIBB', '0.00'], ['Perc.IVA', '0.00'], ['Imp. Int.', '207129.67'], ['IVA 21%', '12762.83'], ['TOTAL', '280667.88'],
]

export const contextoFactura = () => ({
  documento: {
    id: DOCUMENTO_ID,
    estado: 'PROCESADO',
    versionOcr: 'compras_documento_v2',
    proveedor: { id: 7, razonSocial: 'Proveedor Local', cuit: '30000000007', razonSocialImpresa: 'DISTRIBUIDORA EJEMPLO S.A.', cuitImpreso: '30000000007' },
    comprobante: { categoria: 'FACTURA', letra: 'A', puntoVenta: 13, numero: 44198, fechaEmision: '2026-06-25', moneda: 'ARS', total: '280667.88' },
    pdfNombreOriginal: 'factura.pdf',
    pdfPaginas: 1,
    pdfSha256: PDF_FACTURA_SHA256,
    ocr: { fecha: null, proveedor: null, modelo: null },
  },
  ocrV2: true,
  evidencia: {
    comprobante: { categoria: 'FACTURA', letra: 'A', fechaEmision: '2026-06-25', moneda: 'ARS' },
    columnas: COLUMNAS.map((encabezadoImpreso, indice) => ({
      ordenColumna: indice + 1, encabezadoImpreso, encabezadoGrupoImpreso: null, columnaEconomica: indice >= 5,
    })),
    renglones: RENGLONES.map(([numeroLinea, codigo, descripcion, unidades, precio, iva, impInt, total]) => ({
      numeroLinea,
      descripcionImpresa: descripcion,
      unidadImpresa: null,
      cantidadImpresa: unidades,
      celdas: [
        [1, codigo, null], [2, descripcion, null], [3, '0', '0'], [4, 'x0', null], [5, unidades, unidades],
        [6, impreso(precio), precio], [7, impreso(iva), iva], [8, null, null], [9, impreso(impInt), impInt], [10, impreso(total), total],
      ].map(([ordenColumna, valorImpreso, valorNumerico]) => ({ ordenColumna, valorImpreso, valorNumerico })),
    })),
    pie: {
      totales: { netoGravado: '60775.38', netoNoGravado: null, exento: null, iva: '12762.83', total: '280667.88' },
      iva: [{ alicuota: '21', baseImponible: '60775.38', importe: '12762.83' }],
      conceptos: [
        { claveConcepto: 'tributosGlobalesExtraidos:0', codigoImpreso: 'Perc.IIBB', descripcionImpresa: null, importe: '0.00' },
        { claveConcepto: 'tributosGlobalesExtraidos:1', codigoImpreso: 'Perc.IVA', descripcionImpresa: null, importe: '0.00' },
        { claveConcepto: 'tributosGlobalesExtraidos:2', codigoImpreso: 'Imp. Int.', descripcionImpresa: null, importe: '207129.67' },
      ],
      apariciones: PIE.map(([etiquetaImpresa, valorNumerico], indice) => ({
        orden: indice + 1, etiquetaImpresa, valorImpreso: impreso(valorNumerico), valorNumerico,
      })),
    },
  },
  matching: RENGLONES.map(([numeroLinea, codigo, descripcion, unidades, , , , , articuloId]) => ({
    numeroLinea,
    tipoLinea: articuloId == null ? 'CONCEPTO' : 'ARTICULO',
    descripcion,
    codigoProveedor: codigo,
    unidad: null,
    cantidad: unidades,
    resolucionArticulo: articuloId == null
      ? { estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null }
      : { estado: 'RESUELTO', articuloId, codigoSes: String(articuloId), descripcionSes: `ARTICULO ${articuloId}`, esCombustible: false, origenMatch: 'SELECCION_OPERADOR' },
  })),
})

export const matchingFactura = () => RENGLONES.map(([numeroLinea, , , , , , , , articuloId]) => ({ numeroLinea, articuloId }))

// Ficha de WinDev completa, con los campos que el laboratorio NO debe enviar a la IA.
export const fichaWinDev = (articuloId) => ({
  articulos_id: articuloId, descripcion: `ARTICULO ${articuloId}`, cod_barras: '779000', cod_auxiliar: '', rubro: 'Minimercado',
  sub_rubro: 'Cigarrillos', rubro_id: 3, sub_rubro_id: 37, es_combustible: false, IvaTiposID: 3, aFIPIvaID: 5, alicuota_iva: 21,
  precio_costo: 999999.99, pack_cantidad: 0, imp_interno_monto: 888888.88, imp_transf_comb: 777777.77, imp_dioxido_carbono: 0,
  imp_interno_tipo: 0, imp_interno_alicuota: 0, utilidad1: 64.5663, utilidad2: 0, utilidad3: 0, utilidad4: 0, utilidad5: 0,
  monedas_id: 1, signo_monetario: '$', flia_precios_id: 0, artic_proveed_id: '10111276', precio_costo_proveedor: 666666.66,
  fecha_ultima_compra: '2026-10-21', pack_compra: 0, relacion_existe: true,
})

const det = (valor, calculo = null) => ({ estado: 'DETERMINADO', valor, calculo })
const noAplica = () => ({ estado: 'NO_APLICA', valor: null, calculo: null })
const redondear2 = (valor) => (Math.round(Number(valor) * 100) / 100).toFixed(2)

// Interpretación coherente: costo = precio impreso − impuesto interno unitario; IVA 21 % del neto.
// Con el pie del contrato anterior (INTEGRAL_1): una sola colección por orden. Representa lo que quedó guardado
// en las ejecuciones históricas; la IA ya no responde con esta forma.
export const respuestaCorrectaAnterior = () => ({
  version: 'LABORATORIO_IA_INTEGRAL_1',
  estado: 'COMPLETA',
  interpretacionGeneral: {
    modalidadFacturacion: 'Precio unitario con impuesto interno incluido; IVA unitario impreso aparte',
    columnas: COLUMNAS.map((_, indice) => ({
      ordenColumna: indice + 1,
      semantica: ['CODIGO', 'DESCRIPCION', 'BULTOS', 'UNIDADES_POR_BULTO', 'UNIDADES', 'PRECIO_UNITARIO', 'IVA_IMPORTE', 'DESCUENTO_PORCENTAJE', 'IMPUESTO_INTERNO', 'TOTAL_LINEA'][indice],
      magnitud: ['TEXTO', 'TEXTO', 'CANTIDAD', 'CANTIDAD', 'CANTIDAD', 'UNITARIO', 'UNITARIO', 'PORCENTAJE', 'UNITARIO', 'TOTAL_LINEA'][indice],
      incluye: indice === 5 ? ['IMPUESTO_INTERNO'] : indice === 9 ? ['IVA', 'IMPUESTO_INTERNO'] : [],
      descripcion: 'sintético',
    })),
    ambiguedades: [],
  },
  renglones: RENGLONES.map(([numeroLinea, , , unidades, precio, , impInt, , articuloId]) => {
    const costo = (Number(precio) - Number(impInt)).toFixed(2)
    const neto = (Number(costo) * Number(unidades)).toFixed(2)
    const impuesto = (Number(impInt) * Number(unidades)).toFixed(2)
    return {
      numeroLinea,
      rol: articuloId == null ? 'CONCEPTO' : 'ARTICULO',
      articuloSesId: articuloId,
      renglonesRelacionados: [],
      semanticaCantidadDocumental: 'UNIDADES',
      cantidadDocumental: det(unidades),
      unidadesPorBulto: noAplica(),
      cantidadSes: det(unidades),
      magnitudPrecioDocumental: 'UNITARIO',
      precioDocumentalIncluye: articuloId == null ? [] : ['IMPUESTO_INTERNO'],
      precioDocumental: det(precio),
      descuentos: [],
      precioCostoUnitarioSes: det(costo, `${precio} - ${impInt}`),
      netoLinea: det(neto, `${unidades} × ${costo}`),
      ivaAlicuota: det('21'),
      ivaImporte: det(redondear2(Number(neto) * 0.21), `${neto} × 21 / 100`),
      impuestoInterno: articuloId == null ? noAplica() : det(impuesto, `${unidades} × ${impInt}`),
      icl: noAplica(),
      idc: noAplica(),
      calculos: [],
      evidencia: [{ ordenColumna: 6, valorImpreso: precio, interpretacion: 'precio unitario con impuesto interno' }],
      discrepanciasConMaestro: [],
      estadoRenglon: 'COMPLETO',
      incertidumbres: [],
    }
  }),
  pie: {
    conceptos: PIE.map(([etiquetaImpresa, importe], indice) => ({
      orden: indice + 1,
      etiquetaImpresa,
      importe,
      clasificacion: ['SUBTOTAL_NETO', 'PERCEPCION', 'PERCEPCION', 'IMPUESTO_INTERNO', 'IVA', 'TOTAL'][indice],
      alicuotaIva: indice === 4 ? '21' : null,
      distribuidoEnRenglones: indice === 3,
      explicacion: 'sintético',
    })),
  },
  conciliacion: {
    sumaNetoRenglones: null, sumaIvaRenglones: null, sumaImpuestoInternoRenglones: null, sumaIclRenglones: null, sumaIdcRenglones: null,
    conceptosGlobalesNoDistribuidos: null, totalCalculado: null, totalDocumental: '280667.88', diferencia: null, explicacion: 'sintético', hipotesis: [],
  },
})

// La misma interpretación con el pie del contrato vigente (INTEGRAL_2).
export const respuestaCorrecta = () => ({
  ...respuestaCorrectaAnterior(),
  version: 'LABORATORIO_IA_INTEGRAL_2',
  pie: pieImpuestoInterno({ subtotal: '60775.38', percIibb: '0.00', percIva: '0.00', impuestoInterno: '207129.67', iva: '12762.83', total: '280667.88' }),
})
