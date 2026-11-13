// Experimento OCR mínimo (aislado): contrato, prompt, catálogo de documentos de prueba y validación local.
// No importa servicios productivos, no llama a OpenAI y no toca bases de datos. Transcribir, no interpretar.
import { createHash } from 'node:crypto'
import path from 'node:path'

export const MODELO_OCR_MINIMO = 'gpt-6-luna'
export const RAZONAMIENTO_OCR_MINIMO = 'low'
export const NOMBRE_ESQUEMA_OCR_MINIMO = 'ocr_minimo_luna_v1'
export const MAX_OUTPUT_TOKENS_OCR_MINIMO = 20_000
export const TIMEOUT_MS_OCR_MINIMO = 300_000

export const ESTADOS_CAMPO = Object.freeze(['LEGIBLE', 'AUSENTE', 'ILEGIBLE', 'AMBIGUA'])
export const CLASIFICACIONES = Object.freeze(['ARTICULO', 'CONCEPTO', 'INCIERTA'])

export const INSTRUCCIONES_OCR_MINIMO = `Transcribí la información documental mínima del comprobante adjunto (factura de un proveedor). Regla fundamental: TRANSCRIBÍ, NO INTERPRETES.

QUÉ EXTRAER
- proveedor: razón social y CUIT del EMISOR/vendedor, tal como están impresos. Nunca los del cliente, receptor o comprador.
- comprobante: tipo (por ejemplo "FACTURA A"), punto de venta y número, tal como están impresos (conservá ceros a la izquierda).
- renglones: cada renglón de la tabla de detalle, en orden de aparición, sin deduplicar ni omitir. Por renglón: código de artículo impreso (si existe), descripción literal, cantidad literal, unidad o presentación impresa (si existe) y una clasificación básica.

ESTADO DE CADA CAMPO (campo.estado)
- LEGIBLE: el dato está impreso y se lee con seguridad. valor es el texto exacto.
- AUSENTE: el documento no tiene ese dato (por ejemplo, un renglón sin código). valor null.
- ILEGIBLE: el dato existe pero no se puede leer por la calidad de la impresión o de la imagen. valor null; explicalo brevemente en evidencia.
- AMBIGUA: hay más de una lectura posible o no se puede decidir con seguridad. valor null; describí en evidencia las lecturas posibles.
Si el estado no es LEGIBLE, valor debe ser null. Nunca completes, adivines ni reconstruyas un valor dudoso. evidencia es una frase breve y observable (null cuando no hace falta).

TODOS LOS VALORES SON TEXTO LITERAL
- Devolvé cada valor como string, exactamente como está impreso, con sus separadores y ceros. Ejemplo: si el papel dice 0.018, devolvé "0.018"; no lo conviertas en 18 ni en otra cantidad.
- No interpretes si una cantidad corresponde a unidades, packs, cajas o miles.
- No calcules ni informes precios, descuentos, bonificaciones, costos, importes, IVA, impuestos internos ni totales. No apliques conocimiento previo del proveedor ni de sus artículos.
- No corrijas errores del papel ni normalices descripciones.

CLASIFICACIÓN DEL RENGLÓN
- ARTICULO: mercadería o producto.
- CONCEPTO: servicio, flete, recargo u otro concepto que no es una mercadería.
- INCIERTA: no se puede decidir con seguridad.

orden es la posición de aparición del renglón en el detalle, base 1 y consecutiva. Si no hay renglones legibles, devolvé renglones como lista vacía.`

const campoSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['estado', 'valor', 'evidencia'],
  properties: {
    estado: { type: 'string', enum: [...ESTADOS_CAMPO] },
    valor: { type: ['string', 'null'] },
    evidencia: { type: ['string', 'null'] },
  },
}

