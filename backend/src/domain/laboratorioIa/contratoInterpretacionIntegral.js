import Ajv2020 from 'ajv/dist/2020.js'

// Laboratorio IA — Etapa 2: contrato EXCLUSIVO del laboratorio para la interpretación integral de una
// factura en una única consulta. No es el contrato de Review (V2/V3) ni el de la IA integral retirada.
// Esquema estricto (Structured Outputs): todo objeto cierra sus propiedades y las exige todas; lo
// opcional es `null`. Los importes son textos decimales con punto (nunca números de coma flotante).
//
// Cada componente económico declara su estado: DETERMINADO (con valor), NO_APLICA o NO_DETERMINABLE
// (ambos sin valor). Un desconocido nunca se convierte en cero.

export const VERSION_ENTRADA_LABORATORIO_IA = 'LABORATORIO_IA_ENTRADA_1'
export const VERSION_RESPUESTA_LABORATORIO_IA = 'LABORATORIO_IA_INTEGRAL_3'
export const VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO = 'LABORATORIO_IA_INTEGRAL_2'
export const VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR = 'LABORATORIO_IA_INTEGRAL_1'
// Contratos cuyo pie trae conceptos y apariciones separados (INTEGRAL_3 sólo agrega derivaciones).
export const VERSIONES_PIE_SEPARADO = Object.freeze([VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO, VERSION_RESPUESTA_LABORATORIO_IA])
export const NOMBRE_ESQUEMA_LABORATORIO_IA = 'laboratorio_ia_interpretacion_integral'

export const PATRON_DECIMAL_LABORATORIO = '^-?[0-9]+(\\.[0-9]+)?$'

export const ESTADOS_COMPONENTE = Object.freeze(['DETERMINADO', 'NO_APLICA', 'NO_DETERMINABLE'])
export const ESTADOS_INTERPRETACION = Object.freeze(['COMPLETA', 'PARCIAL', 'NO_INTERPRETABLE'])
export const ESTADOS_RENGLON = Object.freeze(['COMPLETO', 'PARCIAL', 'NO_DETERMINABLE'])
export const ROLES_RENGLON = Object.freeze(['ARTICULO', 'CONCEPTO', 'DESCUENTO', 'BONIFICACION', 'INFORMATIVO'])
export const SEMANTICAS_COLUMNA = Object.freeze([
  'CODIGO', 'DESCRIPCION', 'CANTIDAD', 'BULTOS', 'UNIDADES_POR_BULTO', 'UNIDADES', 'PRECIO_UNITARIO', 'PRECIO_POR_BULTO',
  'DESCUENTO_PORCENTAJE', 'DESCUENTO_IMPORTE', 'IVA_ALICUOTA', 'IVA_IMPORTE', 'IMPUESTO_INTERNO', 'ICL', 'IDC',
  'NETO_LINEA', 'TOTAL_LINEA', 'OTRA', 'NO_DETERMINABLE',
])
export const MAGNITUDES = Object.freeze(['UNITARIO', 'POR_BULTO', 'TOTAL_LINEA', 'PORCENTAJE', 'CANTIDAD', 'TEXTO', 'NO_DETERMINABLE'])
export const COMPONENTES_INCLUIDOS = Object.freeze(['IVA', 'IMPUESTO_INTERNO', 'ICL', 'IDC', 'DESCUENTO'])
export const SEMANTICAS_CANTIDAD = Object.freeze(['UNIDADES', 'BULTOS', 'PRESENTACIONES', 'PESO', 'VOLUMEN', 'OTRA', 'NO_DETERMINABLE'])
export const MAGNITUDES_PRECIO = Object.freeze(['UNITARIO', 'POR_BULTO', 'POR_PRESENTACION', 'TOTAL_LINEA', 'OTRA', 'NO_DETERMINABLE'])
export const TIPOS_DESCUENTO = Object.freeze(['PORCENTAJE', 'IMPORTE'])
export const ORIGENES_DESCUENTO = Object.freeze(['COLUMNA', 'RENGLON_SEPARADO', 'DESCRIPCION', 'PIE'])
export const CLASIFICACIONES_PIE = Object.freeze([
  'SUBTOTAL_NETO', 'NETO_GRAVADO', 'NETO_NO_GRAVADO', 'EXENTO', 'IVA', 'IMPUESTO_INTERNO', 'ICL', 'IDC', 'PERCEPCION',
  'OTRO_TRIBUTO', 'DESCUENTO_GLOBAL', 'TOTAL', 'INFORMATIVO', 'NO_DETERMINABLE',
])
// Tratamiento de un concepto del pie en la registración (qué hace con el total):
//  - CARGO_INDEPENDIENTE: cargo propio del pie, no incluido en los renglones; se suma una vez al total.
//  - DISTRIBUIDO_EN_RENGLONES: ya está incluido en los importes de los renglones; no se suma otra vez.
//  - RESUMEN_DE_CONCEPTOS: total o resumen de otros conceptos ya registrados (resumeConceptos); no es un cargo.
//  - INFORMATIVO: no participa de la registración.
// Una aparición, además, puede REPRESENTA_CONCEPTO: es otra forma impresa de un concepto (claveConcepto).
export const TRATAMIENTOS_PIE = Object.freeze(['CARGO_INDEPENDIENTE', 'DISTRIBUIDO_EN_RENGLONES', 'RESUMEN_DE_CONCEPTOS', 'INFORMATIVO'])
export const TRATAMIENTOS_APARICION = Object.freeze([...TRATAMIENTOS_PIE, 'REPRESENTA_CONCEPTO'])
// Componentes económicos por renglón que el operador puede aceptar o corregir.
export const COMPONENTES_RENGLON = Object.freeze([
  'cantidadDocumental', 'unidadesPorBulto', 'cantidadSes', 'precioDocumental', 'precioCostoUnitarioSes', 'netoLinea',
  'ivaAlicuota', 'ivaImporte', 'impuestoInterno', 'icl', 'idc',
])

