// OCR liviano (OCR_LIVIANO_2) con gpt-6.1-terra, razonamiento low: UNA inferencia multimodal por documento, extracción puramente
// documental (sin interpretación económica). Contrato (prompt y esquema estricto), solicitud, costo estimado y validación estructural
// de la respuesta. Módulo puro: no llama a OpenAI ni toca bases de datos. El adaptador al contrato compras_documento_v2 está en
// adaptadorDocumentoComprasV2.js. Los textos del prompt y del esquema están congelados por huella (ver las pruebas).
//
// La IA OCR lee. La IA de Laboratorio 2 interpreta. SES verifica. El operador confirma.
import { createHash } from 'node:crypto'

export const VERSION_OCR_LIVIANO = 'OCR_LIVIANO_2'
export const MODELO_OCR_LIVIANO = 'gpt-6.1-terra'
export const RAZONAMIENTO_OCR_LIVIANO = 'low'
export const NOMBRE_ESQUEMA_OCR_LIVIANO = 'ocr_liviano_terra_2'
export const MAX_OUTPUT_TOKENS_OCR_LIVIANO = 32_000

export const CATEGORIAS = Object.freeze(['FACTURA', 'NOTA_CREDITO', 'NOTA_DEBITO', 'REMITO', 'OTRO', 'NO_IDENTIFICADO'])
export const TIPOS_LINEA = Object.freeze(['ARTICULO', 'CONCEPTO'])
export const CLASES_PIE = Object.freeze(['SUBTOTAL', 'NO_GRAVADO', 'EXENTO', 'IVA', 'IMPUESTO_INTERNO', 'PERCEPCION', 'OTRO_TRIBUTO', 'TOTAL', 'INFORMATIVO', 'OTRO'])
export const CLASES_TRIBUTO = Object.freeze(['IMPUESTO_INTERNO', 'PERCEPCION', 'OTRO_TRIBUTO'])
export const AMBITOS_ADVERTENCIA = Object.freeze(['DOCUMENTO', 'PROVEEDOR', 'COMPROBANTE', 'COLUMNAS', 'RENGLON', 'PIE'])

// ── Prompt ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const INSTRUCCIONES_OCR_LIVIANO = `Transcribís un comprobante de compra argentino (factura u otro) adjunto como PDF o imagen. Respondé sólo con el JSON del esquema indicado. Regla fundamental: LEÉ Y TRANSCRIBÍ, NO INTERPRETES. Otra etapa interpreta la economía del documento; vos sólo dejás la evidencia documental completa y fiel.

VALORES LITERALES
- Todo valor se devuelve como texto exactamente como está impreso: con sus separadores, ceros a la izquierda, signos y símbolos. Nunca lo conviertas, redondees, normalices ni corrijas.
- valorDecimal es la conversión segura de un valor numérico a decimal con punto, sin separador de miles y sin símbolos. Si el valor impreso tiene coma decimal, la coma es el separador decimal y los puntos son miles ("1.234,50" → "1234.50"). Si sólo tiene puntos y no hay otra pista, el punto es el separador decimal ("0.018" → "0.018"). Si la conversión puede ser ambigua o el valor no es numérico, valorDecimal es null y lo informás en advertencias. No cambies la cantidad de dígitos: valorDecimal debe conservar todos los dígitos del valor impreso.
- Una celda sin contenido tiene valor null y valorDecimal null. Un dato que el documento no tiene es null. Nunca uses 0 ni un valor inventado para algo vacío o ilegible.
- Si un dato es ilegible o ambiguo, devolvé valor null y explicalo en advertencias. No completes, adivines ni reconstruyas.
- valorDecimal sólo existe para cantidades e importes. Para códigos de artículo, descripciones, unidades, números de comprobante y cualquier identificador es siempre null, aunque el texto sean sólo dígitos (un código como "030644" no es un número: jamás lo conviertas).

NO INTERPRETES LA ECONOMÍA
- No clasifiques columnas como precio, descuento, IVA, importe ni otra semántica económica; sólo transcribí sus encabezados.
- No calcules ni derives precios, descuentos, bonificaciones, netos, costos, impuestos ni totales; no verifiques sumas; no interpretes si una cantidad son unidades, packs o cajas.
- No apliques conocimiento previo del proveedor ni de sus artículos.