export const ESQUEMA_OCR_MINIMO = {
  type: 'object',
  additionalProperties: false,
  required: ['proveedor', 'comprobante', 'renglones'],
  properties: {
    proveedor: {
      type: 'object',
      additionalProperties: false,
      required: ['razonSocial', 'cuit'],
      properties: { razonSocial: campoSchema, cuit: campoSchema },
    },
    comprobante: {
      type: 'object',
      additionalProperties: false,
      required: ['tipo', 'puntoVenta', 'numero'],
      properties: { tipo: campoSchema, puntoVenta: campoSchema, numero: campoSchema },
    },
    renglones: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['orden', 'codigo', 'descripcion', 'cantidad', 'unidad', 'clasificacion'],
        properties: {
          orden: { type: 'integer' },
          codigo: campoSchema,
          descripcion: campoSchema,
          cantidad: campoSchema,
          unidad: campoSchema,
          clasificacion: { type: 'string', enum: [...CLASIFICACIONES] },
        },
      },
    },
  },
}

const sha256 = (datos) => createHash('sha256').update(datos).digest('hex')
export const HUELLA_INSTRUCCIONES_OCR_MINIMO = sha256(INSTRUCCIONES_OCR_MINIMO)
export const HUELLA_ESQUEMA_OCR_MINIMO = sha256(JSON.stringify(ESQUEMA_OCR_MINIMO))

// ── Documentos de prueba. Identidad verificada por contenido (imagen) y SHA-256 del archivo original almacenado. ──────────────────
// `rutaPorDefecto` es la copia activa (no papelera) del almacenamiento operativo; `copiasConocidas` son otras copias con otro hash
// (re-subidas del mismo comprobante). Los números 126093 (Nanni) y 245643 (Lincoln de prueba) son OTROS comprobantes: no se aceptan.
const RAIZ_DOCUMENTOS = 'D:\\SES_Documentos\\603a6243-4c30-469d-a321-0f06fa0dbe7f'
export const DOCUMENTOS_OCR_MINIMO = Object.freeze({
  nanni: {
    descripcion: 'Nanni Distribuidora S.A. A 00056-00121648', proveedor: 'Nanni Distribuidora S.A.', renglones: 13,
    nota: 'Impresión deficiente; subida como JPEG (el almacenamiento la guarda como PDF con la imagen incrustada).',
    rutaPorDefecto: path.join(RAIZ_DOCUMENTOS, 'documentos', '2026', '11', '7f285a0f-8859-4563-8776-64bd92fdcd6a.pdf'),
    sha256: '7319cb806f2c33e5d9bea2dc0e6705e5c8a93dcffd2d2c30a9c37131e08ea708', copiasConocidas: [],
  },
  lincoln: {
    descripcion: 'Lincoln Refrescos A 0004-00254179', proveedor: 'Lincoln Refrescos', renglones: 11, nota: 'Imprime cantidades 0.018 y 0.006.',
    rutaPorDefecto: path.join(RAIZ_DOCUMENTOS, 'documentos', '2026', '11', '266c09b3-2748-409e-a7cb-b85ddfcd247d.pdf'),
    sha256: '21df795726a9fbc0eec34e5690d7533b87c01871179ed40c00ac76043e77d640',
    copiasConocidas: ['1d5ccb9c38e1bd6d6e301a4a327337de9c54f8a33266c1056d004a92bc3816b6', '80b7b290db6be85a9822f3d925d353d0a6898c886406d9d35a3662b6bfc25a9c'],
  },
  baidist: {
    descripcion: 'BAI - EXPORT SA (Baidist) A 0013-00044198', proveedor: 'BAI - EXPORT SA', renglones: 6, nota: null,
    rutaPorDefecto: path.join(RAIZ_DOCUMENTOS, 'documentos', '2026', '11', 'ed646cdc-6ef0-4bc6-b1b0-74fed8740bc3.pdf'),
    sha256: '5ae48b96b8aafb23ceb2d9022b86c9545c62d125d6202a486aa4d2a01c430eed',
    copiasConocidas: ['4411510f49db3a974cb4af3dc1492d0563749f187498d031ae98df3d97453984'],
  },
  trafigura: {
    descripcion: 'Trafigura Argentina S.A. (Puma) A 01111-00197635', proveedor: 'Trafigura Argentina S.A.', renglones: 4, nota: null,
    rutaPorDefecto: path.join(RAIZ_DOCUMENTOS, 'documentos', '2026', '11', 'd2479e39-43bd-458f-859c-63dede2833dd.pdf'),
    sha256: '42d18c4fd5679750433c6f974c2357574880a43349ea8d899b699a50dcfd22ca', copiasConocidas: [],
  },
})

