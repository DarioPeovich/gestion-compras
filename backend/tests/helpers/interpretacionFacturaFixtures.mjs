// Fixtures genéricos (sin proveedores reales) para los contratos de interpretación de Factura.

export const CUIT_A = '30111111118'
export const CUIT_B = '30222222229'

const col = (encabezado, requerida, semantica) => ({ encabezado, requerida, semantica })
const COL = (encabezado, magnitudValor = 'UNITARIO_DOCUMENTAL') => ({ tipo: 'COLUMNA', encabezado, magnitudValor })
const OP = (valor) => ({ tipo: 'OPERADOR', valor })

export const COLUMNAS_BASE = [
  col('CODIGO', false, 'CODIGO'),
  col('DESCRIPCION', true, 'DESCRIPCION'),
  col('CANT', true, 'CANTIDAD'),
  col('PRECIO UNIT', true, 'PRECIO_UNITARIO_LISTA'),
  col('DESC %', false, 'DESCUENTO_PORCENTAJE'),
  col('IMP INT', false, 'TRIBUTO_LINEA'),
  col('ICL', false, 'TRIBUTO_LINEA'),
  col('IDC', false, 'TRIBUTO_LINEA'),
  col('UXB', false, 'UNIDADES_POR_PRESENTACION'),
  col('IMPORTE', true, 'NETO_LINEA'),
]

// Perfil base: PRECIO_COSTO = precio unitario − impuesto interno, con ICL/IDC por línea.
export const crearPerfil = (cambios = {}) => ({
  version: 1,
  categoria: 'FACTURA',
  proveedor: { cuit: CUIT_A },
  columnas: structuredClone(COLUMNAS_BASE),
  cantidad: { semantica: 'UNIDADES', columnaUnidadesPorPresentacion: null },
  reglas: {
    PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('PRECIO UNIT'), OP('-'), COL('IMP INT')] },
    IMP_INTERNO: { version: 1, tipo: 'COLUMNA', encabezado: 'IMP INT', magnitud: 'UNITARIO_DOCUMENTAL' },
    ICL: { version: 1, tipo: 'COLUMNA', encabezado: 'ICL', magnitud: 'TOTAL_LINEA' },
    IDC: { version: 1, tipo: 'COLUMNA', encabezado: 'IDC', magnitud: 'TOTAL_LINEA' },
  },
  asociacionRenglones: { estrategia: 'NINGUNA' },
  pie: {
    conceptos: [
      { etiqueta: 'SUBTOTAL NETO', requerido: true, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'NETO_GRAVADO' },
      { etiqueta: 'TOTAL', requerido: true, clasificacion: 'ESTRUCTURAL', conceptoEstructural: 'TOTAL_COMPROBANTE' },
      { etiqueta: 'PERCEPCION IIBB', requerido: false, clasificacion: 'TRIBUTO', tributoLogico: 'PERCEPCION_IIBB' },
      { etiqueta: 'RESUMEN IMPUESTOS', requerido: false, clasificacion: 'INFORMACION_ADICIONAL' },
    ],
  },
  ...cambios,
})

// Total de línea: el precio de costo sale del importe neto de la línea.
export const crearPerfilTotalLinea = () => crearPerfil({
  reglas: { PRECIO_COSTO: { version: 1, tipo: 'EXPRESION', tokens: [COL('IMPORTE', 'TOTAL_LINEA')] } },
})

// Descuento en columna porcentual.
export const crearPerfilDescuentoEnColumna = () => crearPerfil({
  reglas: {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [
        COL('PRECIO UNIT'), OP('-'), COL('PRECIO UNIT'), OP('*'),
        { tipo: 'COLUMNA_ESCALAR', encabezado: 'DESC %' }, OP('/'), { tipo: 'CONSTANTE', valor: '100' },
      ],
    },
  },
})

// Descuentos en renglones separados: la regla canónica referencia la columna sintética del evaluador.
export const crearPerfilDescuentoEnRenglones = () => crearPerfil({
  reglas: {
    PRECIO_COSTO: {
      version: 1,
      tipo: 'EXPRESION',
      tokens: [COL('IMPORTE', 'TOTAL_LINEA'), OP('-'), COL('Descuento comercial asociado', 'TOTAL_LINEA')],
    },
  },
  asociacionRenglones: { estrategia: 'DESCUENTO_NEGATIVO_ASOCIADO' },
})

export const crearPerfilPresentacion = () => crearPerfil({
  cantidad: { semantica: 'PRESENTACION', columnaUnidadesPorPresentacion: 'UXB' },
})