QUÉ DEVOLVER
- proveedor: razón social del EMISOR/vendedor tal como está impresa (nunca la del cliente, receptor o comprador). cuit es el número rotulado "C.U.I.T." o "CUIT" del EMISOR, que suele estar en el encabezado junto a los datos del emisor. NO es el número de Ingresos Brutos (rotulado I.B., IIBB, II.BB., Ing. Brutos o similar), ni el CUIT del cliente o receptor, ni el CAE, ni un número de inscripción, de cliente, de carga u otro identificador, aunque tenga aspecto de CUIT. Si hay varios números con aspecto de CUIT, elegí únicamente el que lleva el rótulo CUIT y pertenece al emisor. Copiá exactamente los dígitos impresos, con sus guiones: no los corrijas ni los reordenes para que "cierren" un dígito verificador. Si no hay un CUIT del emisor rotulado y legible, devolvé null y explicalo en advertencias.
- comprobante: categoria (FACTURA, NOTA_CREDITO, NOTA_DEBITO, REMITO, OTRO o NO_IDENTIFICADO), letra impresa (A, B o C; null si no hay), puntoVenta y numero tal como están impresos (conservá los ceros), fechaEmision tal como está impresa y moneda tal como está impresa (null si no figura).
- columnas: TODAS las columnas de la tabla de detalle, de izquierda a derecha, con orden consecutivo desde 1. encabezado es el texto impreso de la columna (null si no tiene) y grupo el encabezado que agrupa varias columnas (null si no hay agrupación).
- renglones: TODAS las filas de la tabla de detalle, en su orden original, sin omitir ni deduplicar ninguna; numeroLinea consecutivo desde 1. Por renglón: tipoLinea (ARTICULO si es mercadería; CONCEPTO si es un flete, recargo, servicio u otro concepto que no es una mercadería), codigo, descripcion y unidad tal como están impresos (null si el documento no los tiene), cantidad (la celda de la columna de cantidad: valor literal y valorDecimal) y celdas.
- celdas: EXACTAMENTE una por cada columna de "columnas", en el mismo orden y con el mismo orden de columna, incluidas las vacías (valor null). Cada celda lleva el valor literal impreso y su valorDecimal cuando es numérico.
- pie.conceptos: cada línea del resumen del pie (subtotales, importes por alícuota de IVA, impuestos internos, percepciones, otros tributos, descuentos globales, total) en su orden de aparición, con orden consecutivo desde 1, etiqueta tal como está impresa, valor literal y valorDecimal (null si el valor no es un importe). Conservá todas las apariciones, incluso las repetidas y las de importe cero. Además de transcribirlo, cada concepto lleva una clase que se decide ÚNICAMENTE por el texto impreso de su etiqueta, nunca por su importe ni por cálculos: SUBTOTAL (la etiqueta dice subtotal o neto), NO_GRAVADO (dice no gravado), EXENTO (dice exento), IVA (dice IVA o I.V.A.), IMPUESTO_INTERNO (dice impuesto o imp. interno, o ICL, ITC, IDC), PERCEPCION (dice percepción, perc. o per. seguido de un impuesto o régimen), OTRO_TRIBUTO (otro tributo o impuesto que aparece como importe), TOTAL (la etiqueta dice total), INFORMATIVO (dato que no es un importe de dinero, como cantidad de artículos o kilos) u OTRO (no se puede decidir por la etiqueta). Ante la duda usá OTRO: no fuerces una clase. alicuota es el porcentaje tal como está impreso en la etiqueta o columna de un concepto de clase IVA (por ejemplo "21.00 %") y null si no está impreso. No sumes, no calcules, no verifiques ni asocies importes entre conceptos: asociar subtotales con alícuotas o decidir qué es el neto gravado lo resuelve otra etapa.
- advertencias: cada dato ilegible, ambiguo, dudoso o inconsistente que notes, con su ámbito, una referencia breve (por ejemplo "renglón 7" o "pie") y la descripción. Lista vacía si no hay.`

// ── Esquema (strict) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const textoNulo = { type: ['string', 'null'] }
const objeto = (propiedades) => ({ type: 'object', additionalProperties: false, required: Object.keys(propiedades), properties: propiedades })
const celda = objeto({ valor: textoNulo, valorDecimal: textoNulo })

export const ESQUEMA_OCR_LIVIANO = objeto({
  version: { type: 'string', enum: [VERSION_OCR_LIVIANO] },
  proveedor: objeto({ razonSocial: textoNulo, cuit: textoNulo }),
  comprobante: objeto({
    categoria: { type: 'string', enum: [...CATEGORIAS] },
    letra: textoNulo,
    puntoVenta: textoNulo,
    numero: textoNulo,
    fechaEmision: textoNulo,
    moneda: textoNulo,
  }),
  columnas: { type: 'array', items: objeto({ orden: { type: 'integer' }, encabezado: textoNulo, grupo: textoNulo }) },
  renglones: {
    type: 'array',
    items: objeto({
      numeroLinea: { type: 'integer' },
      tipoLinea: { type: 'string', enum: [...TIPOS_LINEA] },
      codigo: textoNulo,
      descripcion: textoNulo,
      unidad: textoNulo,
      cantidad: celda,
      celdas: { type: 'array', items: objeto({ orden: { type: 'integer' }, valor: textoNulo, valorDecimal: textoNulo }) },
    }),
  },
  pie: objeto({
    conceptos: { type: 'array', items: objeto({ orden: { type: 'integer' }, etiqueta: textoNulo, valor: textoNulo, valorDecimal: textoNulo, clase: { type: 'string', enum: [...CLASES_PIE] }, alicuota: textoNulo }) },
  }),
  advertencias: { type: 'array', items: objeto({ ambito: { type: 'string', enum: [...AMBITOS_ADVERTENCIA] }, referencia: textoNulo, descripcion: { type: 'string' } }) },
})

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
export const HUELLA_INSTRUCCIONES_OCR_LIVIANO = sha256(INSTRUCCIONES_OCR_LIVIANO)
export const HUELLA_ESQUEMA_OCR_LIVIANO = sha256(JSON.stringify(ESQUEMA_OCR_LIVIANO))

// ── Solicitud ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const construirSolicitudOcrLiviano = ({ bytes }) => {
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('El documento no es un PDF')
  return {
    model: MODELO_OCR_LIVIANO,
    reasoning: { effort: RAZONAMIENTO_OCR_LIVIANO },
    instructions: INSTRUCCIONES_OCR_LIVIANO,
    input: [{
      role: 'user',
      content: [
        { type: 'input_file', filename: `${sha256(bytes)}.pdf`, file_data: `data:application/pdf;base64,${bytes.toString('base64')}`, detail: 'high' },
        { type: 'input_text', text: 'Transcribí el comprobante adjunto según las instrucciones.' },
      ],
    }],
    text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_OCR_LIVIANO, strict: true, schema: ESQUEMA_OCR_LIVIANO } },
    max_output_tokens: MAX_OUTPUT_TOKENS_OCR_LIVIANO,
    store: false,
  }
}

// ── Tokens y costo ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const extraerUso = (usage) => {
  const num = (v) => (Number.isFinite(v) ? v : null)
  if (usage == null) return { entrada: null, salida: null, razonamiento: null, cache: null, total: null }
  return {
    entrada: num(usage.input_tokens), salida: num(usage.output_tokens),
    razonamiento: num(usage.output_tokens_details?.reasoning_tokens), cache: num(usage.input_tokens_details?.cached_tokens), total: num(usage.total_tokens),
  }
}
// La salida YA incluye los tokens de razonamiento; no se suman de nuevo. Estimado con la tarifa configurada: no es el costo facturado
// (no descuenta caché). Sin tarifa o sin tokens es null: nunca se asume cero.
export const estimarCostoUsd = (tokens, tarifa) => {
  if (tarifa == null || tokens?.entrada == null || tokens?.salida == null) return null
  return Math.round(((tokens.entrada * tarifa.entrada + tokens.salida * tarifa.salida) / 1_000_000) * 1_000_000) / 1_000_000
}

// ── Validación estructural de la respuesta ───────────────────────────────────────────────────────────────────────────────────────
// Devuelve { ok, errores }. Sólo verifica lo que el contrato V2 y los consumidores exigen para no perder evidencia: versión, orden
// consecutivo de columnas, renglones y conceptos del pie, y una celda por columna en cada renglón. Un valorDecimal incoherente o
// aplicado a un código NO invalida la extracción: el adaptador lo descarta y lo informa como advertencia.
const esObjeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

export const validarEstructuraOcrLiviano = (json) => {
  const errores = []
  if (!esObjeto(json)) return { ok: false, errores: ['la respuesta no es un objeto'] }
  if (json.version !== VERSION_OCR_LIVIANO) errores.push(`version distinta de ${VERSION_OCR_LIVIANO}`)
  const columnas = Array.isArray(json.columnas) ? json.columnas : null
  const renglones = Array.isArray(json.renglones) ? json.renglones : null
  const conceptos = Array.isArray(json.pie?.conceptos) ? json.pie.conceptos : null
  if (columnas == null) errores.push('columnas: no es una lista')
  if (renglones == null) errores.push('renglones: no es una lista')
  if (conceptos == null) errores.push('pie.conceptos: no es una lista')
  if (errores.length > 0) return { ok: false, errores }
  columnas.forEach((columna, i) => { if (columna.orden !== i + 1) errores.push(`columnas[${i}]: orden ${columna.orden} no es ${i + 1}`) })
  renglones.forEach((renglon, i) => {
    if (renglon.numeroLinea !== i + 1) errores.push(`renglones[${i}]: numeroLinea ${renglon.numeroLinea} no es ${i + 1}`)
    const celdas = Array.isArray(renglon.celdas) ? renglon.celdas : []
    if (celdas.length !== columnas.length) errores.push(`renglones[${i}]: ${celdas.length} celdas para ${columnas.length} columnas`)
    celdas.forEach((celda, j) => { if (celda.orden !== j + 1) errores.push(`renglones[${i}].celdas[${j}]: orden ${celda.orden} no es ${j + 1}`) })
  })
  conceptos.forEach((concepto, i) => { if (concepto.orden !== i + 1) errores.push(`pie.conceptos[${i}]: orden ${concepto.orden} no es ${i + 1}`) })
  return { ok: errores.length === 0, errores }
}

// valorDecimal debe ser un decimal seguro y conservar todos los dígitos significativos del valor impreso (se ignoran los ceros de
// relleno en los extremos y los separadores). No detecta una coma mal ubicada.
const DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/
const nucleo = (texto) => String(texto ?? '').replace(/\D/g, '').replace(/^0+/, '').replace(/0+$/, '')
export const decimalSeguro = (valor, valorDecimal) => {
  if (valorDecimal == null) return true
  if (valor == null || !DECIMAL.test(valorDecimal)) return false
  return nucleo(valor) === nucleo(valorDecimal)
}