export const sha256Archivo = sha256

// Verifica que los bytes sean un documento esperado. Devuelve { ok, motivo }.
export const verificarIdentidadDocumento = (clave, bytes) => {
  const doc = DOCUMENTOS_OCR_MINIMO[clave]
  if (doc == null) return { ok: false, motivo: `documento desconocido: ${clave}` }
  const huella = sha256(bytes)
  if (huella === doc.sha256) return { ok: true, sha256: huella, copia: 'PRINCIPAL' }
  if (doc.copiasConocidas.includes(huella)) return { ok: true, sha256: huella, copia: 'CONOCIDA' }
  return { ok: false, sha256: huella, motivo: `el archivo no corresponde a ${doc.descripcion} (sha256 ${huella})` }
}

// Formato por firma del archivo: PDF o imagen JPEG/PNG. Nada más.
export const detectarFormato = (bytes) => {
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return { tipo: 'PDF', mime: 'application/pdf' }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { tipo: 'IMAGEN', mime: 'image/jpeg' }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { tipo: 'IMAGEN', mime: 'image/png' }
  return null
}

// Contenido del único mensaje: el documento original (sin tocarlo) y una orden breve.
export const construirContenidoOcrMinimo = ({ bytes, sha256: huella }) => {
  const formato = detectarFormato(bytes)
  if (formato == null) throw new Error('El archivo no es PDF, JPEG ni PNG')
  const dataUrl = `data:${formato.mime};base64,${bytes.toString('base64')}`
  const parte = formato.tipo === 'PDF'
    ? { type: 'input_file', filename: `${huella}.pdf`, file_data: dataUrl, detail: 'high' }
    : { type: 'input_image', image_url: dataUrl, detail: 'high' }
  return [parte, { type: 'input_text', text: 'Transcribí el comprobante adjunto según las instrucciones.' }]
}

export const construirSolicitudOcrMinimo = ({ bytes, sha256: huella }) => ({
  model: MODELO_OCR_MINIMO,
  reasoning: { effort: RAZONAMIENTO_OCR_MINIMO },
  instructions: INSTRUCCIONES_OCR_MINIMO,
  input: [{ role: 'user', content: construirContenidoOcrMinimo({ bytes, sha256: huella }) }],
  text: { format: { type: 'json_schema', name: NOMBRE_ESQUEMA_OCR_MINIMO, strict: true, schema: ESQUEMA_OCR_MINIMO } },
  max_output_tokens: MAX_OUTPUT_TOKENS_OCR_MINIMO,
  store: false,
})

// Versión revisable de la solicitud: sin el contenido base64 del documento.
export const solicitudRevisable = (solicitud, { sha256: huella, tamanoBytes }) => {
  const copia = structuredClone(solicitud)
  for (const parte of copia.input[0].content) {
    if (parte.file_data != null) parte.file_data = `[documento en base64: ${tamanoBytes} bytes, sha256 ${huella}]`
    if (parte.image_url != null) parte.image_url = `[imagen en base64: ${tamanoBytes} bytes, sha256 ${huella}]`
  }
  return copia
}

export const huellaSolicitud = (solicitud, datosArchivo) => sha256(JSON.stringify(solicitudRevisable(solicitud, datosArchivo)))

// ── Validación local de la respuesta (estructura y coherencia; no valida contra el documento) ─────────────────────────────────
const CAMPOS_RENGLON = ['codigo', 'descripcion', 'cantidad', 'unidad']
const esObjeto = (v) => v != null && typeof v === 'object' && !Array.isArray(v)

const revisarCampo = (campo, ruta, errores) => {
  if (!esObjeto(campo)) { errores.push(`${ruta}: no es un campo`); return }
  if (!ESTADOS_CAMPO.includes(campo.estado)) errores.push(`${ruta}: estado inválido`)
  if (campo.valor !== null && typeof campo.valor !== 'string') errores.push(`${ruta}: valor no es string ni null`)
  if (campo.estado === 'LEGIBLE' && (typeof campo.valor !== 'string' || campo.valor.trim() === '')) errores.push(`${ruta}: LEGIBLE sin valor`)
  if (campo.estado !== 'LEGIBLE' && campo.valor !== null) errores.push(`${ruta}: estado ${campo.estado} con valor distinto de null`)
  if (campo.evidencia !== null && typeof campo.evidencia !== 'string') errores.push(`${ruta}: evidencia no es string ni null`)
}

