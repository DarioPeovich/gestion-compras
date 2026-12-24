// Respuesta HTTP de un PDF documental ya abierto (documentosComprasService.abrirPdf), para mostrarlo en el navegador.
const nombreInlineSeguro = (nombreOriginal, documentoId) => {
  const nombre = typeof nombreOriginal === 'string'
    ? nombreOriginal.replace(/[^A-Za-z0-9._ -]/g, '_').trim()
    : ''
  return nombre || `documento-${documentoId}.pdf`
}

export const enviarPdfDocumental = (res, next, pdf) => {
  const filename = nombreInlineSeguro(pdf.nombreOriginal, pdf.id)
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Length': String(pdf.sizeBytes),
    'Content-Disposition': `inline; filename="${filename}"`,
    'X-Content-Type-Options': 'nosniff',
  })
  pdf.stream.once('error', (error) => {
    if (res.headersSent) res.destroy(error)
    else next(error)
  })
  pdf.stream.pipe(res)
}
