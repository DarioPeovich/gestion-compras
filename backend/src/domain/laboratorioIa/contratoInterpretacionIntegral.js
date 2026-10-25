import Ajv2020 from 'ajv/dist/2020.js'

// Laboratorio IA — Etapa 2: contrato EXCLUSIVO del laboratorio para la interpretación integral de una
// factura en una única consulta. No es el contrato de Review (V2/V3) ni el de la IA integral retirada.
// Esquema estricto (Structured Outputs): todo objeto cierra sus propiedades y las exige todas; lo
// opcional es `null`. Los importes son textos decimales con punto (nunca números de coma flotante).
//
// Cada componente económico declara su estado: DETERMINADO (con valor), NO_APLICA o NO_DETERMINABLE
// (ambos sin valor). Un desconocido nunca se convierte en cero.

export const VERSION_ENTRADA_LABORATORIO_IA = 'LABORATORIO_IA_ENTRADA_1'
export const VERSION_RESPUESTA_LABORATORIO_IA = 'LABORATORIO_IA_INTEGRAL_2'
export const VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR = 'LABORATORIO_IA_INTEGRAL_1'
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

const objeto = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties })
const enumerado = (valores) => ({ type: 'string', enum: [...valores] })
const arreglo = (items) => ({ type: 'array', items })
const texto = { type: 'string' }
const textoNulo = { type: ['string', 'null'] }
const entero = { type: 'integer' }
const enteroNulo = { type: ['integer', 'null'] }
const decimalNulo = { type: ['string', 'null'], pattern: PATRON_DECIMAL_LABORATORIO }
const decimal = { type: 'string', pattern: PATRON_DECIMAL_LABORATORIO }

// Valor económico con su estado y el cálculo reproducible que lo produjo (o null).
const componente = objeto({ estado: enumerado(ESTADOS_COMPONENTE), valor: decimalNulo, calculo: textoNulo })

const renglon = objeto({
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
})

// Cuerpo común de las dos versiones del contrato de respuesta; sólo difiere el pie fiscal.
const esquemaRespuesta = (version, pie) => objeto({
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
  renglones: arreglo(renglon),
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

// Contrato vigente (INTEGRAL_2): dos identidades fiscales separadas.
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
export const ESQUEMA_RESPUESTA_LABORATORIO_IA = esquemaRespuesta(VERSION_RESPUESTA_LABORATORIO_IA, objeto({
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
}))

const ajv = new Ajv2020({ allErrors: true, strict: true })
const validadores = new Map([
  [VERSION_RESPUESTA_LABORATORIO_IA, ajv.compile(ESQUEMA_RESPUESTA_LABORATORIO_IA)],
  [VERSION_RESPUESTA_LABORATORIO_IA_ANTERIOR, ajv.compile(ESQUEMA_RESPUESTA_LABORATORIO_IA_ANTERIOR)],
])
export const VERSIONES_RESPUESTA_ADMITIDAS = Object.freeze([...validadores.keys()])

// Sólo la forma. La coherencia de cada componente (estado y valor) la informa el verificador SES como
// discrepancia: una respuesta bien formada nunca se descarta por eso.
// Valida contra el esquema de la versión que declara la respuesta (la vigente o la anterior, esta última
// sólo para reverificar ejecuciones históricas). Una versión desconocida es una respuesta fuera de contrato.
export const validarRespuestaLaboratorioIa = (respuesta) => {
  const validador = validadores.get(respuesta?.version)
  if (validador == null) return { valida: false, errores: ['/version versión de contrato no admitida'] }
  return validador(respuesta)
    ? { valida: true, errores: [] }
    : { valida: false, errores: validador.errors.map(({ instancePath, message }) => `${instancePath || '/'} ${message}`).slice(0, 20) }
}