// Derivaciones (INTEGRAL_3): cómo obtuvo la IA cada valor económico. Son información adicional: no
// cambian los valores ni la verificación SES. La reutilización declarada es una hipótesis de la IA.
//  - VALOR_DOCUMENTAL: el valor se toma tal cual del documento (la fórmula es su único operando).
//  - FORMULA: expresión con identificadores de operandos; ningún importe del documento va incrustado.
//  - NO_DETERMINADA: la IA no encontró una fórmula confiable (sin fórmula, con su motivo).
export const TIPOS_DERIVACION = Object.freeze(['VALOR_DOCUMENTAL', 'FORMULA', 'NO_DETERMINADA'])
export const ORIGENES_OPERANDO = Object.freeze([
  'COLUMNA_DOCUMENTAL', 'DESCRIPCION_DOCUMENTAL', 'CONCEPTO_PIE', 'APARICION_PIE', 'DATO_MAESTRO_SES', 'VALOR_DERIVADO', 'CONSTANTE', 'OTRA',
])
export const MAGNITUDES_OPERANDO = Object.freeze([
  'CANTIDAD_DOCUMENTAL', 'CANTIDAD_SES', 'UNIDADES_POR_BULTO', 'UNITARIO_DOCUMENTAL', 'POR_BULTO', 'POR_PRESENTACION', 'UNITARIO_SES',
  'TOTAL_LINEA', 'IMPORTE_PIE', 'PORCENTAJE', 'FACTOR', 'TEXTO', 'OTRA',
])
export const TIPOS_CONDICION = Object.freeze(['ESTRUCTURAL', 'SEMANTICA', 'SUPUESTO'])
export const REUTILIZACIONES_DERIVACION = Object.freeze(['POTENCIALMENTE_REUTILIZABLE', 'SOLO_DOCUMENTO_ACTUAL', 'NO_DETERMINADA'])
// Valores del renglón que llevan derivación: los componentes y cada descuento (por ordenDescuento).
export const COMPONENTES_DERIVABLES = Object.freeze([...COMPONENTES_RENGLON, 'descuento'])
// Campos de conocidoPorSes.articulosPorRenglon[].maestro que un operando puede citar.
export const CAMPOS_MAESTRO = Object.freeze([
  'descripcion', 'rubro', 'subrubro', 'esCombustible', 'alicuotaIva', 'unidadesPorPackVenta', 'unidadesPorPackCompra', 'codigoProveedorEnMaestro',
])

const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const arreglo = (items) => ({ type: 'array', items })
const texto = { type: 'string' }
const textoNulo = { type: ['string', 'null'] }
const entero = { type: 'integer' }
const enteroNulo = { type: ['integer', 'null'] }
const decimalNulo = { type: ['string', 'null'], pattern: PATRON_DECIMAL_LABORATORIO }
const decimal = { type: 'string', pattern: PATRON_DECIMAL_LABORATORIO }
const enumeradoNulo = (valores) => ({ type: ['string', 'null'], enum: [...valores, null] })