// Documento V2 mínimo con lo que consumen firma, compatibilidad y proyección.
// `encabezados` son los observados (pueden diferir en mayúsculas, tildes y espacios).
export const ENCABEZADOS_OBSERVADOS_BASE = [
  'Código', 'Descripción', 'Cant', 'Precio  Unit', 'Desc %', 'Imp Int', 'ICL', 'IDC', 'UXB', 'Importe',
]
// Cada concepto observado del pie es [etiqueta, importe] (importe null = etiqueta sin importe).
export const PIE_OBSERVADO_BASE = [['Subtotal neto', '98765.43'], ['Percepción IIBB', '1234.56'], ['Total', '99999.99']]
export const TOTALES_BASE = {
  netoGravado: '98765.43', netoNoGravado: null, exento: null, iva: null, total: '99999.99',
  tributosTotalesExtraidos: [],
}
export const TRIBUTOS_GLOBALES_BASE = [{ codigoObservado: null, descripcionObservada: 'Percepción IIBB', importe: '1234.56' }]

// Renglón: tipo ARTICULO/CONCEPTO, cantidad y neto documentales, alícuota y celdas por encabezado.
export const articulo = (cantidad = '6', neto = '600.00', celdas = {}) => ({ tipo: 'ARTICULO', cantidad, neto, celdas })
export const concepto = (neto, celdas = {}) => ({ tipo: 'CONCEPTO', cantidad: null, neto, celdas })

export const crearDocumento = ({
  cuit = CUIT_A,
  categoria = 'FACTURA',
  letra = 'A',
  codigoSesResuelto = 'FacCmp_A',
  encabezados = ENCABEZADOS_OBSERVADOS_BASE,
  pie = PIE_OBSERVADO_BASE,
  totales = TOTALES_BASE,
  tributosGlobales = TRIBUTOS_GLOBALES_BASE,
  importes = null,
  renglones = null,
  numeroComprobante = 1,
} = {}) => {
  const especificacion = renglones
    ?? (importes ?? [100, 250]).map((importe, indice) => articulo(String(indice + 1), String(importe)))
  return {
    schemaVersion: 'compras_documento_v2',
    tipoDocumento: { categoriaExtraida: categoria, letraExtraida: letra, codigoSesResuelto, estadoResolucion: 'RESUELTO' },
    proveedorExtraido: { cuit, razonSocial: 'Proveedor Generico SA', cuitObservado: null },
    proveedorResuelto: { estado: 'RESUELTO', proveedorId: 501 },
    encabezado: { puntoVenta: 1, numero: numeroComprobante },
    estructuraColumnasDetalle: encabezados.map((encabezadoObservado, indice) => ({
      ordenColumna: indice + 1, encabezadoObservado, semantica: null,
    })),
    estructuraColumnasEconomicas: [],
    conceptosPieObservados: pie.map(([etiquetaObservada, valorDecimal], indice) => ({
      orden: indice + 1, etiquetaObservada, valorObservado: valorDecimal, valorDecimal, semantica: null,
    })),
    totalesExtraidos: structuredClone(totales),
    tributosGlobalesExtraidos: structuredClone(tributosGlobales),
    ivaExtraido: [],
    lineas: especificacion.map((renglon, indice) => ({
      numeroLinea: indice + 1,
      tipoLinea: renglon.tipo,
      extraido: {
        cantidad: renglon.cantidad,
        netoLinea: renglon.neto,
        ivaAlicuota: renglon.alicuota ?? '21.00',
        valoresColumnasDetalleObservados: encabezados.map((encabezado, orden) => {
          const valor = renglon.celdas[encabezado] ?? null
          return { ordenColumna: orden + 1, valorObservado: valor, valorDecimal: valor }
        }),
      },
    })),
  }
}

// Descuento negativo en el renglón que sigue a su artículo (relación estructural demostrable).
export const crearPerfilDescuentoSigueArticulo = () => {
  const perfil = crearPerfilDescuentoEnRenglones()
  perfil.asociacionRenglones = { estrategia: 'DESCUENTO_NEGATIVO_SIGUE_A_ARTICULO' }
  return perfil
}

