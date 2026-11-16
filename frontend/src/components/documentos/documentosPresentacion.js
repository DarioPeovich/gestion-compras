const ORIGENES = {
  PDF_SUBIDO: 'PDF subido',
  CAPTURA_MOVIL: 'Captura móvil',
}

export const etiquetaOrigen = (origen) => ORIGENES[origen] ?? 'Otro origen'

export const nombreDocumento = (documento) => {
  const nombre = documento?.pdfNombreOriginal
  return typeof nombre === 'string' && nombre.trim()
    ? nombre.trim()
    : 'Comprobante capturado'
}

// Identificación leída por el OCR (identificacionOcr del listado). Es información observada del comprobante, no el proveedor ni el tipo
// confirmados por el operador: se rotula siempre como «Leído por OCR». Con categoría o número insuficientes no hay identificación.
const CATEGORIAS_OCR = { FACTURA: 'Factura', NOTA_CREDITO: 'Nota de crédito', NOTA_DEBITO: 'Nota de débito', REMITO: 'Remito' }
const rellenar = (valor, ancho) => String(valor).padStart(ancho, '0')

export const comprobanteOcr = (identificacion) => {
  const etiqueta = CATEGORIAS_OCR[identificacion?.categoria]
  if (etiqueta == null || !Number.isSafeInteger(identificacion.numero)) return null
  const letra = identificacion.categoria !== 'REMITO' && typeof identificacion.letra === 'string' ? ` ${identificacion.letra}` : ''
  const numero = Number.isSafeInteger(identificacion.puntoVenta)
    ? `${rellenar(identificacion.puntoVenta, 4)}-${rellenar(identificacion.numero, 8)}`
    : rellenar(identificacion.numero, 8)
  return `${etiqueta}${letra} ${numero}`
}

// Título y línea secundaria de la columna «Documento». PC (con nombre de archivo): el nombre sigue siendo el título y el OCR va aparte.
// Captura móvil (sin nombre): la identificación OCR reemplaza a «Comprobante capturado». Sin OCR o con identificación insuficiente se
// mantiene el comportamiento anterior. Nunca modifica ni persiste el nombre original.
export const presentarDocumento = (documento) => {
  const comprobante = comprobanteOcr(documento?.identificacionOcr)
  const razonSocial = typeof documento?.identificacionOcr?.razonSocial === 'string' ? documento.identificacionOcr.razonSocial : null
  const nombre = typeof documento?.pdfNombreOriginal === 'string' ? documento.pdfNombreOriginal.trim() : ''
  if (nombre) {
    return { titulo: nombre, ocr: comprobante == null ? null : `Leído por OCR: ${comprobante}${razonSocial ? ` · ${razonSocial}` : ''}` }
  }
  if (comprobante == null) return { titulo: nombreDocumento(documento), ocr: null }
  return { titulo: comprobante, ocr: `Leído por OCR${razonSocial ? ` · ${razonSocial}` : ''}` }
}

export const formatearBytes = (valor) => {
  const bytes = Number(valor)
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`

  const unidades = ['KB', 'MB', 'GB', 'TB']
  let cantidad = bytes / 1024
  let indice = 0

  while (cantidad >= 1024 && indice < unidades.length - 1) {
    cantidad /= 1024
    indice += 1
  }

  return `${cantidad.toFixed(cantidad >= 10 ? 0 : 1)} ${unidades[indice]}`
}

export const formatearFecha = (valor) => {
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return '—'

  return fecha.toLocaleString('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
}