// Valor económico con su estado y el cálculo reproducible que lo produjo (o null).
const componente = objeto({ estado: enumerado(ESTADOS_COMPONENTE), valor: decimalNulo, calculo: textoNulo })

const propiedadesRenglon = {
  numeroLinea: entero,
  rol: enumerado(ROLES_RENGLON),
  articuloSesId: enteroNulo,
  renglonesRelacionados: arreglo(entero),
  semanticaCantidadDocumental: enumerado(SEMANTICAS_CANTIDAD),
  cantidadDocumental: componente,
  unidadesPorBulto: componente,
  cantidadSes: componente,
  magnitudPrecioDocumental: enumerado(MAGNITUDES_PRECIO),
  precioDocumentalIncluye: arreglo(enumerado(COMPONENTES_INCLUIDOS)),
  precioDocumental: componente,
  descuentos: arreglo(objeto({
    descripcion: texto,
    tipo: enumerado(TIPOS_DESCUENTO),
    valor: decimal,
    origen: enumerado(ORIGENES_DESCUENTO),
    numeroLineaOrigen: enteroNulo,
    ordenColumna: enteroNulo,
  })),
  precioCostoUnitarioSes: componente,
  netoLinea: componente,
  ivaAlicuota: componente,
  ivaImporte: componente,
  impuestoInterno: componente,
  icl: componente,
  idc: componente,
  calculos: arreglo(objeto({ descripcion: texto, expresion: texto, resultado: decimalNulo })),
  evidencia: arreglo(objeto({ ordenColumna: enteroNulo, valorImpreso: textoNulo, interpretacion: texto })),
  discrepanciasConMaestro: arreglo(texto),
  estadoRenglon: enumerado(ESTADOS_RENGLON),
  incertidumbres: arreglo(texto),
}
const renglon = objeto(propiedadesRenglon)

// Derivación de un valor (INTEGRAL_3). Cada operando dice de dónde sale su dato con una referencia
// estructurada (nunca sólo por el texto de un encabezado) y el valor usado en esta factura.
const derivacion = {
  tipo: enumerado(TIPOS_DERIVACION),
  formula: textoNulo,
  operandos: arreglo(objeto({
    identificador: texto,
    origen: enumerado(ORIGENES_OPERANDO),
    referencia: objeto({
      numeroLinea: enteroNulo,
      ordenColumna: enteroNulo,
      claveConcepto: textoNulo,
      ordenAparicion: enteroNulo,
      campoMaestro: enumeradoNulo(CAMPOS_MAESTRO),
      componente: enumeradoNulo(COMPONENTES_DERIVABLES),
      ordenDescuento: enteroNulo,
      textoImpreso: textoNulo,
    }),
    magnitud: enumerado(MAGNITUDES_OPERANDO),
    valor: decimalNulo,
    unidad: textoNulo,
    descripcion: texto,
  })),
  condiciones: arreglo(objeto({ tipo: enumerado(TIPOS_CONDICION), descripcion: texto })),
  reutilizacion: enumerado(REUTILIZACIONES_DERIVACION),
  motivo: texto,
}
const renglonConDerivaciones = objeto({
  ...propiedadesRenglon,
  derivaciones: arreglo(objeto({ componente: enumerado(COMPONENTES_DERIVABLES), ordenDescuento: enteroNulo, ...derivacion })),
})

// Cuerpo común de las versiones del contrato de respuesta; difieren el pie fiscal y las derivaciones.
const esquemaRespuesta = (version, pie, renglones = renglon) => objeto({
  version: enumerado([version]),
  estado: enumerado(ESTADOS_INTERPRETACION),
  interpretacionGeneral: objeto({
    modalidadFacturacion: texto,
    columnas: arreglo(objeto({
      ordenColumna: entero,
      semantica: enumerado(SEMANTICAS_COLUMNA),
      magnitud: enumerado(MAGNITUDES),
      incluye: arreglo(enumerado(COMPONENTES_INCLUIDOS)),
      descripcion: texto,
    })),
    ambiguedades: arreglo(texto),
  }),
  renglones: arreglo(renglones),
  pie,
  conciliacion: objeto({
    sumaNetoRenglones: decimalNulo,
    sumaIvaRenglones: decimalNulo,
    sumaImpuestoInternoRenglones: decimalNulo,
    sumaIclRenglones: decimalNulo,
    sumaIdcRenglones: decimalNulo,
    conceptosGlobalesNoDistribuidos: decimalNulo,
    totalCalculado: decimalNulo,
    totalDocumental: decimalNulo,
    diferencia: decimalNulo,
    explicacion: texto,
    hipotesis: arreglo(texto),
  }),
})