// ── Documento con revisión confirmada según los contratos persistidos actuales ──
export const resolucionArticuloResuelta = (articuloId) => ({
  estado: 'RESUELTO', articuloId, codigoSes: `SES${articuloId}`, descripcionSes: 'Articulo SES', esCombustible: false,
  origenMatch: 'SELECCION_OPERADOR',
})
export const resolucionArticuloNoAplica = () => ({
  estado: 'NO_APLICA', articuloId: null, codigoSes: null, descripcionSes: null, esCombustible: null, origenMatch: null,
})
export const cantidadConfirmada = (valor = '6.000000') => ({
  estado: 'CONFIRMADA', cantidadSesPropuesta: valor, cantidadSesConfirmada: valor, origen: 'EVALUADOR', motivo: null,
})
export const economiaArticuloConfirmada = () => ({
  precioCosto: {
    estado: 'CONFIRMADA', motivo: null, origen: 'REGLA_PROVEEDOR', valorUnitarioDocumental: '100.000000',
    valorUnitarioSesPropuesto: '100.000000', valorUnitarioSesConfirmado: '100.000000',
  },
  ajustePrecisionNeto: {
    estado: 'CONFIRMADA', motivo: null, origen: 'EVALUADOR', netoDocumental: '600.000000',
    valorPropuesto: '0.000000', valorConfirmado: '0.000000',
  },
  impInterno: {
    estado: 'CONFIRMADA', motivo: null, origen: 'MAESTRO_SES', valorDocumental: null, magnitudDocumental: null,
    valorUnitarioSesPropuesto: '0.000000', valorUnitarioSesConfirmado: '0.000000',
  },
})
export const economiaConceptoConfirmada = () => ({
  precioCosto: {
    estado: 'CONFIRMADA', motivo: null, origen: 'EVIDENCIA_DOCUMENTAL', valorUnitarioDocumental: '50.000000',
    valorUnitarioSesPropuesto: '50.000000', valorUnitarioSesConfirmado: '50.000000',
  },
  ajustePrecisionNeto: {
    estado: 'CONFIRMADA', motivo: null, origen: 'EVALUADOR', netoDocumental: '50.000000',
    valorPropuesto: '0.000000', valorConfirmado: '0.000000',
  },
  iva: {
    estado: 'CONFIRMADA', motivo: null, origen: 'EVIDENCIA_DOCUMENTAL', importeDocumental: '10.500000',
    alicuotaPropuesta: '21.000000', alicuotaConfirmada: '21.000000', ivaTipoIdConfirmado: 5,
  },
})
export const RESOLUCIONES_PIE_BASE = [
  { claveConcepto: 'ESTRUCTURAL:NETO_GRAVADO', conceptoEstructural: 'NETO_GRAVADO', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null },
  { claveConcepto: 'ESTRUCTURAL:TOTAL_COMPROBANTE', conceptoEstructural: 'TOTAL_COMPROBANTE', tipoResolucion: 'ESTRUCTURAL', tributoSesId: null },
  { claveConcepto: 'tributosGlobalesExtraidos:0', conceptoEstructural: null, tipoResolucion: 'TRIBUTO_SES', tributoSesId: 31, tributosRolesID: 7 },
]

// Confirma un documento del fixture: tipo y proveedor resueltos, artículos, cantidades y
// economía confirmadas, conceptos NO_APLICA (con economía si la requieren), pie resuelto y, salvo
// `pieObservado: null` (documento histórico), el contrato del pie observado.
export const confirmarDocumento = (datos, {
  reglasDocumentales = null, agrupaciones = null, pieObservado = VINCULOS_PIE_BASE,
} = {}) => {
  const copia = structuredClone(datos)
  copia.tipoDocumento.estadoResolucion = 'RESUELTO'
  copia.proveedorResuelto = { estado: 'RESUELTO', proveedorId: 501 }
  copia.resolucionCantidadDocumento = { version: 2, semanticaCantidad: 'UNIDADES', ordenColumnaUnidadesPorPresentacion: null }
  const absorbidos = new Set((agrupaciones?.grupos ?? []).flatMap((g) => g.renglonesAbsorbidos.map((r) => r.numeroLinea)))
  copia.lineas = copia.lineas.map((linea) => {
    if (linea.tipoLinea === 'ARTICULO') {
      return {
        ...linea,
        resolucionArticulo: resolucionArticuloResuelta(100 + linea.numeroLinea),
        resolucionCantidad: cantidadConfirmada(),
        resolucionEconomica: economiaArticuloConfirmada(),
      }
    }
    const requiereEconomia = !absorbidos.has(linea.numeroLinea)
    return {
      ...linea,
      resolucionArticulo: resolucionArticuloNoAplica(),
      ...(requiereEconomia ? { resolucionEconomica: economiaConceptoConfirmada() } : {}),
    }
  })
  copia.resolucionesPieFactura = structuredClone(RESOLUCIONES_PIE_BASE)
  if (agrupaciones) copia.interpretacionDescuentosConfirmada = structuredClone(agrupaciones)
  if (reglasDocumentales) copia.interpretacionEconomicaConfirmada = { version: 2, reglas: reglasDocumentales }
  return pieObservado == null ? copia : confirmarPieObservado(copia, pieObservado)
}