export const validarExtraccionOcrMinimo = (json) => {
  const errores = []
  if (!esObjeto(json)) return { ok: false, errores: ['la respuesta no es un objeto'], renglones: 0, estados: {} }
  for (const [grupo, campos] of [['proveedor', ['razonSocial', 'cuit']], ['comprobante', ['tipo', 'puntoVenta', 'numero']]]) {
    if (!esObjeto(json[grupo])) { errores.push(`${grupo}: falta`); continue }
    for (const c of campos) revisarCampo(json[grupo][c], `${grupo}.${c}`, errores)
  }
  const renglones = Array.isArray(json.renglones) ? json.renglones : null
  if (renglones == null) errores.push('renglones: no es una lista')
  const estados = Object.fromEntries(ESTADOS_CAMPO.map((e) => [e, 0]))
  const contar = (campo) => { if (esObjeto(campo) && campo.estado in estados) estados[campo.estado] += 1 }
  for (const g of ['proveedor', 'comprobante']) for (const campo of Object.values(json[g] ?? {})) contar(campo)
  ;(renglones ?? []).forEach((r, i) => {
    const ruta = `renglones[${i}]`
    if (!esObjeto(r)) { errores.push(`${ruta}: no es un objeto`); return }
    if (r.orden !== i + 1) errores.push(`${ruta}: orden ${r.orden} no es ${i + 1}`)
    if (!CLASIFICACIONES.includes(r.clasificacion)) errores.push(`${ruta}: clasificación inválida`)
    for (const c of CAMPOS_RENGLON) { revisarCampo(r[c], `${ruta}.${c}`, errores); contar(r[c]) }
  })
  return { ok: errores.length === 0, errores, renglones: renglones?.length ?? 0, estados }
}

// ── Costo estimado: entrada*tarifa + salida*tarifa. La salida YA incluye los tokens de razonamiento; no se suman de nuevo. ───────
export const extraerUso = (usage) => {
  const num = (v) => (Number.isFinite(v) ? v : null)
  if (usage == null) return { entrada: null, salida: null, razonamiento: null, cache: null, total: null }
  return {
    entrada: num(usage.input_tokens), salida: num(usage.output_tokens),
    razonamiento: num(usage.output_tokens_details?.reasoning_tokens), cache: num(usage.input_tokens_details?.cached_tokens),
    total: num(usage.total_tokens),
  }
}

export const estimarCostoOcrMinimo = (tokens, tarifa) => {
  if (tarifa == null || tokens?.entrada == null || tokens?.salida == null) return null
  return Math.round(((tokens.entrada * tarifa.entrada + tokens.salida * tarifa.salida) / 1_000_000) * 1_000_000) / 1_000_000
}

// Texto de inspección manual: una fila por renglón con lo transcripto.
export const textoInspeccion = ({ documento, json }) => {
  const v = (c) => (c == null ? '∅' : c.estado === 'LEGIBLE' ? JSON.stringify(c.valor) : `<${c.estado}>${c.evidencia ? ` (${c.evidencia})` : ''}`)
  const lineas = [`${documento.descripcion} · esperados ${documento.renglones} renglones`]
  if (!esObjeto(json)) return `${lineas[0]}\n(sin JSON válido)\n`
  lineas.push(`Proveedor: ${v(json.proveedor?.razonSocial)} · CUIT ${v(json.proveedor?.cuit)}`)
  lineas.push(`Comprobante: ${v(json.comprobante?.tipo)} PV ${v(json.comprobante?.puntoVenta)} Nº ${v(json.comprobante?.numero)}`)
  for (const r of json.renglones ?? []) {
    lineas.push(`${String(r.orden).padStart(2)}. [${r.clasificacion}] cód ${v(r.codigo)} | ${v(r.descripcion)} | cant ${v(r.cantidad)} | uni ${v(r.unidad)}`)
  }
  return `${lineas.join('\n')}\n`
}