// Contrato anterior (INTEGRAL_1): una sola colección pie.conceptos identificada por orden, que podía
// referirse tanto a una aparición impresa como a un concepto fiscal. Sólo se conserva para validar y
// reverificar las ejecuciones ya guardadas (lectura versionada en lecturaPieFiscal.js); la IA ya no lo recibe.
export const ESQUEMA_RESPUESTA_LABORATORIO_IA_ANTERIOR = esquemaRespuesta(VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR, objeto({
  conceptos: arreglo(objeto({
    orden: entero,
    etiquetaImpresa: textoNulo,
    importe: decimalNulo,
    clasificacion: enumerado(CLASIFICACIONES_PIE),
    alicuotaIva: decimalNulo,
    distribuidoEnRenglones: { type: 'boolean' },
    explicacion: texto,
  })),
}))

// Pie de INTEGRAL_2 (y de INTEGRAL_3): dos identidades fiscales separadas.
//  - conceptos: la identidad económica/fiscal de cada tributo, por claveConcepto (la del OCR), sin orden.
//  - apariciones: cada línea observada del pie, por orden, con su etiqueta e importe. Puede vincularse a
//    un concepto (claveConcepto) y entonces lo REPRESENTA: no es otro cargo.
//  - informacionAdicional: leyendas del PDF que el OCR no capturó; no tienen orden ni importe.
const pieDeConcepto = {
  etiquetaImpresa: textoNulo,
  importe: decimalNulo,
  clasificacion: enumerado(CLASIFICACIONES_PIE),
  tratamiento: enumerado(TRATAMIENTOS_PIE),
  resumeConceptos: arreglo(texto),
  explicacion: texto,
}
const propiedadesPieSeparado = {
  conceptos: arreglo(objeto({
    claveConcepto: texto,
    ...pieDeConcepto,
    alicuotaIva: decimalNulo,
  })),
  apariciones: arreglo(objeto({
    orden: entero,
    claveConcepto: textoNulo,
    ...pieDeConcepto,
    tratamiento: enumerado(TRATAMIENTOS_APARICION),
  })),
  informacionAdicional: arreglo(objeto({ texto, explicacion: texto })),
}
// INTEGRAL_2 sólo se conserva para validar y reverificar las ejecuciones ya guardadas.
export const ESQUEMA_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO = esquemaRespuesta(VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO, objeto(propiedadesPieSeparado))

// Contrato vigente (INTEGRAL_3): el de INTEGRAL_2 más las derivaciones de cada renglón
// (renglones[].derivaciones, por componente) y de cada concepto del pie (pie.derivaciones, por claveConcepto).
export const ESQUEMA_RESPUESTA_LABORATORIO_IA = esquemaRespuesta(VERSION_RESPUESTA_LABORATORIO_IA, objeto({
  ...propiedadesPieSeparado,
  derivaciones: arreglo(objeto({ claveConcepto: texto, ...derivacion })),
}), renglonConDerivaciones)

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validadores = new Map([
  [VERSION_RESPUESTA_LABORATORIO_IA, ajv.compile(ESQUEMA_RESPUESTA_LABORATORIO_IA)],
  [VERSION_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO, ajv.compile(ESQUEMA_RESPUESTA_LABORATORIO_IA_PIE_SEPARADO)],
  [VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR, ajv.compile(ESQUEMA_RESPUESTA_LABORATORIO_IA_ANTERIOR)],
])
export const VERSIONES_RESPUESTA_ADMITIDAS = Object.freeze([...validadores.keys()])

// Sólo la forma. La coherencia de cada componente (estado y valor) la informa el verificador SES como
// discrepancia: una respuesta bien formada nunca se descarta por eso.
// Valida contra el esquema de la versión que declara la respuesta (la vigente o una anterior, éstas
// sólo para reverificar ejecuciones históricas). Una versión desconocida es una respuesta fuera de contrato.
export const validarRespuestaLaboratorioIa = (respuesta) => {
  const validador = validadores.get(respuesta?.version)
  if (validador == null) return { valida: false, errores: ['/version versión de contrato no admitida'] }
  return validador(respuesta)
    ? { valida: true, errores: [] }
    : { valida: false, errores: validador.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`).slice(0, 20) }
}
