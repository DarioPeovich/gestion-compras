import { useCallback, useEffect, useState } from 'react'
import PdfPreviewDialog from '../../documentos/PdfPreviewDialog.jsx'
import DocumentoFacturaPanel from '../../facturasIa/DocumentoFacturaPanel.jsx'
import { obtenerPdfComprobante } from '../../../services/comprobantesService.js'
import { formatearNumero } from '../listado/listadoComprobantes.js'
import { DatosRegistrados } from './DetalleComprobanteVista.jsx'

// Comprobante con documento archivado: pestañas «Datos registrados» y «Documento original». Un error del PDF no afecta a los datos.
export default function DocumentoRegistrado({ comprobante }) {
  const [pdf, setPdf] = useState({ cargando: true, blobUrl: null, error: '' })
  const [ampliado, setAmpliado] = useState(false)
  const cerrar = useCallback(() => setAmpliado(false), [])
  const titulo = `${comprobante.tipo} ${formatearNumero(comprobante.punto_venta, comprobante.numero_comprobante, comprobante.tipo_codigo)}`

  useEffect(() => {
    const control = new AbortController()
    let url = null
    obtenerPdfComprobante(comprobante.id, { signal: control.signal })
      .then((blob) => {
        if (control.signal.aborted) return
        url = URL.createObjectURL(blob)
        setPdf({ cargando: false, blobUrl: url, error: '' })
      })
      .catch(() => {
        if (!control.signal.aborted) setPdf({ cargando: false, blobUrl: null, error: 'No se pudo abrir el documento original.' })
      })
    return () => { control.abort(); if (url) URL.revokeObjectURL(url) }
  }, [comprobante.id])

  return (
    <div className="h-[calc(100vh-14rem)] min-h-[32rem]">
      <DocumentoFacturaPanel
        pdf={pdf}
        onAmpliar={() => setAmpliado(true)}
        registrados={{
          proveedor: comprobante.proveedor.razon_social,
          comprobante: titulo,
          contenido: <DatosRegistrados comprobante={comprobante} />,
        }}
      />
      <PdfPreviewDialog open={ampliado} titulo={titulo} blobUrl={pdf.blobUrl} loading={pdf.cargando} error={pdf.error} onClose={cerrar} />
    </div>
  )
}