// Semánticas confirmadas por encabezado observado (Paso 2 de Review) para el documento base.
export const SEMANTICAS_OBSERVADAS_BASE = {
  Código: 'CODIGO', Descripción: 'DESCRIPCION', Cant: 'CANTIDAD', 'Precio  Unit': 'PRECIO_UNITARIO_LISTA',
  'Desc %': 'DESCUENTO_PORCENTAJE', 'Imp Int': 'TRIBUTO_LINEA', ICL: 'TRIBUTO_LINEA', IDC: 'TRIBUTO_LINEA',
  UXB: 'UNIDADES_POR_PRESENTACION', Importe: 'NETO_LINEA',
}
// Como lo deja Review al confirmar: la estructura con la semántica efectiva aceptada (NO_APLICA se
// representa como nula) y el snapshot COMPLETO de las columnas identificables (con encabezado).
export const confirmarColumnas = (datos, semanticas = SEMANTICAS_OBSERVADAS_BASE) => {
  const efectiva = (columna) => semanticas[columna.encabezadoObservado] ?? 'NO_APLICA'
  return {
    ...datos,
    estructuraColumnasDetalle: datos.estructuraColumnasDetalle.map((columna) => ({
      ...columna,
      semantica: efectiva(columna) === 'NO_APLICA' ? null : efectiva(columna),
    })),
    interpretacionColumnasDetalleConfirmada: {
      version: 1,
      columnas: datos.estructuraColumnasDetalle
        .filter((columna) => typeof columna.encabezadoObservado === 'string' && columna.encabezadoObservado.trim() !== '')
        .map((columna) => ({ ordenColumna: columna.ordenColumna, semantica: efectiva(columna) })),
    },
  }
}

// Vínculos que el operador acepta en Review entre cada importe impreso del pie y su concepto.
export const VINCULOS_PIE_BASE = {
  'Subtotal neto': 'ESTRUCTURAL:NETO_GRAVADO',
  'Percepción IIBB': 'tributosGlobalesExtraidos:0',
  Total: 'ESTRUCTURAL:TOTAL_COMPROBANTE',
}
const clasificacionPorResolucion = (resolucion) => {
  if (resolucion?.tipoResolucion === 'ESTRUCTURAL') {
    return { clasificacion: 'ESTRUCTURAL', conceptoEstructural: resolucion.conceptoEstructural }
  }
  if (resolucion?.tipoResolucion === 'TRIBUTO_SES') return { clasificacion: 'TRIBUTO', conceptoEstructural: null }
  return { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }
}
// Contrato interpretacionPieObservadoConfirmada tal como lo materializa Review: una entrada por
// aparición material, con la clasificación derivada de la resolución vinculada. Un vínculo
// 'INFORMACION_ADICIONAL' declara la aparición sin concepto asociado.
export const confirmarPieObservado = (datos, vinculos = VINCULOS_PIE_BASE) => {
  const resoluciones = new Map((datos.resolucionesPieFactura ?? []).map((r) => [r.claveConcepto, r]))
  return {
    ...datos,
    interpretacionPieObservadoConfirmada: {
      version: 1,
      conceptos: datos.conceptosPieObservados
        .filter((concepto) => typeof concepto.valorDecimal === 'string' && /[1-9]/.test(concepto.valorDecimal))
        .filter((concepto) => Object.hasOwn(vinculos, concepto.etiquetaObservada))
        .map((concepto) => {
          const vinculo = vinculos[concepto.etiquetaObservada]
          const informacion = vinculo === 'INFORMACION_ADICIONAL'
          return {
            orden: concepto.orden,
            etiquetaObservada: concepto.etiquetaObservada.trim(),
            ...(informacion
              ? { clasificacion: 'INFORMACION_ADICIONAL', conceptoEstructural: null }
              : clasificacionPorResolucion(resoluciones.get(vinculo))),
            claveConcepto: informacion ? null : vinculo,
          }
        }),
    },
  }
}
// Pie observado con la semántica estructural que el OCR sí reconoció.
export const conSemanticaPie = (datos, semanticas = { 'Subtotal neto': 'NETO_GRAVADO', Total: 'TOTAL_COMPROBANTE' }) => ({
  ...datos,
  conceptosPieObservados: datos.conceptosPieObservados.map((concepto) => ({
    ...concepto, semantica: semanticas[concepto.etiquetaObservada] ?? concepto.semantica,
  })),
})
