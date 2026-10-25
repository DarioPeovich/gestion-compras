// Laboratorio IA — constructores del pie fiscal del contrato vigente (LABORATORIO_IA_INTEGRAL_2): conceptos
// por claveConcepto y apariciones por orden. Datos sintéticos; sin proveedores reales.

export const conceptoPie = (claveConcepto, etiquetaImpresa, importe, clasificacion, tratamiento, extra = {}) => ({
  claveConcepto, etiquetaImpresa, importe, clasificacion, alicuotaIva: null, tratamiento, resumeConceptos: [], explicacion: 'sintético', ...extra,
})

export const aparicionPie = (orden, etiquetaImpresa, importe, clasificacion, tratamiento, claveConcepto = null, extra = {}) => ({
  orden, claveConcepto, etiquetaImpresa, importe, clasificacion, tratamiento, resumeConceptos: [], explicacion: 'sintético', ...extra,
})

export const pieVigente = ({ conceptos, apariciones, informacionAdicional = [] }) => ({ conceptos, apariciones, informacionAdicional })

// Pie con la forma de una factura de impuesto interno distribuido (tres conceptos del OCR y seis apariciones):
// SUBTOTAL, Perc.IIBB, Perc.IVA, Imp. Int., IVA y TOTAL. Cada aparición de un tributo REPRESENTA su concepto.
export const pieImpuestoInterno = ({ subtotal, percIibb, percIva, impuestoInterno, iva, total }) => pieVigente({
  conceptos: [
    conceptoPie('tributosGlobalesExtraidos:0', 'Perc.IIBB', percIibb, 'PERCEPCION', 'CARGO_INDEPENDIENTE'),
    conceptoPie('tributosGlobalesExtraidos:1', 'Perc.IVA', percIva, 'PERCEPCION', 'CARGO_INDEPENDIENTE'),
    conceptoPie('tributosGlobalesExtraidos:2', 'Imp. Int.', impuestoInterno, 'IMPUESTO_INTERNO', 'DISTRIBUIDO_EN_RENGLONES'),
  ],
  apariciones: [
    aparicionPie(1, 'SUBTOTAL', subtotal, 'NETO_GRAVADO', 'DISTRIBUIDO_EN_RENGLONES'),
    aparicionPie(2, 'Perc.IIBB', percIibb, 'PERCEPCION', 'REPRESENTA_CONCEPTO', 'tributosGlobalesExtraidos:0'),
    aparicionPie(3, 'Perc.IVA', percIva, 'PERCEPCION', 'REPRESENTA_CONCEPTO', 'tributosGlobalesExtraidos:1'),
    aparicionPie(4, 'Imp. Int.', impuestoInterno, 'IMPUESTO_INTERNO', 'REPRESENTA_CONCEPTO', 'tributosGlobalesExtraidos:2'),
    aparicionPie(5, 'IVA 21%', iva, 'IVA', 'DISTRIBUIDO_EN_RENGLONES'),
    aparicionPie(6, 'TOTAL', total, 'TOTAL', 'RESUMEN_DE_CONCEPTOS'),
  ],
})
