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
