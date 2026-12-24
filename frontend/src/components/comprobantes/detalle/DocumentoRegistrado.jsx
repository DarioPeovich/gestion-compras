import { useCallback, useEffect, useState } from 'react'
import PdfPreviewDialog from '../../documentos/PdfPreviewDialog.jsx'
import DocumentoFacturaPanel from '../../facturasIa/DocumentoFacturaPanel.jsx'

// Registración (comprobante o remito) con documento archivado: pestañas «Datos registrados» y «Documento original». Un error del PDF no afecta a los datos.
export default function DocumentoRegistrado({ id, titulo, proveedor, obtenerPdf, children }) {
  const [pdf, setPdf] = useState({ cargando: true, blobUrl: null, error: '' })
  const [ampliado, setAmpliado] = useState(false)
  const cerrar = useCallback(() => setAmpliado(false), [])

  useEffect(() => {
    const control = new AbortController()
    let url = null
    obtenerPdf(id, { signal: control.signal })
      .then((blob) => {
        if (control.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPdf({ cargando: false, blobUrl: url, error: '' })
      })
      .catch(() => {
        if (!control.signal.aborted) setPdf({ cargando: false, blobUrl: null, error: 'No se pudo abrir el documento original.' })
      })
    return () => { control.abort(); if (url) URL.revokeObjectURL(url) }
  }, [id, obtenerPdf])

  return (
    <div className="h-[calc(100vh-14rem)] min-h-[32rem]">
      <DocumentoFacturaPanel
        pdf={pdf}
        onAmpliar={() => setAmpliado(true)}
        registrados={{
          proveedor,
          comprobante: titulo,
          contenido: children,
        }}
      />
      <PdfPreviewDialog open={ampliado} titulo={titulo} blobUrl={pdf.blobUrl} loading={pdf.cargando} error={pdf.error} onClose={cerrar} />
    </div>
  )
}
